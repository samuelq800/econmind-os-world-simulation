/** Keep the original authenticated PREOPEN writer alive while the real
 * consumer prepares read-only state. No Clock, pulse, enrollment, or takeover.
 * An unknown write always retires the host, including on a successful readback.
 */
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';
import type { RegisteredResidentHost } from './registered-resident-entry.js';
import type { RegisteredPreopenLease } from './registered-resident-consumer.js';

type Control = RegisteredResidentHost['control'];
type Fact = Awaited<ReturnType<RegisteredPreopenLease['readLatestFact']>>;
const same = (a: Fact['lease'], b: Fact['lease']) =>
  a.worldId === b.worldId &&
  a.holderId === b.holderId &&
  a.fencingToken === b.fencingToken &&
  a.acquiredAtReal === b.acquiredAtReal &&
  a.renewedAtReal === b.renewedAtReal &&
  a.expiresAtReal === b.expiresAtReal;
const instant = (v: string) => {
  const n = Date.parse(v);
  if (!Number.isFinite(n) || new Date(n).toISOString() !== v)
    throw Error('CONTINUOUS_PREPARATION_DB_TIME_REQUIRED');
  return n;
};

export async function holdPreopenDuringPreparation<T>(input: {
  readonly control: Control;
  readonly port: RegisteredPreopenLease;
  readonly signal: AbortSignal;
  readonly prepare: (signal: AbortSignal) => Promise<T>;
  readonly waitForTicketMs?: number;
}): Promise<T> {
  const { control, port, signal } = input;
  if (
    control.fencingToken !== '1' ||
    !Number.isSafeInteger(control.renewBeforeMs) ||
    control.renewBeforeMs < 1 ||
    control.idleMaxMs < 1 ||
    control.idleMaxMs > 5000
  )
    throw Error('CONTINUOUS_PREPARATION_SCOPE_REQUIRED');
  const waitMs = input.waitForTicketMs ?? 120000;
  if (!Number.isSafeInteger(waitMs) || waitMs < 1 || waitMs > 120000)
    throw Error('CONTINUOUS_PREPARATION_TICKET_WAIT_REQUIRED');
  const stop = new AbortController();
  const active = AbortSignal.any([signal, stop.signal]);
  const wake = new AbortController();
  let completed = false;
  let prior: Fact | undefined;
  let observedTicket = false;
  const ticketDeadline = performance.now() + waitMs;
  let preparing: Promise<T> | undefined;
  async function turn() {
    const started = performance.now();
    const c = await control.observe();
    observedTicket = true;
    active.throwIfAborted();
    const observed = instant(c.observedAtReal);
    if (
      c.worldId !== control.worldId ||
      c.workerId !== control.workerId ||
      c.registrationRef !== control.registrationRef ||
      c.mode !== 'PREOPEN' ||
      c.executionMode !== 'CONTINUOUS' ||
      c.intake !== 'CLOSED' ||
      c.recovery !== 'CLEAR' ||
      !Number.isSafeInteger(c.checkInMs) ||
      c.checkInMs < 1 ||
      c.checkInMs > 5000
    )
      throw Error('CONTINUOUS_PREPARATION_PREOPEN_REQUIRED');
    const current = control.lease.status(c.observedAtReal);
    const held = current.lastConfirmedLease;
    if (
      !current.ready ||
      !held ||
      held.worldId !== c.worldId ||
      held.holderId !== c.workerId ||
      held.fencingToken !== '1' ||
      instant(held.renewedAtReal) > observed ||
      instant(held.expiresAtReal) <= observed ||
      (prior && (!same(prior.lease, held) || prior.revision !== c.revision))
    )
      throw Error('CONTINUOUS_PREPARATION_LEASE_MISMATCH');
    const expires = instant(held.expiresAtReal);
    const deadline = started + Math.min(c.checkInMs, expires - observed);
    const remaining = () => deadline - performance.now();
    if (remaining() <= 0) throw Error('CONTINUOUS_PREPARATION_STALE');
    const io = AbortSignal.any([
      active,
      AbortSignal.timeout(Math.max(1, Math.floor(remaining()))),
    ]);
    const readPair = async () => {
      const [f, s] = await Promise.all([
        port.readLatestFact(io),
        port.readCurrent(io),
      ]);
      const at = instant(s.observedAtReal);
      io.throwIfAborted();
      if (
        s.revoked !== false ||
        at < observed ||
        at >= expires ||
        f.registrationRef !== c.registrationRef ||
        s.registrationRef !== c.registrationRef ||
        f.revision !== c.revision ||
        s.revision !== c.revision ||
        !/^[1-9][0-9]{0,18}$/u.test(f.ordinal) ||
        BigInt(f.ordinal) > 9223372036854775807n ||
        !same(f.lease, s.lease) ||
        f.lease.worldId !== c.worldId ||
        f.lease.holderId !== c.workerId ||
        f.lease.fencingToken !== '1' ||
        instant(f.lease.renewedAtReal) > at ||
        instant(f.lease.expiresAtReal) <= at ||
        (f.ordinal === '1') !==
          (f.lease.acquiredAtReal === f.lease.renewedAtReal)
      )
        throw Error('CONTINUOUS_PREPARATION_READBACK_MISMATCH');
      return { f, at };
    };
    if (expires - observed <= control.renewBeforeMs) {
      const before = await readPair();
      const next = BigInt(before.f.ordinal) + 1n;
      if (
        !same(before.f.lease, held) ||
        (prior && prior.ordinal !== before.f.ordinal) ||
        next > 9223372036854775807n
      )
        throw Error('CONTINUOUS_PREPARATION_PREDECESSOR_MISMATCH');
      const outcome = await port.extendHeld(c, before.f, next.toString(), io);
      if (outcome !== 'COMMITTED')
        throw Error('CONTINUOUS_PREPARATION_RENEWAL_UNCONFIRMED');
      const after = await readPair();
      if (
        after.f.ordinal !== next.toString() ||
        after.f.lease.acquiredAtReal !== held.acquiredAtReal ||
        instant(after.f.lease.renewedAtReal) < before.at ||
        after.f.lease.renewedAtReal <= held.renewedAtReal ||
        instant(after.f.lease.renewedAtReal) >= expires ||
        after.f.lease.expiresAtReal <= held.expiresAtReal ||
        instant(after.f.lease.expiresAtReal) - after.at <= control.renewBeforeMs
      )
        throw Error('CONTINUOUS_PREPARATION_RENEWAL_READBACK_MISMATCH');
      prior = after.f;
      // Observe again before handing the same session off. No second renewal.
      const confirmed = await control.observe();
      const proof = control.lease.status(confirmed.observedAtReal);
      if (
        confirmed.revision !== c.revision ||
        confirmed.mode !== 'PREOPEN' ||
        !proof.ready ||
        !proof.lastConfirmedLease ||
        !same(proof.lastConfirmedLease, after.f.lease)
      )
        throw Error('CONTINUOUS_PREPARATION_RENEWAL_STATUS_MISMATCH');
      return 0;
    }
    return Math.max(
      1,
      Math.min(
        control.idleMaxMs,
        remaining(),
        expires - observed - control.renewBeforeMs,
      ),
    );
  }
  try {
    // No lease exists until the protected issuer binds the printed exact PID.
    // Only the precise pre-issuance absence may be polled, never a failed write.
    let delay = 0;
    for (;;) {
      active.throwIfAborted();
      try {
        delay = await turn();
        break;
      } catch (error) {
        if (
          !(error instanceof Error) ||
          error.message !== 'PREOPEN_SINGLE_OBSERVATION_REQUIRED' ||
          observedTicket ||
          performance.now() >= ticketDeadline
        )
          throw error;
        await sleep(1000, undefined, { signal: active });
      }
    }
    preparing = Promise.resolve().then(() => input.prepare(active));
    // Wake sleeping loop on completion but never abort an in-flight renewal.
    void preparing.then(
      () => {
        completed = true;
        wake.abort();
      },
      () => {
        completed = true;
        wake.abort();
      },
    );
    while (!completed) {
      await sleep(delay, undefined, {
        signal: AbortSignal.any([active, wake.signal]),
      }).catch((e) => {
        if (!completed || active.aborted) throw e;
      });
      if (completed) break;
      delay = await turn();
    }
    active.throwIfAborted();
    return await preparing;
  } catch (error) {
    stop.abort();
    // A failure never hands off these same sessions; drain before rejecting.
    await Promise.allSettled([control.lease.drain(), preparing]);
    throw error;
  }
}
