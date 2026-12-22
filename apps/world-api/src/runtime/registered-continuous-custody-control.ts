/** Trusted in-process PREOPEN -> RUNNING custody. Original native reader
 * and writer remain the same clients. A mapped revision is only an internal
 * resident view; the SQL renewal always receives the exact original PREOPEN
 * registration and predecessor. No new principal, ticket or lease acquired. */
import type { connectPreopenPostgres } from './registered-preopen-postgres.js';
import type { RegisteredResidentHost } from './registered-resident-entry.js';
import type { RegisteredPreopenLease } from './registered-resident-consumer.js';
import {
  createRegisteredContinuousControlRead,
  type NativeControlObservation,
} from './registered-continuous-control-read.js';
import type { WorldWriterLease } from '@econmind/core';
type Preopen = Awaited<ReturnType<typeof connectPreopenPostgres>>;
type DB = Parameters<
  typeof createRegisteredContinuousControlRead
>[0]['database'];
type RawFact = Awaited<ReturnType<RegisteredPreopenLease['readLatestFact']>>;
const same = (a: WorldWriterLease, b: WorldWriterLease) =>
  a.worldId === b.worldId &&
  a.holderId === b.holderId &&
  a.fencingToken === b.fencingToken &&
  a.acquiredAtReal === b.acquiredAtReal &&
  a.renewedAtReal === b.renewedAtReal &&
  a.expiresAtReal === b.expiresAtReal;
export async function bindRegisteredContinuousCustodyControl(input: {
  readonly preopen: Preopen;
  readonly registrationRef: string;
  readonly database: DB;
}) {
  const original = input.preopen.control,
    ref = input.registrationRef,
    preRef = original.registrationRef;
  if (ref === preRef || original.fencingToken !== '1')
    throw Error('CONTINUOUS_CUSTODY_PREDECESSOR_REQUIRED');
  const actual = createRegisteredContinuousControlRead({
    database: input.database,
    worldId: original.worldId,
    workerId: original.workerId,
    registrationRef: ref,
    preopenRegistrationRef: preRef,
  });
  const running = await input.preopen.bindRunningLease(ref);
  let mode: 'PREOPEN' | 'RUNNING' | undefined,
    halted = false,
    rawFact: RawFact | undefined,
    writePredecessor: RawFact | undefined;
  let rawObservation: Awaited<ReturnType<typeof original.observe>> | undefined;
  let latest: NativeControlObservation | undefined;
  function mapFact(f: RawFact) {
    if (
      f.registrationRef !== preRef ||
      f.lease.worldId !== original.worldId ||
      f.lease.holderId !== original.workerId ||
      f.lease.fencingToken !== '1' ||
      !/^[1-9][0-9]{0,18}$/u.test(f.ordinal) ||
      !/^(0|[1-9][0-9]{0,18})$/u.test(f.revision)
    )
      throw Error('CONTINUOUS_CUSTODY_RAW_PREOPEN_SCOPE');
    return Object.freeze({ ...f, registrationRef: ref, revision: '0' });
  }
  function sameMapped(f: RawFact, prior: RawFact) {
    const mapped = mapFact(f);
    return (
      mapped.registrationRef === prior.registrationRef &&
      mapped.revision === prior.revision &&
      mapped.ordinal === prior.ordinal &&
      same(mapped.lease, prior.lease)
    );
  }
  async function runningRead(o: NativeControlObservation) {
    const f = await running.refresh();
    if (
      o.mode !== 'RUNNING' ||
      !o.startReceiptId ||
      f.startReceiptId !== o.startReceiptId
    )
      throw Error('CONTINUOUS_CUSTODY_START_RECEIPT_MISMATCH');
    if (mode !== 'RUNNING') {
      const prior = original.lease.status(o.observedAtReal).lastConfirmedLease;
      if (!prior || f.ordinal !== '1' || !same(f.lease, prior))
        throw Error('CONTINUOUS_CUSTODY_ATOMIC_LEASE_HANDOFF_REQUIRED');
    }
    mode = 'RUNNING';
    rawObservation = undefined;
    latest = o;
    return Object.freeze({
      ...o,
      checkInMs: Math.min(
        o.checkInMs,
        Date.parse(f.lease.expiresAtReal) - Date.parse(f.observedAtReal),
      ),
    });
  }
  const preopenLease: RegisteredPreopenLease = {
    async readLatestFact(signal) {
      if (halted || mode !== 'PREOPEN')
        throw Error('CONTINUOUS_CUSTODY_PREOPEN_NOT_ACTIVE');
      const raw = await input.preopen.preopenLease.readLatestFact(signal);
      rawFact = raw;
      return mapFact(raw);
    },
    async readCurrent(signal) {
      if (halted || mode !== 'PREOPEN')
        throw Error('CONTINUOUS_CUSTODY_PREOPEN_NOT_ACTIVE');
      const r = await input.preopen.preopenLease.readCurrent(signal);
      if (
        r.registrationRef !== preRef ||
        r.lease.worldId !== original.worldId ||
        r.lease.holderId !== original.workerId ||
        r.lease.fencingToken !== '1'
      )
        throw Error('CONTINUOUS_CUSTODY_RAW_PREOPEN_SCOPE');
      return Object.freeze({ ...r, registrationRef: ref, revision: '0' });
    },
    async extendHeld(control, prior, next, signal) {
      if (
        halted ||
        !rawObservation ||
        !rawFact ||
        mode !== 'PREOPEN' ||
        latest?.mode !== 'PREOPEN' ||
        control.registrationRef !== ref ||
        control.revision !== '0' ||
        !sameMapped(rawFact, prior) ||
        rawObservation.revision !== rawFact.revision
      )
        throw Error('CONTINUOUS_CUSTODY_PREOPEN_PREDECESSOR_MISMATCH');
      writePredecessor = rawFact;
      return input.preopen.preopenLease.extendHeld(
        rawObservation,
        rawFact,
        next,
        signal,
      );
    },
    async confirmHandoff(prior, next, known, signal) {
      if (
        halted ||
        mode !== 'PREOPEN' ||
        !writePredecessor ||
        !sameMapped(writePredecessor, prior)
      )
        return false;
      signal.throwIfAborted();
      const o = await actual();
      if (o.mode !== 'RUNNING' || o.recovery !== 'CLEAR' || !o.startReceiptId)
        return false;
      // Old fact is immutable and still readable after its registration is
      // revoked by START. A committed renewal must have exactly one new fact;
      // a known pre-write rejection must have left the prior fact untouched.
      const finalRaw = await input.preopen.preopenLease.readLatestFact(signal);
      const f = mapFact(finalRaw);
      if (known === 'REJECTED') {
        if (f.ordinal !== prior.ordinal || !same(f.lease, prior.lease))
          return false;
      } else if (
        f.ordinal !== next ||
        f.lease.acquiredAtReal !== prior.lease.acquiredAtReal ||
        f.lease.renewedAtReal <= prior.lease.renewedAtReal ||
        f.lease.renewedAtReal >= prior.lease.expiresAtReal ||
        f.lease.expiresAtReal <= prior.lease.expiresAtReal
      )
        return false;
      const successor = await running.refresh();
      signal.throwIfAborted();
      if (
        successor.ordinal !== '1' ||
        successor.startReceiptId !== o.startReceiptId ||
        !same(successor.lease, f.lease)
      )
        return false;
      mode = 'RUNNING';
      latest = o;
      rawObservation = undefined;
      return true;
    },
  };
  const control: RegisteredResidentHost['control'] = {
    worldId: original.worldId,
    workerId: original.workerId,
    registrationRef: ref,
    fencingToken: '1',
    idleMinMs: original.idleMinMs,
    idleMaxMs: original.idleMaxMs,
    renewBeforeMs: original.renewBeforeMs,
    lease: {
      status: (at) =>
        halted
          ? { ready: false, lastConfirmedLease: null }
          : mode === 'RUNNING'
            ? running.lease.status(at)
            : mode === 'PREOPEN'
              ? original.lease.status(at)
              : { ready: false, lastConfirmedLease: null },
      async renew() {
        throw Error('CONTINUOUS_CUSTODY_NATIVE_RENEW_REQUIRED');
      },
      async renewCommitted(at, prior) {
        if (halted || mode !== 'RUNNING' || !running.lease.renewCommitted)
          throw Error('CONTINUOUS_CUSTODY_RUNNING_REQUIRED');
        return running.lease.renewCommitted(at, prior);
      },
      async drain() {
        halted = true;
        if (mode === 'RUNNING') await running.lease.drain();
        else await original.lease.drain();
      },
    },
    async observe() {
      if (halted) throw Error('CONTINUOUS_CUSTODY_RECOVERY_REQUIRED');
      try {
        const o = await actual();
        if (o.mode === 'RUNNING') return await runningRead(o);
        if (mode === 'RUNNING' || o.mode !== 'PREOPEN')
          throw Error('CONTINUOUS_CUSTODY_CONTROL_REGRESSION');
        let raw;
        try {
          raw = await original.observe();
        } catch (e) {
          // This is only a read; if atomic START committed between the two
          // observations, the exact new mode and readers can safely reconcile it.
          const next = await actual();
          if (next.mode === 'RUNNING') return await runningRead(next);
          throw e;
        }
        if (
          raw.registrationRef !== preRef ||
          raw.worldId !== o.worldId ||
          raw.workerId !== o.workerId ||
          raw.mode !== 'PREOPEN' ||
          raw.intake !== 'CLOSED' ||
          raw.recovery !== 'CLEAR'
        )
          throw Error('CONTINUOUS_CUSTODY_PREOPEN_OBSERVATION_MISMATCH');
        mode = 'PREOPEN';
        writePredecessor = undefined;
        rawObservation = raw;
        latest = o;
        return Object.freeze({
          ...o,
          checkInMs: Math.min(o.checkInMs, raw.checkInMs),
        });
      } catch (e) {
        halted = true;
        throw e;
      }
    },
  };
  return Object.freeze({
    control,
    preopenLease,
    isReady: () =>
      !halted &&
      (mode === 'RUNNING'
        ? running.lease.status(latest!.observedAtReal).ready
        : input.preopen.isReady()),
  });
}
