/** Private Registered Node control loop. There is no caller-supplied permit or
 * fallback from MANUAL_FINITE. The host must supply an already-bound supervisor,
 * a committed control reader and a fenced due-task writer. They are not
 * constructed from HTTP, environment variables or command-line time inputs. */
import { setImmediate as yieldIO } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { parseWorldWriterLease, type WorldWriterLease } from '@econmind/core';
import { runRegisteredConsumer } from './registered-consumer-runner.js';

type SingleTurn = Parameters<typeof runRegisteredConsumer>[0];
type Observation = Readonly<{
  worldId: string;
  workerId: string;
  registrationRef: string;
  revision: string;
  executionMode: 'CONTINUOUS';
  mode: 'PREOPEN' | 'PAUSED' | 'RUNNING' | 'ENDED';
  // Preopen pilot admission is a separate, targeted control. This loop
  // never infers player eligibility from a running clock.
  intake: 'CLOSED' | 'ELIGIBLE';
  recovery: 'CLEAR' | 'REQUIRED' | 'UNKNOWN';
  observedAtReal: string;
  /** Shortest control / source / next wake deadline relative to the DB observation. */
  checkInMs: number;
}>;
type Lease = WorldWriterLease;
export interface RegisteredResidentInput {
  readonly worldId: string;
  readonly workerId: string;
  readonly registrationRef: string;
  readonly fencingToken: string;
  readonly lease: {
    status(
      at: string,
    ): Readonly<{ ready: boolean; lastConfirmedLease: Lease | null }>;
    renew(at: string): Promise<Lease>;
    drain(): Promise<void>;
  };
  /** Must read the current, non-revoked registration and the durable recovery
   * barrier before reporting RUNNING. Never substitute an OS launch decision. */
  readonly observe: () => Promise<Observation>;
  /** Recheck control revision, DB-time lease + fence and original intent in
   * the transaction. Submit at most one stable due key. No acknowledgement
   * means halt. Never mark a due item completed on enqueue. BACKLOG means
   * the correct due command is durably staged at the checked FIFO head. Use
   * HOLD on an unbound producer, inconsistent cutoff or ambiguous ordering. */
  readonly advanceAndStage: (
    current: Observation,
    lease: WorldWriterLease,
  ) => Promise<
    Readonly<{ state: 'CURRENT' | 'BACKLOG' | 'HOLD'; checkInMs: number }>
  >;
  readonly idleMinMs: number;
  readonly idleMaxMs: number;
  readonly renewBeforeMs: number;
}

const activeWorlds = new Set<string>();
function milliseconds(value: number) {
  if (!Number.isSafeInteger(value) || value < 1 || value > 2_147_483_647)
    throw Error('REGISTERED_RESIDENT_INTERVAL_REQUIRED');
  return value;
}
function instant(text: string) {
  const value = Date.parse(text);
  if (!Number.isFinite(value) || new Date(value).toISOString() !== text)
    throw Error('REGISTERED_RESIDENT_DB_TIME_REQUIRED');
  return value;
}

/** Own one lifecycle. A wake is only a hint. It cannot supply a mode, clock,
 * lease, identity or command. Invalidation closes intake synchronously. */
export function createRegisteredResident(input: RegisteredResidentInput) {
  const {
    worldId,
    workerId,
    registrationRef,
    fencingToken,
    lease,
    observe,
    advanceAndStage,
  } = input;
  const min = milliseconds(input.idleMinMs),
    max = milliseconds(input.idleMaxMs),
    margin = milliseconds(input.renewBeforeMs);
  if (
    min > max ||
    ![worldId, workerId, registrationRef].every(
      (s) => typeof s === 'string' && s.length > 0,
    ) ||
    typeof fencingToken !== 'string' ||
    !/^[1-9][0-9]{0,18}$/u.test(fencingToken) ||
    BigInt(fencingToken) > 9223372036854775807n
  )
    throw Error('REGISTERED_RESIDENT_SCOPE_REQUIRED');
  let used = false,
    closed = false,
    pending = false,
    epoch = 0,
    until = 0,
    revision = -1n,
    invalidatedThrough = -1n,
    mode: Observation['mode'] | undefined,
    intake: Observation['intake'] | undefined,
    previousAt = -Infinity;
  let resolveWake: (() => void) | undefined;
  function wake() {
    pending = true;
    resolveWake?.();
  }
  function invalidate() {
    epoch++;
    // wake() is a neutral hint. invalidate() cancels this admission epoch.
    invalidatedThrough = revision;
    until = 0;
    wake();
  }
  function wait(ms: number) {
    if (pending || ms < 1) return yieldIO();
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        resolveWake = undefined;
        resolve();
      };
      const timer = setTimeout(done, Math.floor(ms));
      resolveWake = done;
    });
  }
  function validateLease(value: Lease | null, now: number) {
    if (!value) throw Error('REGISTERED_RESIDENT_LEASE_REQUIRED');
    const held = parseWorldWriterLease(value);
    if (
      held.worldId !== worldId ||
      held.holderId !== workerId ||
      held.fencingToken !== fencingToken ||
      instant(held.renewedAtReal) > now ||
      instant(held.expiresAtReal) <= now
    )
      throw Error('REGISTERED_RESIDENT_LEASE_MISMATCH');
    return held;
  }
  const commandRecoveryRequired = () => closed || performance.now() >= until;
  async function run(
    host: Pick<SingleTurn, 'consumer' | 'signal' | 'report'> & {
      readonly worldId: string;
      ready(): boolean;
    },
  ) {
    if (used || host.worldId !== worldId || activeWorlds.has(worldId))
      throw Error('REGISTERED_RESIDENT_ALREADY_BOUND_OR_WRONG_WORLD');
    used = true;
    activeWorlds.add(worldId);
    const { signal } = host;
    signal.addEventListener('abort', invalidate, { once: true });
    let idle = min;
    // Only the soft renewal margin may prompt a single fresh observation.
    // Never extend the original control, queue or lease deadlines.
    let refresh:
      | {
          revision: bigint;
          lease: Lease;
          deadline: number;
          observedDeadline: number;
          checked: Awaited<ReturnType<typeof advanceAndStage>> | undefined;
        }
      | undefined;
    try {
      while (!signal.aborted) {
        if (host.ready() !== true)
          throw Error('REGISTERED_RESIDENT_HOST_UNAVAILABLE');
        const generation = epoch;
        pending = false;
        // Monotonic time can only shorten waits. It never advances simulation.
        const started = performance.now();
        const current = Object.freeze({ ...(await observe()) });
        if (generation !== epoch || signal.aborted) continue;
        const now = instant(current.observedAtReal);
        if (current.recovery !== 'CLEAR')
          throw Error('REGISTERED_CONSUMER_REQUIRES_RECOVERY');
        if (
          current.executionMode !== 'CONTINUOUS' ||
          current.worldId !== worldId ||
          current.workerId !== workerId ||
          current.registrationRef !== registrationRef ||
          !['PREOPEN', 'PAUSED', 'RUNNING', 'ENDED'].includes(current.mode) ||
          !['CLOSED', 'ELIGIBLE'].includes(current.intake) ||
          (current.mode !== 'RUNNING' && current.intake !== 'CLOSED') ||
          typeof current.revision !== 'string' ||
          !/^(0|[1-9][0-9]{0,18})$/u.test(current.revision) ||
          BigInt(current.revision) > 9223372036854775807n ||
          BigInt(current.revision) < revision ||
          (current.mode === 'RUNNING' &&
            BigInt(current.revision) <= invalidatedThrough) ||
          (BigInt(current.revision) === revision &&
            (mode !== current.mode || intake !== current.intake)) ||
          now < previousAt
        )
          throw Error('REGISTERED_RESIDENT_CONTROL_MISMATCH');
        mode = current.mode;
        intake = current.intake;
        // A changed control epoch cannot carry the previous admission through
        // an asynchronous lease check, backlog inspection or clock operation.
        if (intake !== 'ELIGIBLE' || BigInt(current.revision) !== revision)
          until = 0;
        revision = BigInt(current.revision);
        previousAt = now;
        const prior = refresh;
        refresh = undefined;
        let deadline = started + milliseconds(current.checkInMs);
        if (prior)
          deadline = Math.min(
            deadline,
            prior.deadline,
            started + (prior.observedDeadline - now),
          );
        until = Math.min(until, deadline);
        if (performance.now() >= deadline || host.ready() !== true)
          throw Error('REGISTERED_RESIDENT_STALE_OBSERVATION');
        if (mode !== 'RUNNING') {
          until = 0;
          if (mode === 'ENDED') return;
          await wait(Math.min(idle, deadline - performance.now()));
          idle = Math.min(max, idle * 2);
          continue;
        }
        const status = lease.status(current.observedAtReal);
        if (status.ready !== true)
          throw Error('REGISTERED_RESIDENT_LEASE_NOT_ACTIVE');
        let confirmed = validateLease(status.lastConfirmedLease, now);
        if (
          performance.now() >=
          started + (instant(confirmed.expiresAtReal) - now)
        )
          throw Error('REGISTERED_RESIDENT_STALE_OBSERVATION');
        const renewNow = instant(confirmed.expiresAtReal) - now <= margin;
        if (
          prior &&
          (!renewNow ||
            revision !== prior.revision ||
            confirmed.acquiredAtReal !== prior.lease.acquiredAtReal ||
            confirmed.renewedAtReal !== prior.lease.renewedAtReal ||
            confirmed.expiresAtReal !== prior.lease.expiresAtReal)
        )
          throw Error('REGISTERED_RESIDENT_STALE_OBSERVATION');
        if (renewNow) {
          until = 0;
          const renewed = validateLease(
            await lease.renew(current.observedAtReal),
            now,
          );
          if (
            renewed.acquiredAtReal !== confirmed.acquiredAtReal ||
            renewed.renewedAtReal !== current.observedAtReal ||
            renewed.expiresAtReal <= confirmed.expiresAtReal
          )
            throw Error('REGISTERED_RESIDENT_RENEWAL_MISMATCH');
          confirmed = renewed;
        }
        if (generation !== epoch || signal.aborted) continue;
        const leaseWindow = instant(confirmed.expiresAtReal) - now - margin;
        if (leaseWindow <= 0)
          throw Error('REGISTERED_RESIDENT_RENEWAL_WINDOW_INVALID');
        const refreshAt = started + leaseWindow;
        deadline = Math.min(deadline, refreshAt + margin);
        until = Math.min(until, refreshAt);
        const beforeQueue = performance.now();
        if (beforeQueue >= deadline)
          throw Error('REGISTERED_RESIDENT_STALE_OBSERVATION');
        // Never repeat advanceAndStage for a confirmed CURRENT result. The
        // original deadline also bounds the fresh read and the renewal.
        let due = prior?.checked;
        if (!due && beforeQueue < refreshAt) {
          due = await advanceAndStage(current, confirmed);
          if (generation !== epoch || signal.aborted) continue;
          if (!['CURRENT', 'BACKLOG', 'HOLD'].includes(due.state))
            throw Error('REGISTERED_RESIDENT_DUE_UNCONFIRMED');
          deadline = Math.min(deadline, started + milliseconds(due.checkInMs));
        }
        const afterQueue = performance.now();
        if (afterQueue >= deadline || host.ready() !== true)
          throw Error('REGISTERED_RESIDENT_STALE_OBSERVATION');
        if (!due || afterQueue >= refreshAt) {
          until = 0;
          if (renewNow || (due && due.state !== 'CURRENT'))
            throw Error('REGISTERED_RESIDENT_STALE_OBSERVATION');
          refresh = {
            revision,
            lease: confirmed,
            deadline,
            observedDeadline: now + (deadline - started),
            checked: due && { ...due },
          };
          continue;
        }
        deadline = Math.min(deadline, refreshAt);
        until = due.state === 'CURRENT' && intake === 'ELIGIBLE' ? deadline : 0;
        let processed = false;
        if (due.state !== 'HOLD') {
          await runRegisteredConsumer({
            consumer: host.consumer,
            signal,
            maxSteps: 1,
            report(step) {
              if (step.recoveryRequired || step.status !== 'PROCESSED')
                until = 0;
              if (step.status !== 'PROCESSED' && !step.recoveryRequired)
                throw Error('REGISTERED_CONSUMER_UNCONFIRMED');
              processed = step.status === 'PROCESSED';
              host.report(step);
            },
          });
        }
        if (signal.aborted) return;
        if (processed || pending) {
          idle = min;
          await yieldIO();
        } else {
          await wait(Math.min(idle, deadline - performance.now()));
          idle = pending ? min : Math.min(max, idle * 2);
        }
      }
    } finally {
      closed = true;
      until = 0;
      signal.removeEventListener('abort', invalidate);
      try {
        await lease.drain();
      } finally {
        activeWorlds.delete(worldId);
      }
    }
  }
  return Object.freeze({ run, commandRecoveryRequired, invalidate, wake });
}
