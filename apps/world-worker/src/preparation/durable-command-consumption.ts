import { INDUSTRY_UTILITY_COMMANDS } from '@econmind/core/industry-utility-execution';
import {
  isPostwarIndustryUtilityRuntime,
  isPostwarIndustryWaterGrantCommand,
  isPreparedPostwarIndustryUtilityRuntime,
} from '../persistence/postwar-industry-utility-runtime.js';
import {
  isPostwarIndustryLogisticsRuntime,
  isPreparedPostwarIndustryLogisticsRuntime,
} from '../persistence/postwar-industry-logistics-runtime.js';
import { INDUSTRY_OPERATING_WAGE_COMMAND } from '@econmind/core/industry-operating-wage-payment';
import { isPostwarIndustryOperatingWageRuntime } from '../persistence/postwar-industry-operating-wage-runtime.js';
import { INDUSTRY_FIRST_DAY_WORK_COMMAND } from '@econmind/core/industry-first-day-work';
import { isPostwarIndustryWorkRuntime } from '../persistence/postwar-industry-work-runtime.js';
import {
  INDUSTRY_RUN_SCHEDULE_COMMAND,
  INDUSTRY_UTILISATION_TARGET_COMMAND,
} from '@econmind/core/industry-first-day-work';
import { isPostwarIndustryRunRuntime } from '../persistence/postwar-industry-run-runtime.js';
import { BENEFICIAL_HOUSING_RENT_COMMAND } from '@econmind/core';
import {
  isPostwarBeneficialHousingRentRuntime,
  type PostwarBeneficialHousingRentRuntime,
  readIsolatedBeneficialRentDueCommitPort,
  readPostwarBeneficialHousingRentRuntimeResources,
} from '../persistence/postwar-beneficial-housing-rent-runtime.js';
import { createHash } from 'node:crypto';
import { CENTRAL_BANK_OMO_COMMAND } from '@econmind/core';
import { isPostwarCentralBankOmoRuntime } from '../persistence/postwar-central-bank-omo-runtime.js';
import { isPostwarNarrowTradeReservationRuntime } from './postwar-narrow-trade-reservation-candidate.js';
import { isPostwarNarrowTradeAutomaticRuntime } from './postwar-narrow-trade-shipment-delivery-candidates.js';
import { isPostwarNarrowTradeCurrentSource } from '../persistence/postwar-narrow-trade-current-source.js';
import { readFinalReceiptFrom } from '../persistence/atomic-transition-repository.js';
import {
  reserveRegisteredWorldFiniteConsumer,
  releaseRegisteredWorldFiniteConsumer,
} from '../time/registered-world-execution-state.js';
import {
  DOMAIN_ERROR_CODES,
  DomainError,
  SimTime,
  SOCIAL_JOB_MATCH_DUE_COMMAND,
  CAPTAIN_POLITICAL_CAPITAL_COMMAND,
  SOCIAL_POSITION_OFFER_CREATE_COMMAND,
  SOCIAL_EMPLOYMENT_SERVICE_CREATE_COMMAND,
  SOCIAL_LABOUR_PROGRAMME_CREATE_COMMAND,
  SOCIAL_LABOUR_PROGRAMME_APPLY_COMMAND,
  SOCIAL_EMPLOYMENT_SERVICE_PLAN_COMMAND,
  canonicalSerialize,
  commandId,
  parseWorldWriterLease,
  workerId,
  worldId,
  type CanonicalCommand,
  type DomainErrorCode,
  type FinalCommandReceipt,
  type Sha256Hex,
} from '@econmind/core';

import { createAuthoritativeWorkerExecution } from '../authoritative-execution.js';
import { DurableV08LedgerLineageReader } from '../persistence/durable-v08-ledger-lineage-reader.js';
import { PostgresTransactionError } from '../persistence/postgres-sql-database.js';
import { createSqlNarrowTreasuryGcuDeliveryCandidateFactory } from '../persistence/sql-narrow-treasury-gcu-delivery-preparation-source.js';
import { createSqlNarrowTreasuryGcuShipmentCandidateFactory } from '../persistence/sql-narrow-treasury-gcu-shipment-preparation-source.js';
import type { SqlDatabase, SqlExecutor } from '../persistence/sql-database.js';
import { createLocalNarrowReservationWorker } from './local-narrow-reservation-worker.js';
import {
  authorizeManualOfficeCommand,
  createManualOfficeCommandComposition,
  isManualOfficeSourceMissing,
  manualOfficeCapability,
  type ManualOfficeRuntimeReaders,
} from './manual-office-command-composition.js';
import type { AuthorizedOfficeContext } from '@econmind/core';
import {
  FINANCE_BUDGET_APPROPRIATION_COMMAND,
  POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND,
} from '@econmind/core/authenticated-office-command-contract';
import {
  readPostwarTreasuryFxSourceBinding,
  type PostwarTreasuryFxSourceBinding,
} from '../runtime-preparation/postwar-treasury-fx-runtime-connection.js';
import { isFinanceBudgetNativeCommitGuard } from '../persistence/postgres-finance-budget-custody.js';
import { validateManualOfficeCommandIntent } from '../intake/manual-office-command-intent.js';
import { isPostwarSocialMatchSourceCommitProtectionPort } from '../persistence/postwar-social-match-runtime.js';
import { isPostwarCaptainSourceCommitProtectionPort } from '../persistence/postwar-captain-runtime.js';
import { isPreparedPostwarSocialRuntimeConnection } from '../runtime-preparation/social-runtime-connection.js';

import {
  registeredFinanceCommandHostDependencies,
  productionFinanceCommandExecutionBlocker,
  assertProductionFinanceExecutionCurrent,
  type ServerCommandHostBinding,
} from '../runtime-preparation/production-world-command-host.js';
import {
  readFinanceSocialSourceBinding,
  type FinanceSocialSourceBinding,
} from '../runtime-preparation/finance-social-runtime-connection.js';

export const DURABLE_COMMAND_CONSUMPTION_STATUS =
  'PREPARATION_ONLY_NOT_RUNTIME_ACCEPTANCE' as const;

export type DurableConsumptionLifecycle =
  'PREPARED' | 'READY' | 'STOPPING' | 'STOPPED' | 'FAULTED';

/** Same server-owned clock port used by the existing Reservation Worker. */
export type DurableConsumptionClock = Parameters<
  typeof createLocalNarrowReservationWorker
>[0]['clock'];

export type DurableConsumptionStep =
  | Readonly<{ status: 'IDLE' }>
  | Readonly<{
      status: 'BLOCKED';
      reason: string;
      commandId: string | null;
      domainCode?: DomainErrorCode;
      detail?: string;
    }>
  | Readonly<{
      status: 'PROCESSED';
      commandId: string;
      source: 'NEW_FINAL' | 'EXISTING_FINAL';
      receipt: FinalCommandReceipt;
    }>
  | Readonly<{
      status: 'FAILED';
      reason: 'OPERATIONAL_FAILURE_REQUIRES_RECOVERY';
      commandId: string | null;
    }>;

interface QueueRow {
  readonly command_id: string;
  readonly authority_kind: string;
  readonly queue_state: string;
  readonly available_at_sim_time: string;
  readonly claimed_by: string | null;
  readonly claim_fencing_token: string | null;
}

interface LeaseRow {
  readonly world_id: string;
  readonly holder_id: string;
  readonly fencing_token: string;
  readonly acquired_at_real: Date | string;
  readonly renewed_at_real: Date | string;
  readonly lease_expires_at_real: Date | string;
}

function invalid(message: string): never {
  throw new DomainError(
    DOMAIN_ERROR_CODES.TRANSITION_EVIDENCE_INVALID,
    message,
  );
}

function timestamp(value: Date | string): string {
  const text = value instanceof Date ? value.toISOString() : value;
  if (
    typeof text !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(text) ||
    !Number.isFinite(Date.parse(text)) ||
    new Date(text).toISOString() !== text
  )
    invalid('Worker requires canonical server-held real time');
  return text;
}

function blocked(
  reason: string,
  commandId: string | null = null,
): DurableConsumptionStep {
  return Object.freeze({ status: 'BLOCKED', reason, commandId });
}

function domainFailure(error: unknown): DomainError | null {
  if (error instanceof DomainError) return error;
  // Only a confirmed rollback can expose a semantic denial safely. An unknown
  // COMMIT/rollback outcome is operational, even if its cause is a DomainError.
  if (
    error instanceof PostgresTransactionError &&
    error.outcome === 'ROLLED_BACK' &&
    error.cause instanceof DomainError
  )
    return error.cause;
  return null;
}

/**
 * Worker-only, non-activated composition. No HTTP body, economic callback,
 * supplied command/ledger, polling loop, lease takeover or clock advancement.
 * The host must bind an admitted server clock and existing SQL database.
 */
type DurableConsumptionInput = {
  readonly database: SqlDatabase;
  readonly environment: NodeJS.ProcessEnv;
  readonly workerId: string;
  readonly worldId: string;
  readonly sha256Hex: Sha256Hex;
  readonly clock: DurableConsumptionClock | null;
  /** Trusted server constructors only; absent sources never enable a family. */
  readonly officeReaders?: ManualOfficeRuntimeReaders;
};
const isolatedRentConsumerOwners = new Map<string, object>();
const FINANCE_SOCIAL_COMMAND_FAMILIES: ReadonlySet<string> = new Set([
  FINANCE_BUDGET_APPROPRIATION_COMMAND,
  SOCIAL_POSITION_OFFER_CREATE_COMMAND,
  SOCIAL_EMPLOYMENT_SERVICE_CREATE_COMMAND,
  SOCIAL_LABOUR_PROGRAMME_CREATE_COMMAND,
  SOCIAL_LABOUR_PROGRAMME_APPLY_COMMAND,
  SOCIAL_EMPLOYMENT_SERVICE_PLAN_COMMAND,
  SOCIAL_JOB_MATCH_DUE_COMMAND,
]);
export function assertLocalPreparationEnvironment(
  environment: NodeJS.ProcessEnv,
) {
  if (!['local', 'ci'].includes(environment.ECONMIND_ENV ?? ''))
    invalid('Durable command preparation is local/CI only');
  for (const [name, value] of Object.entries(environment)) {
    if (
      value &&
      (/^(?:VITE_)?SUPABASE_/u.test(name) ||
        name === 'WORLD_DATABASE_URL' ||
        name === 'DATABASE_URL')
    )
      invalid(
        'Production connection configuration is forbidden in preparation',
      );
  }
}
export function createDurableCommandConsumptionPreparation(
  input: DurableConsumptionInput,
) {
  assertLocalPreparationEnvironment(input.environment);
  return createDurableCommandConsumer(input, null);
}
/** One finite FIFO consumer for an isolated rent publication. Its world, role,
 * clock and database all come from the same live runtime. */
export function createIsolatedBeneficialRentConsumptionPreparation(input: {
  readonly worldId: string;
  readonly commandId: string;
  readonly runtime: Readonly<PostwarBeneficialHousingRentRuntime>;
  readonly environment: NodeJS.ProcessEnv;
}) {
  assertLocalPreparationEnvironment(input.environment);
  const source = readPostwarBeneficialHousingRentRuntimeResources(
    input.runtime,
    input.worldId,
  );
  if (!source.isolated) invalid('Isolated rent source required');
  return createDurableCommandConsumer(
    {
      worldId: source.worldId,
      workerId: source.workerId,
      database: source.database,
      clock: source.clock,
      sha256Hex: (bytes) => createHash('sha256').update(bytes).digest('hex'),
      environment: input.environment,
      officeReaders: { beneficialHousingRent: input.runtime },
    },
    null,
    { isolatedRentCommandId: commandId(input.commandId) },
  );
}
/** Fixed private issuer only. No caller source registry, candidate or readiness flag.
 * Unsupported families remain at the actual global queue head. */
export function createTreasuryFxCommandConsumptionPreparation(
  binding: PostwarTreasuryFxSourceBinding,
) {
  const fixed = readPostwarTreasuryFxSourceBinding(binding);
  assertLocalPreparationEnvironment(fixed.environment);
  return createDurableCommandConsumer(
    {
      database: fixed.workerDatabase,
      workerId: fixed.workerId,
      worldId: fixed.worldId,
      clock: fixed.clock,
      sha256Hex: fixed.sha256Hex,
      environment: fixed.environment,
      officeReaders: fixed.readers,
    },
    null,
    'LEGACY_GENERIC',
    binding,
  );
}
/** Fixed finite local/CI composition only. No caller readers, allowlist,
 * candidate callback, role grant, Clock startup or new consumer authority.
 * The private combined issuer owns exact DB/pool/world/worker identities. */
export function createFinanceSocialCommandConsumptionPreparation(
  binding: FinanceSocialSourceBinding,
) {
  const d = readFinanceSocialSourceBinding(binding);
  if (!d.formalBinding) assertLocalPreparationEnvironment(d.environment);
  return createDurableCommandConsumer(
    {
      database: d.database,
      workerId: d.workerId,
      worldId: d.worldId,
      clock: d.clock,
      sha256Hex: d.sha256Hex,
      environment: d.environment,
      officeReaders: d.readers,
    },
    d.formalBinding,
    d.readers.treasuryFx ? 'FINANCE_SOCIAL_FX' : 'FINANCE_SOCIAL',
    null,
    binding,
  );
}
/** Explicit finite server composition. No environment substitution, loop,
 * lease acquisition or Clock construction. Missing formal originals deny first. */
export function createProductionFinanceCommandConsumption(
  binding: ServerCommandHostBinding,
) {
  const d = registeredFinanceCommandHostDependencies(binding);
  if (d.sharedSourceBinding)
    throw Error('FORMAL_SHARED_SINGLE_CONSUMER_REQUIRED');
  return createDurableCommandConsumer(
    {
      database: d.workerDatabase,
      environment: Object.freeze({}),
      workerId: d.workerId,
      worldId: d.worldId,
      sha256Hex: (bytes) => createHash('sha256').update(bytes).digest('hex'),
      clock: d.clock,
      officeReaders: { financeBudget: d.readers.financeBudget! },
    },
    binding,
  );
}
function createDurableCommandConsumer(
  input: DurableConsumptionInput,
  serverBinding: ServerCommandHostBinding | null,
  familyBoundary:
    | 'LEGACY_GENERIC'
    | Readonly<{ isolatedRentCommandId: string }>
    | 'FINANCE_SOCIAL'
    | 'FINANCE_SOCIAL_FX' = 'LEGACY_GENERIC',
  treasuryFxBinding: PostwarTreasuryFxSourceBinding | null = null,
  financeSocialBinding: FinanceSocialSourceBinding | null = null,
) {
  const isolatedRentCommandId =
    typeof familyBoundary === 'object'
      ? familyBoundary.isolatedRentCommandId
      : null;
  const world = worldId(input.worldId);
  const holder = workerId(input.workerId);
  const clock = input.clock;
  const officeReaders = Object.freeze({ ...input.officeReaders });
  const lineage = new DurableV08LedgerLineageReader(input);
  const delivery =
    serverBinding || treasuryFxBinding || familyBoundary !== 'LEGACY_GENERIC'
      ? null
      : createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: createSqlNarrowTreasuryGcuDeliveryCandidateFactory({
            database: input.database,
            workerId: holder,
            sha256Hex: input.sha256Hex,
          }),
        });
  const shipment =
    serverBinding || treasuryFxBinding || familyBoundary !== 'LEGACY_GENERIC'
      ? null
      : createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: createSqlNarrowTreasuryGcuShipmentCandidateFactory({
            database: input.database,
            workerId: holder,
            sha256Hex: input.sha256Hex,
          }),
        });
  const reservation =
    clock === null ||
    serverBinding !== null ||
    treasuryFxBinding !== null ||
    familyBoundary !== 'LEGACY_GENERIC'
      ? null
      : createLocalNarrowReservationWorker({
          ...input,
          workerId: holder,
          clock,
        });
  let lifecycle: DurableConsumptionLifecycle = 'PREPARED';
  let active: Promise<DurableConsumptionStep> | null = null;
  let stopping: Promise<void> | null = null;

  async function leaseFrom(transaction: SqlExecutor, at: string) {
    const result = await transaction.query<LeaseRow>(
      `select world_id, holder_id, fencing_token::text,
              acquired_at_real, renewed_at_real, lease_expires_at_real
         from world_v2.world_writer_lease
        where world_id=$1 and holder_id=$2 and lease_expires_at_real>$3::timestamptz
        for share`,
      [world, holder, at],
    );
    const row = result.rows[0];
    if (!row || result.rows.length !== 1)
      invalid(
        'Existing active writer lease is required; no acquisition fallback',
      );
    return parseWorldWriterLease({
      schemaVersion: 'world-writer-lease-v1',
      worldId: row.world_id,
      holderId: row.holder_id,
      fencingToken: row.fencing_token,
      acquiredAtReal: timestamp(row.acquired_at_real),
      renewedAtReal: timestamp(row.renewed_at_real),
      expiresAtReal: timestamp(row.lease_expires_at_real),
    });
  }

  async function checkSource(
    transaction: SqlExecutor,
    command: CanonicalCommand,
    at: string,
  ) {
    const lease = await leaseFrom(transaction, at);
    if (
      lease.worldId !== world ||
      lease.holderId !== holder ||
      lease.expiresAtReal <= at
    )
      invalid('Active lease does not bind this Worker and World');
    const snapshot = await lineage.rebuildFrom(transaction, world);
    if (command.expectedWorldVersion !== snapshot.headWorldVersion) {
      throw new DomainError(
        DOMAIN_ERROR_CODES.VERSION_MISMATCH,
        'Queued Command expected WorldVersion is stale',
      );
    }
    return lease;
  }

  async function claimAutomatic(
    command: CanonicalCommand,
    at: string,
    simTime: SimTime,
  ) {
    const isUtilityGrant =
      financeSocialBinding !== null &&
      command.commandType === INDUSTRY_UTILITY_COMMANDS.WATER &&
      command.officeId === null &&
      isPostwarIndustryUtilityRuntime(officeReaders.industryUtility) &&
      isPreparedPostwarIndustryUtilityRuntime(officeReaders.industryUtility) &&
      officeReaders.industryUtility.database === input.database &&
      officeReaders.industryUtility.worldId === world &&
      isPostwarIndustryWaterGrantCommand(command);
    if (
      command.commandType !== 'CORE_GOODS_SHIPMENT_V1' &&
      command.commandType !== 'CORE_GOODS_DELIVERY_V1' &&
      !(
        command.commandType === INDUSTRY_OPERATING_WAGE_COMMAND &&
        isPostwarIndustryOperatingWageRuntime(
          officeReaders.industryOperatingWage,
        )
      ) &&
      !(
        command.commandType === INDUSTRY_FIRST_DAY_WORK_COMMAND &&
        isPostwarIndustryWorkRuntime(officeReaders.industryWork)
      ) &&
      !isUtilityGrant &&
      !(
        command.commandType === BENEFICIAL_HOUSING_RENT_COMMAND &&
        isPostwarBeneficialHousingRentRuntime(
          officeReaders.beneficialHousingRent,
        )
      ) &&
      !(
        command.commandType === SOCIAL_JOB_MATCH_DUE_COMMAND &&
        isPostwarSocialMatchSourceCommitProtectionPort(
          officeReaders.socialMatch?.sourceCommitProtectionPort,
        )
      )
    )
      invalid('Only a fixed automatic source may use this claim path');
    const label =
      command.commandType === 'CORE_GOODS_SHIPMENT_V1'
        ? 'Shipment'
        : isUtilityGrant
          ? 'Water grant'
          : command.commandType === SOCIAL_JOB_MATCH_DUE_COMMAND
            ? 'Social MATCH'
            : command.commandType === BENEFICIAL_HOUSING_RENT_COMMAND
              ? 'Beneficial rent'
              : 'Delivery';
    const tradeSource =
      financeSocialBinding !== null &&
      (command.commandType === 'CORE_GOODS_SHIPMENT_V1' ||
        command.commandType === 'CORE_GOODS_DELIVERY_V1')
        ? officeReaders.tradeSource
        : undefined;
    return input.database.transaction(async (transaction) => {
      // Follow atomic/intake submission-before-lease/head lock order. Never
      // take the queue lock in the selector and then wait for a submission.
      const durable = await lineage.readCommandForClaimFrom(
        transaction,
        world,
        command.commandId,
      );
      if (canonicalSerialize(durable) !== canonicalSerialize(command))
        invalid(`${label} differs from durable canonical Command`);
      // Recover a FINAL visible in the shared REPEATABLE READ snapshot before
      // checking the head. Later serialization conflicts still stop this step.
      if (tradeSource) {
        const final = await readFinalReceiptFrom(transaction, durable);
        if (final) return final;
      }
      // Fixed prepared sources validate the complete prefix before claim and
      // again under held guards at Atomic's cutoff. Their queue claim needs
      // the actual lease/head, never a cold seed rebuild. Goods retain their
      // existing lineage source protocol.
      const fixedPreparedSource =
        isUtilityGrant ||
        command.commandType === SOCIAL_JOB_MATCH_DUE_COMMAND ||
        command.commandType === BENEFICIAL_HOUSING_RENT_COMMAND ||
        command.commandType === INDUSTRY_FIRST_DAY_WORK_COMMAND ||
        command.commandType === INDUSTRY_OPERATING_WAGE_COMMAND;
      const lease = fixedPreparedSource
        ? await leaseFrom(transaction, at)
        : await checkSource(transaction, durable, at);
      if (fixedPreparedSource) {
        const head = await transaction.query<{ world_version: string }>(
          'select world_version::text from world_v2.world_head where world_id=$1 for share',
          [world],
        );
        if (
          lease.worldId !== world ||
          lease.holderId !== holder ||
          lease.expiresAtReal <= at ||
          head.rows.length !== 1 ||
          head.rows[0]?.world_version !== command.expectedWorldVersion
        )
          invalid(
            `${label} claim requires its exact active lease and current head`,
          );
      }
      const queue = await transaction.query<QueueRow>(
        `select command_id, authority_kind, queue_state, available_at_sim_time::text,
                claimed_by, claim_fencing_token::text
           from world_v2.command_queue where world_id=$1 and command_id=$2 for update`,
        [world, command.commandId],
      );
      const row = queue.rows[0];
      if (
        !row ||
        queue.rows.length !== 1 ||
        row.authority_kind !== 'VERSIONED_AUTOMATIC' ||
        SimTime.fromTicks(row.available_at_sim_time).ticks > simTime.ticks
      )
        invalid(`${label} is not an automatic due durable queue member`);
      // Both Trade source readers require a live CLAIMED row. Verify it on
      // this same executor so any refusal rolls back a new claim and attempt.
      const verifyTradeClaim = async () => {
        if (tradeSource)
          await tradeSource.inspectAutomaticFrom(transaction, {
            command: durable,
            workerId: holder,
            observedAtReal: at,
          });
      };
      if (row.queue_state === 'CLAIMED') {
        if (
          row.claimed_by !== holder ||
          row.claim_fencing_token !== lease.fencingToken
        )
          invalid(
            'Claim belongs to another holder/fence; reviewed recovery is required',
          );
        await verifyTradeClaim();
        return;
      }
      if (row.queue_state !== 'PENDING')
        invalid(`${label} queue is not executable`);
      const recoverySource =
        isolatedRentCommandId === command.commandId
          ? officeReaders.beneficialHousingRent?.assertRecoveryPublicationFrom
          : undefined;
      if (recoverySource) await recoverySource(transaction, command);
      const updated = await transaction.query(
        `update world_v2.command_queue
            set queue_state='CLAIMED', claimed_by=$3, claimed_at_real=$4::timestamptz,
                claim_fencing_token=$5::bigint, attempt_count=attempt_count+1
          where world_id=$1 and command_id=$2 and queue_state='PENDING'
          ${
            recoverySource
              ? `and exists (select 1 from world_v2.world_writer_lease l
              where l.world_id=$1 and l.holder_id=$3 and l.fencing_token=$5::bigint
              and l.renewed_at_real<=clock_timestamp() and l.lease_expires_at_real>clock_timestamp())`
              : ''
          }`,
        [world, command.commandId, holder, at, lease.fencingToken],
      );
      if (updated.rowCount !== 1)
        invalid(`${label} claim must update exactly one durable row`);
      await verifyTradeClaim();
    });
  }

  async function claimManual(
    command: CanonicalCommand,
    authorization: AuthorizedOfficeContext,
    at: string,
    simTime: SimTime,
  ) {
    await input.database.transaction(async (transaction) => {
      const durable = await lineage.readCommandForClaimFrom(
        transaction,
        world,
        command.commandId,
      );
      if (canonicalSerialize(durable) !== canonicalSerialize(command))
        invalid('Manual command differs from durable submission');
      const lease = await leaseFrom(transaction, at);
      const head = await transaction.query<{ world_version: string }>(
        'select world_version::text from world_v2.world_head where world_id=$1 for share',
        [world],
      );
      if (
        head.rows.length !== 1 ||
        head.rows[0]?.world_version !== command.expectedWorldVersion
      )
        throw new DomainError(
          DOMAIN_ERROR_CODES.VERSION_MISMATCH,
          'Manual claim expected WorldVersion changed',
        );
      const current = await transaction.query<{
        team_id: string;
        authorization_version: string;
      }>(
        `select team_id,authorization_version from world_v2.current_commit_authorization
         where world_id=$1 and auth_subject=$2::uuid and country_id=$3 and office_id=$4
           and capability=$5 and active for share`,
        [
          world,
          command.authSubject,
          command.countryId,
          command.officeId,
          authorization.capability,
        ],
      );
      if (
        current.rows.length !== 1 ||
        current.rows[0]?.team_id !== authorization.teamId ||
        current.rows[0]?.authorization_version !==
          authorization.authorizationVersion
      )
        throw new DomainError(
          DOMAIN_ERROR_CODES.AUTHORIZATION_DENIED,
          'Manual claim current capability/revision changed',
        );
      const queued = await transaction.query<QueueRow>(
        `select command_id,authority_kind,queue_state,available_at_sim_time::text,claimed_by,claim_fencing_token::text
         from world_v2.command_queue where world_id=$1 and command_id=$2 for update`,
        [world, command.commandId],
      );
      const row = queued.rows[0];
      if (
        queued.rows.length !== 1 ||
        !row ||
        row.authority_kind !== 'DISCRETIONARY_USER' ||
        SimTime.fromTicks(row.available_at_sim_time).ticks > simTime.ticks ||
        command.simTime.ticks > simTime.ticks
      )
        invalid(
          'Manual command must be the same discretionary due queue member',
        );
      if (row.queue_state === 'CLAIMED') {
        if (
          row.claimed_by !== holder ||
          row.claim_fencing_token !== lease.fencingToken
        )
          invalid('Manual claim requires reviewed holder/fence recovery');
        return;
      }
      if (row.queue_state !== 'PENDING')
        invalid('Manual queue is not executable');
      const result = await transaction.query(
        `update world_v2.command_queue set queue_state='CLAIMED',claimed_by=$3,claimed_at_real=$4::timestamptz,
          claim_fencing_token=$5::bigint,attempt_count=attempt_count+1
         where world_id=$1 and command_id=$2 and queue_state='PENDING'`,
        [world, command.commandId, holder, at, lease.fencingToken],
      );
      if (result.rowCount !== 1)
        invalid('Manual claim must update exactly one durable row');
    });
  }

  async function step(): Promise<DurableConsumptionStep> {
    if (serverBinding) {
      const reason = productionFinanceCommandExecutionBlocker(serverBinding);
      if (reason) return blocked(reason);
      try {
        await assertProductionFinanceExecutionCurrent(serverBinding);
      } catch {
        return blocked('FORMAL_EXECUTION_CURRENT_REGISTRATION_REQUIRED');
      }
    }
    if (clock === null) return blocked('SERVER_CLOCK_NOT_BOUND');
    let selectedId: string | null = null;
    try {
      if (treasuryFxBinding)
        readPostwarTreasuryFxSourceBinding(treasuryFxBinding);
      const at = timestamp(clock.nowReal());
      const simTime = SimTime.fromTicks(await clock.simTime(world));
      const selected = await input.database.transaction(async (transaction) => {
        const queue = await transaction.query<QueueRow>(
          `select command_id, authority_kind, queue_state, available_at_sim_time::text,
                  claimed_by, claim_fencing_token::text
             from world_v2.command_queue
            where world_id=$1 and queue_state in ('PENDING','CLAIMED')
              ${serverBinding && !financeSocialBinding ? "and command_id in(select s.command_id from world_v2.command_submission s where s.world_id=$1 and s.command_type='CORE_FINANCE_BUDGET_APPROPRIATION_V1'and s.office_id='FINANCE')" : ''}
              and available_at_sim_time <= $2::bigint
            order by command_queue.available_at_sim_time, priority_rank, command_id limit 1`,
          [world, simTime.toCanonicalValue()],
        );
        const row = queue.rows[0];
        if (!row) return null;
        if (queue.rows.length !== 1)
          invalid('Bounded selector returned multiple Commands');
        selectedId = row.command_id;
        const command = await lineage.readCommandFrom(
          transaction,
          world,
          row.command_id,
        );
        if (command.worldId !== world || command.commandId !== row.command_id)
          invalid('Queue and canonical Command identity differ');
        return { command, row };
      });
      if (selected === null) return Object.freeze({ status: 'IDLE' });
      const { command, row } = selected;
      if (
        isolatedRentCommandId !== null &&
        (command.commandType !== BENEFICIAL_HOUSING_RENT_COMMAND ||
          command.commandId !== isolatedRentCommandId)
      )
        return blocked('ISOLATED_RENT_DIFFERENT_FIFO_HEAD', command.commandId);
      // Keep the real global queue head. Never add an Office WHERE clause,
      // skip an unsupported head, alter its expected version, or invoke a
      // source/claim/legacy goods branch for an uninstalled family.
      // Only the private fixed issuer may add Captain to this same consumer.
      // A structural reader/guard or another generic consumer is insufficient.
      const captainInstalled =
        financeSocialBinding !== null &&
        command.commandType === CAPTAIN_POLITICAL_CAPITAL_COMMAND &&
        isPostwarCaptainSourceCommitProtectionPort(
          officeReaders.captainNative?.sourceCommitProtectionPort,
        );
      const centralBankInstalled =
        financeSocialBinding !== null &&
        command.commandType === CENTRAL_BANK_OMO_COMMAND &&
        isPostwarCentralBankOmoRuntime(officeReaders.centralBankNative);
      const industryWageRuntime = officeReaders.industryOperatingWage;
      const industryWageInstalled =
        financeSocialBinding !== null &&
        command.commandType === INDUSTRY_OPERATING_WAGE_COMMAND &&
        isPostwarIndustryOperatingWageRuntime(industryWageRuntime) &&
        industryWageRuntime.worldId === world;
      const industryWorkRuntime = officeReaders.industryWork;
      const industryWorkInstalled =
        financeSocialBinding !== null &&
        command.commandType === INDUSTRY_FIRST_DAY_WORK_COMMAND &&
        isPostwarIndustryWorkRuntime(industryWorkRuntime) &&
        industryWorkRuntime.database === input.database &&
        industryWorkRuntime.worldId === world;
      const industryUtilityRuntime = officeReaders.industryUtility;
      const industryUtilityInstalled =
        financeSocialBinding !== null &&
        (command.officeId === 'INDUSTRY' ||
          isPostwarIndustryWaterGrantCommand(command)) &&
        (command.commandType === INDUSTRY_UTILITY_COMMANDS.POWER ||
          command.commandType === INDUSTRY_UTILITY_COMMANDS.WATER) &&
        isPostwarIndustryUtilityRuntime(industryUtilityRuntime) &&
        industryUtilityRuntime.database === input.database &&
        industryUtilityRuntime.worldId === world;
      const industryLogisticsRuntime = officeReaders.industryLogistics;
      const industryLogisticsInstalled =
        financeSocialBinding !== null &&
        command.officeId === 'INDUSTRY' &&
        command.commandType === INDUSTRY_UTILITY_COMMANDS.LOGISTICS &&
        isPostwarIndustryLogisticsRuntime(industryLogisticsRuntime) &&
        industryLogisticsRuntime.database === input.database &&
        industryLogisticsRuntime.worldId === world;
      const industryRunInstalled =
        financeSocialBinding !== null &&
        (command.commandType === INDUSTRY_RUN_SCHEDULE_COMMAND ||
          command.commandType === INDUSTRY_UTILISATION_TARGET_COMMAND) &&
        isPostwarIndustryRunRuntime(officeReaders.industryRun) &&
        officeReaders.industryRun.database === input.database &&
        officeReaders.industryRun.worldId === world;
      const rentRuntime = officeReaders.beneficialHousingRent;
      const rentInstalled =
        (financeSocialBinding !== null || isolatedRentCommandId !== null) &&
        command.commandType === BENEFICIAL_HOUSING_RENT_COMMAND &&
        isPostwarBeneficialHousingRentRuntime(rentRuntime) &&
        readPostwarBeneficialHousingRentRuntimeResources(rentRuntime, world)
          .database === input.database &&
        readPostwarBeneficialHousingRentRuntimeResources(rentRuntime, world)
          .workerId === holder &&
        readPostwarBeneficialHousingRentRuntimeResources(rentRuntime, world)
          .clock === clock;
      const tradeInstalled =
        financeSocialBinding !== null &&
        [
          'CORE_GOODS_TRANSFER_V1',
          'CORE_GOODS_SHIPMENT_V1',
          'CORE_GOODS_DELIVERY_V1',
        ].includes(command.commandType) &&
        isPostwarNarrowTradeCurrentSource(officeReaders.tradeSource, world) &&
        isPostwarNarrowTradeReservationRuntime(
          officeReaders.tradeReservation,
        ) &&
        isPostwarNarrowTradeAutomaticRuntime(officeReaders.tradeAutomatic) &&
        officeReaders.tradeReservation.database === input.database &&
        officeReaders.tradeAutomatic.database === input.database;
      if (
        (industryUtilityInstalled &&
          !isPreparedPostwarIndustryUtilityRuntime(industryUtilityRuntime)) ||
        (industryLogisticsInstalled &&
          !isPreparedPostwarIndustryLogisticsRuntime(industryLogisticsRuntime))
      )
        return blocked(
          'FINANCE_SOCIAL_INDUSTRY_UTILITY_SOURCE_NOT_PREPARED',
          command.commandId,
        );
      if (
        captainInstalled &&
        !isPreparedPostwarSocialRuntimeConnection(
          readFinanceSocialSourceBinding(financeSocialBinding!)
            .socialConnection,
          world,
        )
      )
        return blocked(
          'FINANCE_SOCIAL_CAPTAIN_SOURCE_NOT_PREPARED',
          command.commandId,
        );
      if (
        (industryUtilityInstalled ||
          industryLogisticsInstalled ||
          centralBankInstalled ||
          tradeInstalled ||
          (rentInstalled && financeSocialBinding !== null) ||
          industryRunInstalled ||
          industryWorkInstalled ||
          industryWageInstalled) &&
        !isPreparedPostwarSocialRuntimeConnection(
          readFinanceSocialSourceBinding(financeSocialBinding!)
            .socialConnection,
          world,
        )
      )
        return blocked('FINANCE_SOCIAL_SOURCE_NOT_PREPARED', command.commandId);
      if (
        familyBoundary !== 'LEGACY_GENERIC' &&
        !captainInstalled &&
        !centralBankInstalled &&
        !tradeInstalled &&
        !rentInstalled &&
        !industryUtilityInstalled &&
        !industryLogisticsInstalled &&
        !industryRunInstalled &&
        !industryWorkInstalled &&
        !industryWageInstalled &&
        !FINANCE_SOCIAL_COMMAND_FAMILIES.has(command.commandType) &&
        !(
          familyBoundary === 'FINANCE_SOCIAL_FX' &&
          command.commandType === POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND
        )
      )
        return blocked(
          'FINANCE_SOCIAL_FAMILY_NOT_INSTALLED',
          command.commandId,
        );
      if (
        serverBinding &&
        !financeSocialBinding &&
        (command.commandType !== FINANCE_BUDGET_APPROPRIATION_COMMAND ||
          command.officeId !== 'FINANCE')
      )
        return blocked('FINITE_FINANCE_FAMILY_REQUIRED', command.commandId);
      if (
        treasuryFxBinding &&
        (command.commandType !== POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND ||
          command.officeId !== 'FINANCE')
      )
        return blocked('TREASURY_FX_FAMILY_NOT_INSTALLED', command.commandId);
      // Legacy generic Goods reservation retains its original fixed worker;
      // only the private shared installation enables the new manual branch.
      const manualCapability =
        command.commandType === 'CORE_GOODS_TRANSFER_V1' &&
        !financeSocialBinding
          ? null
          : manualOfficeCapability(command);
      const matchRuntime = officeReaders.socialMatch;
      const socialMatch =
        command.commandType === SOCIAL_JOB_MATCH_DUE_COMMAND &&
        !!matchRuntime &&
        isPostwarSocialMatchSourceCommitProtectionPort(
          matchRuntime.sourceCommitProtectionPort,
        );
      if (
        command.commandType !== 'CORE_GOODS_TRANSFER_V1' &&
        command.commandType !== 'CORE_GOODS_SHIPMENT_V1' &&
        command.commandType !== 'CORE_GOODS_DELIVERY_V1' &&
        !socialMatch &&
        !rentInstalled &&
        !industryUtilityInstalled &&
        !industryLogisticsInstalled &&
        !industryRunInstalled &&
        !industryWorkInstalled &&
        !industryWageInstalled &&
        manualCapability === null
      )
        return blocked('UNSUPPORTED_COMMAND', command.commandId);
      const isReserve = command.commandType === 'CORE_GOODS_TRANSFER_V1';
      const discretionary = isReserve || manualCapability !== null;
      if (
        row.authority_kind !==
          (discretionary ? 'DISCRETIONARY_USER' : 'VERSIONED_AUTOMATIC') ||
        (!discretionary && command.officeId !== null) ||
        command.expectedWorldVersion === null
      )
        return blocked('COMMAND_QUEUE_AUTHORITY_MISMATCH', command.commandId);
      if (
        SimTime.fromTicks(row.available_at_sim_time).ticks > simTime.ticks ||
        command.simTime.ticks > simTime.ticks
      )
        return blocked('COMMAND_NOT_DUE', command.commandId);
      if (row.queue_state === 'CLAIMED' && row.claimed_by !== holder)
        return blocked('CLAIM_REQUIRES_REVIEWED_RECOVERY', command.commandId);
      if (industryWageInstalled && industryWageRuntime) {
        const execution = createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: industryWageRuntime.candidateFactory,
          industryOperatingWageSourceCommitProtectionPort:
            industryWageRuntime.sourceCommitProtectionPort,
        });
        const existing = await execution.repository.readFinalReceipt(command);
        if (existing !== null)
          return Object.freeze({
            status: 'PROCESSED',
            commandId: command.commandId,
            source: 'EXISTING_FINAL',
            receipt: existing,
          });
        await industryWageRuntime.assertSourceBeforeClaim({
          command,
          observedAtReal: at,
        });
        await claimAutomatic(command, at, simTime);
        const result = await execution.executeQueuedCommand({
          command,
          authorityKind: 'VERSIONED_AUTOMATIC',
          commitSimTime: simTime,
          recordedAtReal: timestamp(clock.nowReal()),
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      if (industryWorkInstalled && industryWorkRuntime) {
        const execution = createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: industryWorkRuntime.candidateFactory,
          industryWorkSourceCommitProtectionPort:
            industryWorkRuntime.sourceCommitProtectionPort,
        });
        const existing = await execution.repository.readFinalReceipt(command);
        if (existing !== null)
          return Object.freeze({
            status: 'PROCESSED',
            commandId: command.commandId,
            source: 'EXISTING_FINAL',
            receipt: existing,
          });
        await claimAutomatic(command, at, simTime);
        const result = await execution.executeQueuedCommand({
          command,
          authorityKind: 'VERSIONED_AUTOMATIC',
          commitSimTime: simTime,
          recordedAtReal: timestamp(clock.nowReal()),
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      if (tradeInstalled && command.commandType !== 'CORE_GOODS_TRANSFER_V1') {
        const automatic = officeReaders.tradeAutomatic!;
        const execution = createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory:
            command.commandType === 'CORE_GOODS_SHIPMENT_V1'
              ? automatic.shipmentCandidateFactory
              : automatic.deliveryCandidateFactory,
          postwarNarrowTradeSourceCommitProtectionPort:
            automatic.sourceCommitProtectionPort,
        });
        const existing =
          (await execution.repository.readFinalReceipt(command)) ??
          (await claimAutomatic(command, at, simTime));
        if (existing)
          return Object.freeze({
            status: 'PROCESSED',
            commandId: command.commandId,
            source: 'EXISTING_FINAL',
            receipt: existing,
          });
        const result = await execution.executeQueuedCommand({
          command,
          authorityKind: 'VERSIONED_AUTOMATIC',
          commitSimTime: simTime,
          recordedAtReal: timestamp(clock.nowReal()),
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      if (
        industryUtilityInstalled &&
        industryUtilityRuntime &&
        isPostwarIndustryWaterGrantCommand(command)
      ) {
        // Only the fixed source issuer may derive this automatic right. The
        // recognizer routes DATA; the private guard independently locks its
        // actual publication, committed RUN, quota and claimed queue at commit.
        const execution = createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: industryUtilityRuntime.candidateFactory,
          industryUtilitySourceCommitProtectionPort:
            industryUtilityRuntime.sourceCommitProtectionPort,
        });
        const existing = await execution.repository.readFinalReceipt(command);
        if (existing !== null)
          return Object.freeze({
            status: 'PROCESSED',
            commandId: command.commandId,
            source: 'EXISTING_FINAL',
            receipt: existing,
          });
        await industryUtilityRuntime.assertSourceBeforeClaim(command, at);
        await claimAutomatic(command, at, simTime);
        const result = await execution.executeQueuedCommand({
          command,
          authorityKind: 'VERSIONED_AUTOMATIC',
          commitSimTime: simTime,
          recordedAtReal: timestamp(clock.nowReal()),
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      if (rentInstalled && rentRuntime) {
        const execution = createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: rentRuntime.candidateFactory,
          beneficialHousingRentSourceCommitProtectionPort:
            isolatedRentCommandId === null
              ? rentRuntime.sourceCommitProtectionPort
              : readIsolatedBeneficialRentDueCommitPort(rentRuntime, world),
        });
        const existing = await execution.repository.readFinalReceipt(command);
        if (existing !== null)
          return Object.freeze({
            status: 'PROCESSED',
            commandId: command.commandId,
            source: 'EXISTING_FINAL',
            receipt: existing,
          });
        await rentRuntime.assertSourceBeforeClaim({
          command,
          observedAtReal: at,
        });
        await claimAutomatic(command, at, simTime);
        const result = await execution.executeQueuedCommand({
          command,
          authorityKind: 'VERSIONED_AUTOMATIC',
          commitSimTime: simTime,
          recordedAtReal: timestamp(clock.nowReal()),
          reportRecoveredFinalAsExisting: isolatedRentCommandId !== null,
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      if (socialMatch) {
        const execution = createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: matchRuntime.candidateFactory,
          socialMatchSourceCommitProtectionPort:
            matchRuntime.sourceCommitProtectionPort,
        });
        const existing = await execution.repository.readFinalReceipt(command);
        if (existing !== null)
          return Object.freeze({
            status: 'PROCESSED',
            commandId: command.commandId,
            source: 'EXISTING_FINAL',
            receipt: existing,
          });
        await matchRuntime.assertSourceBeforeClaim({
          command,
          observedAtReal: at,
        });
        await claimAutomatic(command, at, simTime);
        const result = await execution.executeQueuedCommand({
          command,
          authorityKind: 'VERSIONED_AUTOMATIC',
          commitSimTime: simTime,
          recordedAtReal: timestamp(clock.nowReal()),
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      if (
        command.commandType === FINANCE_BUDGET_APPROPRIATION_COMMAND &&
        !isFinanceBudgetNativeCommitGuard(
          officeReaders.financeBudget?.commitGuard,
        )
      ) {
        validateManualOfficeCommandIntent(command);
        return blocked('SOURCE_RUNTIME_UNAVAILABLE', command.commandId);
      }
      if (manualCapability !== null) {
        const composition = createManualOfficeCommandComposition({
          command,
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          readers: officeReaders,
        });
        if (composition === null)
          return blocked('MANUAL_OFFICE_SOURCE_NOT_BOUND', command.commandId);
        const execution = createAuthoritativeWorkerExecution({
          database: input.database,
          workerId: holder,
          sha256Hex: input.sha256Hex,
          candidateFactory: composition.factory,
          ...(composition.industryUtilitySourceCommitProtectionPort ===
          undefined
            ? {}
            : {
                industryUtilitySourceCommitProtectionPort:
                  composition.industryUtilitySourceCommitProtectionPort,
              }),
          ...(composition.industryLogisticsSourceCommitProtectionPort ===
          undefined
            ? {}
            : {
                industryLogisticsSourceCommitProtectionPort:
                  composition.industryLogisticsSourceCommitProtectionPort,
              }),
          ...(composition.industryRunSourceCommitProtectionPort === undefined
            ? {}
            : {
                industryRunSourceCommitProtectionPort:
                  composition.industryRunSourceCommitProtectionPort,
              }),
          ...(composition.industryProductionCutoffGuard === undefined
            ? {}
            : {
                industryProductionCutoffGuard:
                  composition.industryProductionCutoffGuard,
              }),
          ...(composition.narrowTransferApprovalGuard === undefined
            ? {}
            : {
                narrowTransferApprovalGuard:
                  composition.narrowTransferApprovalGuard,
              }),
          ...(composition.postwarNarrowTradeSourceCommitProtectionPort ===
          undefined
            ? {}
            : {
                postwarNarrowTradeSourceCommitProtectionPort:
                  composition.postwarNarrowTradeSourceCommitProtectionPort,
              }),
          ...(composition.dayOneFxSourceCommitProtectionPort === undefined
            ? {}
            : {
                dayOneFxSourceCommitProtectionPort:
                  composition.dayOneFxSourceCommitProtectionPort,
              }),
          ...(composition.centralBankOmoSourceCommitProtectionPort === undefined
            ? {}
            : {
                centralBankOmoSourceCommitProtectionPort:
                  composition.centralBankOmoSourceCommitProtectionPort,
              }),
          ...(composition.captainSourceCommitProtectionPort === undefined
            ? {}
            : {
                captainSourceCommitProtectionPort:
                  composition.captainSourceCommitProtectionPort,
              }),
          ...(composition.socialServiceCreationSourceCommitProtectionPort ===
          undefined
            ? {}
            : {
                socialServiceCreationSourceCommitProtectionPort:
                  composition.socialServiceCreationSourceCommitProtectionPort,
              }),
          ...(composition.socialPositionSourceCommitProtectionPort === undefined
            ? {}
            : {
                socialPositionSourceCommitProtectionPort:
                  composition.socialPositionSourceCommitProtectionPort,
              }),
          ...(composition.financeBudgetSourceCommitProtectionPort === undefined
            ? {}
            : {
                financeBudgetSourceCommitProtectionPort:
                  composition.financeBudgetSourceCommitProtectionPort,
              }),
          ...(composition.sourceCommitProtectionPort === undefined
            ? {}
            : {
                sourceCommitProtectionPort:
                  composition.sourceCommitProtectionPort,
              }),
        });
        const existing = await execution.repository.readFinalReceipt(command);
        if (existing !== null)
          return Object.freeze({
            status: 'PROCESSED',
            commandId: command.commandId,
            source: 'EXISTING_FINAL',
            receipt: existing,
          });
        const authorization = await authorizeManualOfficeCommand({
          database: input.database,
          command,
        });
        if (command.commandType === POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND) {
          const stale = await execution.repository.rejectSupersededTreasuryFx({
            command,
            authorization,
            simTime,
            observedAtReal: at,
          });
          if (stale)
            return Object.freeze({
              status: 'PROCESSED',
              commandId: command.commandId,
              ...stale,
            });
        }
        await composition.assertSourceBeforeClaim(at);
        await claimManual(command, authorization, at, simTime);
        const result = await execution.executeQueuedCommand({
          command,
          authorityKind: 'DISCRETIONARY_USER',
          requiredCapability: manualCapability,
          intakeAuthorization: authorization,
          commitSimTime: simTime,
          recordedAtReal: timestamp(clock.nowReal()),
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      if (isReserve) {
        await input.database.transaction((transaction) =>
          checkSource(transaction, command, at),
        );
        const result = await reservation!.execute({
          worldId: world,
          commandId: command.commandId,
        });
        return Object.freeze({
          status: 'PROCESSED',
          commandId: command.commandId,
          source: result.source,
          receipt: result.receipt,
        });
      }
      await claimAutomatic(command, at, simTime);
      const execution =
        command.commandType === 'CORE_GOODS_SHIPMENT_V1' ? shipment : delivery;
      if (!execution)
        invalid(
          'Only the fixed Finance branch is installed in the server consumer',
        );
      const result = await execution.executeQueuedCommand({
        command,
        authorityKind: 'VERSIONED_AUTOMATIC',
        commitSimTime: simTime,
        recordedAtReal: timestamp(clock.nowReal()),
      });
      return Object.freeze({
        status: 'PROCESSED',
        commandId: command.commandId,
        source: result.source,
        receipt: result.receipt,
      });
    } catch (error) {
      if (
        isManualOfficeSourceMissing(error) ||
        (error instanceof PostgresTransactionError &&
          error.outcome === 'ROLLED_BACK' &&
          isManualOfficeSourceMissing(error.cause))
      )
        return blocked('MANUAL_OFFICE_SOURCE_UNAVAILABLE', selectedId);
      const semantic = domainFailure(error);
      if (semantic)
        return Object.freeze({
          status: 'BLOCKED',
          reason: 'DURABLE_PRIMITIVE_REJECTED',
          commandId: selectedId,
          domainCode: semantic.code,
          detail: semantic.message,
        });
      if (lifecycle !== 'STOPPING') lifecycle = 'FAULTED';
      return Object.freeze({
        status: 'FAILED',
        reason: 'OPERATIONAL_FAILURE_REQUIRES_RECOVERY',
        commandId: selectedId,
      });
    }
  }

  const serverConsumerOwner = Object.freeze({});
  if (serverBinding && clock)
    reserveRegisteredWorldFiniteConsumer(clock, serverConsumerOwner);
  return Object.freeze({
    preparationStatus: DURABLE_COMMAND_CONSUMPTION_STATUS,
    state: () => lifecycle,
    startPreparation(): void {
      if (serverBinding)
        invalid(
          'Production finite consumer cannot be activated through preparation',
        );
      if (lifecycle !== 'PREPARED')
        invalid('Only a prepared instance may become ready');
      if (isolatedRentCommandId !== null) {
        if (isolatedRentConsumerOwners.has(world))
          invalid('Isolated rent consumer already active');
        isolatedRentConsumerOwners.set(world, serverConsumerOwner);
      }
      lifecycle = 'READY';
    },
    consumeOnce(): Promise<DurableConsumptionStep> {
      if (
        serverBinding &&
        !['STOPPING', 'STOPPED', 'FAULTED'].includes(lifecycle)
      ) {
        const reason = productionFinanceCommandExecutionBlocker(serverBinding);
        if (reason) return Promise.resolve(blocked(reason));
      }
      if (lifecycle !== 'READY' && !(serverBinding && lifecycle === 'PREPARED'))
        return Promise.resolve(blocked(`LIFECYCLE_${lifecycle}`));
      if (active !== null)
        return Promise.resolve(blocked('STEP_ALREADY_RUNNING'));
      const running = step();
      active = running;
      void running.finally(() => {
        if (active === running) active = null;
      });
      return running;
    },
    stop(): Promise<void> {
      if (stopping !== null) return stopping;
      lifecycle = 'STOPPING';
      stopping = (async () => {
        await active;
        lifecycle = 'STOPPED';
        if (
          isolatedRentCommandId !== null &&
          isolatedRentConsumerOwners.get(world) === serverConsumerOwner
        )
          isolatedRentConsumerOwners.delete(world);
        if (serverBinding && clock)
          releaseRegisteredWorldFiniteConsumer(clock, serverConsumerOwner);
      })();
      return stopping;
    },
  });
}
