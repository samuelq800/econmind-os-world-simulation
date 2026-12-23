/** Verify a completed-prefix archive against the actual Core serialized state.
 * This component only consumes the protected owner RPC. No authority to start,
 * register a command, rewrite the clock or archive pending work is conferred.
 */
import { createHash } from 'node:crypto';
import {
  canonicalSerialize,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
} from '@econmind/core';
type Head = Readonly<{
  startReceiptId: string;
  revision: string;
  observedAt: string;
  simTime: string;
  schedulerBytes: string;
  schedulerSha256: string;
  factSha256: string;
}>;
type DB = {
  query<R extends object>(
    sql: string,
    args: readonly unknown[],
  ): Promise<{ rows: R[] }>;
};
const sha = (x: string) => createHash('sha256').update(x).digest('hex');
const int = /^(?:0|[1-9][0-9]{0,18})$/u;
const hex = /^[a-f0-9]{64}$/u;
const token = /^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u;
const fail = (s: string): never => {
  throw Error('CONTINUOUS_COMPACTION_' + s);
};
function parseHead(v: unknown): Head {
  if (!v || typeof v !== 'object') fail('HEAD');
  const h = v as Head;
  if (
    !token.test(h.startReceiptId) ||
    !int.test(h.revision) ||
    !int.test(h.simTime) ||
    !hex.test(h.schedulerSha256) ||
    !hex.test(h.factSha256) ||
    typeof h.schedulerBytes !== 'string' ||
    Buffer.byteLength(h.schedulerBytes) > 262144 ||
    sha(h.schedulerBytes) !== h.schedulerSha256 ||
    !Number.isFinite(Date.parse(h.observedAt)) ||
    new Date(h.observedAt).toISOString() !== h.observedAt
  )
    fail('HEAD');
  const st = restoreSimulationSchedulerState(h.schedulerBytes);
  if (
    st.seasonStatus !== 'RUNNING' ||
    st.clock.simTime.toCanonicalValue() !== h.simTime
  )
    fail('STATE');
  return h;
}
export function verifyCompletedScheduleCompaction(
  previous: unknown,
  result: unknown,
) {
  const before = parseHead(previous);
  if (!result || typeof result !== 'object') fail('RESPONSE');
  const r = result as Record<string, unknown>;
  const state = restoreSimulationSchedulerState(before.schedulerBytes);
  if (r.state === 'CURRENT' && Object.keys(r).length === 1) {
    if (
      state.scheduledEvents.filter((x) => x.status === 'COMPLETED').length >= 64
    )
      fail('MISSING_COMPACTION');
    return null;
  }
  if (
    r.state !== 'COMPACTED' ||
    !Array.isArray(r.archived) ||
    r.archived.length !== 64
  )
    fail('ARCHIVE');
  const after = parseHead(r.checkpoint);
  const ordered = [...state.scheduledEvents].sort((a, b) =>
    a.dueSimTime.ticks < b.dueSimTime.ticks
      ? -1
      : a.dueSimTime.ticks > b.dueSimTime.ticks
        ? 1
        : a.priorityId < b.priorityId
          ? -1
          : a.priorityId > b.priorityId
            ? 1
            : a.scheduledEventId < b.scheduledEventId
              ? -1
              : a.scheduledEventId > b.scheduledEventId
                ? 1
                : 0,
  );
  const archived = r.archived as Array<{
    eventId: string;
    dueKey: string;
    receiptSha256: string;
  }>;
  const ids = new Set<string>(),
    keys = new Set<string>();
  for (let i = 0; i < 64; i++) {
    const e = ordered[i],
      v = archived[i];
    if (
      !e ||
      !v ||
      e.status !== 'COMPLETED' ||
      e.dueSimTime.ticks > state.clock.simTime.ticks ||
      v.eventId !== e.scheduledEventId ||
      !hex.test(v.dueKey) ||
      !hex.test(v.receiptSha256) ||
      ids.has(v.eventId) ||
      keys.has(v.dueKey)
    )
      fail('PREFIX');
    ids.add(v!.eventId);
    keys.add(v!.dueKey);
  }
  const original = JSON.parse(before.schedulerBytes) as {
    scheduledEvents: Array<{ scheduledEventId: string }>;
  };
  const retained = original.scheduledEvents.filter(
    (e) => !ids.has(e.scheduledEventId),
  );
  if (original.scheduledEvents.length - retained.length !== 64) fail('REMOVAL');
  const bytes = canonicalSerialize({ ...original, scheduledEvents: retained });
  const verified = serializeSimulationSchedulerState(
    restoreSimulationSchedulerState(bytes),
  );
  if (
    verified !== after.schedulerBytes ||
    after.startReceiptId !== before.startReceiptId ||
    after.observedAt !== before.observedAt ||
    after.simTime !== before.simTime ||
    BigInt(after.revision) !== BigInt(before.revision) + 1n ||
    after.factSha256 === before.factSha256
  )
    fail('CORE_DIFF');
  return after;
}
export function createRegisteredContinuousScheduleCompaction(input: {
  worldId: string;
  registrationRef: string;
  database: DB;
}) {
  if (!token.test(input.worldId) || !token.test(input.registrationRef))
    fail('SCOPE');
  let busy = false,
    halted = false;
  const read = async () => {
    const r = await input.database.query<{ s: unknown }>(
      'select world_v2.read_season1_runtime_clock_checkpoint($1,$2) s',
      [input.worldId, input.registrationRef],
    );
    if (r.rows.length !== 1) fail('READ_CARDINALITY');
    return parseHead(r.rows[0]!.s);
  };
  return async () => {
    if (busy || halted) fail('RECOVERY_REQUIRED');
    busy = true;
    try {
      const before = await read();
      // No DB write or expensive archive operation for small heads.
      if (
        restoreSimulationSchedulerState(
          before.schedulerBytes,
        ).scheduledEvents.filter((e) => e.status === 'COMPLETED').length < 64
      )
        return 'CURRENT';
      const r = await input.database.query<{ s: unknown }>(
        'select world_v2.compact_completed_continuous_schedule($1,$2,$3,$4) s',
        [
          input.worldId,
          input.registrationRef,
          before.revision,
          before.factSha256,
        ],
      );
      if (r.rows.length !== 1) fail('WRITE_CARDINALITY');
      const next = verifyCompletedScheduleCompaction(before, r.rows[0]!.s);
      if (
        canonicalSerialize(await read()) !== canonicalSerialize(next ?? before)
      )
        fail('READBACK');
      return next ? 'COMPACTED' : 'CURRENT';
    } catch (e) {
      halted = true;
      throw e;
    } finally {
      busy = false;
    }
  };
}
