/** Trusted host only. No CLI or HTTP configuration can open this capability. */
import { Client, type ClientConfig } from 'pg';
import { performance } from 'node:perf_hooks';
import { parseWorldWriterLease, type WorldWriterLease } from '@econmind/core';
import type { RegisteredResidentHost } from './registered-resident-entry.js';
import type { RegisteredPreopenLease } from './registered-resident-consumer.js';
import { bindContinuousRunningLease } from './registered-continuous-lease-postgres.js';

type Control = RegisteredResidentHost['control'];
type Options = Pick<
  Control,
  | 'worldId'
  | 'workerId'
  | 'registrationRef'
  | 'idleMinMs'
  | 'idleMaxMs'
  | 'renewBeforeMs'
> & {
  readonly writer: ClientConfig;
  readonly fact: ClientConfig;
  readonly state: ClientConfig;
  readonly checkInMs: number;
};

const identity = `select session_user::text as login, system_user as auth,
  (select oid::text from pg_roles where rolname = session_user) as login_oid,
  pg_backend_pid() as session_pid, pg_postmaster_start_time()::text as server_start,
  backend_start::text as backend_start, current_setting('transaction_read_only') as read_only
  from pg_stat_activity where pid = pg_backend_pid()`;

const extend = 'select world_v2.extend_preopen_held($1,$2,$3,$4,$5,$6,$7,$8)';

/** Connect before the protected issuer binds the writer backend and issues
 * ordinal 1. The host retains these exact sessions. They are never pooled,
 * retried or exposed to command execution. All calls use autocommit. */
export async function connectPreopenPostgres(options: Options) {
  const { worldId, workerId, registrationRef, checkInMs } = options;
  if (
    !Number.isSafeInteger(checkInMs) ||
    checkInMs < 1 ||
    checkInMs > 2147483647
  )
    throw Error('PREOPEN_DEADLINE_REQUIRED');
  const client = (config: ClientConfig) =>
    new Client({
      ...config,
      connectionTimeoutMillis: checkInMs,
      statement_timeout: checkInMs,
      query_timeout: checkInMs,
    });
  const writer = client(options.writer);
  const fact = client(options.fact);
  const state = client(options.state);
  const sessions = [writer, fact, state];
  let closing: Promise<void> | undefined;
  let stopped = false;
  let runningBound = false;
  let writing = false;
  let confirmed: WorldWriterLease | null = null;
  let confirmedUntil = 0;
  function drain() {
    stopped = true;
    closing ??= Promise.all(sessions.map((c) => c.end())).then(() => {});
    return closing;
  }
  const stop = () => {
    void drain().catch(() => {});
  };
  for (const c of sessions) c.on('error', stop);

  async function read(c: Client, sql: string, signal: AbortSignal) {
    signal.throwIfAborted();
    if (closing) throw Error('PREOPEN_CONNECTION_CLOSED');
    signal.addEventListener('abort', stop, { once: true });
    try {
      const { rows } = await c.query(sql, [worldId]);
      signal.throwIfAborted();
      if (rows.length !== 1) throw Error('PREOPEN_SINGLE_OBSERVATION_REQUIRED');
      const row = rows[0];
      const lease = parseWorldWriterLease({
        schemaVersion: 'world-writer-lease-v1',
        worldId,
        holderId: row.holder_id,
        fencingToken: row.fencing_token,
        acquiredAtReal: row.acquired,
        renewedAtReal: row.renewed,
        expiresAtReal: row.expiry,
      });
      if (
        row.registration_ref !== registrationRef ||
        lease.holderId !== workerId ||
        lease.fencingToken !== '1'
      )
        throw Error('PREOPEN_SCOPE_MISMATCH');
      return { row, lease, revision: String(row.revision) };
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }
  const preopenLease: RegisteredPreopenLease = {
    async readLatestFact(signal) {
      const { row, lease, revision } = await read(
        fact,
        'select * from world_v2.read_preopen_fact($1)',
        signal,
      );
      return { registrationRef, revision, ordinal: row.ordinal, lease };
    },
    async readCurrent(signal) {
      const { row, lease, revision } = await read(
        state,
        'select * from world_v2.read_preopen_current($1)',
        signal,
      );
      return {
        registrationRef,
        revision,
        revoked: row.revoked,
        observedAtReal: row.observed,
        lease,
      };
    },
    async extendHeld(control, prior, next, signal) {
      signal.throwIfAborted();
      const l = prior.lease;
      if (
        stopped ||
        writing ||
        !confirmed ||
        control.mode !== 'PREOPEN' ||
        control.intake !== 'CLOSED' ||
        control.recovery !== 'CLEAR' ||
        control.executionMode !== 'CONTINUOUS' ||
        control.worldId !== worldId ||
        control.workerId !== workerId ||
        control.registrationRef !== registrationRef ||
        prior.registrationRef !== registrationRef ||
        control.revision !== prior.revision ||
        BigInt(prior.ordinal) + 1n !== BigInt(next) ||
        JSON.stringify(confirmed) !== JSON.stringify(l)
      )
        return 'REJECTED';
      writing = true;
      confirmed = null;
      confirmedUntil = 0;
      signal.addEventListener('abort', stop, { once: true });
      try {
        // node-postgres resolves after ReadyForQuery for the implicit transaction.
        await writer.query(extend, [
          worldId,
          workerId,
          registrationRef,
          prior.revision,
          next,
          l.acquiredAtReal,
          l.renewedAtReal,
          l.expiresAtReal,
        ]);
        if (signal.aborted || stopped) return 'UNKNOWN';
        return 'COMMITTED';
      } catch (error) {
        // This exact server rejection occurs before the renewal write when the
        // original authority was revoked by START. A trusted caller may verify
        // the committed handoff on these same sessions. Transport errors and
        // every other SQL error remain UNKNOWN and retire this writer.
        if (
          !signal.aborted &&
          !stopped &&
          error instanceof Error &&
          'code' in error &&
          error.code === '42501' &&
          error.message === 'PREOPEN_CURRENT_AUTHORITY_REQUIRED'
        )
          return 'REJECTED';
        // Preserve readback until drain. No other backend can inherit this
        // registration, even after a crash or a lost commit acknowledgement.
        stopped = true;
        return 'UNKNOWN';
      } finally {
        writing = false;
        signal.removeEventListener('abort', stop);
      }
    },
  };
  const control: Control = {
    worldId,
    workerId,
    registrationRef,
    fencingToken: '1',
    idleMinMs: options.idleMinMs,
    idleMaxMs: options.idleMaxMs,
    renewBeforeMs: options.renewBeforeMs,
    lease: {
      status: () => ({
        ready: !stopped && confirmed !== null,
        lastConfirmedLease: confirmed,
      }),
      async renew() {
        throw Error('PREOPEN_GENERIC_RENEWAL_FORBIDDEN');
      },
      drain,
    },
    async observe() {
      if (stopped || writing) throw Error('PREOPEN_RECOVERY_REQUIRED');
      const signal = AbortSignal.timeout(checkInMs);
      const [f, s] = await Promise.all([
        preopenLease.readLatestFact(signal),
        preopenLease.readCurrent(signal),
      ]);
      if (
        stopped ||
        s.revoked !== false ||
        f.revision !== s.revision ||
        JSON.stringify(f.lease) !== JSON.stringify(s.lease)
      )
        throw Error('PREOPEN_RECOVERY_REQUIRED');
      const remaining =
        Date.parse(f.lease.expiresAtReal) - Date.parse(s.observedAtReal);
      if (!(remaining > 0)) throw Error('PREOPEN_RECOVERY_REQUIRED');
      confirmed = f.lease;
      confirmedUntil = performance.now() + Math.min(checkInMs, remaining);
      return {
        worldId,
        workerId,
        registrationRef,
        revision: f.revision,
        mode: 'PREOPEN',
        executionMode: 'CONTINUOUS',
        intake: 'CLOSED',
        recovery: 'CLEAR',
        observedAtReal: s.observedAtReal,
        checkInMs,
      };
    },
  };
  try {
    const [writerSession] = await Promise.all(
      sessions.map(async (c, i) => {
        await c.connect();
        const {
          rows: [row],
        } = await c.query(identity);
        const expected = 'world_v2_preopen_' + ['writer', 'fact', 'state'][i];
        if (
          row?.login !== expected ||
          row.auth !== 'scram-sha-256:' + expected ||
          row.read_only !== (i === 0 ? 'off' : 'on')
        )
          throw Error('PREOPEN_DIRECT_SESSION_REQUIRED');
        return row as {
          login_oid: string;
          session_pid: number;
          server_start: string;
          backend_start: string;
        };
      }),
    );
    if (!writerSession) throw Error('PREOPEN_WRITER_IDENTITY_REQUIRED');
    return {
      writerSession,
      control,
      preopenLease,
      /** In-process trusted caller only: bind the same three opened clients.
       * The actual continuous ticket must pin this original writer identity. */
      async bindRunningLease(continuousRegistrationRef: string) {
        if (
          stopped ||
          runningBound ||
          continuousRegistrationRef === registrationRef
        )
          throw Error('PREOPEN_CONTINUOUS_BINDING_CONFLICT');
        runningBound = true;
        try {
          return await bindContinuousRunningLease({
            writer,
            fact,
            state,
            worldId,
            workerId,
            registrationRef: continuousRegistrationRef,
            preopenWriterSession: writerSession,
          });
        } catch (e) {
          await drain();
          throw e;
        }
      },
      isReady: () =>
        !stopped && confirmed !== null && performance.now() < confirmedUntil,
    };
  } catch (error) {
    await drain();
    throw error;
  }
}
