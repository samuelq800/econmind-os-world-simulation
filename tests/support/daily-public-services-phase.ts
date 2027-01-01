/** TEST_ONLY service originals, genuine Core V08 ledgers and mixed replay.
 * Loaded by the existing daily frontier suite. No worker or database. */
import { describe, expect, it } from 'vitest';
import * as C from '../../packages/core/src/index.js';
import {
  prepareDailyPublicServicesPhase as prepare,
  type DailyServiceDelivery,
  type DailyServicePolicy,
  type DailyServiceSupply,
  type DailyServiceDemand,
  type UnpaidWelfare,
} from '../../packages/core/src/time/daily-public-services-phase.js';
import {
  prepareFinanceSocialReplayContinuation,
  appendFinanceSocialReplayPage,
  readFinanceSocialReplayContinuation,
  retireFinanceSocialReplayContinuation,
} from '../../packages/core/src/commands/finance-social-replay-continuation.js';
import { createPostwarDayOneFxQuoteData } from '../../packages/core/src/finance/postwar-day-one-treasury-fx.js';
import {
  reviewPublicServiceAppropriation,
  type PriorPublicServiceReview,
} from '../../packages/core/src/time/daily-public-services-evidence.js';
import { readPublicServiceTreasury } from '../../packages/core/src/commands/finance-budget-native.js';
import { createFinanceSocialContinuationFixture } from './finance-social-continuation-fixture.js';
import {
  mixedSha as sha,
  mixedWorld as worldId,
} from './finance-social-fx-replay-fixture.js';

const money = (amount: string) => ({ amount, currency: 'XAA' });
const country = C.countryId('COUNTRY_01'),
  locationId = 'LOCATION_COUNTRY_01';
const kinds = ['SCHOOL', 'MEDICAL', 'HOUSING', 'WELFARE', 'POLICE'] as const;
const units = ['PERSON', 'EPISODE', 'HOUSEHOLD', 'PERSON', 'CASE'];
const types = [
  'EDUCATION',
  'HEALTHCARE',
  'PUBLIC_ADMINISTRATION',
  'PUBLIC_ADMINISTRATION',
  'PUBLIC_SAFETY',
];
const at = { worldVersion: '0', eventSequence: '0' };

export function serviceOpening() {
  const { f, social, openingEncumbrances, fxOriginals } =
    createFinanceSocialContinuationFixture();
  const entries = ['SCHOOL', 'MEDICAL'].map((kind, i) => {
    const unit = i ? 'medical_dose' : 'student_day_material';
    const owner = f.accounts.treasuryAsset.ownerId;
    return {
      entryId: C.openingInventoryEntryId('ENTRY_' + kind),
      sourceId: f.seed.sources[0]!.sourceId,
      account: C.createInventoryAccount({
        worldId,
        countryId: country,
        batchId: C.inventoryBatchId('BATCH_' + kind),
        commodityId: C.commodityId(
          i
            ? 'POSTWAR_CLINICAL_MEDICINE_V1'
            : 'POSTWAR_STUDENT_DAY_MATERIAL_V1',
        ),
        unit,
        physicalLocationId: C.inventoryLocationId(
          'POSTWAR_SUPPLY_LOCATION_' + locationId,
        ),
        bucket: 'AVAILABLE',
        reservationId: null,
        shipmentId: null,
        titleHolderId: owner,
        riskBearerId: owner,
        economicRecognitionId: null,
      }),
      quantity: C.Quantity.from('3', unit),
    };
  });
  const seed = C.createOpeningSeed(
    { ...f.seed, inventoryEntries: entries },
    sha,
  );
  const opening = C.rebuildV08LedgersFromLineage({ seed, sha256Hex: sha });
  const { quoteRef, quoteSha256, ...original } = f.quote;
  expect(quoteRef).toBeTruthy();
  expect(quoteSha256).toBeTruthy();
  const quote = createPostwarDayOneFxQuoteData(
    { ...original, seedFingerprint: seed.fingerprint },
    sha,
  );
  const scope = { countryId: country, locationId, skill: 'HIGH' as const };
  const labour = C.materializeOpeningLabourState({
    targets: [{ ...scope, count: '5' }],
    positions: kinds.map((kind, i) => ({
      ...scope,
      positionId: 'POSITION_' + kind,
      requiredCount: '1',
      sourceWeight: '1',
      owner: 'PUBLIC_SERVICE' as const,
      classificationId: types[i]!,
      employerId: quote.governmentEntityId,
      employerRole: 'GOV' as const,
      occupation:
        kind === 'SCHOOL'
          ? ('TEACHER' as const)
          : kind === 'MEDICAL'
            ? ('DOCTOR' as const)
            : ('GENERAL' as const),
      wageAmount: '3600',
      wageCurrency: 'XAA',
      wagePeriod: 'SIM_YEAR' as const,
      wageVersion: 'TEST_ONLY_WAGE',
      payrollFundingRef: 'PAY_' + kind,
    })),
    populationAvailability: [
      { countryId: country, locationId, workingAgeAvailable: '5' },
    ],
    skillAvailability: [{ ...scope, count: '5' }],
    nonEmployedAggregates: [],
    employers: [
      { countryId: country, employerId: quote.governmentEntityId, role: 'GOV' },
    ],
  }).state;
  return {
    seed,
    initial: {
      opening,
      expectedHead: at,
      socialCountries: [
        { countryId: country, state: { ...social.state, labour }, offers: [] },
      ],
      openingEncumbrances,
      fxOriginals: [{ ...fxOriginals[0]!, quote }],
    },
  };
}

function replay() {
  const { initial: setup } = serviceOpening();
  const continuation = prepareFinanceSocialReplayContinuation(setup, sha);
  return appendFinanceSocialReplayPage({
    continuation,
    sha256Hex: sha,
    page: {
      schemaVersion: 'finance-social-replay-page-v1',
      worldId,
      seedFingerprint: setup.opening.seedFingerprint,
      fromHead: at,
      throughHead: at,
      expectedHead: at,
      frames: [],
      framesSha256: C.canonicalSha256(C.canonicalHashInput([]), sha),
    },
  });
}

function fixture(day = 2, continuation = replay()) {
  const view = readFinanceSocialReplayContinuation(continuation);
  const boundaryIndex = String(day),
    startReceiptId = 'START_TEST',
    closedHeadFactSha256 = sha('PREVIOUS_DAY');
  const boundarySimTime = (
    BigInt(day) * BigInt(C.SIMULATION_TICKS_PER_DAY)
  ).toString();
  let predecessor = closedHeadFactSha256;
  const currentBoundaryPhaseReceipts = C.SETTLEMENT_STAGE_ENTRIES.slice(
    0,
    7,
  ).map((stage) => {
    const prior = predecessor;
    predecessor = sha(prior + stage.id + boundaryIndex);
    return {
      worldId,
      startReceiptId,
      boundaryIndex,
      stageId: stage.id,
      stageRegistryVersion: C.SETTLEMENT_STAGE_REGISTRY_VERSION,
      engineMappingVersion: C.ENGINE_STAGE_MAPPING_VERSION,
      predecessorFactSha256: prior,
      factSha256: predecessor,
    };
  });
  const scope = {
    worldId,
    startReceiptId,
    boundaryIndex,
    boundarySimTime,
    countryId: country,
    seedFingerprint: view.seedFingerprint,
    ...view.head,
    predecessorFactSha256: predecessor,
    closedHeadFactSha256,
  };
  const frontier = {
    worldId,
    startReceiptId,
    closedHeadFactSha256,
    closedThroughBoundaryIndex: String(day - 1),
    simTime: C.SimTime.fromTicks('51840000000'),
    currentBoundaryPhaseReceipts,
  };
  const trace: C.FoundationTraceRequest = {
    traceRef: 'TRACE.PUBLIC',
    calculationVersion: 'TEST.1',
    snapshot: {
      lineageRef: 'WORLD.SOCIAL',
      sourceVersion: 'SNAPSHOT.1',
      snapshotRef: 'HEAD.ZERO',
      snapshotHash: sha('snapshot'),
      predecessorSnapshotHash: sha('before'),
    },
    snapshotAt: { amount: boundarySimTime, unit: 'sim_millisecond' },
  };
  function fact<T>(name: string, rows: readonly T[], scopeData = scope) {
    return C.createFoundationFact({
      trace,
      factRef: name,
      sourceRef: 'SOURCE.' + name,
      predecessorFactRefs: ['PHASE.SEVEN'],
      payload: { scope: scopeData, rows },
    });
  }
  const previous: UnpaidWelfare = {
    serviceId: 'WELFARE',
    claimRef: 'CARRY',
    paymentRequestRef: 'CARRY_REQ',
    state: 'APPROVED_UNPAID',
    amount: money('1.235'),
    dueSimDay: '30',
    committedSimDay: '0',
  };
  const policies: DailyServicePolicy[] = [],
    supply: DailyServiceSupply[] = [],
    delivery: DailyServiceDelivery[] = [],
    demand: DailyServiceDemand[] = [];
  for (const [i, kind] of kinds.entries()) {
    const item = { kind, locationId, serviceId: kind },
      unit = units[i]!,
      policyRef = 'POLICY_' + kind,
      fundingRef = 'LINE_' + kind;
    const welfare = kind === 'WELFARE';
    policies.push({
      ...item,
      policyRef,
      fundingRef,
      validFromDayIndex: '1',
      validUntilDayIndex: '600',
      operatingCostPerUnit: money('0.25'),
      staffing: [
        {
          positionId: 'POSITION_' + kind,
          capacityGroup: kind,
          unitsPerStaff: '5',
        },
      ],
      benefit: welfare
        ? {
            approvalRef: 'POLICY_APPROVAL',
            fundingRef: 'BENEFIT_LINE',
            amountPerRecipient: money('1.125'),
            recipientLimit: '2',
          }
        : null,
    });
    demand.push({
      ...item,
      unit,
      previousWaiting: '2',
      newDemand: '4',
      approvals: welfare
        ? { registerRef: 'APPLICATIONS', eligible: '4', approved: '2' }
        : null,
    });
    supply.push({
      ...item,
      policyRef,
      allocation: {
        staff: [
          {
            positionId: 'POSITION_' + kind,
            assignedPeople: '1',
          },
        ],
        facilityRef: 'FACILITY_' + kind,
        facilityCapacity: '5',
        inputsRef: 'INPUTS_' + kind,
        inputCapacity: '5',
        stockBatchId: i < 2 ? 'BATCH_' + kind : null,
        fundingRef,
        treasuryAccountId: 'TGA_ASSET',
        operatingBudget: money('2'),
        benefitFunding: welfare
          ? { fundingRef: 'BENEFIT_LINE', amount: money('2.25') }
          : null,
      },
    });
    delivery.push({
      ...item,
      unit,
      policyRef,
      receiptRef: 'RECEIPT_' + kind,
      completed: '2',
      commitment: welfare
        ? {
            ...previous,
            claimRef: 'TODAY',
            paymentRequestRef: 'TODAY_REQ',
            amount: money('2.25'),
            dueSimDay: boundaryIndex,
            committedSimDay: boundaryIndex,
            recipients: '2',
            registerRef: 'APPLICATIONS',
            fundingRef: 'BENEFIT_LINE',
            approvalRef: 'POLICY_APPROVAL',
          }
        : null,
    });
  }
  const input = () => ({
    frontier,
    trace,
    country,
    continuation,
    policies: fact('POLICY', policies),
    supply: fact('RESOURCES', supply),
    demand: fact('DEMAND', demand),
    delivery: fact('ACTUAL', delivery),
    outstanding: fact('OUTSTANDING', [previous]),
  });
  return {
    input,
    policies,
    supply,
    delivery,
    demand,
    previous,
    scope,
    fact,
    view,
  };
}
export { fixture as serviceFixture };
describe('daily public services from day two on genuine mixed replay', () => {
  function prior(
    f: ReturnType<typeof fixture>,
    change: Partial<PriorPublicServiceReview> = {},
  ) {
    const review: PriorPublicServiceReview = {
      boundaryIndex: String(BigInt(f.scope.boundaryIndex) - 1n),
      worldVersion: '0',
      eventSequence: '0',
      closedHeadFactSha256: f.scope.closedHeadFactSha256,
      waiting: f.demand.map((d) => ({
        serviceId: d.serviceId,
        waiting: d.previousWaiting,
      })),
      receiptRefs: [],
      materialAllocationRefs: [],
      obligations: [
        { claim: f.previous, payeeAccountId: 'TEST_ONLY_HOUSEHOLD' },
      ],
      payments: [],
      ...change,
    };
    return f.fact('PRIOR_CLOSE', [review]);
  }
  function held(value: ReturnType<typeof prepare>) {
    expect(value.status).toBe('HOLD');
    for (const key of [
      'rows',
      'completed',
      'unpaid',
      'arrears',
      'paid',
      'beneficiaries',
      'receipt',
    ])
      expect(value).not.toHaveProperty(key);
    expect(value.reasons).toContain('PRIOR_CLOSED_DAY_PUBLICATION_REQUIRED');
    expect(value.reasons).toContain('WELFARE_PAYMENT_HISTORY_REQUIRED');
    expect(value.reasons).toContain('SERVICE_ENTITLEMENT_PUBLICATION_REQUIRED');
  }
  it('holds even internally consistent service and transfer claims until the responsible owners publish them', () => {
    const f = fixture(),
      input = f.input(),
      value = prepare(input);
    held(value);
    held(prepare(fixture(30).input()));
    expect(value.checkedSourceCount).toBe(5);
    expect(value.reasons).toContain('PRIOR_CARRY_ORIGINAL_REQUIRED');
    expect(prepare(input)).toEqual(value);
    expect(f.view.result.financialState!.appliedBatches).toEqual([]);
    expect(f.view.result.inventoryState!.appliedPostings).toEqual([]);
    expect(Object.isFrozen(value.reasons)).toBe(true);
  });
  it('cannot invent a programme appropriation by matching policy and supply labels at H0', () => {
    const f = fixture(),
      fundingRef = 'NONEXISTENT_APPROPRIATION';
    f.policies[0] = { ...f.policies[0]!, fundingRef };
    f.supply[0] = {
      ...f.supply[0]!,
      allocation: { ...f.supply[0]!.allocation!, fundingRef },
    };
    const value = prepare(f.input());
    held(value);
    expect(value.reasons).toContain('SOCIAL_APPROPRIATION_ORIGINAL_REQUIRED');
    expect(f.view.result.budgetState.envelopes).toEqual([]);
  });
  it('does not erase a prior claim, invent a larger one or use an unposted payment', () => {
    const f = fixture(30),
      account = prior(f);
    for (const rows of [[], [{ ...f.previous, amount: money('999999999') }]]) {
      const input = {
        ...f.input(),
        outstanding: f.fact('REVIEW_BALANCE', rows),
      };
      held(prepare(input));
      expect(() => prepare({ ...input, previous: account })).toThrow(
        'WELFARE_CARRY_MISMATCH',
      );
    }
    const payment = {
      claimRef: f.previous.claimRef,
      paymentRequestRef: f.previous.paymentRequestRef,
      amount: f.previous.amount,
      commandId: 'PAY_TEST_ONLY',
      batchId: 'MISSING',
      batchFingerprint: 'sha256:' + sha('MISSING'),
    };
    expect(() =>
      prepare({
        ...f.input(),
        previous: prior(f, { payments: [payment] }),
        outstanding: f.fact('UNPAID', []),
      }),
    ).toThrow('WELFARE_PAYMENT_ORIGINAL_REQUIRED');
    const fake = { ...f.previous, amount: money('999999999') };
    held(
      prepare({
        ...f.input(),
        previous: prior(f, {
          obligations: [{ claim: fake, payeeAccountId: 'TEST_ONLY_HOUSEHOLD' }],
        }),
        outstanding: f.fact('MATCHING_FAKE', [fake]),
      }),
    );
  });
  it('cannot replay the same day-two receipts, material allocations or funding at the day-three boundary', () => {
    const a = fixture(),
      b = fixture(3);
    held(prepare(a.input()));
    held(prepare(b.input()));
    expect(a.view.head).toEqual(b.view.head);
    expect(a.delivery.map((d) => d.receiptRef)).toEqual(
      b.delivery.map((d) => d.receiptRef),
    );
    for (const change of [
      { receiptRefs: a.delivery.map((d) => d.receiptRef) },
      { materialAllocationRefs: [a.supply[0]!.allocation!.inputsRef] },
    ])
      expect(() =>
        prepare({ ...b.input(), previous: prior(b, change) }),
      ).toThrow('DUPLICATE_REFERENCE');
    const value = prepare({ ...b.input(), previous: prior(b) });
    held(value);
    expect(value.reasons).toContain('UNCHANGED_ECONOMIC_HEAD');
    expect(value.reasons).toContain('APPROPRIATION_CONSUMPTION_REQUIRED');
    expect(value.reasons).toContain('INVENTORY_CONSUMPTION_ORIGINAL_REQUIRED');
    expect(value.reasons).toContain('SOCIAL_APPROPRIATION_ORIGINAL_REQUIRED');
    expect(() =>
      prepare({ ...b.input(), previous: prior(b, { waiting: [] }) }),
    ).toThrow('WAITING_CARRY_MISMATCH');
    expect(() =>
      prepare({
        ...b.input(),
        previous: prior(b, { closedHeadFactSha256: sha('OTHER') }),
      }),
    ).toThrow('PRIOR_CLOSE_SCOPE');
  });
  it('does not silently extend a first-day grant or erase old claims when a policy expires', () => {
    const f = fixture(600);
    f.policies[3] = {
      ...f.policies[3]!,
      validFromDayIndex: '0',
      validUntilDayIndex: '1',
    };
    expect(() => prepare(f.input())).toThrow('INACTIVE_POLICY');
    f.supply[3] = { ...f.supply[3]!, allocation: null };
    f.delivery[3] = { ...f.delivery[3]!, completed: '0', commitment: null };
    f.demand[3] = {
      ...f.demand[3]!,
      approvals: { registerRef: 'EXPIRED', eligible: '3', approved: '0' },
    };
    held(prepare({ ...f.input(), previous: prior(f) }));
    expect(() =>
      prepare({
        ...f.input(),
        previous: prior(f),
        outstanding: f.fact('EMPTY', []),
      }),
    ).toThrow('WELFARE_CARRY_MISMATCH');
  });
  it('requires the correct next day, stage, paired source, country, head and original snapshot', () => {
    expect(() => prepare(fixture(1).input())).toThrow('DAY_TWO_FRONTIER');
    const f = fixture(),
      i = f.input();
    expect(() =>
      prepare({
        ...i,
        frontier: { ...i.frontier, currentBoundaryPhaseReceipts: [] },
      }),
    ).toThrow('DAY_TWO_FRONTIER');
    expect(() =>
      prepare({ ...i, continuation: { ...i.continuation } }),
    ).toThrow('genuine live continuation');
    for (const change of [
      { countryId: C.countryId('COUNTRY_02') },
      { eventSequence: '1' },
      { seedFingerprint: ('sha256:' + sha('other')) as C.CanonicalSha256 },
      { worldVersion: '3' },
      { predecessorFactSha256: '0'.repeat(64) },
      { boundaryIndex: '3' },
    ])
      expect(() =>
        prepare({
          ...i,
          delivery: f.fact('ACTUAL', f.delivery, { ...f.scope, ...change }),
        }),
      ).toThrow('EXACT_SCOPE');
    expect(() =>
      prepare({
        ...i,
        trace: {
          ...i.trace,
          snapshotAt: { amount: '0', unit: 'sim_millisecond' },
        },
      }),
    ).toThrow('SNAPSHOT_BOUNDARY');
    f.delivery.splice(0, 1);
    expect(() => prepare(i)).toThrow('canonical payload');
    expect(() => prepare(f.input())).toThrow('COMPLETE_COVERAGE');
    retireFinanceSocialReplayContinuation(i.continuation);
    expect(() => prepare(i)).toThrow('genuine live continuation');
  });
  it('checks real school/medical stock, employment, facilities, material, demand and operating money independently', () => {
    const f = fixture(),
      supply = f.supply[0]!,
      a = supply.allocation!;
    for (const change of [
      { stockBatchId: 'BATCH_UNKNOWN' },
      { facilityCapacity: '1' },
      { inputCapacity: '0' },
      { staff: [] },
      { staff: [{ ...a.staff[0]!, assignedPeople: '2' }] },
      { staff: [{ ...a.staff[0]!, assignedPeople: '0' }] },
      { operatingBudget: money('0.499999') },
      { treasuryAccountId: 'BANK_RESERVE_ASSET' },
      { operatingBudget: { amount: '20', currency: 'GCU' } },
    ]) {
      f.supply[0] = { ...supply, allocation: { ...a, ...change } };
      expect(() => prepare(f.input())).toThrow();
    }
    f.supply[0] = supply;
    f.delivery[1] = { ...f.delivery[1]!, completed: '4' };
    expect(() => prepare(f.input())).toThrow('AVAILABLE_STOCK');
    f.delivery[1] = { ...f.delivery[1]!, completed: '7' };
    expect(() => prepare(f.input())).toThrow('EXCEEDS_DEMAND');
  });
  it('prevents shared staff, receipts, grants and unpaid balances from being counted twice', () => {
    const f = fixture(),
      a = f.supply[3]!,
      original = f.delivery[3]!;
    const originalPolicy = f.policies[3]!;
    f.policies[3] = { ...originalPolicy, staffing: f.policies[2]!.staffing };
    f.supply[3] = {
      ...a,
      allocation: { ...a.allocation!, staff: f.supply[2]!.allocation!.staff },
    };
    expect(() => prepare(f.input())).toThrow('STAFF_ORIGINAL');
    f.supply[3] = a;
    f.policies[3] = originalPolicy;
    f.delivery[3] = { ...original, receiptRef: f.delivery[0]!.receiptRef };
    expect(() => prepare(f.input())).toThrow('DUPLICATE_REFERENCE');
    f.delivery[3] = {
      ...original,
      commitment: { ...original.commitment!, claimRef: f.previous.claimRef },
    };
    expect(() => prepare(f.input())).toThrow('DUPLICATE_REFERENCE');
    f.delivery[3] = original;
    f.supply[3] = {
      ...a,
      allocation: {
        ...a.allocation!,
        inputsRef: f.supply[0]!.allocation!.inputsRef,
      },
    };
    expect(() => prepare(f.input())).toThrow('DUPLICATE_REFERENCE');
  });
  it('refuses every new benefit without explicit policy, a funded original and independently verified recipient capacity', () => {
    const f = fixture(),
      s = f.supply[3]!,
      a = s.allocation!,
      d = f.delivery[3]!,
      c = d.commitment!;
    for (const benefitFunding of [
      null,
      { fundingRef: 'OTHER', amount: money('2.25') },
      { fundingRef: 'BENEFIT_LINE', amount: money('2.249999') },
    ]) {
      f.supply[3] = { ...s, allocation: { ...a, benefitFunding } };
      expect(() => prepare(f.input())).toThrow('WELFARE');
    }
    f.supply[3] = s;
    for (const change of [
      { approvalRef: '' },
      { approvalRef: 'OTHER' },
      { fundingRef: 'OTHER' },
      { registerRef: 'UNRELATED_REGISTER' },
      { committedSimDay: '1' },
      { recipients: '3' },
      { amount: money('2.250001') },
    ]) {
      f.delivery[3] = { ...d, commitment: { ...c, ...change } };
      expect(() => prepare(f.input())).toThrow('WELFARE');
    }
    f.delivery[3] = d;
    f.policies[3] = { ...f.policies[3]!, benefit: null };
    expect(() => prepare(f.input())).toThrow('WELFARE');
  });
  it('does not infer eligibility from administrative throughput or reclassify a new commitment as prior debt', () => {
    const f = fixture(),
      stored = f.demand[3]!;
    for (const approvals of [
      null,
      { registerRef: 'APPLICATIONS', eligible: '2', approved: '1' },
      { registerRef: 'APPLICATIONS', eligible: '1', approved: '2' },
    ]) {
      f.demand[3] = { ...stored, approvals };
      expect(() => prepare(f.input())).toThrow('WELFARE');
    }
    f.demand[3] = stored;
    expect(() =>
      prepare({
        ...f.input(),
        outstanding: f.fact('OUTSTANDING', [
          { ...f.previous, committedSimDay: '2' },
        ]),
      }),
    ).toThrow('PRIOR_CLAIM');
    const oldPolicy = f.policies[0]!;
    f.policies[0] = {
      ...oldPolicy,
      staffing: [{ ...oldPolicy.staffing[0]!, unitsPerStaff: '1' }],
    };
    expect(() => prepare(f.input())).toThrow('PHYSICAL_CAPACITY');
  });
  it('requires actual allocation records and explicit policy on a new benefit even before the first commitment', () => {
    const f = fixture();
    f.delivery[3] = { ...f.delivery[3]!, commitment: null, completed: '0' };
    f.demand[3] = {
      ...f.demand[3]!,
      approvals: { registerRef: 'NO_DECISIONS', eligible: '4', approved: '0' },
    };
    const s = f.supply[3]!,
      p = f.policies[3]!;
    f.supply[3] = { ...s, allocation: false as unknown as null };
    expect(() => prepare(f.input())).toThrow('ALLOCATION_ORIGINAL_REQUIRED');
    f.supply[3] = { ...s, allocation: null };
    expect(() => prepare(f.input())).toThrow('WELFARE_FUNDING_REQUIRED');
    f.supply[3] = s;
    f.policies[3] = { ...p, benefit: { ...p.benefit!, approvalRef: '' } };
    expect(() => prepare(f.input())).toThrow('REFERENCE_REQUIRED');
    f.policies[3] = p;
    held(prepare({ ...f.input(), previous: prior(f) }));
  });
  it('deducts existing holds and the same budget envelope once across replayed pages', async () => {
    const f = fixture(),
      s = f.supply[0]!;
    f.supply[0] = {
      ...s,
      allocation: { ...s.allocation!, operatingBudget: money('789.750001') },
    };
    expect(() => prepare(f.input())).toThrow('UNENCUMBERED_TREASURY');
    f.supply[0] = {
      ...s,
      allocation: { ...s.allocation!, operatingBudget: money('789.75') },
    };
    held(prepare(f.input()));
    const fx = createFinanceSocialContinuationFixture();
    let cursor = fx.start({ worldVersion: '2', eventSequence: '4' });
    const envelope = await fx.budget(cursor, 'ENV');
    cursor = fx.append(cursor, [envelope]);
    expect(() => prepare({ ...f.input(), continuation: cursor })).toThrow(
      'COMPLETE_REPLAY',
    );
    const line = await fx.budget(cursor, 'LINE', 'APPROVE_NEW_LINE', 'ENV');
    cursor = fx.append(cursor, [line]);
    const view = readFinanceSocialReplayContinuation(cursor);
    expect(
      readPublicServiceTreasury(
        view.lastPage.evidence,
        country,
      ).available.toCanonicalValue(),
    ).toEqual(money('799'));
    const treasury = readPublicServiceTreasury(view.lastPage.evidence, country);
    const reviewLine = reviewPublicServiceAppropriation(
      cursor,
      country,
      treasury,
    );
    for (const [lineRef, amount, expected] of [
      ['LINE_PAGE_LINE', '0.25', 'FINANCE_SELF_ADMINISTRATION_NOT_SOCIAL'],
      ['LINE_PAGE_LINE', '0.250001', 'INSUFFICIENT_COMMITMENT_CAPACITY'],
      ['MISSING', '0.01', 'SOCIAL_APPROPRIATION_ORIGINAL_REQUIRED'],
    ] as const)
      expect(reviewLine(lineRef, C.Money.from(amount, 'XAA'))).toBe(expected);
    retireFinanceSocialReplayContinuation(cursor);
  });
});
