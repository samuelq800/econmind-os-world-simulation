/** Daily reconciliation of already recorded business. This is a reader over
 * the existing Core fold, not a second writer, stage mapping or day receipt.
 * Custody of the independent day originals and the clock remains with Worker. */
import { canonicalSha256, type Sha256Hex } from '../commands/command.js';
import {
  readFinanceSocialReplayContinuation,
  readFinanceSocialReplayContinuationView,
  type FinanceSocialReplayContinuation,
  type FinanceSocialReplayContinuationView,
  type FinanceSocialReplayHead,
} from '../commands/finance-social-replay-continuation.js';
import {
  readPostwarNarrowGoodsLifecycleFrontier,
  type PublicServiceTreasuryOriginal,
} from '../commands/finance-budget-native.js';
import { SOCIAL_JOB_MATCH_DUE_COMMAND } from '../commands/social-employment-service.js';
import {
  foundationFactBinding,
  type FoundationFact,
  type FoundationTraceRequest,
} from '../engine-kernels/foundation-provenance.js';
import { readBeneficialRentStatement } from '../finance/beneficial-housing-rent.js';
import type { FinancialLedgerState } from '../finance/financial-ledger.js';
import type { InventoryLedgerState } from '../inventory/inventory-ledger.js';
import { Money } from '../numeric/money.js';
import { Quantity } from '../numeric/quantity.js';
import { SimTime } from '../numeric/sim-time.js';
import {
  applyPopulationFacts,
  createE01DailyBoundary,
  type PopulationEngineState,
  type PopulationFact,
} from '../population/population-engine.js';
import {
  canonicalHashInput,
  canonicalSerialize,
} from '../serialization/canonical.js';
import {
  deriveDailySettlementFrontier,
  type DailySettlementFrontierInput,
} from './daily-settlement-frontier.js';
import {
  ENGINE_STAGE_MAPPING_ENTRIES,
  SETTLEMENT_STAGE_ENTRIES,
} from './deterministic-order.js';
import { SIMULATION_TICKS_PER_DAY } from './simulation-clock.js';
import { readDailyLabourMatches } from './daily-labour-match-evidence.js';
import { prepareDailyPublicServicesPhase } from './daily-public-services-phase.js';

interface DayScope {
  readonly worldId: string;
  readonly startReceiptId: string;
  readonly boundaryIndex: string;
  readonly closedHeadFactSha256: string;
  readonly seedFingerprint: string;
  readonly head: FinanceSocialReplayHead;
}

export interface DailyBusinessOriginal extends DayScope {
  /** At START this is the seed fingerprint. Thereafter use the immutable
   * prefix through the preceding day, independent of replay page sizes. */
  readonly priorHistoryFingerprint: string;
  readonly openingPopulation: PopulationEngineState;
  readonly populationFacts: readonly PopulationFact[];
  readonly observedPopulation: PopulationEngineState;
  readonly observedFinancialFingerprint: string;
  readonly observedInventoryFingerprint: string;
}

export interface DailyStageOriginal extends DayScope {
  readonly stageId: string;
  readonly phaseReceiptFactSha256: string | null;
  /** Source attribution, not an Engine-to-Stage execution registration. */
  readonly kind: 'OBSERVED' | 'ZERO_EVENTS' | 'PENDING';
  readonly commandIds: readonly string[];
  readonly populationFactIds: readonly string[];
}

// In the supported mixed replay the only inventory operations are transfers
// (including a move to/from reserved or in transit). Sum all buckets: neither
// shipment nor changing title creates a second physical unit. New production
// and consumption families need their own explicit E08 flow originals.
function reconcileTransfers(
  opening: InventoryLedgerState,
  closing: InventoryLedgerState,
) {
  const totals = new Map<string, Quantity>();
  for (const [state, before] of [
    [opening, true],
    [closing, false],
  ] as const) {
    for (const { account, quantity } of state.balances) {
      const key = canonicalSerialize([account.commodityId, account.unit]);
      const current = totals.get(key) ?? Quantity.from('0', account.unit);
      totals.set(
        key,
        before ? current.add(quantity) : current.subtract(quantity),
      );
    }
  }
  for (const total of totals.values()) {
    if (!total.amount.isZero()) invalid('UNRECONCILED_PHYSICAL_STOCK');
  }
}

function invalid(reason: string): never {
  throw Error('DAILY_EVIDENCE_' + reason);
}

const same = (a: unknown, b: unknown) =>
  canonicalSerialize(a) === canonicalSerialize(b);

// Financial positions use debit-positive and credit-negative signs. Never
// cancel one currency, borrower, or claim against another. Beneficial assets
// of the same claimant can be spread across multiple subaccounts.
function reconcileFinance(financial: FinancialLedgerState) {
  const sums = new Map<string, Money>();
  for (const { account, netDebitBalance } of financial.positions) {
    const { currency, accountClass, claimId, ownerId, counterpartyEntityId } =
      account;
    const accumulate = (key: string) =>
      sums.set(
        key,
        (sums.get(key) ?? Money.from('0', currency)).add(netDebitBalance),
      );
    accumulate(currency);
    if (claimId !== null) {
      const debt = accountClass === 'LIABILITY' || accountClass === 'PAYABLE';
      const parties = debt
        ? [counterpartyEntityId, ownerId]
        : [ownerId, counterpartyEntityId];
      accumulate(canonicalSerialize([currency, claimId, ...parties]));
    }
  }
  for (const balance of sums.values()) {
    if (!balance.amount.isZero())
      invalid('UNBALANCED_FINANCIAL_CLAIM_OR_CURRENCY');
  }
}

function requireScope(actual: DayScope, expected: DayScope) {
  for (const key of Object.keys(expected) as (keyof DayScope)[]) {
    if (!same(actual[key], expected[key])) invalid('DAY_SCOPE_MISMATCH');
  }
}

/** Walk issued H0 and each verified page once. Frames are complete COMMITTED
 * groups; a plan, reservation or budget approval produces no synthetic money
 * or stock. Return posting references only, never infer GDP from turnover. */
function createDayReader(scope: DayScope, boundary: bigint, sha: Sha256Hex) {
  let last: FinanceSocialReplayContinuationView | undefined;
  let opening: InventoryLedgerState | undefined;
  let history = scope.seedFingerprint,
    prior = history;
  const start = boundary - BigInt(SIMULATION_TICKS_PER_DAY);
  const rows = new Map<
    string,
    Readonly<{
      commandId: string;
      countryId: string;
      commandType: string;
      simTime: string;
      eventIds: readonly string[];
      financialBatchIds: readonly string[];
      inventoryPostingIds: readonly string[];
    }>
  >();
  function observe(page: FinanceSocialReplayContinuationView) {
    last = readFinanceSocialReplayContinuationView(
      page,
      sha,
      last?.chainFingerprint ?? null,
    );
    if (
      last.worldId !== scope.worldId ||
      last.seedFingerprint !== scope.seedFingerprint ||
      !same(last.expectedHead, scope.head)
    )
      invalid('REPLAY_SCOPE_MISMATCH');
    if (last.pageCount === '0') opening = last.result.inventoryState;
    for (const frame of last.lastPage.frames) {
      const { command } = frame;
      // Phase 13 already uses [start, end). The scheduling cutoff is separate.
      if (command.simTime.ticks >= boundary)
        invalid('LATER_DAY_REQUIRES_BOUNDARY_SNAPSHOT');
      history = canonicalSha256(
        canonicalHashInput({ prior: history, frame }),
        sha,
      );
      if (command.simTime.ticks < start) {
        prior = history;
        continue;
      }
      rows.set(
        command.commandId,
        Object.freeze({
          commandId: command.commandId,
          commandType: command.commandType,
          countryId: command.countryId,
          simTime: command.simTime.toCanonicalValue(),
          eventIds: Object.freeze([...frame.transition.eventIds]),
          financialBatchIds: Object.freeze(
            frame.financialPostingBatches.map(
              (b) => (b as { batchId: string }).batchId,
            ),
          ),
          inventoryPostingIds: Object.freeze(
            frame.inventoryPostings.map(
              (p) => (p as { postingId: string }).postingId,
            ),
          ),
        }),
      );
    }
  }
  function read() {
    if (!last?.complete || !opening || !same(last.head, scope.head))
      invalid('INCOMPLETE_REPLAY');
    return { last, rows, prior, history, opening };
  }
  return { observe, read };
}

interface DailyOriginals {
  readonly frontier: DailySettlementFrontierInput;
  readonly trace: FoundationTraceRequest;
  readonly original: FoundationFact<DailyBusinessOriginal>;
  readonly stages: readonly FoundationFact<DailyStageOriginal>[];
}

type ServiceInput = Parameters<typeof prepareDailyPublicServicesPhase>[0];
export interface PagedDailyPreparationRequest extends DailyOriginals {
  /** A single country's held originals at the current Phase 8 frontier. */
  readonly publicServices?: Omit<
    ServiceInput,
    'frontier' | 'trace' | 'continuation'
  >;
}

function openDay(input: DailyOriginals, sha256Hex: Sha256Hex) {
  const frontier = deriveDailySettlementFrontier(input.frontier);
  if (
    frontier.state === 'NO_CROSSED_BOUNDARY' ||
    input.trace.snapshotAt.unit !== 'sim_millisecond' ||
    input.trace.snapshotAt.amount !== frontier.boundarySimTime
  )
    invalid('EARLIEST_CROSSED_BOUNDARY_REQUIRED');
  const original = foundationFactBinding(
    input.trace,
    input.original,
    'daily original',
  );
  const day = input.original.payload;
  const scope: DayScope = {
    worldId: frontier.worldId,
    startReceiptId: frontier.startReceiptId,
    boundaryIndex: frontier.boundaryIndex,
    closedHeadFactSha256: input.frontier.closedHeadFactSha256,
    seedFingerprint: day.seedFingerprint,
    head: day.head,
  };
  requireScope(day, scope);
  const boundary = BigInt(frontier.boundarySimTime);
  return {
    frontier,
    original,
    day,
    scope,
    boundary,
    sha256Hex,
    ...createDayReader(scope, boundary, sha256Hex),
  };
}

export function prepareDailySettlementEvidence(
  input: DailyOriginals & {
    /** Issued origin, followed by all verified pages up to the period cutoff. */
    readonly pages: Iterable<FinanceSocialReplayContinuationView>;
    readonly sha256Hex: Sha256Hex;
  },
) {
  const reader = openDay(input, input.sha256Hex);
  for (const page of input.pages) reader.observe(page);
  return reconcileDay(input, reader, null);
}

export type DailySettlementEvidence = ReturnType<
  typeof prepareDailySettlementEvidence
>;
const observations = new WeakMap<
  DailySettlementEvidence,
  FinanceSocialReplayContinuationView
>();

/** Check identity without replaying earlier pages or trusting a copied report. */
export function assertPagedDailyObservation(
  day: DailySettlementEvidence,
  view: FinanceSocialReplayContinuationView,
) {
  if (observations.get(day) !== view)
    invalid('SAME_ISSUED_DAILY_OBSERVATION_REQUIRED');
}

/** Worker observes H0 and every page as it is verified. Retain the opening
 * stock and current-day references only. The live cursor is borrowed for
 * Phase 8, and is still retired by the existing Worker owner. */
export function createPagedDailyPreparation(
  input: PagedDailyPreparationRequest,
  sha256Hex: Sha256Hex,
  treasury?: PublicServiceTreasuryOriginal,
) {
  const reader = openDay(input, sha256Hex);
  const held =
    treasury === undefined ? undefined : Object.freeze({ ...treasury });
  const pin = canonicalSha256(canonicalHashInput(input), sha256Hex);
  return Object.freeze({
    observe(
      continuation: FinanceSocialReplayContinuation,
    ): FinanceSocialReplayContinuationView['result'] {
      const page = readFinanceSocialReplayContinuation(continuation);
      reader.observe(page);
      return page.result;
    },
    finish(
      continuation: FinanceSocialReplayContinuation,
    ): DailySettlementEvidence {
      if (
        reader.read().last !==
          readFinanceSocialReplayContinuation(continuation) ||
        pin !== canonicalSha256(canonicalHashInput(input), sha256Hex)
      )
        invalid('SAME_HELD_ORIGINALS_AND_CURSOR_REQUIRED');
      const services =
        input.publicServices === undefined
          ? null
          : prepareDailyPublicServicesPhase(
              {
                ...input.publicServices,
                frontier: input.frontier,
                trace: input.trace,
                continuation,
              },
              held,
            );
      const result = reconcileDay(input, reader, services);
      observations.set(result, reader.read().last);
      return result;
    },
  });
}

function reconcileDay(
  input: PagedDailyPreparationRequest,
  reader: ReturnType<typeof openDay>,
  publicServices: ReturnType<typeof prepareDailyPublicServicesPhase> | null,
) {
  const { frontier, original, day, scope, boundary, sha256Hex } = reader;
  const { last, rows, prior, history, opening } = reader.read();
  const { financialState: financial, inventoryState: inventory } = last.result;
  const fingerprint = (value: unknown) =>
    canonicalSha256(canonicalHashInput(value), sha256Hex);
  const historyThrough = (
    index: string,
    prefix: string,
    population: PopulationEngineState,
  ) =>
    fingerprint({
      worldId: scope.worldId,
      startReceiptId: scope.startReceiptId,
      boundaryIndex: index,
      prefix,
      population,
    });
  const previous = input.frontier.closedThroughBoundaryIndex;
  if (
    day.priorHistoryFingerprint !==
    (previous === '0'
      ? prior
      : historyThrough(previous, prior, day.openingPopulation))
  )
    invalid('PRIOR_HISTORY_CHANGED');
  // The prefix check establishes consistency with the supplied population.
  // This path has no independent closed-day record binding that population
  // to the previous boundary. A matching checksum cannot authenticate it.
  const priorBoundary =
    previous === '0'
      ? null
      : Object.freeze({
          boundaryIndex: previous,
          status: 'PENDING' as const,
          reason: 'PRIOR_BOUNDARY_ORIGINAL_REQUIRED' as const,
        });
  if (
    !financial ||
    !inventory ||
    financial.worldVersion !== last.head.worldVersion ||
    inventory.worldVersion !== last.head.worldVersion ||
    fingerprint(financial) !== day.observedFinancialFingerprint ||
    fingerprint(inventory) !== day.observedInventoryFingerprint
  )
    invalid('OBSERVED_LEDGER_MISMATCH');
  reconcileFinance(financial);
  reconcileTransfers(opening, inventory);

  const population = applyPopulationFacts({
    boundary: createE01DailyBoundary(frontier.boundaryIndex),
    state: day.openingPopulation,
    facts: day.populationFacts,
  });
  const countries = new Set(population.state.countries.map((c) => c.countryId));
  if (
    !countries.size ||
    population.idempotentFactIds.length ||
    population.reconciliationWarnings.length ||
    !same(population.state, day.observedPopulation) ||
    financial.accounts.some((a) => !countries.has(a.countryId)) ||
    inventory.balances.some((b) => !countries.has(b.account.countryId)) ||
    [...rows.values()].some((r) => !countries.has(r.countryId)) ||
    last.result.socialCountries.some((c) => !countries.has(c.countryId))
  )
    invalid('POPULATION_OR_COUNTRY_MISMATCH');

  if (
    !Array.isArray(input.stages) ||
    input.stages.length !== SETTLEMENT_STAGE_ENTRIES.length
  )
    invalid('EXPLICIT_STAGE_ORIGINALS_REQUIRED');
  const facts = new Set([original.factRef]);
  if (publicServices && input.publicServices) {
    const { policies, demand, supply, delivery, outstanding, previous } =
      input.publicServices;
    for (const service of [
      policies,
      demand,
      supply,
      delivery,
      outstanding,
      previous,
    ]) {
      if (!service) continue;
      if (facts.has(service.factRef)) invalid('DUPLICATE_ORIGINAL');
      facts.add(service.factRef);
    }
  }
  const unassigned = new Set(rows.keys());
  const populationIds = new Set(
    population.newlyAppliedFacts.map((f) => f.factId),
  );
  // An outstanding reservation is a plan, never a filled position. Keep its
  // identity without returning the stored command or inventing payroll.
  const labourPlans = Object.freeze(
    last.result.socialCountries.flatMap(({ countryId, lifecycle }) =>
      lifecycle.employment.plans
        .filter((p) => p.state === 'PENDING')
        .map(({ planCommandId, planFingerprint }) =>
          Object.freeze({ countryId, planCommandId, planFingerprint }),
        ),
    ),
  );
  // The current and later phases have no receipts yet. A generic empty row
  // cannot establish a zero match or a complete service book.
  const labourPending =
    labourPlans.length > 0 ||
    (frontier.nextPhase?.stageId === 'LABOUR_MARKET' &&
      ![...rows.values()].some(
        (r) => r.commandType === SOCIAL_JOB_MATCH_DUE_COMMAND,
      ));
  const servicePending =
    publicServices?.status === 'HOLD' ||
    (publicServices === null &&
      frontier.state === 'NEXT_PHASE_REQUIRED' &&
      frontier.nextPhase.stageId === 'PUBLIC_SERVICES');
  // Preserve the first actionable phase separately from the remaining work.
  // Each row retains its attributed events whether or not it has a receipt.
  const currentPhase =
    frontier.nextPhase &&
    Object.freeze({
      ...frontier.nextPhase,
      status: 'PENDING' as const,
      reason: 'CURRENT_PHASE_BUSINESS_EVIDENCE_REQUIRED' as const,
    });
  const stages = SETTLEMENT_STAGE_ENTRIES.map((stage, index) => {
    const fact = input.stages[index]!;
    const binding = foundationFactBinding(input.trace, fact, 'daily stage');
    const data = fact.payload;
    requireScope(data, scope);
    const requiresPendingOriginal =
      (stage.id === 'LABOUR_MARKET' && labourPending) ||
      (stage.id === 'PUBLIC_SERVICES' && servicePending);
    // Receipts form a verified ordered prefix. Neither an empty source row nor
    // a real command can complete the current phase or a later one on its own.
    const pending = requiresPendingOriginal || index >= frontier.phaseCount;
    if (
      facts.has(binding.factRef) ||
      !binding.predecessorFactRefs.includes(original.factRef) ||
      data.stageId !== stage.id ||
      data.phaseReceiptFactSha256 !==
        (input.frontier.currentBoundaryPhaseReceipts[index]?.factSha256 ??
          null) ||
      !Array.isArray(data.commandIds) ||
      !Array.isArray(data.populationFactIds) ||
      (data.kind === 'PENDING'
        ? !pending
        : requiresPendingOriginal ||
          data.kind !==
            (data.commandIds.length || data.populationFactIds.length
              ? 'OBSERVED'
              : 'ZERO_EVENTS'))
    )
      invalid('EXACT_ORDERED_STAGE_REQUIRED');
    facts.add(binding.factRef);
    for (const id of data.commandIds)
      if (!unassigned.delete(id)) invalid('DUPLICATE_OR_FOREIGN_COMMAND');
    for (const id of data.populationFactIds)
      if (!populationIds.delete(id))
        invalid('DUPLICATE_OR_FOREIGN_POPULATION_FACT');
    return Object.freeze({
      stageId: stage.id,
      constitutionSourceId: stage.sourceId,
      // A phase receipt authenticates order, not exhaustive business coverage.
      // Preserve the source declaration separately from the review result.
      sourceKind: data.kind,
      kind:
        pending || data.kind === 'ZERO_EVENTS'
          ? ('PENDING' as const)
          : data.kind,
      originalFingerprint: fingerprint(binding),
      commands: Object.freeze(data.commandIds.map((id) => rows.get(id)!)),
      populationFactIds: Object.freeze([...data.populationFactIds]),
    });
  });
  if (unassigned.size || populationIds.size) invalid('UNATTRIBUTED_FACTS');
  const observedLabourMatches = readDailyLabourMatches(
    last,
    frontier.boundaryIndex,
    stages,
    sha256Hex,
  );

  // A missing family is unknown. In particular it cannot certify zero debt.
  const pendingGoods = readPostwarNarrowGoodsLifecycleFrontier({
    evidence: last.lastPage.evidence,
    frames: last.lastPage.frames,
    worldId: scope.worldId,
    sha256Hex,
  });
  const rent = last.result.beneficialHousingRentOrigins;
  const simTime = SimTime.fromTicks((boundary - 1n).toString());
  const rentStatements = !rent?.length
    ? null
    : Object.freeze(
        rent.map(({ receipt, state }) =>
          readBeneficialRentStatement(
            {
              receipt,
              state,
              financialBefore: financial,
              simTime,
            },
            sha256Hex,
          ),
        ),
      );
  // Preserve the earliest-period index for consumers of the previous summary.
  // The statement is the sole source for principal, paid cash and arrears.
  const nextDueRent =
    rentStatements &&
    Object.freeze(
      rentStatements.flatMap((statement) =>
        statement.leases.flatMap((lease) =>
          lease.oldestDueSimTime === null
            ? []
            : [
                Object.freeze({
                  leaseId: lease.leaseId,
                  countryId: statement.countryId,
                  periodIndex: lease.closedPeriods,
                  dueSimTime: lease.oldestDueSimTime,
                  genesisReceiptFingerprint:
                    statement.genesisReceiptFingerprint,
                }),
              ],
        ),
      ),
    );
  return Object.freeze({
    status:
      priorBoundary ||
      currentPhase ||
      labourPending ||
      servicePending ||
      stages.some((stage) => stage.kind === 'PENDING')
        ? ('HOLD' as const)
        : ('PREPARATION_ONLY' as const),
    dayStatus: 'NOT_CLOSED' as const,
    frontier,
    originalFingerprint: fingerprint(original),
    historyFingerprint: historyThrough(
      frontier.boundaryIndex,
      history,
      population.state,
    ),
    stages: Object.freeze(stages),
    population: population.countryTransitions,
    observedLabourMatches,
    publicServices,
    rentStatements,
    pending: Object.freeze({
      priorBoundary,
      currentPhase,
      labourPlans,
      goods: pendingGoods,
      budgetHolds: last.result.budgetEncumbrances,
      payrollHolds: last.result.socialReservations,
      nextDueRent,
    }),
    unpaidWageLiabilities:
      last.result.industryWageState?.unpaidWageLiabilities ?? null,
    missingPhaseReceipts: Object.freeze(
      SETTLEMENT_STAGE_ENTRIES.slice(frontier.phaseCount).map((s) => s.id),
    ),
    unmappedStages: Object.freeze(
      SETTLEMENT_STAGE_ENTRIES.filter(
        (s) => !ENGINE_STAGE_MAPPING_ENTRIES.some((m) => m.stageId === s.id),
      ).map((s) => s.id),
    ),
  });
}
