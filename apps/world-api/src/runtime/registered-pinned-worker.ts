/** Own exactly one actual direct registered worker session. This transport
 * cannot create a ticket, grant authority, or reconnect a successor. Borrowed
 * PoolClient facades serialize complete transactions on the same physical PID;
 * uncertain/discarded connection permanently retires this binding. */
import { type Pool, type PoolClient } from 'pg';

const issued = new WeakSet<object>();
type SessionProof = Readonly<{
  role: string;
  pid: number;
  backendStart: string;
  serverStart: string;
}>;
export type PinnedRegisteredWorker = Readonly<{
  pool: Pool;
  proof: SessionProof;
  close(): Promise<void>;
}>;
export function isPinnedRegisteredWorker(
  value: unknown,
): value is PinnedRegisteredWorker {
  return typeof value === 'object' && value !== null && issued.has(value);
}
export async function createPinnedRegisteredWorker(
  physical: Pool,
  expectedRole: string,
): Promise<PinnedRegisteredWorker> {
  if (
    !/^[a-z][a-z0-9_]{0,62}$/u.test(expectedRole) ||
    expectedRole.startsWith('pg_') ||
    [
      'postgres',
      'supabase_admin',
      'service_role',
      'anon',
      'authenticated',
    ].includes(expectedRole)
  )
    throw Error('CONTINUOUS_DIRECT_WORKER_ROLE_REQUIRED');
  const client = await physical.connect();
  let released = false,
    retired = false,
    closing: Promise<void> | undefined;
  let pending = 0,
    tail: Promise<void> = Promise.resolve();
  const releasePhysical = (error?: Error) => {
    if (released) return;
    released = true;
    client.release(error);
  };
  client.on('error', () => {
    retired = true;
  });
  try {
    const found = await client.query<{
      session_name: string;
      current_name: string;
      role_setting: string;
      system_name: string;
      pid: number;
      backend_start: string;
      server_start: string;
      elevated: boolean;
    }>(`select session_user as session_name,current_user as current_name,current_setting('role') as role_setting,
       system_user as system_name,pg_backend_pid() as pid,
       (select backend_start::text from pg_stat_activity where pid=pg_backend_pid()) as backend_start,
       pg_postmaster_start_time()::text as server_start,
       (r.rolsuper or r.rolbypassrls or r.rolcreatedb or r.rolcreaterole or r.rolreplication) as elevated
       from pg_roles r where r.rolname=session_user`);
    const row = found.rows[0];
    if (
      found.rows.length !== 1 ||
      !row ||
      row.session_name !== expectedRole ||
      row.current_name !== expectedRole ||
      row.role_setting !== 'none' ||
      row.system_name !== 'scram-sha-256:' + expectedRole ||
      row.elevated !== false ||
      !Number.isSafeInteger(row.pid) ||
      row.pid <= 0 ||
      !row.backend_start ||
      !row.server_start ||
      retired
    )
      throw Error('CONTINUOUS_DIRECT_SCRAM_SESSION_PROOF_REQUIRED');
    const proof = Object.freeze({
      role: expectedRole,
      pid: row.pid,
      backendStart: row.backend_start,
      serverStart: row.server_start,
    });
    async function borrow(): Promise<PoolClient> {
      if (retired || closing || pending >= 32)
        throw Error('CONTINUOUS_PINNED_WORKER_UNAVAILABLE');
      pending++;
      const preceding = tail;
      let unlock: () => void = () => {};
      tail = new Promise<void>((resolve) => {
        unlock = resolve;
      });
      await preceding;
      if (retired || closing) {
        pending--;
        unlock();
        throw Error('CONTINUOUS_PINNED_WORKER_RETIRED');
      }
      let returned = false;
      const release = (error?: Error | boolean) => {
        if (returned) throw Error('CONTINUOUS_PINNED_WORKER_DOUBLE_RELEASE');
        returned = true;
        pending--;
        if (error) {
          retired = true;
          releasePhysical(
            error instanceof Error
              ? error
              : Error('CONTINUOUS_PINNED_WORKER_DISCARDED'),
          );
        }
        unlock();
      };
      return new Proxy(client, {
        get(target, key) {
          if (key === 'then') return undefined; // Promise resolution is not a client method.
          if (key === 'release') return release;
          if (key === 'query')
            return (...args: unknown[]) => {
              if (returned || retired)
                throw Error('CONTINUOUS_PINNED_WORKER_BORROW_RETIRED');
              return Reflect.apply(target.query, target, args);
            };
          // Keep the original TCP connection private; consumers only need
          // promise-based query and logical release.
          throw Error('CONTINUOUS_PINNED_WORKER_CLIENT_METHOD_UNBOUND');
        },
      });
    }
    async function query(...args: unknown[]) {
      const borrowed = await borrow();
      try {
        const result = await Reflect.apply(borrowed.query, borrowed, args);
        borrowed.release();
        return result;
      } catch (e) {
        borrowed.release(
          e instanceof Error
            ? e
            : Error('CONTINUOUS_PINNED_WORKER_QUERY_FAILED'),
        );
        throw e;
      }
    }
    function close(): Promise<void> {
      if (!closing) {
        // Stop new borrows, but let the active transaction commit/rollback.
        closing = (async () => {
          await tail;
          retired = true;
          releasePhysical();
          await physical.end();
        })();
      }
      return closing;
    }
    // The existing DB adapters use only connect/query/end. No caller gets the
    // underlying pool or a way to create a second physical connection.
    const pool = Object.freeze({
      connect: (...args: unknown[]) => {
        if (args.length) throw Error('CONTINUOUS_PINNED_WORKER_PROMISE_ONLY');
        return borrow();
      },
      query,
      end: close,
    }) as unknown as Pool;
    const out = Object.freeze({ pool, proof, close });
    issued.add(out);
    return out;
  } catch (e) {
    retired = true;
    releasePhysical(
      e instanceof Error ? e : Error('CONTINUOUS_DIRECT_PROOF_FAILED'),
    );
    await physical.end();
    throw e;
  }
}
