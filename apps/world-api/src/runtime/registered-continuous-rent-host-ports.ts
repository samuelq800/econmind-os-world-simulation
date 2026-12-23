/** Actual dedicated formal rent publisher transport, composed with the
 * already-issued same-host worker and real service's Core replay. No
 * publication identity or authority is created by configuration. */
import { Pool } from 'pg';
import { PostgresSqlDatabase } from '@econmind/world-worker/finance-budget-runtime';
import { continuousWorkerDirectConfig } from './registered-continuous-host-config.js';
import {
  createPinnedRegisteredWorker,
  type PinnedRegisteredWorker,
} from './registered-pinned-worker.js';
import {
  isConfiguredContinuousHostTransport,
  type ConfiguredContinuousHostTransport,
} from './registered-continuous-host-transport.js';
import {
  isConfiguredRegisteredNodeService,
  type ConfiguredRegisteredNodeService,
} from './registered-node-service.js';
import { createRegisteredContinuousRentCohort } from './registered-continuous-rent-cohort.js';
import {
  createProtectedBeneficialRentPublisherPort,
  createRegisteredBeneficialRentDuePublisher,
} from './registered-continuous-beneficial-rent-publisher.js';

export async function openConfiguredContinuousRentHostPorts(input: {
  readonly transport: ConfiguredContinuousHostTransport;
  readonly environment: NodeJS.ProcessEnv;
  /** Exact already-existing protected role login, not a newly created account. */
  readonly publisherRole: string;
  readonly getService: () => ConfiguredRegisteredNodeService | undefined;
  readonly signal: AbortSignal;
}) {
  const t = input.transport;
  if (!isConfiguredContinuousHostTransport(t))
    throw Error('CONTINUOUS_RENT_ACTUAL_HOST_REQUIRED');
  input.signal.throwIfAborted();
  await t.verifyConfiguration();
  const conf = continuousWorkerDirectConfig({
    environment: {
      WORLD_NODE_WORKER_DATABASE_URL:
        input.environment.WORLD_NODE_BENEFICIAL_RENT_PUBLICATION_DATABASE_URL,
    },
    projectRef: t.projectRef,
    role: input.publisherRole,
    excludedRoles: [
      t.worker.proof.role,
      'world_v2_preopen_writer',
      'world_v2_preopen_fact',
      'world_v2_preopen_state',
      'world_v2_beneficial_rent_source_publisher',
    ],
  });
  let pool: Pool | undefined = new Pool({
    ...conf,
    max: 1,
    connectionTimeoutMillis: 10000,
  });
  let publisher: PinnedRegisteredWorker | undefined;
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      if (publisher) await publisher.close();
      else if (pool && !pool.ending && !pool.ended) await pool.end();
    })());
  try {
    publisher = await createPinnedRegisteredWorker(pool, input.publisherRole);
    pool = undefined;
    if (
      publisher.proof.pid === t.worker.proof.pid ||
      publisher.proof.pid === t.writerSession.session_pid ||
      publisher.proof.serverStart !== t.worker.proof.serverStart
    )
      throw Error('CONTINUOUS_RENT_DISTINCT_SAME_HOST_PUBLISHER_REQUIRED');
    const workerDb = new PostgresSqlDatabase(t.worker.pool);
    const publisherDb = new PostgresSqlDatabase(publisher.pool);
    const scope = { worldId: t.worldId, registrationRef: t.registrationRef };
    const publish = createProtectedBeneficialRentPublisherPort({
      ...scope,
      database: publisherDb,
    });
    const publishDue = createRegisteredBeneficialRentDuePublisher({
      ...scope,
      database: workerDb,
      publish,
    });
    const registerCohort = createRegisteredContinuousRentCohort({
      ...scope,
      database: workerDb,
      async readActualFrontier(head) {
        const service = input.getService();
        if (
          !isConfiguredRegisteredNodeService(service) ||
          service.worldId !== t.worldId ||
          service.workerId !== t.workerId ||
          service.registrationRef !== t.registrationRef ||
          !service.ready() ||
          closing
        )
          throw Error('CONTINUOUS_RENT_ACTUAL_PREPARED_SERVICE_REQUIRED');
        return service.readContinuousRentFrontier(head);
      },
    });
    input.signal.throwIfAborted();
    await t.verifyConfiguration();
    return Object.freeze({
      publisherProof: publisher.proof,
      registerCohort,
      publishDue,
      close,
    });
  } catch (e) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError(
        [e, cleanup],
        'CONTINUOUS_RENT_PUBLISHER_DRAIN_FAILED',
        { cause: cleanup },
      );
    }
    throw e;
  }
}
