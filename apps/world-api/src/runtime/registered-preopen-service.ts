/** A genuine PREOPEN host, separate from MANUAL_FINITE. No clock/consumer,
 * admission publication, seat creation or registration authority is present. */
import { readFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { Pool, type ClientConfig } from 'pg';
import { readApiRuntimeConfig, startApiRuntime } from '../runtime.js';
import { parseRegisteredNodeConfiguration } from './registered-node-configuration.js';
import {
  loadRegisteredNodeStartupArtifacts,
  retireRegisteredNodeRentSourceAfterDrain,
} from './registered-node-beneficial-rent-loader.js';
import { connectPreopenPostgres } from './registered-preopen-postgres.js';
import { createRegisteredResident } from './registered-resident-consumer.js';

const names = [
  'WORLD_NODE_READ_DATABASE_URL',
  'WORLD_NODE_PREOPEN_WRITER_DATABASE_URL',
  'WORLD_NODE_PREOPEN_FACT_DATABASE_URL',
  'WORLD_NODE_PREOPEN_STATE_DATABASE_URL',
] as const;
export function preopenDatabaseConfig(
  env: NodeJS.ProcessEnv,
  projectRef: string,
): readonly ClientConfig[] {
  const seen = new Set<string>();
  return names.map((name, i) => {
    let u: URL;
    try {
      u = new URL(env[name] ?? '');
    } catch {
      throw Error('PREOPEN_DATABASE_BINDING_REQUIRED:' + name);
    }
    const login = decodeURIComponent(u.username);
    if (
      !['postgres:', 'postgresql:'].includes(u.protocol) ||
      u.hostname !== 'db.' + projectRef + '.supabase.co' ||
      u.port !== '5432' ||
      !login ||
      !u.password ||
      u.pathname.length <= 1 ||
      [...u.searchParams.keys()].length !== 0 ||
      seen.has(login) ||
      (i > 0 &&
        login !==
          [
            '',
            'world_v2_preopen_writer',
            'world_v2_preopen_fact',
            'world_v2_preopen_state',
          ][i]) ||
      ['postgres', 'service_role', 'anon', 'authenticated'].includes(login)
    )
      throw Error('PREOPEN_VERIFIED_DIRECT_DATABASE_REQUIRED:' + name);
    seen.add(login);
    return {
      connectionString: env[name]!,
      ssl: { rejectUnauthorized: true },
      application_name: 'econmind-preopen-resident',
    };
  });
}
export async function runConfiguredPreopenService(
  configurationPath: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
) {
  const c = parseRegisteredNodeConfiguration(
    await readFile(configurationPath, 'utf8'),
  );
  if (
    env.ECONMIND_ENV !== c.environment ||
    env.WORLD_LOBBY_API_ENABLED === 'true' ||
    env.WORLD_LOBBY_COUNTRY_NAVIGATION_ENABLED === 'true'
  )
    throw Error('PREOPEN_EXACT_ENVIRONMENT_AND_CLOSED_LOBBY_REQUIRED');
  const api = readApiRuntimeConfig(env);
  if (
    api.season1MyTeam ||
    api.season1ConfirmedCountry ||
    api.officialCountryDatabase
  )
    throw Error('PREOPEN_EXACT_READ_ONLY_SCOPE_REQUIRED');
  const [read, writer, fact, state] = preopenDatabaseConfig(
    env,
    c.read.auth.projectRef,
  );
  const pool = new Pool({ ...read, max: 2, connectionTimeoutMillis: 10000 });
  let runtime: Awaited<ReturnType<typeof startApiRuntime>> | undefined;
  let connection:
    Awaited<ReturnType<typeof connectPreopenPostgres>> | undefined;
  let loaded:
    Awaited<ReturnType<typeof loadRegisteredNodeStartupArtifacts>> | undefined;
  let alive = false;
  try {
    signal.throwIfAborted();
    loaded = await loadRegisteredNodeStartupArtifacts({
      seedPath: c.seedPath,
      seedFileSha256: c.seedFileSha256,
      worldId: c.read.admittedWorldPins.worldId,
      ...(c.beneficialRent ? { beneficialRent: c.beneficialRent } : {}),
    });
    if (loaded.seed.worldId !== c.read.admittedWorldPins.worldId)
      throw Error('PREOPEN_SEED_SCOPE_MISMATCH');
    connection = await connectPreopenPostgres({
      worldId: loaded.seed.worldId,
      workerId: c.workerId,
      registrationRef: c.executionRegistrationRef,
      idleMinMs: 1000,
      idleMaxMs: 3000,
      renewBeforeMs: 10000,
      checkInMs: 5000,
      writer: writer!,
      fact: fact!,
      state: state!,
    });
    const conn = connection;
    // Non-secret live backend identity is needed by the independently
    // authorized release owner. We never mint a ticket inside the service.
    console.log(
      JSON.stringify({
        event: 'PREOPEN_SESSION_AWAITING_REGISTRATION',
        worldId: loaded.seed.worldId,
        holder: c.workerId,
        registrationRef: c.executionRegistrationRef,
        writerSession: conn.writerSession,
        clockStarted: false,
      }),
    );
    const bootstrap = AbortSignal.any([signal, AbortSignal.timeout(120000)]);
    for (;;) {
      bootstrap.throwIfAborted();
      try {
        await conn.control.observe();
        break;
      } catch (error) {
        if (
          !(error instanceof Error) ||
          error.message !== 'PREOPEN_SINGLE_OBSERVATION_REQUIRED'
        )
          throw error;
      }
      await pause(1000, undefined, { signal: bootstrap });
    }
    // Use existing authenticated persisted read route; no synthetic seat or
    // command ports. The listener starts only after dual real DB readback.
    runtime = await startApiRuntime(
      { ...api, host: '0.0.0.0', port: c.port },
      {
        preopenReadConfiguration: { ...c.read, pool },
        preopenReady: () => conn.isReady(),
      },
    );
    alive = true;
    console.log(
      JSON.stringify({
        event: 'PREOPEN_RESIDENT_HTTP_LISTENING',
        worldId: loaded.seed.worldId,
        port: runtime.port,
        commandIntake: 'CLOSED',
        consumerStarted: false,
        clockStarted: false,
      }),
    );
    const resident = createRegisteredResident(
      {
        ...conn.control,
        async advanceAndStage() {
          throw Error('PREOPEN_CLOCK_AND_QUEUE_FORBIDDEN');
        },
      },
      conn.preopenLease,
    );
    await resident.run({
      worldId: loaded.seed.worldId,
      ready: () => alive && !signal.aborted,
      signal,
      consumer: {
        async consumeOnce() {
          throw Error('PREOPEN_CONSUMER_FORBIDDEN');
        },
      },
      report() {
        throw Error('PREOPEN_CONSUMER_FORBIDDEN');
      },
    });
  } finally {
    alive = false;
    await Promise.allSettled([
      runtime?.shutdown(),
      connection?.control.lease.drain(),
      pool.end(),
    ]);
    if (loaded?.beneficialRentSource)
      retireRegisteredNodeRentSourceAfterDrain(loaded.beneficialRentSource);
  }
}
