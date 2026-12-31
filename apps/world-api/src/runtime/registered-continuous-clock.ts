/** Clock-only resident port, not a registration, admission, or consumer permit.
 * The already-bound CONTINUOUS host supplies real DB owner and due-work ports.
 * No local timer, caller date, OS decision, or PREOPEN lease can start a clock. */
import { createHash } from 'node:crypto';
import { verifyCurrentV1CompletedArchive } from './registered-continuous-schedule-compaction-review.js';
import {
  advanceClockInput,
  canonicalSerialize,
  advanceRunningSimulationScheduler,
  completeDueSimulationEvent,
  scheduleEventInput,
  scheduleSimulationEvent,
  scheduledEventId,
  schedulerPriorityId,
  SimTime,
  pendingDueSimulationEventsInOrder,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
} from '@econmind/core';
import type { RegisteredResidentInput } from './registered-resident-consumer.js';

type Head = Readonly<{
  startReceiptId: string;
  revision: string;
  observedAt: string;
  simTime: string;
  schedulerBytes: string;
  schedulerSha256: string;
  factSha256: string;
}>;
type Turn = Parameters<RegisteredResidentInput['advanceAndStage']>;
type StageResult = Awaited<
  ReturnType<RegisteredResidentInput['advanceAndStage']>
>;
type Database = {
  query<Row extends object>(
    sql: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hash = /^[a-f0-9]{64}$/u;
const integer = /^(0|[1-9][0-9]{0,18})$/u;
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u;
const maximum = 9223372036854775807n;

function timestamp(s: string) {
  const n = Date.parse(s);
  if (!Number.isFinite(n) || new Date(n).toISOString() !== s)
    throw Error('CONTINUOUS_CLOCK_EXACT_DB_UTC_REQUIRED');
  return n;
}
function parseHead(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw Error('CONTINUOUS_CLOCK_HEAD_REQUIRED');
  const h = value as Head;
  if (
    !ref.test(h.startReceiptId) ||
    !integer.test(h.revision) ||
    !integer.test(h.simTime) ||
    BigInt(h.revision) > maximum ||
    BigInt(h.simTime) > maximum ||
    typeof h.schedulerBytes !== 'string' ||
    Buffer.byteLength(h.schedulerBytes) > 262144 ||
    !hash.test(h.schedulerSha256) ||
    !hash.test(h.factSha256) ||
    sha(h.schedulerBytes) !== h.schedulerSha256
  )
    throw Error('CONTINUOUS_CLOCK_ORIGINAL_REQUIRED');
  timestamp(h.observedAt);
  const state = restoreSimulationSchedulerState(h.schedulerBytes);
  if (
    state.seasonStatus !== 'RUNNING' ||
    state.clock.simTime.toCanonicalValue() !== h.simTime
  )
    throw Error('CONTINUOUS_CLOCK_RUNNING_STATE_REQUIRED');
  return { head: Object.freeze({ ...h }), state };
}

/** Actual Core validation at every readback. The owner must make START and
 * clock authority durable, but this port never creates those records. A
 * successor starts by reading committed head; it cannot create a new origin.
 * The due-stage adapter is separately bound to the real sole consumer and
 * stable due-key receipt protocol. Its absence is HOLD, even if clock writes
 * are valid. No completion is inferred from durable enqueue. */
export function createRegisteredContinuousClockPort(input: {
  readonly worldId: string;
  readonly workerId: string;
  readonly registrationRef: string;
  readonly fencingToken: string;
  readonly database: Database;
  readonly checkInMs: number;
  /** Opt-in review port only: binding must have separately verified the protected archive owner. */
  readonly compactCompletedSchedule?: (head: Head) => Promise<unknown>;
  readonly registerSchedule?: (head: Head) => Promise<'CURRENT' | 'REGISTERED'>;
  /** Bound only by the registered host. Never reconstruct this from an
   * in-process wake, cached CURRENT, client marker or previous observation. */
  readonly checkManualQueue?: (
    head: Head,
  ) => Promise<'CLEAR' | 'DRAIN' | 'HOLD'>;
  readonly stageDue?: (
    args: Readonly<{
      head: Head;
      due: ReturnType<typeof pendingDueSimulationEventsInOrder>;
      observation: Turn[0];
      lease: Turn[1];
    }>,
  ) => Promise<StageResult>;
}) {
  if (
    ![input.worldId, input.workerId, input.registrationRef].every((x) =>
      ref.test(x),
    ) ||
    !/^[1-9][0-9]{0,18}$/u.test(input.fencingToken) ||
    !Number.isSafeInteger(input.checkInMs) ||
    input.checkInMs < 1 ||
    input.checkInMs > 5000
  )
    throw Error('CONTINUOUS_CLOCK_EXACT_SCOPE_REQUIRED');
  let halted = false,
    inFlight = false;
  async function head() {
    const r = await input.database.query<{ s: unknown }>(
      'select world_v2.read_season1_runtime_clock_checkpoint($1,$2) s',
      [input.worldId, input.registrationRef],
    );
    if (r.rows.length !== 1) throw Error('CONTINUOUS_CLOCK_HEAD_CARDINALITY');
    return parseHead(r.rows[0]!.s);
  }
  const advanceAndStage: RegisteredResidentInput['advanceAndStage'] = async (
    observation,
    lease,
  ) => {
    if (halted || inFlight) throw Error('CONTINUOUS_CLOCK_RECOVERY_REQUIRED');
    if (
      observation.worldId !== input.worldId ||
      observation.workerId !== input.workerId ||
      observation.registrationRef !== input.registrationRef ||
      observation.executionMode !== 'CONTINUOUS' ||
      observation.mode !== 'RUNNING' ||
      observation.recovery !== 'CLEAR' ||
      lease.worldId !== input.worldId ||
      lease.holderId !== input.workerId ||
      lease.fencingToken !== input.fencingToken
    )
      throw Error('CONTINUOUS_CLOCK_UNBOUND');
    // Do not tick or open intake merely because PREOPEN had a lease.
    if (!input.stageDue) return { state: 'HOLD', checkInMs: input.checkInMs };
    inFlight = true;
    try {
      const before = await head();
      if (
        input.compactCompletedSchedule &&
        before.state.scheduledEvents.filter(
          (event) => event.status === 'COMPLETED',
        ).length >= 64
      ) {
        const compacted = verifyCurrentV1CompletedArchive(
          input.worldId,
          before.head,
          await input.compactCompletedSchedule(before.head),
        );
        if (
          !compacted ||
          canonicalSerialize((await head()).head) !==
            canonicalSerialize(compacted)
        )
          throw Error('CONTINUOUS_COMPACTION_REVIEW_READBACK_REQUIRED');
        // A new authoritative predecessor must be loaded before any further work.
        return { state: 'HOLD', checkInMs: input.checkInMs };
      }
      if (
        input.registerSchedule &&
        (await input.registerSchedule(before.head)) === 'REGISTERED'
      )
        return { state: 'HOLD', checkInMs: input.checkInMs };
      // A committed same-time due event must be staged at its actual
      // predecessor, before any further elapsed-time advance. In particular
      // the original Social publisher binds its queue command to the plan's
      // exact SimTime; advancing first would make that command stale.
      const dueBefore = pendingDueSimulationEventsInOrder(before.state);
      if (input.checkManualQueue) {
        const manual = await input.checkManualQueue(before.head);
        if (manual === 'HOLD' || (manual === 'DRAIN' && dueBefore.length !== 0))
          return { state: 'HOLD', checkInMs: input.checkInMs };
        if (manual === 'DRAIN') {
          // Never advance time or invent CURRENT to consume a manual command.
          // Verify the original empty due set against its registered owner.
          const cutoff = await input.stageDue({
            head: before.head,
            due: dueBefore,
            observation,
            lease,
          });
          if (
            (cutoff.state !== 'CURRENT' && cutoff.state !== 'HOLD') ||
            !Number.isSafeInteger(cutoff.checkInMs) ||
            cutoff.checkInMs < 1 ||
            cutoff.checkInMs > input.checkInMs
          )
            throw Error('CONTINUOUS_CLOCK_MANUAL_CUTOFF_REQUIRED');
          if (cutoff.state === 'HOLD') return cutoff;
          return {
            state: 'CURRENT',
            checkInMs: cutoff.checkInMs,
            drainOnly: true,
          };
        }
        if (manual !== 'CLEAR')
          throw Error('CONTINUOUS_MANUAL_QUEUE_UNCONFIRMED');
      }
      if (dueBefore.length) {
        const outcome = await input.stageDue({
          head: before.head,
          due: dueBefore,
          observation,
          lease,
        });
        if (
          !['BACKLOG', 'HOLD'].includes(outcome.state) ||
          !Number.isSafeInteger(outcome.checkInMs) ||
          outcome.checkInMs < 1 ||
          outcome.checkInMs > input.checkInMs
        )
          throw Error('CONTINUOUS_CLOCK_DUE_UNCONFIRMED');
        return outcome;
      }
      const r = await input.database.query<{ s: unknown }>(
        'select world_v2.advance_season1_runtime_clock($1,$2,$3,$4) s',
        [
          input.worldId,
          input.registrationRef,
          before.head.revision,
          before.head.factSha256,
        ],
      );
      if (r.rows.length !== 1)
        throw Error('CONTINUOUS_CLOCK_WRITE_CARDINALITY');
      const after = parseHead(r.rows[0]!.s);
      const verified = await head();
      if (
        JSON.stringify(after.head) !== JSON.stringify(verified.head) ||
        after.head.startReceiptId !== before.head.startReceiptId
      )
        throw Error('CONTINUOUS_CLOCK_READBACK_MISMATCH');
      const elapsed =
        timestamp(after.head.observedAt) - timestamp(before.head.observedAt);
      if (
        elapsed < 0 ||
        BigInt(after.head.revision) !==
          BigInt(before.head.revision) + (elapsed === 0 ? 0n : 1n)
      )
        throw Error('CONTINUOUS_CLOCK_REVISION_MISMATCH');
      const expected = advanceRunningSimulationScheduler(
        before.state,
        advanceClockInput(String(elapsed)),
      ).state;
      if (
        serializeSimulationSchedulerState(expected) !==
        after.head.schedulerBytes
      )
        throw Error('CONTINUOUS_CLOCK_CORE_DIFF');
      const due = pendingDueSimulationEventsInOrder(after.state);
      // Exact bound adapter must inspect/stage one stable due key under the
      // current receipt/lease. It owns queue ordering and economic completion.
      const outcome = await input.stageDue({
        head: after.head,
        due,
        observation,
        lease,
      });
      if (
        !['CURRENT', 'BACKLOG', 'HOLD'].includes(outcome.state) ||
        !Number.isSafeInteger(outcome.checkInMs) ||
        outcome.checkInMs < 1 ||
        outcome.checkInMs > input.checkInMs
      )
        throw Error('CONTINUOUS_CLOCK_DUE_UNCONFIRMED');
      return outcome;
    } catch (e) {
      halted = true;
      throw e;
    } finally {
      inFlight = false;
    }
  };
  return Object.freeze({ advanceAndStage });
}

/** Bind only in the trusted continuous host. The DB owner locates the exact
 * scheduler head and its registered domain publisher; this adapter cannot
 * enqueue arbitrary command JSON or assert a receipt. */
export function createRegisteredContinuousDueStage(input: {
  readonly worldId: string;
  readonly registrationRef: string;
  readonly database: Database;
  readonly checkInMs: number;
  readonly publishDomainDue?: (head: Head) => Promise<void>;
}) {
  if (
    ![input.worldId, input.registrationRef].every((x) => ref.test(x)) ||
    !Number.isSafeInteger(input.checkInMs) ||
    input.checkInMs < 1 ||
    input.checkInMs > 5000
  )
    throw Error('CONTINUOUS_DUE_SCOPE_REQUIRED');
  return async ({
    head,
    due,
  }: {
    head: Head;
    due: ReturnType<typeof pendingDueSimulationEventsInOrder>;
  }): Promise<StageResult> => {
    if (due.length && input.publishDomainDue)
      await input.publishDomainDue(head);
    const r = await input.database.query<{ d: unknown }>(
      'select world_v2.process_continuous_due_head($1,$2,$3,$4) d',
      [input.worldId, input.registrationRef, head.revision, head.factSha256],
    );
    if (r.rows.length !== 1) throw Error('CONTINUOUS_DUE_CARDINALITY');
    const d = r.rows[0]!.d as Record<string, unknown> | null;
    if (!d || !['HOLD', 'BACKLOG', 'CURRENT'].includes(String(d.state)))
      throw Error('CONTINUOUS_DUE_UNKNOWN_OUTCOME');
    if (d.completedDueKey !== undefined) {
      const event = due[0];
      if (
        !event ||
        typeof d.completedDueKey !== 'string' ||
        !hash.test(d.completedDueKey) ||
        d.state !== 'HOLD'
      )
        throw Error('CONTINUOUS_DUE_COMPLETION_UNBOUND');
      const completed = parseHead(d.checkpoint);
      const old = parseHead(head);
      const expected = completeDueSimulationEvent(
        old.state,
        event.scheduledEventId,
      );
      if (
        !expected.applied ||
        serializeSimulationSchedulerState(expected.state) !==
          completed.head.schedulerBytes ||
        completed.head.startReceiptId !== head.startReceiptId ||
        completed.head.observedAt !== head.observedAt ||
        completed.head.simTime !== head.simTime ||
        BigInt(completed.head.revision) !== BigInt(head.revision) + 1n
      )
        throw Error('CONTINUOUS_DUE_CORE_COMPLETION_MISMATCH');
      const verify = await input.database.query<{ s: unknown }>(
        'select world_v2.read_season1_runtime_clock_checkpoint($1,$2) s',
        [input.worldId, input.registrationRef],
      );
      if (
        verify.rows.length !== 1 ||
        JSON.stringify(parseHead(verify.rows[0]!.s).head) !==
          JSON.stringify(completed.head)
      )
        throw Error('CONTINUOUS_DUE_COMPLETION_READBACK_MISMATCH');
    } else if (d.state === 'BACKLOG') {
      if (
        !due.length ||
        typeof d.dueKey !== 'string' ||
        !hash.test(d.dueKey) ||
        typeof d.commandId !== 'string' ||
        !ref.test(d.commandId)
      )
        throw Error('CONTINUOUS_DUE_BACKLOG_UNBOUND');
    } else if (d.state === 'CURRENT' && due.length)
      throw Error('CONTINUOUS_DUE_PENDING_NOT_CURRENT');
    return {
      state: d.state as StageResult['state'],
      checkInMs: input.checkInMs,
    };
  };
}

/** Explicit trusted host pulse, not a timer or self-enrollment. Caller must
 * first bind its actual consumer and domain due adapter on this same scoped
 * worker session. A failure or uncertain CAS permanently stops this port.
 */
export function createRegisteredContinuousHostPulse(input: {
  readonly worldId: string;
  readonly registrationRef: string;
  readonly expectedReleaseSha256: string;
  readonly database: Database;
}) {
  if (
    ![input.worldId, input.registrationRef].every((x) => ref.test(x)) ||
    !hash.test(input.expectedReleaseSha256)
  )
    throw Error('CONTINUOUS_HOST_PULSE_SCOPE_REQUIRED');
  let sequence = 0n,
    halted = false,
    inFlight = false,
    last = -Infinity;
  return async () => {
    if (halted || inFlight)
      throw Error('CONTINUOUS_HOST_PULSE_RECOVERY_REQUIRED');
    inFlight = true;
    try {
      const result = await input.database.query<{ p: unknown }>(
        'select world_v2.observe_continuous_host_pulse($1,$2,$3) p',
        [input.worldId, input.registrationRef, sequence.toString()],
      );
      if (result.rows.length !== 1)
        throw Error('CONTINUOUS_HOST_PULSE_CARDINALITY');
      const p = result.rows[0]!.p as {
        sequence: string;
        observedAt: string;
        releaseSha256: string;
      } | null;
      if (
        !p ||
        !integer.test(p.sequence) ||
        BigInt(p.sequence) !== sequence + 1n ||
        p.releaseSha256 !== input.expectedReleaseSha256 ||
        timestamp(p.observedAt) < last
      )
        throw Error('CONTINUOUS_HOST_PULSE_READBACK_MISMATCH');
      sequence = BigInt(p.sequence);
      last = timestamp(p.observedAt);
      return Object.freeze({ ...p });
    } catch (e) {
      halted = true;
      throw e;
    } finally {
      inFlight = false;
    }
  };
}

/** Actual first-day industry publisher wiring, deliberately limited to a
 * persisted scheduler event bound to an already COMMITTED run. The existing
 * domain publisher uses its separately scoped source/publisher sessions and
 * stable canonical command ID. A failed call halts the enclosing clock port.
 * This is not generic due coverage or activation authorization. */
export async function createRegisteredContinuousIndustryDuePublisher(input: {
  readonly worldId: string;
  readonly registrationRef: string;
  readonly database: Database;
  readonly publisher: Parameters<
    typeof import('@econmind/world-worker/runtime-command-host').createPostwarIndustryWorkPublisher
  >[0];
}) {
  const { createPostwarIndustryWorkPublisher } =
    await import('@econmind/world-worker/runtime-command-host');
  if (
    ![input.worldId, input.registrationRef].every((x) => ref.test(x)) ||
    input.publisher.socialConnection.worldId !== input.worldId
  )
    throw Error('CONTINUOUS_INDUSTRY_DUE_SCOPE_REQUIRED');
  const publisher = createPostwarIndustryWorkPublisher(input.publisher);
  return Object.freeze({
    async publish(head: Head) {
      const r = await input.database.query<{ s: unknown }>(
        'select world_v2.read_continuous_industry_due_source($1,$2,$3,$4) s',
        [input.worldId, input.registrationRef, head.revision, head.factSha256],
      );
      if (r.rows.length !== 1)
        throw Error('CONTINUOUS_INDUSTRY_SOURCE_CARDINALITY');
      if (r.rows[0]!.s === null) return;
      const s = r.rows[0]!.s as {
        countryId: string;
        facilityId: string;
        runId: string;
        expectedCommandId: string;
      };
      if (
        !s ||
        ![s.countryId, s.facilityId, s.runId, s.expectedCommandId].every(
          (x) => typeof x === 'string' && ref.test(x),
        )
      )
        throw Error('CONTINUOUS_INDUSTRY_SOURCE_INVALID');
      const p = await publisher.publishDue({
        countryId: s.countryId,
        facilityId: s.facilityId,
        runId: s.runId,
      });
      if (
        p.command.worldId !== input.worldId ||
        p.command.commandId !== s.expectedCommandId
      )
        throw Error('CONTINUOUS_INDUSTRY_PUBLISHER_MISMATCH');
    },
    close: () => publisher.close(),
  });
}

/** Persist only the exact authoritative schedule intent captured with its
 * economic receipt, before advancing clock. The Core verifies deterministic
 * registration and independent readback; no caller-supplied event passed SQL. */
export function createRegisteredContinuousScheduleDrain(input: {
  readonly worldId: string;
  readonly registrationRef: string;
  readonly database: Database;
}) {
  if (![input.worldId, input.registrationRef].every((x) => ref.test(x)))
    throw Error('CONTINUOUS_SCHEDULE_SCOPE_REQUIRED');
  return async (head: Head): Promise<'CURRENT' | 'REGISTERED'> => {
    const rows = await input.database.query<{ r: unknown }>(
      'select world_v2.register_next_continuous_industry_schedule($1,$2,$3,$4) r',
      [input.worldId, input.registrationRef, head.revision, head.factSha256],
    );
    if (rows.rows.length !== 1) throw Error('CONTINUOUS_SCHEDULE_CARDINALITY');
    const r = rows.rows[0]!.r as {
      state: unknown;
      event?: unknown;
      checkpoint?: unknown;
    } | null;
    if (!r) throw Error('CONTINUOUS_SCHEDULE_UNKNOWN_OUTCOME');
    if (r.state === 'CURRENT') return 'CURRENT';
    if (r.state !== 'REGISTERED' || !r.event || typeof r.event !== 'object')
      throw Error('CONTINUOUS_SCHEDULE_UNKNOWN_OUTCOME');
    const e = r.event as {
      scheduledEventId: string;
      eventType: string;
      dueSimTime: string;
      idempotencyKey: string;
      priorityId: string;
      status: string;
    };
    if (
      e.status !== 'PENDING' ||
      ![
        'INDUSTRY_FIRST_DAY_WORK_DUE_V1',
        'INDUSTRY_OPERATING_WAGE_DUE_V1',
        'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1',
      ].includes(e.eventType) ||
      e.priorityId !== 'ORDER_PRIORITY_000'
    )
      throw Error('CONTINUOUS_SCHEDULE_SOURCE_INVALID');
    const old = parseHead(head),
      next = parseHead(r.checkpoint);
    const canonical = scheduleEventInput(
      scheduledEventId(e.scheduledEventId),
      e.eventType,
      SimTime.fromTicks(e.dueSimTime),
      e.idempotencyKey,
      schedulerPriorityId(e.priorityId),
    );
    const expected = scheduleSimulationEvent(old.state, canonical);
    if (
      expected === old.state ||
      serializeSimulationSchedulerState(expected) !==
        next.head.schedulerBytes ||
      next.head.startReceiptId !== head.startReceiptId ||
      next.head.observedAt !== head.observedAt ||
      next.head.simTime !== head.simTime ||
      BigInt(next.head.revision) !== BigInt(head.revision) + 1n
    )
      throw Error('CONTINUOUS_SCHEDULE_CORE_DIFF');
    const verified = await input.database.query<{ s: unknown }>(
      'select world_v2.read_season1_runtime_clock_checkpoint($1,$2) s',
      [input.worldId, input.registrationRef],
    );
    if (
      verified.rows.length !== 1 ||
      JSON.stringify(parseHead(verified.rows[0]!.s).head) !==
        JSON.stringify(next.head)
    )
      throw Error('CONTINUOUS_SCHEDULE_READBACK_MISMATCH');
    return 'REGISTERED';
  };
}
