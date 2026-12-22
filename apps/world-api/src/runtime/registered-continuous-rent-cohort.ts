/** Core verifies the protected genesis rent cohort registration against an
 * independently derived genuine source/replay frontier. No write authority,
 * source enrollment, payment or Clock activation is conferred. */
import { createHash } from 'node:crypto';
import {
  canonicalSerialize,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
  scheduleSimulationEvent,
  scheduleEventInput,
  scheduledEventId,
  schedulerPriorityId,
  SimTime,
} from '@econmind/core';
const sha = (v: string) => createHash('sha256').update(v).digest('hex');
const hex = /^[a-f0-9]{64}$/u;
const tick = /^(?:0|[1-9][0-9]{0,18})$/u;
const token = /^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u;
const key = /^BENEFICIAL_RENT_[A-F0-9]{48}$/u;
const fail = (s: string): never => {
  throw Error('CONTINUOUS_RENT_COHORT_' + s);
};
type Head = Readonly<{
  startReceiptId: string;
  revision: string;
  observedAt: string;
  simTime: string;
  schedulerBytes: string;
  schedulerSha256: string;
  factSha256: string;
}>;
type Candidate = Readonly<{ idempotencyKey: string; dueSimTime: string }>;
type DB = {
  query<R extends object>(
    sql: string,
    args?: readonly unknown[],
  ): Promise<{ rows: readonly R[] }>;
};
function parse(v: unknown): Head {
  if (!v || typeof v !== 'object') fail('HEAD');
  const h = v as Head;
  if (
    !token.test(h.startReceiptId) ||
    !tick.test(h.revision) ||
    !tick.test(h.simTime) ||
    !hex.test(h.factSha256) ||
    !hex.test(h.schedulerSha256) ||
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
function events(expected: readonly Candidate[]) {
  if (
    expected.length > 244 ||
    new Set(expected.map((e) => e.idempotencyKey)).size !== expected.length ||
    expected.some(
      (e) => !key.test(e.idempotencyKey) || !tick.test(e.dueSimTime),
    ) ||
    new Set(expected.map((e) => e.dueSimTime)).size > 1
  )
    fail('FRONTIER');
  return expected
    .map((e) => ({
      scheduledEventId: e.idempotencyKey,
      idempotencyKey: e.idempotencyKey,
      eventType: 'BENEFICIAL_HOUSING_RENT_DUE_V1',
      priorityId: 'ORDER_PRIORITY_000',
      status: 'PENDING',
      dueSimTime: e.dueSimTime,
    }))
    .sort((a, b) =>
      a.scheduledEventId < b.scheduledEventId
        ? -1
        : a.scheduledEventId > b.scheduledEventId
          ? 1
          : 0,
    );
}
export function verifyRegisteredRentCohort(
  beforeValue: unknown,
  result: unknown,
  expected: readonly Candidate[],
) {
  const before = parse(beforeValue),
    expectedEvents = events(expected);
  if (!result || typeof result !== 'object') fail('RESULT');
  const r = result as Record<string, unknown>;
  let state = restoreSimulationSchedulerState(before.schedulerBytes);
  const existing = JSON.parse(before.schedulerBytes).scheduledEvents as Array<
    Record<string, string>
  >;
  if (r.state === 'CURRENT' && Object.keys(r).length === 1) {
    if (
      expectedEvents.some(
        (e) =>
          !existing.some(
            (x) => canonicalSerialize(x) === canonicalSerialize(e),
          ),
      )
    )
      fail('MISSING_COHORT');
    return null;
  }
  if (
    r.state !== 'REGISTERED' ||
    !Array.isArray(r.events) ||
    !expectedEvents.length ||
    canonicalSerialize(r.events) !== canonicalSerialize(expectedEvents)
  )
    fail('COHORT');
  const after = parse(r.checkpoint);
  for (const e of expectedEvents) {
    state = scheduleSimulationEvent(
      state,
      scheduleEventInput(
        scheduledEventId(e.scheduledEventId),
        e.eventType,
        SimTime.fromTicks(e.dueSimTime),
        e.idempotencyKey,
        schedulerPriorityId('ORDER_PRIORITY_000'),
      ),
    );
  }
  if (
    serializeSimulationSchedulerState(state) !== after.schedulerBytes ||
    after.startReceiptId !== before.startReceiptId ||
    after.observedAt !== before.observedAt ||
    after.simTime !== before.simTime ||
    BigInt(after.revision) !== BigInt(before.revision) + 1n ||
    after.factSha256 === before.factSha256
  )
    fail('CORE_DIFF');
  return after;
}
export function createRegisteredContinuousRentCohort(input: {
  worldId: string;
  registrationRef: string;
  database: DB & { transaction<T>(run: (tx: DB) => Promise<T>): Promise<T> };
  readExpectedCohort?: (head: Head) => Promise<readonly Candidate[]>;
  readActualFrontier?: (
    head: Head,
  ) => Promise<
    Readonly<
      | { state: 'CURRENT' }
      | { state: 'NEEDS_REGISTRATION'; candidates: readonly Candidate[] }
    >
  >;
}) {
  if (
    !token.test(input.worldId) ||
    !token.test(input.registrationRef) ||
    (typeof input.readExpectedCohort === 'function') ===
      (typeof input.readActualFrontier === 'function')
  )
    fail('SCOPE');
  let busy = false,
    halted = false;
  const read = async () => {
    const r = await input.database.query<{ s: unknown }>(
      'select world_v2.read_season1_runtime_clock_checkpoint($1,$2) s',
      [input.worldId, input.registrationRef],
    );
    if (r.rows.length !== 1) fail('READ_CARDINALITY');
    return parse(r.rows[0]!.s);
  };
  return async () => {
    if (busy || halted) fail('RECOVERY_REQUIRED');
    busy = true;
    try {
      const before = await read();
      const actual = await input.readActualFrontier?.(before);
      if (
        input.readActualFrontier &&
        actual?.state !== 'CURRENT' &&
        actual?.state !== 'NEEDS_REGISTRATION'
      )
        fail('FRONTIER');
      if (actual?.state === 'CURRENT') {
        if (canonicalSerialize(await read()) !== canonicalSerialize(before))
          fail('READBACK');
        return 'CURRENT';
      }
      const expected =
        actual?.state === 'NEEDS_REGISTRATION'
          ? actual.candidates
          : await input.readExpectedCohort!(before);
      const result = await input.database.transaction(async (tx) => {
        await tx.query('set transaction isolation level repeatable read');
        const r = await tx.query<{ s: unknown }>(
          'select world_v2.register_next_continuous_rent_cohort($1,$2,$3,$4) s',
          [
            input.worldId,
            input.registrationRef,
            before.revision,
            before.factSha256,
          ],
        );
        if (r.rows.length !== 1) fail('WRITE_CARDINALITY');
        return r.rows[0]!.s;
      });
      const next = verifyRegisteredRentCohort(before, result, expected);
      if (
        canonicalSerialize(await read()) !== canonicalSerialize(next ?? before)
      )
        fail('READBACK');
      return next ? 'REGISTERED' : 'CURRENT';
    } catch (e) {
      halted = true;
      throw e;
    } finally {
      busy = false;
    }
  };
}
