/**
 * E01 Phase 8 (Constitution U0197). Reconcile the earliest unclosed day
 * against a complete Finance/Social replay and separate period originals.
 * These facts must come from the held source reader. This calculation cannot
 * admit a source, authorize a policy, spend, issue a receipt or close a day.
 */
import {
  readPublicServiceTreasury,
  type PublicServiceTreasuryOriginal,
} from '../commands/finance-budget-native.js';
import {
  checkPublicServiceCarry,
  reviewPublicServiceAppropriation,
  type PriorPublicServiceReview,
} from './daily-public-services-evidence.js';
import {
  readFinanceSocialReplayContinuation,
  type FinanceSocialReplayContinuation,
} from '../commands/finance-social-replay-continuation.js';
import type { ApprovedUnpaidHouseholdTransfer } from '../engine-kernels/household-fiscal-closure.js';
import type { ExactMoney } from '../engine-kernels/common.js';
import {
  foundationFactBinding,
  type FoundationFact,
  type FoundationTraceRequest,
} from '../engine-kernels/foundation-provenance.js';
import { countryId } from '../ids.js';
import { Money } from '../numeric/money.js';
import { canonicalDecimal } from '../numeric/world-decimal.js';
import { canonicalSerialize } from '../serialization/canonical.js';
import {
  deriveDailySettlementFrontier,
  type DailySettlementFrontierInput,
} from './daily-settlement-frontier.js';

const services = {
  SCHOOL: ['EDUCATION', 'PERSON'],
  MEDICAL: ['HEALTHCARE', 'EPISODE'],
  HOUSING: ['PUBLIC_ADMINISTRATION', 'HOUSEHOLD'],
  WELFARE: ['PUBLIC_ADMINISTRATION', 'PERSON'],
  POLICE: ['PUBLIC_SAFETY', 'CASE'],
} as const;
type Kind = keyof typeof services;

export interface DailyPublicServiceScope {
  readonly worldId: string;
  readonly startReceiptId: string;
  readonly countryId: string;
  readonly seedFingerprint: string;
  readonly worldVersion: string;
  readonly eventSequence: string;
  readonly boundaryIndex: string;
  readonly boundarySimTime: string;
  readonly predecessorFactSha256: string;
  readonly closedHeadFactSha256: string;
}

interface Service {
  readonly serviceId: string;
  readonly kind: Kind;
  readonly locationId: string;
}

export interface DailyServicePolicy extends Service {
  readonly policyRef: string;
  /** Half-open, zero-based like Social employment. Day one is [0,1). */
  readonly validFromDayIndex: string;
  readonly validUntilDayIndex: string;
  /** Each required crew supplies a separate bound. Positions come from E03. */
  readonly staffing: readonly Readonly<{
    positionId: string;
    capacityGroup: string;
    unitsPerStaff: string;
  }>[];
  readonly operatingCostPerUnit: ExactMoney;
  readonly fundingRef: string;
  /** Explicit benefit authority, separate from administrative throughput. */
  readonly benefit: Readonly<{
    approvalRef: string;
    fundingRef: string;
    amountPerRecipient: ExactMoney;
    recipientLimit: string;
  }> | null;
}

export interface DailyServiceSupply extends Service {
  readonly policyRef: string;
  /** Explicit null when there is no current service allocation. */
  readonly allocation: Readonly<{
    staff: readonly Readonly<{
      positionId: string;
      assignedPeople: string;
    }>[];
    facilityRef: string;
    facilityCapacity: string;
    /** Independently observed materials, equipment and utility ceiling. */
    inputsRef: string;
    inputCapacity: string;
    stockBatchId: string | null;
    fundingRef: string;
    treasuryAccountId: string;
    operatingBudget: ExactMoney;
    benefitFunding: Readonly<{ fundingRef: string; amount: ExactMoney }> | null;
  }> | null;
}

export interface DailyServiceDemand extends Service {
  readonly unit: string;
  readonly previousWaiting: string;
  readonly newDemand: string;
  /** Welfare approval is distinct from a processed application or payment. */
  readonly approvals: Readonly<{
    registerRef: string;
    eligible: string;
    approved: string;
  }> | null;
}

export interface UnpaidWelfare extends ApprovedUnpaidHouseholdTransfer {
  readonly serviceId: string;
  readonly committedSimDay: string;
  /** One-based due day, as on the original scheduled obligation. */
  readonly dueSimDay: string;
}

export interface DailyServiceDelivery extends Service {
  readonly policyRef: string;
  readonly receiptRef: string;
  readonly unit: string;
  readonly completed: string;
  /** New, extended and expanded commitments all require the same evidence. */
  readonly commitment:
    | (UnpaidWelfare &
        Readonly<{
          recipients: string;
          registerRef: string;
          approvalRef: string;
          fundingRef: string;
        }>)
    | null;
}

type Original<T> = FoundationFact<{
  readonly scope: DailyPublicServiceScope;
  readonly rows: readonly T[];
}>;

function invalid(reason: string): never {
  throw Error('DAILY_PUBLIC_SERVICES_' + reason);
}
function count(s: string) {
  if (typeof s !== 'string' || !/^(0|[1-9][0-9]*)$/u.test(s))
    invalid('COUNT_REQUIRED');
  return BigInt(s);
}
function ref(s: string) {
  if (typeof s !== 'string' || !s || s.trim() !== s)
    invalid('REFERENCE_REQUIRED');
  return s;
}
function unique(set: Set<string>, value: string) {
  if (set.has(ref(value))) invalid('DUPLICATE_REFERENCE');
  set.add(value);
}
function matches<T extends Service>(a: Service, b: T | undefined) {
  if (!b || a.kind !== b.kind || a.locationId !== b.locationId)
    invalid('SERVICE_ORIGINAL_MISMATCH');
  return b;
}
function min(a: bigint, b: bigint) {
  return a < b ? a : b;
}

export function prepareDailyPublicServicesPhase(
  input: {
    readonly frontier: DailySettlementFrontierInput;
    readonly country: string;
    readonly continuation: FinanceSocialReplayContinuation;
    readonly trace: FoundationTraceRequest;
    readonly policies: Original<DailyServicePolicy>;
    readonly demand: Original<DailyServiceDemand>;
    readonly supply: Original<DailyServiceSupply>;
    readonly delivery: Original<DailyServiceDelivery>;
    /** Current unpaid balances of earlier commitments, even if policy expired.
     * Neither the original gross obligation nor a payment plan proves a balance. */
    readonly outstanding: Original<UnpaidWelfare>;
    /** Optional consistency evidence only, not proof of prior publication. */
    readonly previous?: Original<PriorPublicServiceReview>;
  },
  treasuryOriginal?: PublicServiceTreasuryOriginal,
) {
  const frontier = deriveDailySettlementFrontier(input.frontier);
  const day = BigInt(frontier.boundaryIndex);
  if (
    frontier.state !== 'NEXT_PHASE_REQUIRED' ||
    frontier.nextPhase.stageId !== 'PUBLIC_SERVICES' ||
    frontier.nextPhase.phase !== 8 ||
    day < 2n
  )
    invalid('DAY_TWO_FRONTIER_REQUIRED');
  const dayIndex = day - 1n;
  const view = readFinanceSocialReplayContinuation(input.continuation);
  const country = countryId(ref(input.country));
  const { inventoryState, financialState, socialCountries } = view.result;
  const social = socialCountries.find((c) => c.countryId === country);
  if (
    !view.complete ||
    view.worldId !== frontier.worldId ||
    !social ||
    !inventoryState ||
    !financialState ||
    financialState.worldVersion !== view.head.worldVersion ||
    inventoryState.worldVersion !== view.head.worldVersion
  )
    invalid('COMPLETE_REPLAY_REQUIRED');
  const treasury = readPublicServiceTreasury(
    view.lastPage.evidence,
    country,
    treasuryOriginal,
  );
  if (
    treasury.lastSimTime > BigInt(frontier.boundarySimTime) ||
    input.trace.snapshotAt.unit !== 'sim_millisecond' ||
    input.trace.snapshotAt.amount !== frontier.boundarySimTime
  )
    invalid('SNAPSHOT_BOUNDARY');
  const scope: DailyPublicServiceScope = Object.freeze({
    worldId: frontier.worldId,
    startReceiptId: frontier.startReceiptId,
    countryId: country,
    seedFingerprint: view.seedFingerprint,
    ...view.head,
    boundaryIndex: frontier.boundaryIndex,
    boundarySimTime: frontier.boundarySimTime,
    predecessorFactSha256: frontier.predecessorFactSha256,
    closedHeadFactSha256: input.frontier.closedHeadFactSha256,
  });
  const sources = new Set<string>();
  const originals = Object.freeze(
    [
      input.policies,
      input.demand,
      input.supply,
      input.delivery,
      input.outstanding,
      ...(input.previous ? [input.previous] : []),
    ].map((f) => {
      const binding = foundationFactBinding<unknown>(
        input.trace,
        f,
        'public service',
      );
      unique(sources, binding.factRef);
      if (
        !Array.isArray(f.payload.rows) ||
        canonicalSerialize(f.payload.scope) !== canonicalSerialize(scope)
      )
        invalid('EXACT_SCOPE_REQUIRED');
      return binding;
    }),
  );
  function byService<T extends Service>(fact: Original<T>) {
    const index = new Map<string, T>();
    for (const row of fact.payload.rows) {
      if (
        typeof row.kind !== 'string' ||
        !Object.hasOwn(services, row.kind) ||
        index.has(ref(row.serviceId))
      )
        invalid('DUPLICATE_OR_UNKNOWN_SERVICE');
      ref(row.locationId);
      index.set(row.serviceId, row);
    }
    return index;
  }
  const policies = byService(input.policies),
    demands = byService(input.demand),
    supplies = byService(input.supply),
    deliveries = byService(input.delivery);
  if (
    new Set([...policies.values()].map((x) => x.kind)).size !==
      Object.keys(services).length ||
    [demands, supplies, deliveries].some(
      (index) => index.size !== policies.size,
    )
  )
    invalid('COMPLETE_COVERAGE_REQUIRED');
  const positions = new Map(
    social.lifecycle.employment.labour.positions.map((p) => [p.positionId, p]),
  );
  const assigned = new Map<string, bigint>();
  const used = new Set<string>(),
    claims = new Set<string>(),
    requests = new Set<string>();
  const currency = treasury.available.currency;
  function money(value: ExactMoney, positive = false) {
    const m = Money.from(value.amount, value.currency);
    if (
      value.currency !== currency ||
      m.amount.isNegative() ||
      (positive && m.amount.isZero()) ||
      canonicalDecimal(m.amount) !== value.amount
    )
      invalid('EXACT_LOCAL_MONEY_REQUIRED');
    return m;
  }
  function cost(value: ExactMoney, units: bigint) {
    return Money.from(
      canonicalDecimal(money(value, true).amount.times(units.toString())),
      currency,
    );
  }
  // No current mixed reducer publishes a phase-8 close, authenticates
  // welfare-purpose payments, or consumes the funding entitlement. Even a
  // perfect consistency check below cannot manufacture those authorities.
  const reasons = new Set<string>([
    'PRIOR_CLOSED_DAY_PUBLICATION_REQUIRED',
    'WELFARE_PAYMENT_HISTORY_REQUIRED',
    'SERVICE_ENTITLEMENT_PUBLICATION_REQUIRED',
  ]);
  const prior = input.previous?.payload.rows[0];
  if (input.previous && (input.previous.payload.rows.length !== 1 || !prior))
    invalid('ONE_PRIOR_CLOSE_REQUIRED');
  if (prior) {
    if (
      count(prior.boundaryIndex) !== dayIndex ||
      prior.closedHeadFactSha256 !== scope.closedHeadFactSha256 ||
      count(prior.worldVersion) > count(scope.worldVersion) ||
      count(prior.eventSequence) > count(scope.eventSequence) ||
      count(prior.worldVersion) > count(prior.eventSequence)
    )
      invalid('PRIOR_CLOSE_SCOPE_REQUIRED');
    const waiting = new Map(prior.waiting.map((d) => [d.serviceId, d.waiting]));
    if (
      waiting.size !== prior.waiting.length ||
      waiting.size !== demands.size ||
      [...demands.values()].some(
        (d) => d.previousWaiting !== waiting.get(d.serviceId),
      )
    )
      invalid('WAITING_CARRY_MISMATCH');
    for (const value of [...prior.receiptRefs, ...prior.materialAllocationRefs])
      unique(used, value);
    if (
      prior.worldVersion === scope.worldVersion ||
      prior.eventSequence === scope.eventSequence
    )
      reasons.add('UNCHANGED_ECONOMIC_HEAD');
    checkPublicServiceCarry({
      continuation: input.continuation,
      treasury,
      countryId: country,
      previous: prior,
      outstanding: input.outstanding.payload.rows,
      currency,
    });
  } else reasons.add('PRIOR_CARRY_ORIGINAL_REQUIRED');
  function validateClaim(c: UnpaidWelfare) {
    unique(claims, c.claimRef);
    unique(requests, c.paymentRequestRef);
    if (
      policies.get(c.serviceId)?.kind !== 'WELFARE' ||
      c.state !== 'APPROVED_UNPAID' ||
      count(c.dueSimDay) === 0n ||
      count(c.committedSimDay) > count(c.dueSimDay)
    )
      invalid('UNPAID_WELFARE_ORIGINAL_REQUIRED');
    money(c.amount, true);
  }
  for (const c of input.outstanding.payload.rows) {
    if (count(c.committedSimDay) >= day) invalid('PRIOR_CLAIM_REQUIRED');
    validateClaim(c);
  }
  // Previously settled claims cannot be recreated as new commitments.
  for (const { claim } of prior?.obligations ?? []) {
    claims.add(claim.claimRef);
    requests.add(claim.paymentRequestRef);
  }
  let available = treasury.available;
  const reviewLine = reviewPublicServiceAppropriation(
    input.continuation,
    country,
    treasury,
  );
  const funding = (lineRef: string, amount: Money) => {
    const reason = reviewLine(lineRef, amount);
    reasons.add('APPROPRIATION_CONSUMPTION_REQUIRED');
    reasons.add(reason);
    // An existing envelope is already held in the TGA. Do not double
    // subtract it, nor treat an unmatched free balance as an appropriation.
    if (reason === 'SOCIAL_APPROPRIATION_ORIGINAL_REQUIRED')
      available = available.subtract(amount);
  };
  for (const serviceId of [...policies.keys()].sort()) {
    const p = policies.get(serviceId)!;
    const demand = matches(p, demands.get(serviceId)),
      supply = matches(p, supplies.get(serviceId)),
      delivery = matches(p, deliveries.get(serviceId));
    const [role, unit] = services[p.kind];
    const from = count(p.validFromDayIndex),
      until = count(p.validUntilDayIndex);
    if (
      from >= until ||
      supply.policyRef !== ref(p.policyRef) ||
      delivery.policyRef !== p.policyRef ||
      demand.unit !== unit ||
      delivery.unit !== unit ||
      (p.kind !== 'WELFARE' && p.benefit !== null)
    )
      invalid('POLICY_OR_UNIT_MISMATCH');
    const active = from <= dayIndex && dayIndex < until;
    const total = count(demand.previousWaiting) + count(demand.newDemand);
    const completed = count(delivery.completed);
    unique(used, delivery.receiptRef);
    if (completed > 0n) {
      reasons.add('VERIFIED_SERVICE_RECEIPT_REQUIRED');
      if (p.kind === 'SCHOOL' || p.kind === 'MEDICAL') {
        // Stock on hand is only a capacity bound. It cannot prove delivery
        // and cannot be consumed twice by repeating a receipt on a new day.
        if (
          !inventoryState.appliedPostings.some(
            (r) => r.socialService?.serviceEventId === delivery.receiptRef,
          )
        )
          reasons.add('INVENTORY_CONSUMPTION_ORIGINAL_REQUIRED');
      }
    }
    const a = supply.allocation;
    if (!active && a !== null) invalid('INACTIVE_POLICY');
    if (a !== null && (typeof a !== 'object' || Array.isArray(a)))
      invalid('ALLOCATION_ORIGINAL_REQUIRED');
    if (active && p.benefit !== null) {
      ref(p.benefit.approvalRef);
      ref(p.benefit.fundingRef);
      money(p.benefit.amountPerRecipient, true);
      if (
        count(p.benefit.recipientLimit) === 0n ||
        (from === dayIndex && !a?.benefitFunding)
      )
        invalid('WELFARE_FUNDING_REQUIRED');
    }
    if (p.kind === 'WELFARE') {
      const register = demand.approvals;
      if (
        !register ||
        count(register.approved) > count(register.eligible) ||
        count(register.approved) > completed
      )
        invalid('WELFARE_APPROVAL_REGISTER_REQUIRED');
      unique(used, register.registerRef);
    } else if (demand.approvals !== null)
      invalid('UNEXPECTED_APPROVAL_REGISTER');
    if (completed > total || (!a && completed > 0n))
      invalid('DELIVERY_EXCEEDS_DEMAND_OR_ALLOCATION');
    if (a) {
      unique(used, a.facilityRef);
      unique(used, a.inputsRef);
      unique(used, a.fundingRef);
      if (
        a.treasuryAccountId !== treasury.accountId ||
        a.fundingRef !== ref(p.fundingRef)
      )
        invalid('FUNDING_ORIGINAL_REQUIRED');
      const budget = money(a.operatingBudget);
      funding(a.fundingRef, budget);
      if (
        cost(p.operatingCostPerUnit, completed).amount.greaterThan(
          budget.amount,
        )
      )
        invalid('OPERATING_BUDGET_EXCEEDED');
      const groups = new Map<string, bigint>();
      const actual = new Map(
        a.staff.map((line) => [line.positionId, count(line.assignedPeople)]),
      );
      if (actual.size !== a.staff.length) invalid('STAFF_ORIGINAL_REQUIRED');
      for (const line of p.staffing) {
        const position = positions.get(line.positionId);
        const n = actual.get(line.positionId);
        if (n === undefined) invalid('STAFF_ORIGINAL_REQUIRED');
        actual.delete(line.positionId);
        const rate = count(line.unitsPerStaff);
        const booked = (assigned.get(line.positionId) ?? 0n) + n;
        if (
          !position ||
          position.countryId !== country ||
          position.owner !== 'PUBLIC_SERVICE' ||
          position.locationId !== p.locationId ||
          position.classificationId !== role ||
          booked > count(position.employedCount) ||
          rate === 0n
        )
          invalid('STAFF_ORIGINAL_REQUIRED');
        assigned.set(line.positionId, booked);
        const group = ref(line.capacityGroup);
        groups.set(group, (groups.get(group) ?? 0n) + n * rate);
      }
      if (actual.size) invalid('STAFF_ORIGINAL_REQUIRED');
      const capacity = [...groups.values()].reduce(
        min,
        min(count(a.facilityCapacity), count(a.inputCapacity)),
      );
      if (completed > capacity || (completed > 0n && groups.size === 0))
        invalid('PHYSICAL_CAPACITY_EXCEEDED');
      if (p.kind === 'SCHOOL' || p.kind === 'MEDICAL') {
        // Current postwar recipes use one student-day bundle or dose per unit.
        // A first-day grant never establishes subsequent delivery.
        const school = p.kind === 'SCHOOL';
        const stock = inventoryState.balances.filter(
          ({ account: b }) =>
            b.batchId === a.stockBatchId &&
            b.countryId === country &&
            b.bucket === 'AVAILABLE' &&
            b.physicalLocationId ===
              'POSTWAR_SUPPLY_LOCATION_' + p.locationId &&
            b.titleHolderId === treasury.governmentId &&
            b.riskBearerId === treasury.governmentId &&
            b.commodityId ===
              (school
                ? 'POSTWAR_STUDENT_DAY_MATERIAL_V1'
                : 'POSTWAR_CLINICAL_MEDICINE_V1') &&
            b.unit === (school ? 'student_day_material' : 'medical_dose'),
        );
        if (a.stockBatchId !== null) unique(used, a.stockBatchId);
        if (
          completed > 0n &&
          (stock.length !== 1 ||
            stock[0]!.quantity.amount.lessThan(delivery.completed))
        )
          invalid('AVAILABLE_STOCK_REQUIRED');
      } else if (a.stockBatchId !== null) invalid('UNEXPECTED_STOCK');
      if (a.benefitFunding) {
        unique(used, a.benefitFunding.fundingRef);
        if (!p.benefit || p.benefit.fundingRef !== a.benefitFunding.fundingRef)
          invalid('WELFARE_FUNDING_REQUIRED');
        funding(
          a.benefitFunding.fundingRef,
          money(a.benefitFunding.amount, true),
        );
      }
      if (available.amount.isNegative())
        invalid('UNENCUMBERED_TREASURY_EXCEEDED');
    }
    const c = delivery.commitment;
    if (c !== null) {
      const b = p.benefit;
      if (
        !active ||
        !b ||
        !a?.benefitFunding ||
        c.serviceId !== serviceId ||
        c.committedSimDay !== frontier.boundaryIndex ||
        !demand.approvals ||
        demand.approvals.registerRef !== c.registerRef ||
        ref(b.approvalRef) !== c.approvalRef ||
        b.fundingRef !== c.fundingRef
      )
        invalid('WELFARE_POLICY_AND_FUNDING_REQUIRED');
      const recipients = count(c.recipients);
      if (
        recipients > count(demand.approvals.approved) ||
        recipients > count(b.recipientLimit) ||
        !cost(b.amountPerRecipient, recipients).amount.equals(
          money(c.amount, true).amount,
        ) ||
        money(c.amount).amount.greaterThan(
          money(a.benefitFunding.amount).amount,
        )
      )
        invalid('WELFARE_COMMITMENT_EXCEEDED');
      validateClaim(c);
    }
  }
  // Missing publication evidence is a HOLD, not a zero balance or service.
  // Never expose caller-composed rows, arrears, beneficiaries or receipts as
  // phase results. Phase 6 SOCIAL_MATCH has its own, separate evidence.
  return Object.freeze({
    status: 'HOLD' as const,
    reasons: Object.freeze([...reasons].sort()),
    frontier,
    scope,
    checkedSourceCount: originals.length,
  });
}
