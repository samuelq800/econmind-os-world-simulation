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
/** Optional, server-bound custody of an existing PREOPEN lease. The two
 * readers use independent read-only principals. Neither can issue a decision.
 * The transaction must lock and recheck the authenticated instance, current
 * authorization, control revision, ordinal and exact unexpired predecessor at
 * DB time. It may only extend that lease, never acquire or take over. The
 * provider owns bounded I/O, observes abort and shares lease.status/drain.
 * An uncertain outcome requires durable recovery before any restart. */
type PreopenFact = Readonly<{
  registrationRef: string;
  revision: string;
  ordinal: string;
  lease: Lease;
}>;
export interface RegisteredPreopenLease {
  readLatestFact(signal: AbortSignal): Promise<PreopenFact>;
  readCurrent(
    signal: AbortSignal,
  ): Promise<
    Omit<PreopenFact, 'ordinal'> &
      Readonly<{ revoked: boolean; observedAtReal: string }>
  >;
  extendHeld(
    control: Observation,
    predecessor: PreopenFact,
    nextOrdinal: string,
    signal: AbortSignal,
  ): Promise<'COMMITTED' | 'REJECTED' | 'UNKNOWN'>;
  /** Same writer's independently verified atomic START handoff; never called
   * for UNKNOWN. Must bind the exact prior/successor lease and native fact. */
  confirmHandoff?(
    prior: PreopenFact,
    nextOrdinal: string,
    outcome: 'COMMITTED' | 'REJECTED',
    signal: AbortSignal,
  ): Promise<boolean>;
}

function sameAcquisitionState(a: Lease, b: Lease) {
  // The caller has already validated World, holder and fence on both records.
  return (
    a.acquiredAtReal === b.acquiredAtReal &&
    a.renewedAtReal === b.renewedAtReal &&
    a.expiresAtReal === b.expiresAtReal
  );
}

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
    /** Native writer chooses fresh DB time, with independent fact/state readback. */
    renewCommitted?(
      at: string,
      predecessor: Lease,
    ): Promise<Readonly<{ lease: Lease; observedAtReal: string }>>;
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
export function createRegisteredResident(
  input: RegisteredResidentInput,
  preopen?: RegisteredPreopenLease,
) {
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
  let preopenHeld: { lease: Lease; ordinal?: string } | undefined;
  async function keepPreopen(
    port: RegisteredPreopenLease,
    current: Observation,
    started: number,
    deadline: number,
    signal: AbortSignal,
    live: () => boolean,
  ) {
    const now = instant(current.observedAtReal);
    const status = lease.status(current.observedAtReal);
    if (status.ready !== true || revision <= invalidatedThrough)
      throw Error('REGISTERED_RESIDENT_LEASE_NOT_ACTIVE');
    const held = validateLease(status.lastConfirmedLease, now);
    if (
      held.fencingToken !== '1' ||
      (preopenHeld && !sameAcquisitionState(preopenHeld.lease, held))
    )
      throw Error('REGISTERED_PREOPEN_PREDECESSOR_MISMATCH');
    preopenHeld ??= { lease: held };
    const expiry = instant(held.expiresAtReal);
    const expires = started + (expiry - now);
    const limit = Math.min(deadline, expires);
    function ensureLive() {
      if (!live() || signal.aborted || performance.now() >= limit)
        throw Error('REGISTERED_RESIDENT_STALE_OBSERVATION');
    }
    ensureLive();
    if (expiry - now > margin) return Math.min(deadline, expires - margin);

    const io = AbortSignal.any([
      signal,
      AbortSignal.timeout(Math.max(1, Math.floor(limit - performance.now()))),
    ]);
    // Even a lost transport that ignores abort must not keep this loop live.
    // The provider still owns transaction recovery and outstanding I/O at drain.
    function bounded<T>(work: Promise<T>) {
      return new Promise<T>((resolve, reject) => {
        const stop = () => reject(Error('REGISTERED_PREOPEN_IO_INTERRUPTED'));
        if (io.aborted) stop();
        else io.addEventListener('abort', stop, { once: true });
        work
          .then(resolve, reject)
          .finally(() => io.removeEventListener('abort', stop));
      });
    }
    async function readPair() {
      const [original, state] = await bounded(
        Promise.all([port.readLatestFact(io), port.readCurrent(io)]),
      );
      const at = instant(state.observedAtReal);
      const confirmed = validateLease(state.lease, at);
      if (
        state.revoked !== false ||
        at < now ||
        at - now >= limit - started ||
        [original, state].some(
          (r) =>
            r.registrationRef !== registrationRef ||
            r.revision !== current.revision,
        ) ||
        typeof original.ordinal !== 'string' ||
        !/^[1-9][0-9]{0,18}$/u.test(original.ordinal) ||
        (original.ordinal === '1') !==
          (confirmed.acquiredAtReal === confirmed.renewedAtReal) ||
        !sameAcquisitionState(validateLease(original.lease, at), confirmed)
      )
        throw Error('REGISTERED_PREOPEN_READBACK_MISMATCH');
      return {
        at,
        fact: Object.freeze({
          registrationRef,
          revision: current.revision,
          ordinal: original.ordinal,
          lease: confirmed,
        }),
      };
    }
    const before = await readPair();
    const ordinal = BigInt(before.fact.ordinal) + 1n;
    if (
      ordinal > 9223372036854775807n ||
      !sameAcquisitionState(before.fact.lease, held) ||
      (preopenHeld.ordinal !== undefined &&
        before.fact.ordinal !== preopenHeld.ordinal)
    )
      throw Error('REGISTERED_PREOPEN_PREDECESSOR_MISMATCH');
    ensureLive();
    io.throwIfAborted();
    let outcome: Awaited<ReturnType<RegisteredPreopenLease['extendHeld']>>;
    try {
      outcome = await bounded(
        port.extendHeld(current, before.fact, ordinal.toString(), io),
      );
    } catch {
      if (io.aborted) throw Error('REGISTERED_PREOPEN_IO_INTERRUPTED');
      outcome = 'UNKNOWN';
    }
    const knownHandoff = async (known: 'COMMITTED' | 'REJECTED') => {
      if (!port.confirmHandoff || io.aborted) return false;
      const accepted = await bounded(
        port.confirmHandoff(before.fact, ordinal.toString(), known, io),
      );
      ensureLive();
      return accepted === true;
    };
    if (outcome === 'REJECTED') {
      if (await knownHandoff('REJECTED')) return 'HANDOFF' as const;
      throw Error('REGISTERED_PREOPEN_RENEWAL_REJECTED');
    }
    // Only the readers can reconcile a lost acknowledgement. Even a matching
    // readback cannot restart the loop after an uncertain write.
    let after: Awaited<ReturnType<typeof readPair>>;
    try {
      after = await readPair();
    } catch (e) {
      if (outcome === 'COMMITTED' && (await knownHandoff('COMMITTED')))
        return 'HANDOFF' as const;
      throw e;
    }
    ensureLive();
    const next = after.fact.lease;
    const remaining = instant(next.expiresAtReal) - after.at - margin;
    if (
      outcome !== 'COMMITTED' ||
      after.fact.ordinal !== ordinal.toString() ||
      next.acquiredAtReal !== held.acquiredAtReal ||
      next.renewedAtReal <= held.renewedAtReal ||
      instant(next.renewedAtReal) < before.at ||
      instant(next.renewedAtReal) >= expiry ||
      next.expiresAtReal <= held.expiresAtReal ||
      remaining <= 0
    )
      throw Error('REGISTERED_PREOPEN_RENEWAL_UNCONFIRMED');
    preopenHeld = after.fact;
    previousAt = after.at;
    return Math.min(deadline, started + remaining);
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
          if (mode === 'PREOPEN' && preopen) {
            try {
              const renewal = await keepPreopen(
                preopen,
                current,
                started,
                deadline,
                signal,
                () => generation === epoch && host.ready() === true,
              );
              if (renewal === 'HANDOFF') {
                preopenHeld = undefined;
                continue;
              }
              deadline = renewal;
            } catch (error) {
              if (signal.aborted) return;
              throw error;
            }
          }
          await wait(Math.min(idle, deadline - performance.now()));
          idle = Math.min(max, idle * 2);
          continue;
        }
        preopenHeld = undefined;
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
        let renewalObservedAt = now;
        let renewalStarted = started;
        if (renewNow) {
          until = 0;
          renewalStarted = performance.now();
          let renewed: Lease;
          if (lease.renewCommitted) {
            const proof = await lease.renewCommitted(
              current.observedAtReal,
              confirmed,
            );
            renewalObservedAt = instant(proof.observedAtReal);
            renewed = validateLease(proof.lease, renewalObservedAt);
            if (
              renewalObservedAt < now ||
              renewalObservedAt >= instant(confirmed.expiresAtReal) ||
              instant(renewed.renewedAtReal) < now ||
              renewed.renewedAtReal <= confirmed.renewedAtReal ||
              instant(renewed.renewedAtReal) >=
                instant(confirmed.expiresAtReal) ||
              performance.now() >=
                Math.min(
                  deadline,
                  started + (instant(confirmed.expiresAtReal) - now),
                )
            )
              throw Error('REGISTERED_RESIDENT_NATIVE_RENEWAL_UNCONFIRMED');
          } else {
            renewed = validateLease(
              await lease.renew(current.observedAtReal),
              now,
            );
            if (renewed.renewedAtReal !== current.observedAtReal)
              throw Error('REGISTERED_RESIDENT_RENEWAL_MISMATCH');
          }
          if (
            renewed.acquiredAtReal !== confirmed.acquiredAtReal ||
            renewed.expiresAtReal <= confirmed.expiresAtReal
          )
            throw Error('REGISTERED_RESIDENT_RENEWAL_MISMATCH');
          confirmed = renewed;
        }
        if (generation !== epoch || signal.aborted) continue;
        const leaseWindow = instant(confirmed.expiresAtReal) - now - margin;
        if (leaseWindow <= 0)
          throw Error('REGISTERED_RESIDENT_RENEWAL_WINDOW_INVALID');
        const refreshAt = Math.min(
          started + leaseWindow,
          renewalStarted +
            (instant(confirmed.expiresAtReal) - renewalObservedAt - margin),
        );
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
