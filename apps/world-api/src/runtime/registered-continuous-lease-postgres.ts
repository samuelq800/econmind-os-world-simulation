/** Bind the exact already-open PREOPEN writer/fact/state SCRAM Clients.
 * No connection discovery, pooling, new session, acquisition, or takeover.
 * The native writer supplies real DB time; independent readers verify each
 * committed successor and an uncertain write permanently retires the port. */
import { Client } from 'pg';
import { performance } from 'node:perf_hooks';
import { parseWorldWriterLease, type WorldWriterLease } from '@econmind/core';
import type { RegisteredResidentInput } from './registered-resident-consumer.js';
type Lease = RegisteredResidentInput['lease'];
type RecordValue = Record<string, unknown>;
type Fact = Readonly<{
  ordinal: string;
  startReceiptId: string;
  lease: WorldWriterLease;
  observedAtReal: string;
  confirmedUntil: number;
}>;
function object(v: unknown): RecordValue {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw Error('CONTINUOUS_LEASE_ORIGINAL_REQUIRED');
  return v as RecordValue;
}
function instant(v: unknown, exact = true) {
  if (
    typeof v !== 'string' ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d:\d\d)$/u.test(
      v,
    )
  )
    throw Error('CONTINUOUS_LEASE_DB_TIMESTAMP_REQUIRED');
  const frac = /\.(\d{1,6})/u.exec(v)?.[1] ?? '';
  if (
    exact &&
    frac
      .slice(3)
      .split('')
      .some((x) => x !== '0')
  )
    throw Error('CONTINUOUS_LEASE_SUBMILLISECOND_REJECTED');
  const n = Date.parse(v);
  if (!Number.isFinite(n))
    throw Error('CONTINUOUS_LEASE_DB_TIMESTAMP_REQUIRED');
  return new Date(n).toISOString();
}
function integer(v: unknown) {
  if (typeof v === 'number' && (!Number.isSafeInteger(v) || v < 0))
    throw Error('CONTINUOUS_LEASE_EXACT_INTEGER_REQUIRED');
  const x = String(v);
  if (!/^(0|[1-9][0-9]{0,18})$/u.test(x) || BigInt(x) > 9223372036854775807n)
    throw Error('CONTINUOUS_LEASE_EXACT_INTEGER_REQUIRED');
  return x;
}
const same = (a: WorldWriterLease, b: WorldWriterLease) =>
  a.worldId === b.worldId &&
  a.holderId === b.holderId &&
  a.fencingToken === b.fencingToken &&
  a.acquiredAtReal === b.acquiredAtReal &&
  a.renewedAtReal === b.renewedAtReal &&
  a.expiresAtReal === b.expiresAtReal;
export async function bindContinuousRunningLease(input: {
  readonly writer: Client;
  readonly fact: Client;
  readonly state: Client;
  readonly worldId: string;
  readonly workerId: string;
  readonly registrationRef: string;
  readonly preopenWriterSession: Readonly<{
    session_pid: number;
    login_oid: string;
    backend_start: string;
    server_start: string;
  }>;
}) {
  const { writer, fact, state, worldId, workerId, registrationRef } = input;
  if (
    ![writer, fact, state].every((x) => x instanceof Client) ||
    new Set([writer, fact, state]).size !== 3 ||
    ![worldId, workerId, registrationRef].every((x) =>
      /^[A-Z][A-Z0-9_-]{0,255}$/u.test(x),
    )
  )
    throw Error('CONTINUOUS_LEASE_EXISTING_DIRECT_SCOPE_REQUIRED');
  const identity =
    "select session_user::text login,system_user auth,current_setting('transaction_read_only') ro,pg_backend_pid() session_pid,(select oid::text from pg_roles where rolname=session_user) login_oid,backend_start::text,pg_postmaster_start_time()::text server_start from pg_stat_activity where pid=pg_backend_pid()";
  const rows = await Promise.all(
    [writer, fact, state].map((c) => c.query(identity)),
  );
  for (let i = 0; i < 3; i++) {
    const row = rows[i]!.rows[0],
      expected = 'world_v2_preopen_' + ['writer', 'fact', 'state'][i];
    if (
      rows[i]!.rows.length !== 1 ||
      row?.login !== expected ||
      row.auth !== 'scram-sha-256:' + expected ||
      row.ro !== (i === 0 ? 'off' : 'on')
    )
      throw Error('CONTINUOUS_LEASE_EXACT_EXISTING_SESSIONS_REQUIRED');
  }
  const w = rows[0]!.rows[0],
    old = input.preopenWriterSession;
  if (
    w.session_pid !== old.session_pid ||
    w.login_oid !== old.login_oid ||
    w.backend_start !== old.backend_start ||
    w.server_start !== old.server_start
  )
    throw Error('CONTINUOUS_LEASE_PREOPEN_WRITER_REPLACED');
  let held: Fact | null = null,
    busy = false,
    halted = false,
    closing: Promise<void> | undefined;
  const retire = () => {
    halted = true;
    held = null;
  };
  for (const c of [writer, fact, state]) c.on('error', retire);
  function leaseFrom(v: RecordValue) {
    return parseWorldWriterLease({
      schemaVersion: 'world-writer-lease-v1',
      worldId,
      holderId: v.holder_id,
      fencingToken: integer(v.fencing_token),
      acquiredAtReal: instant(v.acquired_at_real),
      renewedAtReal: instant(v.renewed_at_real),
      expiresAtReal: instant(v.lease_expires_at_real),
    });
  }
  async function readPair(): Promise<Fact> {
    const started = performance.now();
    const [f, s] = await Promise.all([
      fact.query('select world_v2.read_continuous_lease_fact($1) s', [worldId]),
      state.query('select world_v2.read_continuous_lease_state($1) s', [
        worldId,
      ]),
    ]);
    if (f.rows.length !== 1 || s.rows.length !== 1)
      throw Error('CONTINUOUS_LEASE_DUAL_READBACK_REQUIRED');
    const a = object(f.rows[0].s),
      b = object(s.rows[0].s),
      stateLease = object(b.lease),
      l = leaseFrom(a),
      m = leaseFrom(stateLease);
    if (
      stateLease.world_id !== worldId ||
      a.world_id !== worldId ||
      a.registration_ref !== registrationRef ||
      b.registrationRef !== registrationRef ||
      typeof a.start_receipt_id !== 'string' ||
      !/^START_[A-F0-9]{64}$/u.test(a.start_receipt_id) ||
      b.startReceiptId !== a.start_receipt_id ||
      b.revoked !== false ||
      l.holderId !== workerId ||
      l.fencingToken !== '1' ||
      !same(l, m)
    )
      throw Error('CONTINUOUS_LEASE_DUAL_READBACK_MISMATCH');
    const observed = instant(b.observedAt, false),
      ordinal = integer(a.ordinal);
    if (
      BigInt(ordinal) < 1n ||
      l.renewedAtReal > observed ||
      l.expiresAtReal <= observed
    )
      throw Error('CONTINUOUS_LEASE_STALE_READBACK');
    const confirmedUntil =
      started +
      Math.min(5000, Date.parse(l.expiresAtReal) - Date.parse(observed) - 1);
    if (performance.now() >= confirmedUntil)
      throw Error('CONTINUOUS_LEASE_READBACK_DEADLINE');
    return Object.freeze({
      ordinal,
      confirmedUntil,
      startReceiptId: a.start_receipt_id,
      lease: l,
      observedAtReal: observed,
    });
  }
  async function refresh() {
    if (halted || busy) throw Error('CONTINUOUS_LEASE_RECOVERY_REQUIRED');
    busy = true;
    try {
      const next = await readPair();
      if (
        held &&
        (next.ordinal !== held.ordinal ||
          next.startReceiptId !== held.startReceiptId ||
          !same(next.lease, held.lease))
      )
        throw Error('CONTINUOUS_LEASE_UNEXPECTED_SUCCESSOR');
      held = next;
      return next;
    } catch (e) {
      retire();
      throw e;
    } finally {
      busy = false;
    }
  }
  const lease: Lease = {
    status: () => ({
      ready:
        !halted && held !== null && performance.now() < held.confirmedUntil,
      lastConfirmedLease: held?.lease ?? null,
    }),
    async renew() {
      throw Error('CONTINUOUS_LEASE_NATIVE_COMMITTED_RENEW_REQUIRED');
    },
    async renewCommitted(at, predecessor) {
      if (
        halted ||
        busy ||
        !held ||
        performance.now() >= held.confirmedUntil ||
        !same(held.lease, predecessor)
      )
        throw Error('CONTINUOUS_LEASE_RECOVERY_REQUIRED');
      busy = true;
      try {
        const prior = await readPair();
        if (
          prior.ordinal !== held.ordinal ||
          prior.startReceiptId !== held.startReceiptId ||
          !same(prior.lease, predecessor) ||
          prior.observedAtReal < at
        )
          throw Error('CONTINUOUS_LEASE_PREDECESSOR_CHANGED');
        const next = (BigInt(prior.ordinal) + 1n).toString();
        await writer.query(
          'select world_v2.extend_continuous_held($1,$2,$3,$4)',
          [worldId, registrationRef, next, prior.lease.expiresAtReal],
        );
        const after = await readPair();
        if (
          after.ordinal !== next ||
          after.startReceiptId !== prior.startReceiptId ||
          after.lease.acquiredAtReal !== prior.lease.acquiredAtReal ||
          after.lease.renewedAtReal <= prior.lease.renewedAtReal ||
          after.lease.renewedAtReal < prior.observedAtReal ||
          after.lease.renewedAtReal >= prior.lease.expiresAtReal ||
          after.lease.expiresAtReal <= prior.lease.expiresAtReal
        )
          throw Error('CONTINUOUS_LEASE_COMMITTED_SUCCESSOR_UNCONFIRMED');
        held = after;
        return Object.freeze({
          lease: after.lease,
          observedAtReal: after.observedAtReal,
        });
      } catch (e) {
        retire();
        throw e;
      } finally {
        busy = false;
      }
    },
    drain() {
      retire();
      closing ??= Promise.allSettled([
        writer.end(),
        fact.end(),
        state.end(),
      ]).then((results) => {
        const failures = results.filter((x) => x.status === 'rejected');
        if (failures.length)
          throw new AggregateError(failures, 'CONTINUOUS_LEASE_DRAIN_FAILED');
      });
      return closing;
    },
  };
  return Object.freeze({ refresh, lease });
}
