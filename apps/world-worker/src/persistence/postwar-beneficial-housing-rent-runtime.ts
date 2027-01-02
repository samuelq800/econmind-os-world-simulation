/** Fixed local/CI automatic rent runtime. Opening rights and a Clock value are
 * never admission/publication authority. Fresh SQL source and automatic grant
 * locks are mandatory before every calculation and again in Atomic's same tx.
 * No source, lease, clock, consumer, grant or production registration is created.
 */
import {
  readFinanceSocialSourceBinding,
  type FinanceSocialSourceBinding,
} from '../runtime-preparation/finance-social-runtime-connection.js';
import { readPostwarSocialRuntimeConnectionResources } from '../runtime-preparation/social-runtime-connection.js';
import {
  readRegisteredWorldExecutionFrom,
  registeredWorldExecutionClockScope,
  type RegisteredWorldExecutionState,
} from '../time/registered-world-execution-state.js';
import { createHash } from 'node:crypto';
import { readBeneficialRentPeriodLedger } from './beneficial-rent-period-ledger.js';
import {
  assertContinuousRentDueOriginal,
  assertContinuousRentCheckpoint,
  CONTINUOUS_RENT_DUE_ORIGINAL_BATCH_SQL,
  indexContinuousRentPeriods,
} from './assert-continuous-rent-due-original.js';
import {
  BENEFICIAL_HOUSING_RENT_COMMAND,
  BENEFICIAL_HOUSING_RENT_EVENT,
  EVENT_SCHEMA_VERSION,
  canonicalSerialize,
  canonicalHashInput,
  canonicalSha256,
  validateCanonicalCommand,
  createBeneficialHousingRentState,
  synchronizeBeneficialHousingRentState,
  prepareBeneficialHousingRent,
  deriveBeneficialHousingRentNextUnpaidPeriods,
  settleBeneficialHousingRent,
  parseAuthoritativeEvent,
  createAuthoritativeTransition,
  createFinalCommandReceipt,
  parseWorldWriterLease,
  createWorldWriterCommitAssertion,
  worldId,
  SimTime,
  type CanonicalCommand,
  type AuthoritativeTransition,
  type DecisionResultHead,
  type FinancialPostingBatch,
  type InventoryLedgerPosting,
  type OpeningSeed,
  type BeneficialHousingReclassificationReceipt,
  type BeneficialHousingRentState,
  type BeneficialHousingRentDuePeriod,
  type FinancialLedgerState,
} from '@econmind/core';
import type {
  AtomicTransitionCandidateFactory,
  AtomicTransitionDraft,
} from './atomic-transition-repository.js';
import { readFinalReceiptFrom } from './atomic-transition-repository.js';
import { DurableV08LedgerLineageReader } from './durable-v08-ledger-lineage-reader.js';
import type {
  RegisteredRentDueSelector,
  RegisteredRentQueueResult,
} from './postwar-beneficial-rent-due-publisher.js';
import { decodeBoundedPostwarCanonicalPrefix } from './bounded-postwar-canonical-prefix.js';
import { decodeBoundedPostwarJournal } from './bounded-postwar-fx-postings.js';
import {
  prepareBeneficialHousingRentSource,
  consumeBeneficialHousingRentSource,
  retireBeneficialHousingRentSource,
  type PreparedBeneficialHousingRentSource,
  type BeneficialHousingRentSourceData,
} from './postwar-beneficial-housing-rent-source.js';
import {
  rentReaderRoleScope,
  assertDirectRentWorker,
  lockBeneficialRentHeaderFrom,
  lockBeneficialRentOriginalFrom,
  lockBeneficialRentPagedOriginalFrom,
  invalidBeneficialRentSource as invalid,
  exactRentText as text,
} from './postgres-postwar-beneficial-housing-rent-originals.js';
import type { SqlDatabase, SqlExecutor } from './sql-database.js';
import type { DurableConsumptionClock } from '../preparation/durable-command-consumption.js';
import {
  replayPostwarBeneficialHousingRentMixedFrom,
  replayPostwarBeneficialHousingRentPagedFrom,
} from './postwar-beneficial-housing-rent-mixed-source.js';
import {
  ISOLATED_RENT_RECOVERY_CLOCK,
  IsolatedRentRecoveryCandidateIneligible,
  isolatedRentRecoveryReader,
} from './isolated-rent-recovery.js';
export const BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE =
  'POSTWAR_BENEFICIAL_HOUSING_RENT_SOURCE_RECHECK_V1' as const;
export interface BeneficialHousingRentSourceCommitRequest {
  readonly phase: 'BEFORE_EVENTS';
  readonly purpose: typeof BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE;
  readonly command: CanonicalCommand;
  readonly transition: AuthoritativeTransition;
  readonly currentHead: DecisionResultHead;
  readonly observedAtReal: string;
  readonly readBinding: unknown;
  readonly commitAuthorization: null;
  readonly inventoryPostings: readonly InventoryLedgerPosting[];
  readonly financialPostingBatches: readonly FinancialPostingBatch[];
  readonly currentMaterializations: readonly unknown[];
}
export interface BeneficialHousingRentSourceCommitAudit {
  readonly status: 'CURRENT_SOURCE_RECHECKED_NOT_AUTHORITY';
  readonly purpose: typeof BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE;
  readonly commandFingerprint: string;
  readonly currentHead: DecisionResultHead;
  readonly readBindingFingerprint: string;
  readonly protectionMode: 'HELD_SOURCE_GUARDS';
}
export interface BeneficialHousingRentSourceCommitProtectionPort {
  assertCurrentFrom(
    tx: SqlExecutor,
    request: Readonly<BeneficialHousingRentSourceCommitRequest>,
  ): Promise<Readonly<BeneficialHousingRentSourceCommitAudit>>;
}
const ports = new WeakSet<object>(),
  runtimes = new WeakSet<object>();
const preparationOwners = new WeakMap<
  PreparedBeneficialHousingRentSource,
  object
>();
/** Cleanup-only ownership diagnostic. True includes an entered transfer still
 * draining. It proves no admission/currentness/execution authority. Loaders
 * must not retire a token while its actual runtime owns or is reserving it. */
export function hasPostwarBeneficialHousingRentSourceOwner(
  preparation: PreparedBeneficialHousingRentSource,
): boolean {
  return preparationOwners.has(preparation);
}

const runtimeSources = new WeakMap<
  object,
  {
    readonly worldId: string;
    readonly workerId: string;
    readonly workerRole: string;
    readonly database: SqlDatabase;
    readonly clock: DurableConsumptionClock;
    readonly clockBindingRef: string;
    readonly isolated: boolean;
    readonly isolatedDueCommitPort: BeneficialHousingRentSourceCommitProtectionPort | null;
    readonly live: () => boolean;
    readonly preparation: () => PreparedBeneficialHousingRentSource;
  }
>();
/** Server-only immutable DATA and transport identity, not source authority. */
export function readPostwarBeneficialHousingRentRuntimeResources(
  value: Readonly<PostwarBeneficialHousingRentRuntime>,
  world: string,
): Readonly<{
  worldId: string;
  workerId: string;
  workerRole: string;
  database: SqlDatabase;
  clock: DurableConsumptionClock;
  clockBindingRef: string;
  isolated: boolean;
}> {
  const data = runtimeSources.get(value);
  if (!data || data.worldId !== world || !data.live())
    invalid('GENUINE_LIVE_RENT_RUNTIME_REQUIRED');
  return Object.freeze({
    worldId: data.worldId,
    workerId: data.workerId,
    workerRole: data.workerRole,
    database: data.database,
    clock: data.clock,
    clockBindingRef: data.clockBindingRef,
    isolated: data.isolated,
  });
}
export function readIsolatedBeneficialRentDueCommitPort(
  runtime: Readonly<PostwarBeneficialHousingRentRuntime>,
  world: string,
): BeneficialHousingRentSourceCommitProtectionPort {
  const data = runtimeSources.get(runtime);
  if (
    !data ||
    !data.live() ||
    data.worldId !== world ||
    !data.isolatedDueCommitPort
  )
    invalid('ISOLATED_TEST_ONLY_RENT_PUBLICATION_REQUIRED');
  return data.isolatedDueCommitPort;
}

export function readPostwarBeneficialHousingRentSourcePreparation(
  value: Readonly<PostwarBeneficialHousingRentRuntime>,
  world: string,
): PreparedBeneficialHousingRentSource {
  const data = runtimeSources.get(value);
  if (!data || data.worldId !== world || !data.live())
    invalid('GENUINE_LIVE_RENT_RUNTIME_REQUIRED');
  return data.preparation();
}

export const isPostwarBeneficialHousingRentSourceCommitProtectionPort = (
  value: unknown,
): value is BeneficialHousingRentSourceCommitProtectionPort =>
  !!value && typeof value === 'object' && ports.has(value);
export const isPostwarBeneficialHousingRentRuntime = (
  value: unknown,
): value is PostwarBeneficialHousingRentRuntime =>
  !!value && typeof value === 'object' && runtimes.has(value);
export interface PostwarBeneficialHousingRentPreparation {
  readonly parentSeed: Readonly<OpeningSeed>;
  readonly seed: Readonly<OpeningSeed>;
  readonly receipts: readonly BeneficialHousingReclassificationReceipt[];
}
export interface PostwarBeneficialHousingRentCurrentReceipt {
  readonly classification: 'CORE_REPLAYED_RENT_RECEIPT_DATA_NOT_EXECUTION_AUTHORITY';
  readonly status: 'PAID' | 'UNPAID';
  readonly head: DecisionResultHead;
  readonly seedFingerprint: string;
  readonly registrationRef: string;
  readonly receipt: Readonly<BeneficialHousingRentState['paid'][number]> | null;
  /** The existing receipt marks closure only. Detail includes every actual installment. */
  readonly periodLedger: ReturnType<typeof readBeneficialRentPeriodLedger>;
}
export interface ContinuousBeneficialRentDueData {
  readonly classification: 'CORE_REPLAYED_RENT_DUE_DATA_NOT_EXECUTION_AUTHORITY';
  readonly head: DecisionResultHead;
  readonly seedFingerprint: string;
  readonly registrationRef: string;
  readonly startReceiptId: string;
  readonly clockRevision: string;
  readonly clockFactSha256: string;
  readonly simTime: string;
  readonly periods: readonly BeneficialHousingRentDuePeriod[];
}
/** Same locked registered source/clock as the existing due-only read, with
 * the first unpaid deadline even if it is strictly after the current tick. */
export interface ContinuousBeneficialRentDeadlineData extends ContinuousBeneficialRentDueData {
  readonly earliestUnpaidPeriod: BeneficialHousingRentDuePeriod | null;
}
export interface PostwarBeneficialHousingRentRuntime {
  readonly candidateFactory: AtomicTransitionCandidateFactory;
  readonly sourceCommitProtectionPort: BeneficialHousingRentSourceCommitProtectionPort;
  prepare(input: PostwarBeneficialHousingRentPreparation): Promise<void>;
  /** Transfer a live privately issued DATA token after the same fresh SQL
   * child-header/admission checks. On success this runtime owns retirement;
   * Social may borrow it until the unified owner drains and closes runtime. */
  prepareFromVerifiedSource(
    preparation: PreparedBeneficialHousingRentSource,
  ): Promise<void>;
  assertSourceBeforeClaim(input: {
    readonly command: CanonicalCommand;
    readonly observedAtReal: string;
  }): Promise<void>;
  assertRecoveryPublicationFrom?(
    tx: SqlExecutor,
    command: CanonicalCommand,
  ): Promise<void>;
  discoverRegisteredDue(): Promise<readonly RegisteredRentDueSelector[]>;
  /** Current real continuous clock + complete genuine paged source only.
   * Does not issue a command, settle money or authorize a due publisher. */
  discoverContinuousDueData(
    countryId: string,
  ): Promise<Readonly<ContinuousBeneficialRentDueData>>;
  /** Read one finite earliest unpaid deadline, never issue or pay it. */
  discoverContinuousRentDeadlineData(
    countryId: string,
  ): Promise<Readonly<ContinuousBeneficialRentDeadlineData>>;
  publishRegisteredDue(
    selector: RegisteredRentDueSelector,
  ): Promise<Readonly<RegisteredRentQueueResult>>;
  readCurrentReceipt(input: {
    readonly countryId: string;
    readonly leaseId: string;
    readonly periodIndex: string;
  }): Promise<Readonly<PostwarBeneficialHousingRentCurrentReceipt>>;
  close(): Promise<void>;
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hash = (v: unknown) => canonicalSha256(canonicalHashInput(v), sha);
const same = (a: unknown, b: unknown) =>
  canonicalSerialize(a) === canonicalSerialize(b);
function freeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
function intent(command: CanonicalCommand) {
  const c = validateCanonicalCommand(command, sha),
    p: unknown = JSON.parse(c.canonicalPayload);
  if (
    c.commandType !== BENEFICIAL_HOUSING_RENT_COMMAND ||
    c.officeId !== null ||
    !p ||
    typeof p !== 'object' ||
    Array.isArray(p)
  )
    invalid('EXACT_AUTOMATIC_RENT_FAMILY_REQUIRED');
  const r = p as Record<string, unknown>;
  if (
    Object.keys(r).sort().join('|') !==
      'genesisReceiptFingerprint|leaseId|periodIndex|schemaVersion' ||
    r.schemaVersion !== 'beneficial-housing-rent-command.v1'
  )
    invalid('EXACT_RENT_INTENT_REQUIRED');
  const period = text(r.periodIndex);
  if (!/^(?:0|[1-9]\d*)$/u.test(period))
    invalid('CANONICAL_RENT_PERIOD_REQUIRED');
  return {
    command: c,
    leaseId: text(r.leaseId),
    periodIndex: period,
    receiptFingerprint: text(r.genesisReceiptFingerprint),
  };
}
/** Internal to the genuine runtime's transaction. No command or receipt is issued here. */
async function enqueueRegisteredRentDueFrom(
  tx: SqlExecutor,
  database: SqlDatabase,
  selector: RegisteredRentDueSelector,
  verifySource: (
    command: CanonicalCommand,
    finalized: boolean,
  ) => Promise<void>,
  recoveryWriter: string | null,
): Promise<Readonly<RegisteredRentQueueResult>> {
  const { worldId, commandId } = selector;
  const key = [worldId, commandId];
  // Match claim/settlement lock order. Concurrent retries serialize on the original
  // even before it has a queue row.
  const lock = await tx.query(
    'select command_id from world_v2.command_submission where world_id=$1 and command_id=$2 for update',
    key,
  );
  if (lock.rows.length !== 1) invalid('REGISTERED_RENT_ORIGINAL_REQUIRED');
  const lineage = new DurableV08LedgerLineageReader({
    database,
    sha256Hex: sha,
  });
  const command = await lineage.readCommandFrom(tx, worldId, commandId);
  const result = await tx.query<{
    authority_kind: string;
    priority_rank: number;
    queue_state: string;
    available_at_sim_time: string;
  }>(
    `select authority_kind, priority_rank, queue_state, available_at_sim_time::text
       from world_v2.command_queue where world_id=$1 and command_id=$2`,
    key,
  );
  const queued = result.rows[0];
  if (
    queued &&
    (queued.authority_kind !== 'VERSIONED_AUTOMATIC' ||
      queued.priority_rank !== 0 ||
      queued.available_at_sim_time !== command.simTime.toCanonicalValue())
  )
    invalid('EXACT_AUTOMATIC_RENT_QUEUE_REQUIRED');

  const final = await readFinalReceiptFrom(tx, command);
  if (
    (final && final.commandId !== commandId) ||
    Boolean(final) !== (queued?.queue_state === 'FINALIZED')
  )
    invalid('EXACT_DURABLE_RENT_FINAL_REQUIRED');
  await verifySource(command, final !== null);
  if (queued) {
    const status = queued.queue_state;
    if (status !== 'PENDING' && status !== 'CLAIMED' && status !== 'FINALIZED')
      invalid('EXACT_AUTOMATIC_RENT_QUEUE_REQUIRED');
    return Object.freeze({ commandId, status });
  }

  const insert = `insert into world_v2.command_queue (world_id, command_id, authority_kind, available_at_sim_time)
     select $1,$2,'VERSIONED_AUTOMATIC',$3::bigint`;
  const params = [...key, command.simTime.toCanonicalValue()];
  const inserted =
    recoveryWriter === null
      ? await tx.query(insert, params)
      : await tx.query(
          insert +
            ` where exists(
       select 1 from world_v2.world_writer_lease l where l.world_id=$1 and l.holder_id=$4
         and l.renewed_at_real<=clock_timestamp() and l.lease_expires_at_real>clock_timestamp())`,
          [...params, recoveryWriter],
        );
  if (inserted.rowCount !== 1) invalid('EXACT_AUTOMATIC_RENT_QUEUE_REQUIRED');
  return Object.freeze({ commandId, status: 'ENQUEUED' });
}

function checkBase(
  b: BeneficialHousingRentSourceData,
  row: Readonly<Record<string, unknown>>,
) {
  if (
    row.world_id !== b.worldId ||
    row.seed_id !== b.seedId ||
    row.seed_fingerprint !== b.seedFingerprint ||
    row.parent_seed_fingerprint !== b.parentSeedFingerprint ||
    row.canonical_seed_sha256 !== b.canonicalSeedSha256 ||
    row.bundle_sha256 !== b.bundleSha256
  )
    invalid('EXACT_ADMITTED_SOURCE_BINDING_REQUIRED');
}
function replay(
  b: BeneficialHousingRentSourceData,
  prefix: ReturnType<typeof decodeBoundedPostwarCanonicalPrefix>,
) {
  let financial: Readonly<FinancialLedgerState> = b.openingFinancial,
    lastSim = 0n;
  const states = new Map(
    b.receipts.map((r) => [r.countryId, createBeneficialHousingRentState(r)]),
  );
  for (const frame of prefix.frames) {
    // A mixed replay integration must explicitly derive every additional family.
    // Until installed, no non-rent frame can be hidden/rebased or treated as no-op.
    if (frame.command.commandType !== BENEFICIAL_HOUSING_RENT_COMMAND)
      invalid('COMPLETE_MIXED_RENT_REPLAY_NOT_INSTALLED');
    const p = intent(frame.command),
      receipt = b.receipts.find((r) => r.countryId === frame.command.countryId);
    if (
      !receipt ||
      p.receiptFingerprint !== receipt.fingerprint ||
      frame.command.simTime.ticks < lastSim
    )
      invalid('HISTORICAL_RENT_SCOPE_OR_TIME_REQUIRED');
    const state = synchronizeBeneficialHousingRentState(
      { receipt, state: states.get(receipt.countryId)!, financial },
      sha,
    );
    const applied = settleBeneficialHousingRent(
      {
        receipt,
        state,
        financialBefore: financial,
        command: frame.command,
        transition: frame.transition,
        leaseId: p.leaseId,
        periodIndex: p.periodIndex,
      },
      sha,
    );
    if (
      applied.outcome !== 'APPLIED' ||
      !applied.posting ||
      !same(frame.inventoryPostings, []) ||
      !same(frame.financialPostingBatches, [applied.posting])
    )
      invalid('EXACT_HISTORICAL_RENT_EFFECT_REQUIRED');
    financial = applied.financial;
    states.set(receipt.countryId, applied.state);
    lastSim = frame.command.simTime.ticks;
  }
  if (financial.worldVersion !== prefix.head.worldVersion)
    invalid('COMPLETE_FINANCIAL_HEAD_REQUIRED');
  return { financial, states, lastSim };
}
interface RentRuntimeTransport {
  readonly database: SqlDatabase;
  readonly worldId: string;
  readonly workerId: string;
  readonly workerRole: string;
  readonly clock: DurableConsumptionClock;
  readonly clockBindingRef: string;
}
export function createPostwarBeneficialHousingRentRuntime(
  config: RentRuntimeTransport & {
    readonly environment: 'local' | 'ci';
  },
): Readonly<PostwarBeneficialHousingRentRuntime> {
  if (config.environment !== 'local' && config.environment !== 'ci')
    invalid('FORMAL_CLOCK_SOURCE_CONTROL_NOT_REGISTERED');
  return constructRentRuntime(config, null, config.environment);
}
/** Genuine shared issuer only. Formal mode derives from the private binding,
 * never an environment override or caller clock callback. Actual durable
 * registration remains a fresh same-transaction prerequisite on every use. */
export function createPostwarBeneficialHousingRentRuntimeForSharedSource(input: {
  readonly sharedBinding: FinanceSocialSourceBinding;
  readonly clockBindingRef: string;
}): Readonly<PostwarBeneficialHousingRentRuntime> {
  const d = readFinanceSocialSourceBinding(input.sharedBinding);
  const resources = readPostwarSocialRuntimeConnectionResources(
    d.socialConnection,
  );
  const environment = d.environment.ECONMIND_ENV;
  const scope = registeredWorldExecutionClockScope(d.clock);
  if (!['local', 'ci', 'staging', 'production'].includes(String(environment)))
    invalid('EXACT_SHARED_HOST_ENVIRONMENT_REQUIRED');
  if (
    (environment === 'staging' || environment === 'production') &&
    (!scope ||
      scope.database !== d.socialConnection.database ||
      scope.worldId !== d.worldId ||
      scope.workerId !== d.workerId)
  )
    invalid('GENUINE_REGISTERED_SHARED_CLOCK_REQUIRED');
  if (
    scope &&
    (scope.database !== d.socialConnection.database ||
      scope.worldId !== d.worldId ||
      scope.workerId !== d.workerId)
  )
    invalid('EXACT_SHARED_REGISTERED_TRANSPORT_REQUIRED');
  return constructRentRuntime(
    {
      database: d.database,
      worldId: d.worldId,
      workerId: d.workerId,
      workerRole: resources.workerRole,
      clock: d.clock,
      clockBindingRef: text(input.clockBindingRef),
    },
    scope ? d.clock : null,
    null,
    true,
  );
}
function constructRentRuntime(
  config: RentRuntimeTransport,
  registeredClock: DurableConsumptionClock | null,
  dueEnvironment: RegisteredRentDueSelector['environment'] | null,
  paged = false,
): Readonly<PostwarBeneficialHousingRentRuntime> {
  const world = worldId(config.worldId),
    withReader = rentReaderRoleScope(config.workerRole);
  const recovery = isolatedRentRecoveryReader(
    config.clock,
    config,
    dueEnvironment,
  );
  if (config.clockBindingRef === ISOLATED_RENT_RECOVERY_CLOCK && !recovery)
    invalid('AUTHENTIC_ISOLATED_RECOVERY_CLOCK_REQUIRED');
  let afterIneligible: { tick: string; id: string } | null = null;
  let prepared: PreparedBeneficialHousingRentSource | undefined,
    preparing = false,
    closed = false,
    closing: Promise<void> | undefined;
  const pending = new Set<Promise<unknown>>(),
    active = new WeakSet<object>();
  const run = <T>(op: () => Promise<T>): Promise<T> => {
    if (closed) return Promise.reject(Error('BENEFICIAL_RENT_RUNTIME_RETIRED'));
    const p = Promise.resolve().then(op);
    pending.add(p);
    void p.then(
      () => pending.delete(p),
      () => pending.delete(p),
    );
    return p;
  };
  const base = () => {
    if (!prepared) invalid('SOURCE_NOT_PREPARED');
    return consumeBeneficialHousingRentSource(prepared);
  };
  async function registeredFrom(
    tx: SqlExecutor,
    b: BeneficialHousingRentSourceData,
  ): Promise<Readonly<RegisteredWorldExecutionState> | null> {
    if (!registeredClock) return null;
    const state = await readRegisteredWorldExecutionFrom(tx, registeredClock);
    if (
      state.worldId !== world ||
      state.workerId !== config.workerId ||
      state.consumerRole !== config.workerRole ||
      state.seedId !== b.seedId ||
      state.seedFingerprint !== b.seedFingerprint ||
      state.clockSourceRef !== config.clockBindingRef
    )
      invalid('ACTUAL_REGISTERED_CHILD_CLOCK_CONTROL_REQUIRED');
    return state;
  }
  function registeredAdmission(
    state: Readonly<RegisteredWorldExecutionState> | null,
    admission: unknown,
  ): void {
    if (state && state.admissionRef !== admission)
      invalid('ACTUAL_REGISTERED_CHILD_ADMISSION_REQUIRED');
  }
  async function currentFrom(
    tx: SqlExecutor,
    countryId: string,
    b: BeneficialHousingRentSourceData,
    prefix:
      | ReturnType<typeof decodeBoundedPostwarCanonicalPrefix>
      | { head: { worldVersion: string; eventSequence: string }; frames: null },
    admissionRef?: string,
  ) {
    if (!prepared) invalid('SOURCE_NOT_PREPARED');
    const mixed =
      prefix.frames === null
        ? await replayPostwarBeneficialHousingRentPagedFrom({
            runtime,
            preparation: prepared,
            executor: tx,
            countryId,
            head: prefix.head,
            admissionRef: text(admissionRef),
          })
        : await replayPostwarBeneficialHousingRentMixedFrom({
            runtime,
            preparation: prepared,
            executor: tx,
            countryId,
            prefix,
            ...(admissionRef === undefined ? {} : { admissionRef }),
          });
    if (!mixed) {
      if (prefix.frames === null)
        invalid('GENUINE_SHARED_PAGED_REPLAY_REQUIRED');
      return { ...replay(b, prefix), prefixFingerprint: hash(prefix.frames) };
    }
    const origins = mixed.beneficialHousingRentOrigins;
    if (
      !origins ||
      origins.length !== b.receipts.length ||
      origins.some(
        (o) =>
          !b.receipts.some(
            (r) =>
              r.countryId === o.countryId &&
              r.fingerprint === o.receipt.fingerprint,
          ),
      ) ||
      mixed.financial.worldVersion !== prefix.head.worldVersion
    )
      invalid('GENUINE_COMPLETE_RENT_DOMAIN_AND_FINANCIAL_HEAD_REQUIRED');
    return {
      financial: mixed.financial,
      states: new Map(origins.map((o) => [o.countryId, o.state])),
      lastSim:
        'maxCommandSimTimeTicks' in mixed
          ? BigInt(mixed.maxCommandSimTimeTicks)
          : (prefix.frames!.at(-1)?.command.simTime.ticks ?? 0n),
      prefixFingerprint:
        'pageChainFingerprint' in mixed
          ? mixed.pageChainFingerprint
          : hash(prefix.frames),
    };
  }
  async function derive(
    tx: SqlExecutor,
    command: CanonicalCommand,
    observedAtReal: string,
  ) {
    const p = intent(command),
      b = base();
    if (p.command.worldId !== world) invalid('EXACT_WORLD_REQUIRED');
    const registered = await registeredFrom(tx, b);
    // The genuine DB clock is read from this held transaction. Calling its
    // public simTime() here would acquire a second connection/lose the lock.
    const issuedTick = p.command.simTime.toCanonicalValue();
    // Recovery observes time on this transaction. A late wake settles the
    // unchanged original at its issued tick. Core additionally validates the
    // admitted lease's start, period, end, and next unpaid period below.
    if (recovery) {
      if (BigInt(await recovery.observe(tx)) < p.command.simTime.ticks)
        invalid('REGISTERED_RENT_NOT_DUE');
    } else {
      const current = registered
        ? registered.simTime
        : await config.clock.simTime(world);
      SimTime.fromTicks(current);
      if (current !== issuedTick) invalid('EXACT_BOUND_HOST_CLOCK_REQUIRED');
    }
    const read = await withReader(tx, async () => {
      const original = await (
        paged
          ? lockBeneficialRentPagedOriginalFrom
          : lockBeneficialRentOriginalFrom
      )(tx, {
        worldId: world,
        countryId: p.command.countryId,
        commandId: p.command.commandId,
        commandFingerprint: p.command.fingerprint,
        observedAtReal,
      });
      checkBase(b, {
        world_id: original.worldId,
        seed_id: original.seedId,
        seed_fingerprint: original.seedFingerprint,
        parent_seed_fingerprint: original.parentSeedFingerprint,
        canonical_seed_sha256: original.canonicalSeedSha256,
        bundle_sha256: original.bundleSha256,
      });
      if (
        original.clockSimTime !== issuedTick ||
        original.clockBindingRef !== config.clockBindingRef ||
        original.workerId !== config.workerId ||
        original.receiptFingerprint !== p.receiptFingerprint
      )
        invalid('EXACT_PUBLISHED_CLOCK_AND_RIGHTS_REQUIRED');
      const prefix =
        'prefixRow' in original && 'journal' in original
          ? decodeBoundedPostwarCanonicalPrefix({
              worldId: world,
              prefixRow: original.prefixRow,
              journal: decodeBoundedPostwarJournal(original.journal),
            })
          : { head: original.head, frames: null };
      if (
        !same(prefix.head, original.head) ||
        p.command.expectedWorldVersion !== original.head.worldVersion
      )
        invalid('EXACT_HELD_CURRENT_HEAD_REQUIRED');
      return { original, prefix };
    });
    registeredAdmission(registered, read.original.admissionRef);
    const current = await currentFrom(
        tx,
        p.command.countryId,
        b,
        read.prefix,
        read.original.admissionRef,
      ),
      receipt = b.receipts.find((r) => r.countryId === p.command.countryId);
    if (!receipt || receipt.fingerprint !== p.receiptFingerprint)
      invalid('EXACT_COUNTRY_RIGHTS_ORIGINAL_REQUIRED');
    if (p.command.simTime.ticks < current.lastSim)
      invalid('COMMAND_PRECEDES_ACTUAL_PREFIX');
    const state = synchronizeBeneficialHousingRentState(
      {
        receipt,
        state: current.states.get(receipt.countryId)!,
        financial: current.financial,
      },
      sha,
    );
    const quote = prepareBeneficialHousingRent(
      {
        receipt,
        state,
        financialBefore: current.financial,
        leaseId: p.leaseId,
        periodIndex: p.periodIndex,
        simTime: p.command.simTime,
      },
      sha,
    );
    const head: DecisionResultHead = Object.freeze({
      worldId: world,
      ...read.prefix.head,
    });
    const event = parseAuthoritativeEvent(
      {
        schemaVersion: EVENT_SCHEMA_VERSION,
        eventId: 'BENEFICIAL_RENT_EVENT_' + p.command.commandId,
        eventType: BENEFICIAL_HOUSING_RENT_EVENT,
        worldId: world,
        causationCommandId: p.command.commandId,
        correlationId: p.command.correlationId,
        worldVersion: (BigInt(head.worldVersion) + 1n).toString(),
        sequence: (BigInt(head.eventSequence) + 1n).toString(),
        simTime: p.command.simTime.toCanonicalValue(),
        recordedAtReal: observedAtReal,
        correctsEventId: null,
        payload: quote.eventPayload,
      },
      sha,
    );
    const transition = createAuthoritativeTransition({
      command: p.command,
      events: [event],
      worldVersionBefore: head.worldVersion,
      worldVersionAfter: event.worldVersion,
    });
    const applied = settleBeneficialHousingRent(
      {
        receipt,
        state,
        financialBefore: current.financial,
        command: p.command,
        transition,
        leaseId: p.leaseId,
        periodIndex: p.periodIndex,
      },
      sha,
    );
    if (applied.outcome !== 'APPLIED' || !applied.posting)
      invalid('FRESH_CORE_RENT_POSTING_REQUIRED');
    const binding = freeze({
      schemaVersion: paged
        ? 'beneficial-housing-rent-page-chain-source-binding-v2'
        : 'beneficial-housing-rent-source-binding-v1',
      purpose: BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE,
      commandFingerprint: p.command.fingerprint,
      head,
      registrationRef: read.original.registrationRef,
      admissionRef: read.original.admissionRef,
      seedFingerprint: b.seedFingerprint,
      parentSeedFingerprint: b.parentSeedFingerprint,
      bundleSha256: b.bundleSha256,
      receiptFingerprint: receipt.fingerprint,
      publicationRef: read.original.publicationRef,
      clockBindingRef: read.original.clockBindingRef,
      workerId: config.workerId,
      clockSimTime: issuedTick,
      completePrefixFingerprint: current.prefixFingerprint,
      financialBeforeHash: hash(current.financial),
      stateBeforeHash: hash(state),
    });
    return {
      head,
      binding,
      transition,
      posting: applied.posting,
      state: applied.state,
      financial: applied.financial,
    };
  }
  async function lockRecoveryPublicationNow(
    tx: SqlExecutor,
    command: CanonicalCommand,
  ) {
    const issued = intent(command);
    const observation = await tx.query<{ instant: string }>(
      'select clock_timestamp()::text as instant',
    );
    const original = await withReader(tx, () =>
      lockBeneficialRentOriginalFrom(tx, {
        worldId: world,
        countryId: command.countryId,
        commandId: command.commandId,
        commandFingerprint: command.fingerprint,
        observedAtReal: text(observation.rows[0]?.instant),
      }),
    );
    const b = base();
    if (
      original.worldId !== b.worldId ||
      original.seedId !== b.seedId ||
      original.canonicalSeedSha256 !== b.canonicalSeedSha256 ||
      original.seedFingerprint !== b.seedFingerprint ||
      original.parentSeedFingerprint !== b.parentSeedFingerprint ||
      original.bundleSha256 !== b.bundleSha256 ||
      original.clockBindingRef !== ISOLATED_RENT_RECOVERY_CLOCK ||
      original.workerId !== config.workerId ||
      original.clockSimTime !== command.simTime.toCanonicalValue() ||
      original.receiptFingerprint !== issued.receiptFingerprint
    )
      invalid('EXACT_PUBLISHED_CLOCK_AND_RIGHTS_REQUIRED');
    return original.publicationRef;
  }
  async function assertRecoveryPublicationFrom(
    tx: SqlExecutor,
    command: CanonicalCommand,
  ) {
    if (!recovery || command.worldId !== world)
      invalid('ISOLATED_TEST_ONLY_RENT_RECOVERY_REQUIRED');
    if (BigInt(await recovery.observe(tx)) < command.simTime.ticks)
      invalid('REGISTERED_RENT_NOT_DUE');
    // First acquisition can wait on another transaction. Resample DB time
    // after the admission/source/publication locks are held. The original can
    // already be FINAL when this method authorizes read-only reconciliation.
    const locked = await lockRecoveryPublicationNow(tx, command);
    if ((await lockRecoveryPublicationNow(tx, command)) !== locked)
      invalid('EXACT_PUBLISHED_CLOCK_AND_RIGHTS_REQUIRED');
  }
  function commitPort(
    checkDatabaseCutoff: boolean,
  ): BeneficialHousingRentSourceCommitProtectionPort {
    const port: BeneficialHousingRentSourceCommitProtectionPort = Object.freeze(
      {
        async assertCurrentFrom(
          tx: SqlExecutor,
          request: Readonly<BeneficialHousingRentSourceCommitRequest>,
        ): Promise<Readonly<BeneficialHousingRentSourceCommitAudit>> {
          return run(async () => {
            if (active.has(tx)) invalid('NON_REENTRANT_SOURCE_GUARD_REQUIRED');
            active.add(tx);
            try {
              if (
                request.phase !== 'BEFORE_EVENTS' ||
                request.purpose !== BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE ||
                request.commitAuthorization !== null ||
                !Array.isArray(request.currentMaterializations) ||
                request.currentMaterializations.length !== 0
              )
                invalid('EXACT_AUTOMATIC_NULL_PROOF_CUTOFF_REQUIRED');
              const fresh = await derive(
                tx,
                request.command,
                request.observedAtReal,
              );
              if (
                !same(request.currentHead, fresh.head) ||
                !same(request.readBinding, fresh.binding) ||
                !same(request.transition, fresh.transition) ||
                !same(request.inventoryPostings, []) ||
                !same(request.financialPostingBatches, [fresh.posting])
              )
                invalid('FRESH_SOURCE_TRANSITION_AND_POSTINGS_REQUIRED');
              if (checkDatabaseCutoff) {
                // The transition above keeps the original event timestamp and hash.
                // Its execution permit and claimed fence must still cover real DB time.
                await assertDirectRentWorker(tx, config.workerRole);
                const lease = await tx.query<{ cutoff: string }>(
                  `
                with observed as materialized (select clock_timestamp() as cutoff)
                select observed.cutoff::text from world_v2.world_writer_lease l
                  join world_v2.command_queue q on q.world_id=l.world_id
                   and q.claimed_by=l.holder_id and q.claim_fencing_token=l.fencing_token
                  cross join observed
                 where l.world_id=$1 and l.holder_id=$2 and q.command_id=$3
                   and q.authority_kind='VERSIONED_AUTOMATIC' and q.queue_state='CLAIMED'
                   and l.renewed_at_real <= observed.cutoff and l.lease_expires_at_real > observed.cutoff
                 for share of l,q`,
                  [world, config.workerId, request.command.commandId],
                );
                if (lease.rows.length !== 1)
                  invalid('ACTUAL_DUE_RENT_WRITER_FENCE_REQUIRED');
                const original = await withReader(tx, () =>
                  lockBeneficialRentOriginalFrom(tx, {
                    worldId: world,
                    countryId: request.command.countryId,
                    commandId: request.command.commandId,
                    commandFingerprint: request.command.fingerprint,
                    observedAtReal: text(lease.rows[0]?.cutoff),
                  }),
                );
                if (
                  original.publicationRef !== fresh.binding.publicationRef ||
                  original.registrationRef !== fresh.binding.registrationRef ||
                  original.workerId !== config.workerId ||
                  original.clockBindingRef !== config.clockBindingRef ||
                  original.clockSimTime !== fresh.binding.clockSimTime
                )
                  invalid('EXACT_PUBLISHED_CLOCK_AND_RIGHTS_REQUIRED');
              }
              return Object.freeze({
                status: 'CURRENT_SOURCE_RECHECKED_NOT_AUTHORITY',
                purpose: BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE,
                commandFingerprint: request.command.fingerprint,
                currentHead: fresh.head,
                readBindingFingerprint: hash(fresh.binding),
                protectionMode: 'HELD_SOURCE_GUARDS',
              });
            } finally {
              active.delete(tx);
            }
          });
        },
      },
    );
    ports.add(port);
    return port;
  }
  const port = commitPort(false);
  const candidateFactory: AtomicTransitionCandidateFactory = Object.freeze({
    async prepare(
      request: Parameters<AtomicTransitionCandidateFactory['prepare']>[0],
    ): Promise<AtomicTransitionDraft> {
      return run(() =>
        config.database.transaction(async (tx) => {
          if (request.commitAuthorization !== null)
            invalid('AUTOMATIC_RENT_CANNOT_BORROW_USER_PROOF');
          const l = await tx.query<Record<string, unknown>>(
            'select world_id,holder_id,fencing_token::text,acquired_at_real,renewed_at_real,lease_expires_at_real from world_v2.world_writer_lease where world_id=$1 and holder_id=$2 and lease_expires_at_real>$3::timestamptz for share',
            [world, config.workerId, request.observedAtReal],
          );
          if (l.rows.length !== 1) invalid('ACTUAL_WRITER_LEASE_REQUIRED');
          const row = l.rows[0]!;
          const time = (v: unknown) =>
            v instanceof Date ? v.toISOString() : text(v);
          const lease = parseWorldWriterLease({
            schemaVersion: 'world-writer-lease-v1',
            worldId: text(row.world_id),
            holderId: text(row.holder_id),
            fencingToken: text(row.fencing_token),
            acquiredAtReal: time(row.acquired_at_real),
            renewedAtReal: time(row.renewed_at_real),
            expiresAtReal: time(row.lease_expires_at_real),
          });
          // Atomic commit takes the writer fence before the source/world head.
          // Candidate preparation must use the same order across worker processes.
          const fresh = await derive(
            tx,
            request.command,
            request.observedAtReal,
          );
          const q = await tx.query<Record<string, unknown>>(
            'select authority_kind,queue_state,claimed_by,claim_fencing_token::text,available_at_sim_time::text from world_v2.command_queue where world_id=$1 and command_id=$2 for share',
            [world, request.command.commandId],
          );
          const claim = q.rows[0];
          if (
            q.rows.length !== 1 ||
            !claim ||
            claim.authority_kind !== 'VERSIONED_AUTOMATIC' ||
            claim.queue_state !== 'CLAIMED' ||
            claim.claimed_by !== lease.holderId ||
            claim.claim_fencing_token !== lease.fencingToken ||
            BigInt(text(claim.available_at_sim_time)) >
              request.command.simTime.ticks
          )
            invalid('ACTUAL_AUTOMATIC_CLAIM_AND_FENCE_REQUIRED');
          return freeze({
            transition: fresh.transition,
            financialPostingBatches: [fresh.posting],
            inventoryPostings: [],
            outboxMessages: [],
            currentMaterializations: [],
            receipt: createFinalCommandReceipt({
              command: request.command,
              transition: fresh.transition,
              outcome: 'COMMITTED',
              reasonCode: null,
              simTime: request.command.simTime,
              recordedAtReal: request.observedAtReal,
            }),
            authorityKind: 'VERSIONED_AUTOMATIC',
            commitAssertion: createWorldWriterCommitAssertion(
              lease,
              fresh.head.worldVersion,
            ),
            observedAtReal: request.observedAtReal,
            officeOperatingSourceReadBinding: fresh.binding,
          });
        }),
      );
    },
  });
  async function installPreparation(
    obtain: () => PreparedBeneficialHousingRentSource,
    ownsNewToken: boolean,
  ): Promise<void> {
    if (prepared || preparing) invalid('SOURCE_ALREADY_PREPARED');
    preparing = true;
    let token: PreparedBeneficialHousingRentSource | undefined;
    let reserved = false,
      transferred = false;
    try {
      token = obtain();
      const b = consumeBeneficialHousingRentSource(token);
      if (b.worldId !== world) invalid('EXACT_WORLD_REQUIRED');
      if (preparationOwners.has(token))
        invalid('VERIFIED_SOURCE_ALREADY_OWNED');
      preparationOwners.set(token, runtime);
      reserved = true;
      await config.database.transaction(async (tx) => {
        const registered = await registeredFrom(tx, b);
        const row = await withReader(tx, () =>
          lockBeneficialRentHeaderFrom(tx, world, b.receipts[0]!.countryId),
        );
        checkBase(b, row);
        registeredAdmission(registered, row.admission_ref);
      });
      if (closed) invalid('RUNTIME_RETIRED_DURING_PREPARATION');
      prepared = token;
      transferred = true;
    } finally {
      preparing = false;
      if (token && !transferred) {
        if (reserved && preparationOwners.get(token) === runtime)
          preparationOwners.delete(token);
        // A caller's borrowed token remains live if transfer never succeeded.
        if (ownsNewToken) retireBeneficialHousingRentSource(token);
      }
    }
  }
  const runtime: Readonly<PostwarBeneficialHousingRentRuntime> = Object.freeze({
    candidateFactory,
    sourceCommitProtectionPort: port,
    prepare(input: PostwarBeneficialHousingRentPreparation): Promise<void> {
      return run(() =>
        installPreparation(
          () => prepareBeneficialHousingRentSource(input),
          true,
        ),
      );
    },
    prepareFromVerifiedSource(
      preparation: PreparedBeneficialHousingRentSource,
    ): Promise<void> {
      return run(() => installPreparation(() => preparation, false));
    },
    assertSourceBeforeClaim(
      input: Parameters<
        PostwarBeneficialHousingRentRuntime['assertSourceBeforeClaim']
      >[0],
    ): Promise<void> {
      return run(() =>
        config.database.transaction(async (tx) => {
          await derive(tx, input.command, input.observedAtReal);
        }),
      );
    },
    ...(recovery ? { assertRecoveryPublicationFrom } : {}),
    discoverRegisteredDue() {
      return run(async () => {
        if (
          !recovery ||
          !dueEnvironment ||
          !runtimeSources.get(runtime)?.isolated
        )
          invalid('ISOLATED_TEST_ONLY_RENT_RECOVERY_REQUIRED');
        base(); // A live prepared source is mandatory even for discovery.
        const row = await config.database.transaction(async (tx) => {
          const tick = await recovery.observe(tx);
          const result = await withReader(tx, () =>
            tx.query<{
              command_id: string;
              country_id: string;
              lease_id: string;
              period_index: string;
              issued_tick: string;
            }>(
              'select * from world_v2.next_test_only_rent_publication($1, $2, $3, $4)',
              [
                world,
                config.workerId,
                afterIneligible?.tick ?? null,
                afterIneligible?.id ?? null,
              ],
            ),
          );
          const item = result.rows[0];
          return item && BigInt(item.issued_tick) <= BigInt(tick) ? item : null;
        });
        if (!row) {
          afterIneligible = null;
          return [];
        }
        // Enumeration holds the admission/head lock. Finish that transaction
        // before locking an original; settlement locks the original first.
        const refusal = await config.database.transaction(async (tx) => {
          await assertDirectRentWorker(tx, config.workerRole);
          const lineage = new DurableV08LedgerLineageReader({
            database: config.database,
            sha256Hex: sha,
          });
          const command = await lineage.readCommandFrom(
            tx,
            world,
            row.command_id,
          );
          const queued = await tx.query(
            'select 1 from world_v2.command_queue where world_id=$1 and command_id=$2',
            [world, row.command_id],
          );
          // The held original lock serializes all enqueue/settle attempts.
          // A durable FIFO row is always handled by the normal consumer.
          if (queued.rows.length !== 0) return null;
          const cutoff = await tx.query<{ observed: string }>(
            'select to_char(clock_timestamp() at time zone \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"\') as observed',
          );
          try {
            await derive(tx, command, text(cutoff.rows[0]?.observed));
          } catch (e) {
            // Only known business refusals, before queue mutation. Durable
            // FIFO claims, authority failures, and SQL errors never take this path.
            if (
              !(e instanceof Error) ||
              ![
                'BENEFICIAL_HOUSING_INVALID: period already paid or skipped',
                'BENEFICIAL_HOUSING_INVALID: rent period not yet due/outside lease',
                'BENEFICIAL_HOUSING_INVALID: insufficient tenant beneficial funds',
                'BENEFICIAL_HOUSING_INVALID: wrong narrow rent command scope/head/idempotency',
                'BENEFICIAL_RENT_SOURCE:EXACT_HELD_CURRENT_HEAD_REQUIRED',
                'BENEFICIAL_RENT_SOURCE:COMMAND_PRECEDES_ACTUAL_PREFIX',
              ].includes(e.message)
            )
              throw e;
            return new IsolatedRentRecoveryCandidateIneligible(
              row.command_id,
              e.message,
            );
          }
          return null;
        });
        if (refusal) {
          afterIneligible = { tick: row.issued_tick, id: row.command_id };
          throw refusal;
        }
        afterIneligible = null;
        return [
          Object.freeze({
            worldId: world,
            environment: dueEnvironment,
            commandId: row.command_id,
            countryId: row.country_id,
            leaseId: row.lease_id,
            periodIndex: row.period_index,
          }),
        ];
      });
    },
    publishRegisteredDue(input: RegisteredRentDueSelector) {
      const selector = Object.freeze({ ...input });
      return run(async () => {
        if (
          !dueEnvironment ||
          selector.environment !== dueEnvironment ||
          selector.worldId !== world ||
          !runtimeSources.get(runtime)?.isolated
        )
          invalid('ISOLATED_TEST_ONLY_RENT_PUBLICATION_REQUIRED');
        return config.database.transaction(async (tx) => {
          await assertDirectRentWorker(tx, config.workerRole);
          return enqueueRegisteredRentDueFrom(
            tx,
            config.database,
            selector,
            async (command, finalized) => {
              const p = intent(command);
              if (
                command.worldId !== world ||
                command.countryId !== selector.countryId ||
                command.commandId !== selector.commandId ||
                p.leaseId !== selector.leaseId ||
                p.periodIndex !== selector.periodIndex
              )
                invalid('EXACT_REGISTERED_RENT_LEASE_PERIOD_REQUIRED');
              if (!finalized) {
                // Source validity is a real-time window. The isolated host's
                // simulated tick and injectable real-time callback cannot extend it.
                if (recovery) {
                  // The claim and atomic paths lock submission, writer, then
                  // head/source. Keep that order through the queue insertion.
                  const writer = await tx.query(
                    `select 1 from world_v2.world_writer_lease where world_id=$1 and holder_id=$2
                       and renewed_at_real<=clock_timestamp() and lease_expires_at_real>clock_timestamp()
                      for share`,
                    [world, config.workerId],
                  );
                  if (writer.rows.length !== 1)
                    invalid('ACTUAL_DUE_RENT_WRITER_FENCE_REQUIRED');
                }
                const observed = await tx.query<{ cutoff: string }>(
                  `select to_char(clock_timestamp() at time zone 'UTC',
                     'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as cutoff`,
                );
                const current = await derive(
                  tx,
                  command,
                  text(observed.rows[0]?.cutoff),
                );
                if (
                  recovery &&
                  (await lockRecoveryPublicationNow(tx, command)) !==
                    current.binding.publicationRef
                )
                  invalid('EXACT_PUBLISHED_CLOCK_AND_RIGHTS_REQUIRED');
                return;
              }
              // A finalized period is no longer payable. Recover its bound receipt
              // only while its admitted country/lease source remains readable.
              if (recovery) await assertRecoveryPublicationFrom(tx, command);
              const b = base();
              const state = await registeredFrom(tx, b);
              await withReader(tx, async () => {
                const header = await lockBeneficialRentHeaderFrom(
                  tx,
                  world,
                  command.countryId,
                );
                checkBase(b, header);
                registeredAdmission(state, header.admission_ref);
                const rights = b.receipts.find(
                  (r) => r.countryId === command.countryId,
                );
                if (
                  header.receipt_fingerprint !== p.receiptFingerprint ||
                  !rights ||
                  rights.fingerprint !== p.receiptFingerprint ||
                  !rights.leases.some((l) => l.leaseId === p.leaseId)
                )
                  invalid('EXACT_COUNTRY_RIGHTS_ORIGINAL_REQUIRED');
              });
            },
            recovery ? config.workerId : null,
          );
        });
      });
    },
    async discoverContinuousDueData(
      countryId: string,
    ): Promise<Readonly<ContinuousBeneficialRentDueData>> {
      const data = await runtime.discoverContinuousRentDeadlineData(countryId);
      // Preserve the existing due-only public shape for callers such as #400.
      return freeze({
        classification: data.classification,
        head: data.head,
        seedFingerprint: data.seedFingerprint,
        registrationRef: data.registrationRef,
        startReceiptId: data.startReceiptId,
        clockRevision: data.clockRevision,
        clockFactSha256: data.clockFactSha256,
        simTime: data.simTime,
        periods: data.periods,
      });
    },
    discoverContinuousRentDeadlineData(
      countryId: string,
    ): Promise<Readonly<ContinuousBeneficialRentDeadlineData>> {
      return run(() =>
        config.database.transaction(async (tx) => {
          if (
            recovery ||
            dueEnvironment ||
            runtimeSources.get(runtime)?.isolated ||
            !registeredClock ||
            !paged ||
            !/^COUNTRY_(0[1-9]|[1-6][0-9]|70)$/u.test(countryId)
          )
            invalid('CONTINUOUS_REAL_PAGED_RENT_SCOPE_REQUIRED');
          const b = base();
          await assertDirectRentWorker(tx, config.workerRole);
          const registered = await registeredFrom(tx, b);
          if (
            !registered ||
            registered.controlMode !== 'CONTINUOUS' ||
            registered.mode !== 'RUNNING'
          )
            invalid('CONTINUOUS_REAL_RUNNING_RENT_CLOCK_REQUIRED');
          const row = await withReader(tx, async () => {
            const r = await tx.query<Record<string, unknown>>(
              'select * from world_v2.read_postwar_beneficial_rent_paged_current($1,$2)',
              [world, countryId],
            );
            if (r.rows.length !== 1)
              invalid('REGISTERED_ADMITTED_SOURCE_MISSING');
            const x = r.rows[0]!;
            checkBase(b, x);
            if (x.history_mode !== 'GENUINE_SHARED_PAGED_CORE_REPLAY_REQUIRED')
              invalid('EXACT_PAGED_RENT_SCOPE_REQUIRED');
            return x;
          });
          registeredAdmission(registered, row.admission_ref);
          const prefix = {
            head: {
              worldVersion: text(row.world_version),
              eventSequence: text(row.event_sequence),
            },
            frames: null,
          };
          const current = await currentFrom(
            tx,
            countryId,
            b,
            prefix,
            text(row.admission_ref),
          );
          const rights = b.receipts.find((r) => r.countryId === countryId),
            state = current.states.get(countryId);
          if (
            !rights ||
            !state ||
            BigInt(registered.simTime) < current.lastSim ||
            current.financial.worldVersion !== prefix.head.worldVersion
          )
            invalid('GENUINE_CURRENT_RENT_DUE_LINEAGE_REQUIRED');
          const unpaid = deriveBeneficialHousingRentNextUnpaidPeriods({
            receipt: rights,
            state,
            financialBefore: current.financial,
          });
          const observed = SimTime.fromTicks(registered.simTime).ticks;
          const periods = Object.freeze(
            unpaid.filter((period) => BigInt(period.dueSimTime) <= observed),
          );
          const lookup = indexContinuousRentPeriods(
            rights.leases,
            state.paid,
            unpaid,
          );
          // Independently read every genuine lease at the same registered
          // tick/head in one reader statement, reducing network round trips
          // without changing the SQL original, grants, or Core replay.
          await withReader(tx, async () => {
            const result = await tx.query<{ lease_id: string; scope: unknown }>(
              CONTINUOUS_RENT_DUE_ORIGINAL_BATCH_SQL,
              [
                world,
                countryId,
                JSON.stringify(rights.leases.map((lease) => lease.leaseId)),
                registered.simTime,
                prefix.head.worldVersion,
                prefix.head.eventSequence,
              ],
            );
            if (result.rows.length !== rights.leases.length)
              invalid('CONTINUOUS_SQL_RENT_DUE_ORIGINAL_REQUIRED');
            for (const [index, lease] of rights.leases.entries()) {
              const original = result.rows[index]!;
              if (original.lease_id !== lease.leaseId)
                invalid('CONTINUOUS_SQL_RENT_DUE_ORIGINAL_REQUIRED');
              const { due: next, nextPeriodIndex } = lookup(lease.leaseId);
              assertContinuousRentDueOriginal({
                worldId: world,
                countryId,
                leaseId: lease.leaseId,
                seedFingerprint: b.seedFingerprint,
                registrationRef: text(row.registration_ref),
                genesisReceiptFingerprint: rights.fingerprint,
                worldVersion: prefix.head.worldVersion,
                eventSequence: prefix.head.eventSequence,
                simTime: registered.simTime,
                nextPeriodIndex,
                startTick: lease.startTick,
                endTick: lease.endTick,
                periodTicks: lease.periodTicks,
                coreDue:
                  next && BigInt(next.dueSimTime) <= observed
                    ? next
                    : undefined,
                coreNextUnpaid: next ?? null,
                sql: original.scope,
              });
            }
          });
          // Never return data read across an expired session or a changed
          // registered checkpoint, even if the due list is empty.
          await assertContinuousRentCheckpoint(tx, registered);
          return freeze<Readonly<ContinuousBeneficialRentDeadlineData>>({
            classification:
              'CORE_REPLAYED_RENT_DUE_DATA_NOT_EXECUTION_AUTHORITY',
            head: { worldId: world, ...prefix.head },
            seedFingerprint: b.seedFingerprint,
            registrationRef: text(row.registration_ref),
            startReceiptId: registered.startReceiptId,
            clockRevision: registered.clockRevision,
            clockFactSha256: registered.clockFactSha256,
            simTime: registered.simTime,
            periods,
            earliestUnpaidPeriod: unpaid[0] ?? null,
          });
        }),
      );
    },
    readCurrentReceipt(
      input: Parameters<
        PostwarBeneficialHousingRentRuntime['readCurrentReceipt']
      >[0],
    ): Promise<Readonly<PostwarBeneficialHousingRentCurrentReceipt>> {
      return run(() =>
        config.database.transaction(async (tx) => {
          const b = base();
          const registered = await registeredFrom(tx, b);
          const { row, prefix } = await withReader(tx, async () => {
            const r = await tx.query<Record<string, unknown>>(
              paged
                ? 'select * from world_v2.read_postwar_beneficial_rent_paged_current($1,$2)'
                : 'select * from world_v2.read_postwar_beneficial_rent_current($1,$2)',
              [world, input.countryId],
            );
            if (r.rows.length !== 1)
              invalid('REGISTERED_ADMITTED_SOURCE_MISSING');
            const row = r.rows[0]!;
            checkBase(b, row);
            if (
              paged &&
              row.history_mode !== 'GENUINE_SHARED_PAGED_CORE_REPLAY_REQUIRED'
            )
              invalid('EXACT_PAGED_RENT_SCOPE_REQUIRED');
            const prefix = paged
              ? {
                  head: {
                    worldVersion: text(row.world_version),
                    eventSequence: text(row.event_sequence),
                  },
                  frames: null,
                }
              : decodeBoundedPostwarCanonicalPrefix({
                  worldId: world,
                  prefixRow: row.prefix,
                  journal: decodeBoundedPostwarJournal(row.journal),
                });
            return { row, prefix };
          });
          registeredAdmission(registered, row.admission_ref);
          // Restore the actual worker before any fixed sibling-source delegation.
          const current = await currentFrom(
              tx,
              input.countryId,
              b,
              prefix,
              paged ? text(row.admission_ref) : undefined,
            ),
            rights = b.receipts.find((r) => r.countryId === input.countryId);
          const original = current.states.get(input.countryId);
          if (!rights || !original) invalid('EXACT_LEASE_PERIOD_REQUIRED');
          // An unregistered historical read can only observe through its last
          // committed command. Sibling V1 commands may have advanced that head.
          const simTime = SimTime.fromTicks(
            registered?.simTime ?? String(current.lastSim),
          );
          if (simTime.ticks < current.lastSim)
            invalid('RENT_CLOCK_BEHIND_REPLAY');
          const state =
            original.worldVersion === current.financial.worldVersion
              ? original
              : synchronizeBeneficialHousingRentState(
                  {
                    receipt: rights,
                    state: original,
                    financial: current.financial,
                  },
                  sha,
                );
          const periodLedger = readBeneficialRentPeriodLedger({
            receipt: rights,
            state,
            financialBefore: current.financial,
            simTime,
            leaseId: input.leaseId,
            periodIndex: input.periodIndex,
          });
          const paid =
            state.paid.find(
              (p) =>
                p.leaseId === input.leaseId &&
                p.periodIndex === input.periodIndex,
            ) ?? null;
          return freeze<Readonly<PostwarBeneficialHousingRentCurrentReceipt>>({
            classification:
              'CORE_REPLAYED_RENT_RECEIPT_DATA_NOT_EXECUTION_AUTHORITY',
            status: paid ? 'PAID' : 'UNPAID',
            head: { worldId: world, ...prefix.head },
            seedFingerprint: b.seedFingerprint,
            registrationRef: text(row.registration_ref),
            receipt: paid,
            periodLedger,
          });
        }),
      );
    },
    close() {
      if (closing) return closing;
      closed = true;
      closing = Promise.allSettled([...pending]).then(() => {
        if (prepared) {
          preparationOwners.delete(prepared);
          retireBeneficialHousingRentSource(prepared);
        }
        prepared = undefined;
      });
      return closing;
    },
  });
  const isolated =
    !paged &&
    world.startsWith('WORLD_TEST_ONLY_') &&
    /^TEST_ONLY_[A-Z0-9_]+$/u.test(config.clockBindingRef) &&
    !registeredWorldExecutionClockScope(config.clock);
  runtimes.add(runtime);
  runtimeSources.set(
    runtime,
    Object.freeze({
      worldId: world,
      workerId: config.workerId,
      workerRole: config.workerRole,
      database: config.database,
      clock: config.clock,
      clockBindingRef: config.clockBindingRef,
      isolated,
      isolatedDueCommitPort: isolated ? commitPort(true) : null,
      live: () => !closed,
      preparation: () => {
        base();
        if (!prepared) invalid('SOURCE_NOT_PREPARED');
        return prepared;
      },
    }),
  );
  return runtime;
}
