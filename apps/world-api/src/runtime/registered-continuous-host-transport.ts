/** Concrete direct Seoul transport custody. Opening these actual scoped
 * sessions does not enroll them, create a lease, start a listener or Clock.
 * The protected owner must attest the returned exact identities while live.
 * No reconnect or fallback can replace a pinned worker/PREOPEN writer. */
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { Pool } from 'pg';
import { parseRegisteredNodeConfiguration } from './registered-node-configuration.js';
import { preopenDatabaseConfig } from './registered-preopen-service.js';
import { connectPreopenPostgres } from './registered-preopen-postgres.js';
import { createPinnedRegisteredWorker } from './registered-pinned-worker.js';
import { bindRegisteredContinuousCustodyControl } from './registered-continuous-custody-control.js';

import { holdPreopenDuringPreparation } from './registered-continuous-preopen-keeper.js';
import { continuousWorkerDirectConfig } from './registered-continuous-host-config.js';

const issuedContinuousHostTransports = new WeakSet<object>();
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u;

export async function openConfiguredContinuousHostTransport(input: {
  readonly configurationPath: string;
  readonly preopenRegistrationRef: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly signal: AbortSignal;
}) {
  if (
    !isAbsolute(input.configurationPath) ||
    !ref.test(input.preopenRegistrationRef)
  )
    throw Error('CONTINUOUS_HOST_EXACT_CONFIG_REQUIRED');
  input.signal.throwIfAborted();
  const bytes = await readFile(input.configurationPath, 'utf8');
  const config = parseRegisteredNodeConfiguration(bytes);
  const configurationSha256 = createHash('sha256').update(bytes).digest('hex');
  if (
    config.executionRegistrationRef === input.preopenRegistrationRef ||
    !ref.test(config.executionRegistrationRef) ||
    input.environment.ECONMIND_ENV !== config.environment ||
    input.environment.WORLD_LOBBY_API_ENABLED === 'true' ||
    input.environment.WORLD_LOBBY_COUNTRY_NAVIGATION_ENABLED === 'true'
  )
    throw Error('CONTINUOUS_HOST_EXACT_CLOSED_CONFIG_REQUIRED');
  const [read, writer, fact, state] = preopenDatabaseConfig(
    input.environment,
    config.read.auth.projectRef,
  );
  // Check all endpoints and distinct principals before any connection attempt.
  const workerConfig = continuousWorkerDirectConfig({
    environment: input.environment,
    projectRef: config.read.auth.projectRef,
    role: config.roles.worker,
    excludedRoles: [read, writer, fact, state].map((x) =>
      decodeURIComponent(new URL(x!.connectionString!).username),
    ),
  });
  let preopen: Awaited<ReturnType<typeof connectPreopenPostgres>> | undefined;
  let worker:
    Awaited<ReturnType<typeof createPinnedRegisteredWorker>> | undefined;
  let pool: Pool | undefined;
  let custody:
    | Awaited<ReturnType<typeof bindRegisteredContinuousCustodyControl>>
    | undefined;
  let closing: Promise<void> | undefined;
  const close = () => {
    closing ??= (async () => {
      const settled = await Promise.allSettled([
        custody?.control.lease.drain() ?? preopen?.control.lease.drain(),
        worker?.close() ??
          (pool && !pool.ending && !pool.ended ? pool.end() : undefined),
      ]);
      const rejected = settled.filter(
        (x): x is PromiseRejectedResult => x.status === 'rejected',
      );
      if (rejected.length)
        throw new AggregateError(
          rejected.map((x) => x.reason),
          'CONTINUOUS_HOST_DIRECT_DRAIN_FAILED',
        );
    })();
    return closing;
  };
  try {
    preopen = await connectPreopenPostgres({
      worldId: config.read.admittedWorldPins.worldId,
      workerId: config.workerId,
      registrationRef: input.preopenRegistrationRef,
      idleMinMs: 1000,
      idleMaxMs: 3000,
      renewBeforeMs: 10000,
      checkInMs: 5000,
      writer: writer!,
      fact: fact!,
      state: state!,
    });
    input.signal.throwIfAborted();
    pool = new Pool({
      ...workerConfig,
      max: 1,
      connectionTimeoutMillis: 10000,
    });
    // createPinnedRegisteredWorker owns physical pool on successful binding or
    // proof failure. No later caller is given the original physical pool.
    worker = await createPinnedRegisteredWorker(pool, config.roles.worker);
    pool = undefined;
    if (
      worker.proof.pid === preopen.writerSession.session_pid ||
      worker.proof.serverStart !== preopen.writerSession.server_start
    )
      throw Error('CONTINUOUS_HOST_DIRECT_SESSION_SCOPE_MISMATCH');
    const pinned = worker;
    const database = Object.freeze({
      async query<Row extends object>(sql: string, values: readonly unknown[]) {
        const result = await pinned.pool.query<Row & Record<string, unknown>>(
          sql,
          [...values],
        );
        return { rows: result.rows as Row[] };
      },
    });
    custody = await bindRegisteredContinuousCustodyControl({
      preopen,
      registrationRef: config.executionRegistrationRef,
      database,
    });
    input.signal.throwIfAborted();
    const verifyConfiguration = async () => {
      if (
        closing ||
        createHash('sha256')
          .update(await readFile(input.configurationPath, 'utf8'))
          .digest('hex') !== configurationSha256
      )
        throw Error('CONTINUOUS_HOST_CONFIG_CHANGED');
    };
    await verifyConfiguration();
    const original = preopen;
    let preparationUsed = false;
    const prepareWhileHeld = <T>(
      action: (signal: AbortSignal) => Promise<T>,
    ) => {
      if (preparationUsed || closing)
        throw Error('CONTINUOUS_HOST_PREPARATION_ALREADY_BOUND');
      preparationUsed = true;
      return holdPreopenDuringPreparation({
        control: original.control,
        port: original.preopenLease,
        signal: input.signal,
        prepare: action,
      });
    };
    const transport = Object.freeze({
      projectRef: config.read.auth.projectRef,
      configurationSha256,
      configurationPath: input.configurationPath,
      preopenRegistrationRef: input.preopenRegistrationRef,
      registrationRef: config.executionRegistrationRef,
      worldId: config.read.admittedWorldPins.worldId,
      workerId: config.workerId,
      writerSession: preopen.writerSession,
      worker: pinned,
      database,
      control: custody.control,
      preopenLease: custody.preopenLease,
      verifyConfiguration,
      prepareWhileHeld,
      isReady: () => !closing && custody!.isReady(),
      close,
    });
    issuedContinuousHostTransports.add(transport);
    return transport;
  } catch (error) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        'CONTINUOUS_HOST_TRANSPORT_CLEANUP_FAILED',
        { cause: cleanup },
      );
    }
    throw error;
  }
}

export type ConfiguredContinuousHostTransport = Awaited<
  ReturnType<typeof openConfiguredContinuousHostTransport>
>;
export function isConfiguredContinuousHostTransport(
  value: unknown,
): value is ConfiguredContinuousHostTransport {
  return (
    typeof value === 'object' &&
    value !== null &&
    issuedContinuousHostTransports.has(value)
  );
}
