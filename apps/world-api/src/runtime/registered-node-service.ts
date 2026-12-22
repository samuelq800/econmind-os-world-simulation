import { loadPostwarIndustryRuntimeSourceContext } from '@econmind/world-worker/postwar-industry-runtime-source';
/** Fixed deployment assembly. Credentials are platform environment bindings;
 * the configuration file contains only reviewed identities and immutable pins. */
import { restoreSimulationSchedulerState } from '@econmind/core';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { readSeason1AdminLaunchConfiguration } from '../integration/season1-admin-launch-route.js';
import { readSeason1NodeRoutes } from '../integration/season1-registered-navigation.js';
import {
  createPostwarSocialRuntimeConnection,
  loadPostwarSocialConnectionOpeningAdoption,
} from '@econmind/world-worker/social-runtime-connection';
import {
  createPostgresFinanceBudgetWorldCapacitySource,
  PostgresSqlDatabase,
} from '@econmind/world-worker/finance-budget-runtime';
import {
  createRegisteredWorldExecutionClock,
  createRegisteredContinuousWorldExecutionClock,
  assertProductionFinanceExecutionCurrent,
  createServerCommandHostBinding,
  publishPostwarMixedSocialMatchDue,
} from '@econmind/world-worker/runtime-command-host';
import {
  createProductionPostwarFinanceSocialRuntimeConnection,
  readPostwarFinanceSocialRuntimeBinding,
  type PostwarFinanceSocialRuntimeConnection,
} from '@econmind/world-worker/finance-social-runtime-connection';
import { createPostgresWorldActorResolver } from '../integration/postgres-world-actor-registry.js';
import {
  publishRegisteredNodeLaunchCheck,
  readRegisteredNodeLaunchDecision,
} from './registered-node-launch-check.js';
import { startRegisteredPostwarOfficeNodeBootstrap } from './registered-postwar-office-node-bootstrap.js';
import { ownedPool } from './postwar-office-node-bootstrap.js';
import {
  isPinnedRegisteredWorker,
  type PinnedRegisteredWorker,
} from './registered-pinned-worker.js';
import {
  isConfiguredContinuousDomainPublishers,
  type ConfiguredContinuousDomainPublishers,
} from './registered-continuous-domain-publishers.js';
import { continuousDomainPublisherDirectConfigs } from './registered-continuous-host-config.js';
import {
  parseRegisteredNodeConfiguration,
  registeredNodeDatabaseUrls,
} from './registered-node-configuration.js';
import {
  loadRegisteredNodeStartupArtifacts,
  retireRegisteredNodeRentSourceAfterDrain,
} from './registered-node-beneficial-rent-loader.js';

const issuedConfiguredNodeServices = new WeakSet<object>();
export async function startConfiguredRegisteredNodeService(input: {
  readonly repositoryRoot: string;
  readonly configurationPath: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly commandRecoveryRequired?: () => boolean;
  // Trusted in-process binding only. Configuration/CLI cannot confer it.
  readonly continuousWorker?: PinnedRegisteredWorker;
  readonly continuousDomainPublishers?: ConfiguredContinuousDomainPublishers;
}) {
  const configurationText = await readFile(input.configurationPath, 'utf8');
  const c = parseRegisteredNodeConfiguration(configurationText);
  if (input.environment.ECONMIND_ENV !== c.environment)
    throw Error('NODE_EXACT_ENVIRONMENT_REQUIRED');
  const season1 = readSeason1NodeRoutes(input.environment);
  const season1AdminLaunch = readSeason1AdminLaunchConfiguration(
    input.environment,
  );
  if (
    input.continuousWorker &&
    (!isPinnedRegisteredWorker(input.continuousWorker) ||
      input.continuousWorker.proof.role !== c.roles.worker ||
      !season1AdminLaunch)
  )
    throw Error('REGISTERED_CONTINUOUS_DIRECT_WORKER_BINDING_REQUIRED');
  const urls = registeredNodeDatabaseUrls(input.environment, {
    industryPublisher: c.install?.industry === true,
  });
  const domain = input.continuousDomainPublishers;
  if (
    Boolean(input.continuousWorker) !== Boolean(domain) ||
    (domain &&
      (!isConfiguredContinuousDomainPublishers(domain) ||
        domain.worldId !== c.read.admittedWorldPins.worldId ||
        domain.workerId !== c.workerId ||
        domain.registrationRef !== c.executionRegistrationRef ||
        !urls.industryPublication))
  )
    throw Error('REGISTERED_CONTINUOUS_EXACT_DOMAIN_PUBLISHERS_REQUIRED');
  if (domain)
    continuousDomainPublisherDirectConfigs({
      environment: input.environment,
      projectRef: c.read.auth.projectRef,
      workerRole: c.roles.worker,
      industryRole: domain.industry.proof.role,
      socialRole: domain.social.proof.role,
    });
  const loaded = await loadRegisteredNodeStartupArtifacts({
    seedPath: c.seedPath,
    seedFileSha256: c.seedFileSha256,
    worldId: c.read.admittedWorldPins.worldId,
    ...(c.beneficialRent ? { beneficialRent: c.beneficialRent } : {}),
  });
  const seed = loaded.seed,
    rentSource = loaded.beneficialRentSource;
  const createdPools: ReturnType<typeof ownedPool>[] = [];
  const pool = (connectionString: string) => {
    const owned = ownedPool(
      new Pool({
        connectionString,
        ssl: { rejectUnauthorized: true },
        max: 2,
        connectionTimeoutMillis: 10000,
        idleTimeoutMillis: 30000,
        application_name: 'econmind-registered-node',
      }),
    );
    createdPools.push(owned);
    return owned;
  };
  let source:
    ReturnType<typeof createPostwarSocialRuntimeConnection> | undefined;
  let binding:
    | ReturnType<typeof createProductionPostwarFinanceSocialRuntimeConnection>
    | undefined;
  let node:
    | Awaited<ReturnType<typeof startRegisteredPostwarOfficeNodeBootstrap>>
    | undefined;
  let closing: Promise<void> | undefined;
  let proofExposedToOwner = false;
  const shutdown = (): Promise<void> => {
    closing ??= (async () => {
      const errors: unknown[] = [];
      let drained = !binding;
      for (const stop of [
        () => node?.shutdown(),
        async () => {
          if (binding) {
            await binding.stop();
            drained = true;
          } else await source?.close();
        },
      ])
        try {
          await stop();
        } catch (error) {
          errors.push(error);
        }
      if (drained) {
        const ended = await Promise.allSettled(
          createdPools.map((p) => p.end()),
        );
        for (const result of ended)
          if (result.status === 'rejected') errors.push(result.reason);
      }
      if (rentSource && (drained || !proofExposedToOwner)) {
        try {
          retireRegisteredNodeRentSourceAfterDrain(rentSource);
        } catch (error) {
          errors.push(error);
        }
      }
      if (errors.length)
        throw new AggregateError(errors, 'CONFIGURED_NODE_CLEANUP_UNCONFIRMED');
    })();
    return closing;
  };
  try {
    const industryContext = c.install?.industry
      ? await loadPostwarIndustryRuntimeSourceContext(input.repositoryRoot)
      : undefined;
    const [openingAdoption, policyBytes, userReceiptBytes] = await Promise.all([
      industryContext
        ? Promise.resolve(industryContext.labourSocial)
        : loadPostwarSocialConnectionOpeningAdoption(input.repositoryRoot),
      readFile(
        path.join(
          input.repositoryRoot,
          'config/postwar-genesis/day-one-fx.v1.json',
        ),
        'utf8',
      ),
      readFile(
        path.join(
          input.repositoryRoot,
          'docs/governance/owner-inputs/2026-10-29/DAY_ONE_FX_USER_ADOPTION.original.json',
        ),
        'utf8',
      ),
    ]);
    const pinnedWorker = input.continuousWorker
      ? ownedPool(input.continuousWorker.pool)
      : undefined;
    if (pinnedWorker) createdPools.push(pinnedWorker);
    const pinnedIndustry = domain ? ownedPool(domain.industry.pool) : undefined;
    const pinnedSocial = domain ? ownedPool(domain.social.pool) : undefined;
    if (pinnedIndustry) createdPools.push(pinnedIndustry);
    if (pinnedSocial) createdPools.push(pinnedSocial);
    const pools = {
      read: pool(urls.read),
      intake: pool(urls.intake),
      source: pool(urls.source),
      worker: pinnedWorker ?? pool(urls.worker),
      publication: pool(urls.publication),
      industryPublication:
        pinnedIndustry ??
        (urls.industryPublication ? pool(urls.industryPublication) : null),
      socialPublication: pinnedSocial ?? null,
    };
    source = createPostwarSocialRuntimeConnection({
      worldId: seed.worldId,
      workerId: c.workerId,
      workerPool: pools.worker,
      workerRole: c.roles.worker,
      openingAdoption,
    });
    const createClock = pinnedWorker
      ? createRegisteredContinuousWorldExecutionClock
      : createRegisteredWorldExecutionClock;
    const clock = createClock({
      database: source.database,
      worldId: seed.worldId,
      workerId: c.workerId,
      registrationRef: c.executionRegistrationRef,
    });
    const clockSource = source.database;
    const actorResolver = createPostgresWorldActorResolver({
      pool: pools.read,
      worldId: seed.worldId,
      readerRole: c.roles.actor,
    });
    const resolveActorId = actorResolver.resolveActorId;
    const server = createServerCommandHostBinding({
      worldId: seed.worldId,
      workerId: c.workerId,
      seedRef: c.read.admittedWorldPins.seedRef,
      contentHash: c.read.admittedWorldPins.contentHash,
      admissionRef: c.read.admittedWorldPins.admissionRef,
      modelVersion: c.read.modelVersion,
      intakePool: pools.intake,
      sourcePool: pools.source,
      readerRole: c.roles.source,
      authorizationPublisherRole: c.read.authorizationPublisherRole,
      workerDatabase: source.database,
      clock,
      resolveActorId,
      readers: source.readers,
      socialRuntimeConnection: source,
      socialMetadataRead: { pool: pools.read, readerRole: c.read.readerRole },
      financeCapacitySource: createPostgresFinanceBudgetWorldCapacitySource({
        worldId: seed.worldId,
        countries: c.countries,
        historyMode: 'BUDGET_SOCIAL',
      }),
    });
    binding = createProductionPostwarFinanceSocialRuntimeConnection({
      binding: server,
      environment: c.environment,
      publicationDatabase: new PostgresSqlDatabase(pools.publication),
      treasuryFx: { workerRole: c.roles.worker },
      captain: { workerRole: c.roles.worker, mode: 'OFFICIAL_RUNTIME' },
      ...(c.install?.centralBankOmo
        ? {
            centralBankOmo: {
              workerRole: c.roles.worker,
              countryIds: c.countries.map((v) => v.countryId),
              mode: 'OFFICIAL_RUNTIME' as const,
            },
          }
        : {}),
      ...(c.install?.trade ? { trade: { workerRole: c.roles.worker } } : {}),
      ...(industryContext
        ? {
            industry: {
              sourceContext: industryContext,
              ...(c.install?.industryUtilities
                ? {
                    utilityPreparation: {
                      repositoryRoot: input.repositoryRoot,
                      startupSeed: seed,
                      ...(rentSource
                        ? { startupBeneficialHousingRentSource: rentSource }
                        : {}),
                    },
                  }
                : {}),
              ...(pools.industryPublication
                ? {
                    publicationDatabase: new PostgresSqlDatabase(
                      pools.industryPublication,
                    ),
                  }
                : {}),
            },
          }
        : {}),
      ...(c.install?.industryLabour || c.install?.industry
        ? { industryLabour: { enabled: true as const } }
        : {}),
      ...(c.beneficialRent
        ? {
            beneficialRent: {
              workerRole: c.roles.worker,
              clockBindingRef: c.beneficialRent.clockBindingRef,
            },
          }
        : {}),
    });
    proofExposedToOwner = rentSource !== undefined;
    node = await startRegisteredPostwarOfficeNodeBootstrap({
      binding,
      ...(season1AdminLaunch
        ? {
            season1ClockReadback: async () =>
              clockSource.transaction(async (tx) => {
                const found = await tx.query<{
                  scheduler_bytes: string;
                  scheduler_sha256: string;
                  anchor_real: string;
                  receipt_id: string;
                  receipt_sha256: string;
                }>('select * from world_v2.read_season1_runtime_clock($1,$2)', [
                  seed.worldId,
                  c.executionRegistrationRef,
                ]);
                if (found.rows.length === 0) return null;
                if (found.rows.length !== 1)
                  throw Error('SEASON1_CLOCK_RECEIPT_CARDINALITY');
                const row = found.rows[0]!;
                if (
                  createHash('sha256')
                    .update(row.scheduler_bytes)
                    .digest('hex') !== row.scheduler_sha256 ||
                  restoreSimulationSchedulerState(row.scheduler_bytes)
                    .seasonStatus !== 'RUNNING' ||
                  !/^[a-f0-9]{64}$/u.test(row.receipt_sha256)
                )
                  throw Error('SEASON1_CLOCK_ORIGINAL_INVALID');
                return {
                  id: row.receipt_id,
                  sha256: row.receipt_sha256,
                  committedAt: row.anchor_real,
                };
              }),
          }
        : {}),
      ...(input.commandRecoveryRequired
        ? { commandRecoveryRequired: input.commandRecoveryRequired }
        : {}),
      api: {
        ...season1,
        ...(season1AdminLaunch ? { season1AdminLaunch } : {}),
        environment: c.environment,
        host: '0.0.0.0',
        port: c.port,
        shutdownGraceMs: 5000,
      },
      social: {
        environment: c.environment,
        boundedReadPool: pools.read,
        intakePool: pools.intake,
        sourcePool: pools.source,
        workerPool: pools.worker,
        boundedReaderRole: c.read.readerRole,
        sourceReaderRole: c.roles.source,
        intakeRole: c.roles.intake,
        workerRole: c.roles.worker,
        authorizationPublisherRole: c.read.authorizationPublisherRole,
        workerId: c.workerId,
        openingAdoption,
        admittedWorldPins: c.read.admittedWorldPins,
        modelVersion: c.read.modelVersion,
        auth: c.read.auth,
        clock,
        resolveActorId,
        allowedOrigins: c.read.routeOptions.allowedOrigins,
      },
      socialStartupSeed: seed,
      ...(rentSource
        ? { socialStartupBeneficialHousingRentSource: rentSource }
        : {}),
      treasuryFxPreparation: {
        seed,
        policyBytes,
        userReceiptBytes,
        ...(rentSource
          ? { startupBeneficialHousingRentSource: rentSource }
          : {}),
      },
      read: c.read,
      financeAllowedOrigins: c.read.routeOptions.allowedOrigins,
    });
    const started = node,
      shared = binding;
    const launchBinding = {
      environment: c.environment,
      projectRef: c.read.auth.projectRef,
      expectedIssuer: c.read.auth.expectedIssuer,
      productionProjectRef:
        input.environment.WORLD_LAUNCH_PRODUCTION_PROJECT_REF,
      configurationSha256: createHash('sha256')
        .update(configurationText)
        .digest('hex'),
      buildRevision: input.environment.ECONMIND_REGISTERED_NODE_REVISION,
      serviceKey: input.environment.WORLD_LAUNCH_SUPABASE_SERVER_KEY,
      scope: {
        worldId: seed.worldId,
        seedFileSha256: c.seedFileSha256,
        admissionRef: c.read.admittedWorldPins.admissionRef,
        modelVersion: c.read.modelVersion,
        registrationRef: c.executionRegistrationRef,
      },
    };
    const configured = Object.freeze({
      ...started,
      workerId: c.workerId,
      registrationRef: c.executionRegistrationRef,
      ready: () => !closing && started.ready(),
      publishLaunchCheck(signal: AbortSignal) {
        if (closing) throw Error('CONFIGURED_NODE_NOT_READY');
        return publishRegisteredNodeLaunchCheck({
          ...launchBinding,
          signal,
          checkDatabase: async () => {
            const readiness = await fetch(
              `http://127.0.0.1:${started.port}/readyz`,
              {
                redirect: 'error',
                signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
              },
            );
            await readiness.body?.cancel();
            if (!readiness.ok || !started.ready() || closing) return false;
            await pools.read.query('select 1');
            return !closing;
          },
          checkRegistration: async () => {
            await assertProductionFinanceExecutionCurrent(server);
            return !closing;
          },
        });
      },
      verifyLaunchDecision(
        pin: Readonly<{ evidenceSha256: string; checkedAt: string }>,
        signal: AbortSignal,
      ) {
        if (closing || !started.ready())
          throw Error('CONFIGURED_NODE_NOT_READY');
        return readRegisteredNodeLaunchDecision({
          ...launchBinding,
          expectedOperatorId:
            input.environment.WORLD_LAUNCH_EXPECTED_OPERATOR_ID,
          pin,
          signal,
          checkRegistration: async () => {
            await assertProductionFinanceExecutionCurrent(server);
            return !closing && started.ready();
          },
        });
      },
      async readContinuousRentFrontier(
        head: Readonly<{
          revision: string;
          factSha256: string;
          simTime: string;
        }>,
      ) {
        const rent =
          readPostwarFinanceSocialRuntimeBinding(shared).beneficialRent;
        if (closing || !started.ready() || !input.continuousWorker || !rent)
          throw Error('CONFIGURED_CONTINUOUS_RENT_FRONTIER_NOT_READY');
        return rent.readContinuousRentFrontier(head);
      },
      async publishContinuousSocialMatch(
        scope: Readonly<{ countryId: string; planCommandId: string }>,
      ) {
        if (
          closing ||
          !started.ready() ||
          !input.continuousWorker ||
          !pools.socialPublication ||
          !source
        )
          throw Error('CONFIGURED_CONTINUOUS_SOCIAL_PUBLISHER_NOT_READY');
        const stamp = await clockSource.query<{ observed: string }>(
          `select to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') observed`,
        );
        const observed = stamp.rows[0]?.observed;
        if (stamp.rows.length !== 1 || typeof observed !== 'string')
          throw Error('CONFIGURED_CONTINUOUS_SOCIAL_OBSERVATION_REQUIRED');
        return publishPostwarMixedSocialMatchDue({
          socialConnection: source,
          publisherDatabase: new PostgresSqlDatabase(pools.socialPublication),
          worldId: seed.worldId,
          countryId: scope.countryId,
          planCommandId: scope.planCommandId,
          workerRole: c.roles.worker,
          observedAtReal: observed,
        });
      },
      publishDueIndustryWork(
        scope: Readonly<{
          countryId: string;
          facilityId: string;
          runId: string;
        }>,
      ): ReturnType<
        PostwarFinanceSocialRuntimeConnection['publishDueIndustryWork']
      > {
        if (closing || !started.ready())
          throw Error('CONFIGURED_NODE_NOT_READY');
        return shared.publishDueIndustryWork(scope);
      },
      publishIndustryWaterGrant(
        scope: Readonly<{
          countryId: string;
          facilityId: string;
          runId: string;
        }>,
      ): ReturnType<
        PostwarFinanceSocialRuntimeConnection['publishIndustryWaterGrant']
      > {
        if (closing || !started.ready())
          throw Error('CONFIGURED_NODE_NOT_READY');
        return shared.publishIndustryWaterGrant(scope);
      },
      publishIndustryDueWage(
        scope: Readonly<{
          countryId: string;
          facilityId: string;
          runId: string;
        }>,
      ): ReturnType<
        PostwarFinanceSocialRuntimeConnection['publishIndustryDueWage']
      > {
        if (closing || !started.ready())
          throw Error('CONFIGURED_NODE_NOT_READY');
        return shared.publishIndustryDueWage(scope);
      },
      shutdown,
    });
    issuedConfiguredNodeServices.add(configured);
    return configured;
  } catch (error) {
    const cleanupErrors: unknown[] = [];
    try {
      await shutdown();
    } catch (cleanup) {
      cleanupErrors.push(cleanup);
    }
    if (cleanupErrors.length)
      throw new AggregateError(
        [error, ...cleanupErrors],
        'CONFIGURED_NODE_STARTUP_AND_CLEANUP_FAILED',
        { cause: error },
      );
    throw error;
  }
}

export type ConfiguredRegisteredNodeService = Awaited<
  ReturnType<typeof startConfiguredRegisteredNodeService>
>;
export function isConfiguredRegisteredNodeService(
  value: unknown,
): value is ConfiguredRegisteredNodeService {
  return (
    typeof value === 'object' &&
    value !== null &&
    issuedConfiguredNodeServices.has(value)
  );
}
