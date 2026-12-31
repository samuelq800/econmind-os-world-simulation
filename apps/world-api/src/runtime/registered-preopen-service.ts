/** A genuine PREOPEN host, separate from MANUAL_FINITE. No clock/consumer,
 * admission publication, seat creation or registration authority is present. */
import { readFile } from 'node:fs/promises';
import { waitForPreopenObservation } from './registered-preopen-wait.js';
import { Pool } from 'pg';
import { readApiRuntimeConfig, startApiRuntime } from '../runtime.js';
import {
  parseRegisteredPreopenResidentConfiguration,
  preopenExpectedFence,
  preopenSeatBoundReadConfiguration,
} from './registered-node-configuration.js';
import {
  loadRegisteredNodeStartupArtifacts,
  retireRegisteredNodeRentSourceAfterDrain,
} from './registered-node-beneficial-rent-loader.js';
import { connectPreopenPostgres } from './registered-preopen-postgres.js';
import { createRegisteredResident } from './registered-resident-consumer.js';

import {
  preopenDatabaseConfig,
  requirePreopenReadPin,
  verifyPreopenReadPool,
} from './registered-preopen-database-config.js';
export { preopenDatabaseConfig } from './registered-preopen-database-config.js';

export async function runConfiguredPreopenService(
  configurationPath: string,
  env: NodeJS.ProcessEnv,
  signal: AbortSignal,
) {
  const c = parseRegisteredPreopenResidentConfiguration(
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
    api.season1AdminLaunch ||
    api.season1MyTeam ||
    api.season1ConfirmedCountry ||
    api.officialCountryDatabase
  )
    throw Error('PREOPEN_EXACT_READ_ONLY_SCOPE_REQUIRED');
  const [read, writer, fact, state] = preopenDatabaseConfig(
    env,
    c.read.auth.projectRef,
  );
  const verifyLinkedReader = requirePreopenReadPin(env, c.read.readerRole);
  const seatBoundRead = preopenSeatBoundReadConfiguration(c);
  if (seatBoundRead === null && !verifyLinkedReader)
    throw Error('PREOPEN_DISABLED_PUBLISHER_REQUIRES_LINKED_READER');
  const pool = new Pool({ ...read, max: 2, connectionTimeoutMillis: 10000 });
  let runtime: Awaited<ReturnType<typeof startApiRuntime>> | undefined;
  let connection:
    Awaited<ReturnType<typeof connectPreopenPostgres>> | undefined;
  let loaded:
    Awaited<ReturnType<typeof loadRegisteredNodeStartupArtifacts>> | undefined;
  let alive = false;
  try {
    signal.throwIfAborted();
    if (verifyLinkedReader)
      await verifyPreopenReadPool(
        pool,
        c.read.readerRole,
        seatBoundRead === null,
      );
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
      fencingToken: preopenExpectedFence(c),
      leaseProtocol:
        c.schemaVersion === 'registered-preopen-resident-v2'
          ? 'epoch-v2'
          : 'legacy-v1',
      idleMinMs: 1000,
      idleMaxMs: 3000,
      renewBeforeMs: 10000,
      checkInMs: 5000,
      verifySessionAffinity:
        env.WORLD_PREOPEN_DATABASE_TRANSPORT === 'linked-session-v1',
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
    await waitForPreopenObservation(bootstrap, () => conn.control.observe());
    signal.throwIfAborted();
    // Use existing authenticated persisted read route; no synthetic seat or
    // command ports. The listener starts only after dual real DB readback.
    runtime = await startApiRuntime(
      { ...api, host: '0.0.0.0', port: c.port },
      {
        ...(seatBoundRead
          ? { preopenReadConfiguration: { ...seatBoundRead, pool } }
          : {}),
        preopenReady: () => alive && !signal.aborted && conn.isReady(),
      },
    );
    // A stop can arrive while listen() is pending. The enclosing finally
    // owns the returned runtime and closes it without publishing readiness.
    signal.throwIfAborted();
    alive = true;
    console.log(
      JSON.stringify({
        event: 'PREOPEN_RESIDENT_HTTP_LISTENING',
        worldId: loaded.seed.worldId,
        port: runtime.port,
        commandIntake: 'CLOSED',
        ...(seatBoundRead === null
          ? { seatBoundReads: 'CLOSED_NO_PUBLISHER' }
          : {}),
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
      {
        ...conn.preopenLease,
        onConfirmedRenewal({
          priorOrdinal,
          priorObservedAtReal,
          ordinal,
          observedAtReal,
        }) {
          // Best effort only. Never queue output behind a blocked stream.
          if (process.stdout.writable && !process.stdout.writableNeedDrain)
            console.log(
              JSON.stringify({
                event: 'PREOPEN_RENEWAL_OBSERVED',
                priorOrdinal,
                priorObservedAtReal,
                ordinal,
                observedAtReal,
              }),
            );
        },
      },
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
