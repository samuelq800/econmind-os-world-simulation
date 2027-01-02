/** Narrow generated-genesis beneficial housing rights. Legal HH ownership and
 * underlying bank claim stay unchanged. Balances live only in the real ledger. */
import {
  canonicalSha256,
  type CanonicalCommand,
  type CanonicalSha256,
  type Sha256Hex,
} from '../commands/command.js';
import {
  bindAuthoritativeTransition,
  validateAuthoritativeTransition,
  type AuthoritativeTransition,
} from '../commands/receipt.js';
import {
  canonicalSerialize,
  canonicalHashInput,
} from '../serialization/canonical.js';
import { Money } from '../numeric/money.js';
import { canonicalDecimal } from '../numeric/world-decimal.js';
import { SimTime, isSimTime } from '../numeric/sim-time.js';
import {
  countryId,
  legalEntityId,
  openingSourceId,
  financialAccountId,
  financialOpeningBatchId,
  financialOpeningLegId,
  financialPostingBatchId,
  financialPostingLegId,
  type FinancialPostingBatchId,
} from '../ids.js';
import {
  createOpeningSource,
  createOpeningSeed,
  rebuildV08LedgersFromLineage,
  isValidatedOpeningSeed,
  type RebuiltV08Ledgers,
  OPENING_SOURCE_SCHEMA_VERSION,
  type OpeningSeed,
  type FinancialOpeningLeg,
  type V08AuthoritativeLedgerTransition,
} from '../opening/opening-seed.js';
import {
  isAuthoritativeFinancialLedgerState,
  authorizeFinancialLedgerState,
} from '../opening/ledger-authority.js';
import { inheritProductionDepositInstruments } from './production-deposit-funding.js';
import {
  rentTermsAt,
  type BeneficialRentEntry,
} from './beneficial-rent-accrual.js';
import {
  createFinancialAccount,
  createFinancialPostingBatch,
  applyFinancialPostingBatch,
  FINANCIAL_POSTING_SCHEMA_VERSION,
  type FinancialAccount,
  type FinancialPosition,
  type FinancialLedgerState,
  type FinancialPostingBatch,
} from './financial-ledger.js';

import {
  BENEFICIAL_RENT_COLLECTION_COMMAND,
  advanceRentHead,
  rentHead,
} from './beneficial-rent-lineage.js';
export { BENEFICIAL_RENT_COLLECTION_COMMAND };
export const BENEFICIAL_RENT_COLLECTION_EVENT =
  'POSTWAR_BENEFICIAL_HOUSING_RENT_RECORDED_V2';
export const BENEFICIAL_HOUSING_RENT_COMMAND =
  'POSTWAR_BENEFICIAL_HOUSING_RENT_V1';
export const BENEFICIAL_HOUSING_RENT_EVENT =
  'POSTWAR_BENEFICIAL_HOUSING_RENT_SETTLED_V1';
type Role = 'OWNER_OCCUPIER' | 'PRIVATE_RENTER' | 'PUBLIC_RENTER' | 'DISPLACED';
const receipts = new WeakSet<object>(),
  states = new WeakSet<object>();
function invalid(s: string): never {
  throw new Error(`BENEFICIAL_HOUSING_INVALID: ${s}`);
}
function uint(s: string): bigint {
  if (typeof s !== 'string' || !/^(0|[1-9]\d*)$/u.test(s))
    invalid('canonical integer required');
  return BigInt(s);
}
function freeze<T>(v: T): T {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(freeze);
    Object.freeze(v);
  }
  return v;
}
const fingerprint = (v: unknown, sha: Sha256Hex) =>
  canonicalSha256(canonicalHashInput(v), sha);
const id = (v: unknown, sha: Sha256Hex) =>
  fingerprint(v, sha).slice(7, 55).toUpperCase();
function equal(a: unknown, b: unknown, label: string) {
  if (canonicalSerialize(a) !== canonicalSerialize(b)) invalid(label);
}
function position(
  ledger: FinancialLedgerState,
  accountId: string,
  currency: string,
) {
  return (
    ledger.positions.find((p) => p.account.accountId === accountId)
      ?.netDebitBalance ?? Money.from('0', currency)
  );
}
export interface BeneficialHousingGroup {
  readonly groupId: string;
  readonly locationId: string;
  readonly role: Role;
  /** Ordinals partition the source region's existing households/people. */
  readonly firstHouseholdOrdinal: string;
  readonly households: string;
  readonly firstPersonOrdinal: string;
  readonly population: string;
}
export interface BeneficialHousingRegion {
  readonly locationId: string;
  readonly households: string;
  readonly population: string;
}
export interface BeneficialHousingPool {
  readonly poolId: string;
  readonly locationId: string;
  readonly landlordGroupId: string;
  readonly totalUnits: string;
  readonly habitableUnits: string;
  readonly ownerOccupiedUnits: string;
}
export interface BeneficialHousingLease {
  readonly leaseId: string;
  readonly poolId: string;
  readonly landlordGroupId: string;
  readonly tenantGroupId: string;
  /** This range is relative to its tenant cohort; it creates no new household. */
  readonly firstHouseholdOrdinal: string;
  readonly households: string;
  readonly startTick: string;
  readonly endTick: string;
  readonly periodTicks: string;
  readonly rentPerHouseholdPerPeriod: string;
  readonly currency: string;
  readonly genesisRightsRef: string;
}
export interface BeneficialHousingReclassificationInput {
  readonly seed: OpeningSeed;
  readonly allocationId: string;
  readonly policyRef: string;
  readonly sourcePopulationRef: string;
  readonly countryId: string;
  readonly householdEntityId: string;
  readonly parentAccountId: string;
  readonly regions: readonly BeneficialHousingRegion[];
  readonly groups: readonly BeneficialHousingGroup[];
  readonly pools: readonly BeneficialHousingPool[];
  readonly leases: readonly BeneficialHousingLease[];
}
export interface BeneficialHousingReclassificationReceipt {
  readonly schemaVersion: 'beneficial-housing-reclassification.v1';
  readonly parentSeedFingerprint: CanonicalSha256;
  readonly childSeedFingerprint: CanonicalSha256;
  readonly worldId: string;
  readonly seedId: string;
  readonly countryId: string;
  readonly householdEntityId: string;
  readonly allocationId: string;
  readonly policyRef: string;
  readonly sourcePopulationRef: string;
  readonly originalSourceId: string;
  readonly originalAccount: Readonly<FinancialAccount>;
  readonly originalAmount: string;
  readonly claimId: string;
  readonly counterpartLiabilityAccount: Readonly<FinancialAccount>;
  readonly supplementalSourceId: string;
  readonly reclassificationBatchId: string;
  readonly regions: readonly BeneficialHousingRegion[];
  readonly groups: readonly BeneficialHousingGroup[];
  readonly pools: readonly BeneficialHousingPool[];
  readonly leases: readonly BeneficialHousingLease[];
  readonly subaccounts: readonly {
    readonly groupId: string;
    readonly account: Readonly<FinancialAccount>;
    readonly openingAmount: string;
  }[];
  readonly rentPaidAtOpening: '0';
  readonly rentAccruedAtOpening: '0';
  readonly newLegalClaims: false;
  readonly fingerprint: CanonicalSha256;
}
function intervalPartition(
  items: readonly { start: bigint; count: bigint }[],
  total: bigint,
) {
  let next = 0n;
  for (const item of [...items].sort((a, b) =>
    a.start < b.start ? -1 : a.start > b.start ? 1 : 0,
  )) {
    if (item.count === 0n) continue;
    if (item.start !== next)
      invalid('cohort ordinals overlap or leave a population gap');
    next += item.count;
  }
  if (next !== total) invalid('cohort population/households do not conserve');
}
function validateRights(
  i: Omit<BeneficialHousingReclassificationInput, 'seed'>,
  currency: string,
) {
  const groupIds = new Set<string>(),
    locations = new Set<string>();
  for (const region of i.regions) {
    openingSourceId(region.locationId);
    if (locations.has(region.locationId)) invalid('duplicate region');
    locations.add(region.locationId);
    uint(region.households);
    uint(region.population);
  }
  if (!i.regions.length) invalid('source region totals required');
  for (const g of i.groups) {
    openingSourceId(g.groupId);
    if (groupIds.has(g.groupId) || !locations.has(g.locationId))
      invalid('duplicate/out-of-scope beneficial group');
    groupIds.add(g.groupId);
    if (
      ![
        'OWNER_OCCUPIER',
        'PRIVATE_RENTER',
        'PUBLIC_RENTER',
        'DISPLACED',
      ].includes(g.role)
    )
      invalid('unsupported tenure role');
    if (uint(g.population) < uint(g.households))
      invalid('households exceed people');
  }
  for (const region of i.regions) {
    const gs = i.groups.filter((g) => g.locationId === region.locationId);
    if (gs.length !== 4 || new Set(gs.map((g) => g.role)).size !== 4)
      invalid('four mutually exclusive tenure cohorts required');
    intervalPartition(
      gs.map((g) => ({
        start: uint(g.firstHouseholdOrdinal),
        count: uint(g.households),
      })),
      uint(region.households),
    );
    intervalPartition(
      gs.map((g) => ({
        start: uint(g.firstPersonOrdinal),
        count: uint(g.population),
      })),
      uint(region.population),
    );
  }
  const poolIds = new Set<string>(),
    poolOwners = new Set<string>();
  for (const p of i.pools) {
    openingSourceId(p.poolId);
    if (poolIds.has(p.poolId)) invalid('duplicate property pool');
    poolIds.add(p.poolId);
    if (poolOwners.has(p.landlordGroupId))
      invalid('same beneficial property pool cannot be allocated twice');
    poolOwners.add(p.landlordGroupId);
    const owner = i.groups.find((g) => g.groupId === p.landlordGroupId);
    if (
      !owner ||
      owner.role !== 'OWNER_OCCUPIER' ||
      owner.locationId !== p.locationId ||
      uint(owner.households) === 0n
    )
      invalid('property beneficial owner differs');
    if (
      uint(p.ownerOccupiedUnits) !== uint(owner.households) ||
      uint(p.ownerOccupiedUnits) > uint(p.habitableUnits) ||
      uint(p.habitableUnits) > uint(p.totalUnits)
    )
      invalid('property occupancy exceeds finite stock');
  }
  const leaseIds = new Set<string>();
  for (const l of i.leases) {
    openingSourceId(l.leaseId);
    openingSourceId(l.genesisRightsRef);
    if (leaseIds.has(l.leaseId)) invalid('duplicate lease');
    leaseIds.add(l.leaseId);
    const p = i.pools.find((p) => p.poolId === l.poolId),
      tenant = i.groups.find((g) => g.groupId === l.tenantGroupId);
    if (
      !p ||
      !tenant ||
      tenant.role !== 'PRIVATE_RENTER' ||
      l.landlordGroupId !== p.landlordGroupId ||
      l.landlordGroupId === l.tenantGroupId ||
      tenant.locationId !== p.locationId
    )
      invalid('lease needs distinct real beneficial owner/tenant groups');
    if (
      uint(l.households) === 0n ||
      uint(l.firstHouseholdOrdinal) + uint(l.households) >
        uint(tenant.households)
    )
      invalid('lease household range exceeds tenant cohort');
    const start = uint(l.startTick),
      end = uint(l.endTick),
      period = uint(l.periodTicks);
    if (
      start === 0n ||
      end <= start ||
      period === 0n ||
      (end - start) % period !== 0n
    )
      invalid('future exact lease periods required');
    const rent = Money.from(l.rentPerHouseholdPerPeriod, l.currency);
    if (l.currency !== currency || !rent.amount.isPositive())
      invalid('positive matching-currency rent required');
  }
  const overlaps = (a: BeneficialHousingLease, b: BeneficialHousingLease) =>
    uint(a.startTick) < uint(b.endTick) && uint(b.startTick) < uint(a.endTick);
  for (const [index, l] of i.leases.entries())
    for (const other of i.leases.slice(index + 1))
      if (
        l.tenantGroupId === other.tenantGroupId &&
        overlaps(l, other) &&
        uint(l.firstHouseholdOrdinal) <
          uint(other.firstHouseholdOrdinal) + uint(other.households) &&
        uint(other.firstHouseholdOrdinal) <
          uint(l.firstHouseholdOrdinal) + uint(l.households)
      )
        invalid('same households cannot occupy two homes');
  for (const p of i.pools) {
    const ls = i.leases.filter((l) => l.poolId === p.poolId),
      capacity = uint(p.habitableUnits) - uint(p.ownerOccupiedUnits);
    for (const at of ls.map((l) => uint(l.startTick))) {
      const active = ls
        .filter((l) => uint(l.startTick) <= at && at < uint(l.endTick))
        .reduce((n, l) => n + uint(l.households), 0n);
      if (active > capacity)
        invalid('leases exceed finite habitable rental capacity');
    }
  }
}
/** Adds a t0 balanced beneficial reclassification, retaining every parent batch.
 * Only the caller's explicit new seed is returned; nothing is persisted/applied to an existing World. */
export function reclassifyBeneficialHousingSeed(
  input: BeneficialHousingReclassificationInput,
  sha: Sha256Hex,
): Readonly<{
  seed: Readonly<OpeningSeed>;
  receipt: BeneficialHousingReclassificationReceipt;
}> {
  return reclassifyAgainstVerifiedParent(
    input,
    sha,
    rebuildV08LedgersFromLineage({
      seed: input.seed,
      sha256Hex: sha,
    }),
  );
}
/** Generate independent country children in input order against one genuine
 * parent. Only each child's verified delta survives its iteration. This is
 * data generation, not a substitute for the separate family verification. */
export function reclassifyBeneficialHousingSeedFamily(
  parent: Readonly<OpeningSeed>,
  inputs: readonly Omit<BeneficialHousingReclassificationInput, 'seed'>[],
  sha: Sha256Hex,
): Readonly<{
  seed: Readonly<OpeningSeed>;
  receipts: readonly BeneficialHousingReclassificationReceipt[];
}> {
  if (!isValidatedOpeningSeed(parent) || !Object.isFrozen(parent))
    invalid('genuine family opening parent required');
  if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 70)
    invalid('complete unique finite country family required');
  // Snapshot the small country DTOs before the first digest callback. No
  // caller can change a later allocation or substitute a different parent.
  const countries = JSON.parse(canonicalSerialize(inputs)) as typeof inputs;
  if (
    countries.some((item) => Object.hasOwn(item, 'seed')) ||
    new Set(countries.map((item) => item.countryId)).size !== countries.length
  )
    invalid('complete unique single-parent country family required');
  const before = rebuildV08LedgersFromLineage({ seed: parent, sha256Hex: sha });
  const sources = [...parent.sources];
  const financialBatches = [...parent.financialBatches];
  const generated: BeneficialHousingReclassificationReceipt[] = [];
  for (const country of countries) {
    const { seed, receipt } = reclassifyAgainstVerifiedParent(
      { ...country, seed: parent },
      sha,
      before,
    );
    const source = seed.sources.find(
      (entry) => entry.sourceId === receipt.supplementalSourceId,
    );
    const batch = seed.financialBatches.find(
      (entry) => entry.batchId === receipt.reclassificationBatchId,
    );
    if (!source || !batch) invalid('actual family source and batch required');
    sources.push(source);
    financialBatches.push(batch);
    generated.push(receipt);
  }
  return Object.freeze({
    seed: createOpeningSeed({ ...parent, sources, financialBatches }, sha),
    receipts: Object.freeze(generated),
  });
}
/** Internal only: one exact immutable parent replay can be reused inside a
 * synchronous family call. No caller-provided ledger is accepted. */
function reclassifyAgainstVerifiedParent(
  input: BeneficialHousingReclassificationInput,
  sha: Sha256Hex,
  before: Readonly<RebuiltV08Ledgers>,
): Readonly<{
  seed: Readonly<OpeningSeed>;
  receipt: BeneficialHousingReclassificationReceipt;
}> {
  countryId(input.countryId);
  legalEntityId(input.householdEntityId);
  openingSourceId(input.allocationId);
  if (!input.policyRef || !input.sourcePopulationRef)
    invalid('documented generated policy/source population refs required');
  const original = before.financial.positions.find(
    (p) => p.account.accountId === input.parentAccountId,
  );
  if (
    !original ||
    original.account.ownerId !== input.householdEntityId ||
    original.account.countryId !== input.countryId ||
    original.account.accountClass !== 'ASSET' ||
    !original.account.claimId ||
    !original.account.counterpartyEntityId ||
    !original.netDebitBalance.amount.isPositive()
  )
    invalid('actual positive household bank-deposit ASSET claim required');
  const account = original.account,
    currency = account.currency;
  const mirror = before.financial.positions.filter(
    (p) =>
      p.account.accountClass === 'LIABILITY' &&
      p.account.claimId === account.claimId &&
      p.account.ownerId === account.counterpartyEntityId &&
      p.account.counterpartyEntityId === account.ownerId &&
      p.account.countryId === account.countryId &&
      p.account.currency === currency &&
      p.netDebitBalance.amount.equals(
        original.netDebitBalance.amount.negated(),
      ),
  );
  if (mirror.length !== 1)
    invalid('original bank liability exact mirror required');
  const sourceBatches = input.seed.financialBatches.filter((b) =>
    b.legs.some((l) => l.account.accountId === account.accountId),
  );
  if (
    sourceBatches.length !== 1 ||
    !sourceBatches[0]!.legs.some(
      (l) => l.account.accountId === mirror[0]!.account.accountId,
    )
  )
    invalid('original producer claim pair source required');
  const originalLeg = sourceBatches[0]!.legs.find(
      (l) => l.account.accountId === account.accountId,
    )!,
    mirrorLeg = sourceBatches[0]!.legs.find(
      (l) => l.account.accountId === mirror[0]!.account.accountId,
    )!;
  if (
    originalLeg.direction !== 'DEBIT' ||
    mirrorLeg.direction !== 'CREDIT' ||
    originalLeg.counterpartLegId !== mirrorLeg.legId ||
    mirrorLeg.counterpartLegId !== originalLeg.legId ||
    !originalLeg.amount.amount.equals(original.netDebitBalance.amount) ||
    !mirrorLeg.amount.amount.equals(original.netDebitBalance.amount)
  )
    invalid('original producer exact reciprocal claim amounts required');
  validateRights(input, currency);
  const groups = JSON.parse(
    JSON.stringify(input.groups),
  ) as BeneficialHousingGroup[];
  groups.sort((a, b) => (a.groupId < b.groupId ? -1 : 1));
  const regions = JSON.parse(
    JSON.stringify(input.regions),
  ) as BeneficialHousingRegion[];
  const pools = JSON.parse(
    JSON.stringify(input.pools),
  ) as BeneficialHousingPool[];
  const leases = JSON.parse(
    JSON.stringify(input.leases),
  ) as BeneficialHousingLease[];
  const totalHouseholds = groups.reduce((n, g) => n + uint(g.households), 0n);
  if (totalHouseholds === 0n) invalid('positive household partition required');
  const originalAmount = canonicalDecimal(original.netDebitBalance.amount),
    parts = originalAmount.split('.'),
    places = (parts[1] ?? '').length,
    scale = 10n ** BigInt(places),
    units = BigInt(parts[0]! + (parts[1] ?? ''));
  const amounts = groups.map(
      (g) => (units * uint(g.households)) / totalHouseholds,
    ),
    order = groups
      .map((g, index) => ({
        index,
        remainder: (units * uint(g.households)) % totalHouseholds,
      }))
      .sort((a, b) =>
        a.remainder === b.remainder
          ? a.index - b.index
          : a.remainder > b.remainder
            ? -1
            : 1,
      );
  let left = units - amounts.reduce((a, b) => a + b, 0n);
  for (const item of order)
    if (left > 0n) {
      amounts[item.index] = amounts[item.index]! + 1n;
      left--;
    }
  const money = (n: bigint) =>
    Money.from(
      places === 0
        ? n.toString()
        : `${n / scale}.${(n % scale).toString().padStart(places, '0')}`,
      currency,
    );
  const intent = {
    schemaVersion: 'beneficial-housing-genesis-rights.v1',
    parentSeedFingerprint: input.seed.fingerprint,
    allocationId: input.allocationId,
    policyRef: input.policyRef,
    sourcePopulationRef: input.sourcePopulationRef,
    countryId: input.countryId,
    householdEntityId: input.householdEntityId,
    originalAccount: account,
    originalAmount,
    originalSourceId: sourceBatches[0]!.sourceId,
    counterpartLiabilityAccount: mirror[0]!.account,
    regions,
    groups,
    pools,
    leases,
  };
  const identity = id(intent, sha),
    sourceId = openingSourceId(`SOURCE_BENEFICIAL_HOUSING_${identity}`);
  if (input.seed.sources.some((s) => s.sourceId === sourceId))
    invalid('already reclassified');
  const subaccounts = groups.map((g, index) => ({
    groupId: g.groupId,
    account: createFinancialAccount({
      ...account,
      accountId: financialAccountId(
        `ACCOUNT_BENEFICIAL_${id({ identity, groupId: g.groupId }, sha)}`,
      ),
    }),
    openingAmount: canonicalDecimal(money(amounts[index]!).amount),
  }));
  if (
    subaccounts.some((s) =>
      before.financial.accounts.some(
        (a) => a.accountId === s.account.accountId,
      ),
    )
  )
    invalid('beneficial account already exists');
  const source = createOpeningSource(
    {
      schemaVersion: OPENING_SOURCE_SCHEMA_VERSION,
      sourceId,
      sourceKind: 'DOCUMENTED_ASSUMPTION',
      locator: input.policyRef,
      sourceVersion: 'POSTWAR_BENEFICIAL_HOUSING_V1',
      payload: {
        classification:
          'GENERATED_POLICY_BENEFICIAL_PARTITION_NOT_NEW_LEGAL_CLAIMS',
        ...intent,
        subaccounts,
        rentPaidAtOpening: '0',
        rentAccruedAtOpening: '0',
      },
    },
    sha,
  );
  const parentLeg = financialOpeningLegId(`LEG_PARENT_${identity}`),
    positive = subaccounts.filter((s) =>
      Money.from(s.openingAmount, currency).amount.isPositive(),
    );
  const legs: FinancialOpeningLeg[] = [
    {
      legId: parentLeg,
      account,
      direction: 'CREDIT',
      amount: original.netDebitBalance,
      counterpartLegId: financialOpeningLegId(
        `LEG_${id({ identity, groupId: positive[0]!.groupId }, sha)}`,
      ),
    },
    ...positive.map((s) => ({
      legId: financialOpeningLegId(
        `LEG_${id({ identity, groupId: s.groupId }, sha)}`,
      ),
      account: s.account,
      direction: 'DEBIT' as const,
      amount: Money.from(s.openingAmount, currency),
      counterpartLegId: parentLeg,
    })),
  ];
  const batchId = financialOpeningBatchId(`OPENING_BENEFICIAL_${identity}`);
  const seed = createOpeningSeed(
    {
      ...input.seed,
      sources: [...input.seed.sources, source],
      financialBatches: [
        ...input.seed.financialBatches,
        { batchId, sourceId, settlementCurrency: currency, legs },
      ],
    },
    sha,
  );
  const payload = {
    schemaVersion: 'beneficial-housing-reclassification.v1' as const,
    parentSeedFingerprint: input.seed.fingerprint,
    childSeedFingerprint: seed.fingerprint,
    worldId: seed.worldId,
    seedId: seed.seedId,
    countryId: input.countryId,
    householdEntityId: input.householdEntityId,
    allocationId: input.allocationId,
    policyRef: input.policyRef,
    sourcePopulationRef: input.sourcePopulationRef,
    originalSourceId: sourceBatches[0]!.sourceId,
    originalAccount: account,
    originalAmount,
    claimId: account.claimId!,
    counterpartLiabilityAccount: mirror[0]!.account,
    supplementalSourceId: sourceId,
    reclassificationBatchId: batchId,
    regions,
    groups,
    pools,
    leases,
    subaccounts,
    rentPaidAtOpening: '0' as const,
    rentAccruedAtOpening: '0' as const,
    newLegalClaims: false as const,
  };
  const receipt = freeze({
    ...payload,
    fingerprint: fingerprint(payload, sha),
  });
  receipts.add(receipt);
  const after = rebuildV08LedgersFromLineage({ seed, sha256Hex: sha });
  aggregateBeneficialHousingLiquidClaim(after.financial, receipt);
  return freeze({ seed, receipt });
}
/** Independently recomputes an untrusted receipt from the retained parent; no
 * receipt hash, child claim, or approval boolean can substitute for this replay. */
export function verifyBeneficialHousingReclassification(
  parent: OpeningSeed,
  child: OpeningSeed,
  receipt: BeneficialHousingReclassificationReceipt,
  sha: Sha256Hex,
): BeneficialHousingReclassificationReceipt {
  const rebuilt = reclassifyBeneficialHousingSeed(
    {
      seed: parent,
      allocationId: receipt.allocationId,
      policyRef: receipt.policyRef,
      sourcePopulationRef: receipt.sourcePopulationRef,
      countryId: receipt.countryId,
      householdEntityId: receipt.householdEntityId,
      parentAccountId: receipt.originalAccount.accountId,
      regions: receipt.regions,
      groups: receipt.groups,
      pools: receipt.pools,
      leases: receipt.leases,
    },
    sha,
  );
  equal(
    rebuilt.seed,
    child,
    'child seed differs from retained parent/reclassification',
  );
  equal(rebuilt.receipt, receipt, 'reclassification receipt differs');
  return rebuilt.receipt;
}
/** Independently verify every original against the same genuine retained
 * parent. Each original still goes through the exact reclassification
 * algorithm and its individual child ledger replay. Compare only the genuine
 * generated supplemental source/batch against the composed child: its
 * retained parent sources, batches, inventory, and replay binding are checked
 * exactly once. No memoized cross-call proof or caller ledger is accepted. */
export function verifyBeneficialHousingReclassificationFamily(
  parent: Readonly<OpeningSeed>,
  composed: Readonly<OpeningSeed>,
  originals: readonly BeneficialHousingReclassificationReceipt[],
  sha: Sha256Hex,
): readonly BeneficialHousingReclassificationReceipt[] {
  if (!isValidatedOpeningSeed(parent) || !isValidatedOpeningSeed(composed))
    invalid('genuine family opening seeds required');
  if (
    composed.worldId !== parent.worldId ||
    composed.seedId !== parent.seedId ||
    composed.openingWorldVersion !== '0' ||
    parent.openingWorldVersion !== '0'
  )
    invalid('exact family world and opening required');
  equal(
    composed.replayBinding,
    parent.replayBinding,
    'family replay binding differs',
  );
  equal(
    composed.inventoryEntries,
    parent.inventoryEntries,
    'family inventory differs',
  );
  if (
    !Array.isArray(originals) ||
    originals.length < 1 ||
    originals.length > 70 ||
    new Set(originals.map((r) => r.countryId)).size !== originals.length
  )
    invalid('complete unique finite country family required');
  const sources = new Map(composed.sources.map((x) => [x.sourceId, x])),
    batches = new Map(composed.financialBatches.map((x) => [x.batchId, x])),
    seenSources = new Set(parent.sources.map((x) => x.sourceId)),
    seenBatches = new Set(parent.financialBatches.map((x) => x.batchId));
  equal(
    composed.sources.filter((x) => seenSources.has(x.sourceId)),
    parent.sources,
    'family retained parent sources differ',
  );
  equal(
    composed.financialBatches.filter((x) => seenBatches.has(x.batchId)),
    parent.financialBatches,
    'family retained parent batches differ',
  );
  const before = rebuildV08LedgersFromLineage({ seed: parent, sha256Hex: sha });
  const verified = originals.map((original) => {
    if (original.parentSeedFingerprint !== parent.fingerprint)
      invalid('exact family parent fingerprint required');
    const rebuilt = reclassifyAgainstVerifiedParent(
      {
        seed: parent,
        allocationId: original.allocationId,
        policyRef: original.policyRef,
        sourcePopulationRef: original.sourcePopulationRef,
        countryId: original.countryId,
        householdEntityId: original.householdEntityId,
        parentAccountId: original.originalAccount.accountId,
        regions: original.regions,
        groups: original.groups,
        pools: original.pools,
        leases: original.leases,
      },
      sha,
      before,
    );
    equal(rebuilt.receipt, original, 'reclassification receipt differs');
    const sourceId = openingSourceId(rebuilt.receipt.supplementalSourceId),
      batchId = financialOpeningBatchId(
        rebuilt.receipt.reclassificationBatchId,
      ),
      source = rebuilt.seed.sources.find((x) => x.sourceId === sourceId),
      batch = rebuilt.seed.financialBatches.find((x) => x.batchId === batchId);
    if (
      !source ||
      !batch ||
      !sources.has(sourceId) ||
      !batches.has(batchId) ||
      seenSources.has(sourceId) ||
      seenBatches.has(batchId)
    )
      invalid('unique actual family source and batch required');
    equal(source, sources.get(sourceId), 'family supplemental source differs');
    equal(batch, batches.get(batchId), 'family reclassification batch differs');
    seenSources.add(sourceId);
    seenBatches.add(batchId);
    return rebuilt.receipt;
  });
  if (seenSources.size !== sources.size || seenBatches.size !== batches.size)
    invalid('complete family source and batch coverage required');
  return Object.freeze(verified);
}
/** Current balances always come from actual Core ledger positions, never a
 * second beneficial balance table. Claims aggregate to the unchanged legal HH/bank mirror. */
export function aggregateBeneficialHousingLiquidClaim(
  ledger: FinancialLedgerState,
  receipt: BeneficialHousingReclassificationReceipt,
) {
  return liquidClaimReader(ledger)(receipt);
}
/** One calculation over the same immutable authoritative ledger; no retained
 * balances, admission result or caller-supplied index. */
export function aggregateBeneficialHousingLiquidClaims(
  ledger: FinancialLedgerState,
  values: readonly BeneficialHousingReclassificationReceipt[],
) {
  return Object.freeze(values.map(liquidClaimReader(ledger)));
}
function sameAccount(a: FinancialAccount, b: FinancialAccount): boolean {
  // Both definitions come from genuine Core receipts/ledgers, whose account
  // constructor retains exactly these eight fields.
  return (
    a.worldId === b.worldId &&
    a.accountId === b.accountId &&
    a.ownerId === b.ownerId &&
    a.countryId === b.countryId &&
    a.accountClass === b.accountClass &&
    a.currency === b.currency &&
    a.claimId === b.claimId &&
    a.counterpartyEntityId === b.counterpartyEntityId
  );
}
function liquidClaimReader(ledger: FinancialLedgerState) {
  if (!isAuthoritativeFinancialLedgerState(ledger))
    invalid('genuine receipt and authoritative ledger required');
  const accounts = new Map(ledger.accounts.map((a) => [a.accountId, a])),
    positions = new Map(ledger.positions.map((p) => [p.account.accountId, p])),
    byOwner = new Map<string, FinancialPosition[]>();
  for (const p of ledger.positions) {
    const owned = byOwner.get(p.account.ownerId);
    if (owned) owned.push(p);
    else byOwner.set(p.account.ownerId, [p]);
  }
  return (receipt: BeneficialHousingReclassificationReceipt) => {
    if (!receipts.has(receipt) || ledger.worldId !== receipt.worldId)
      invalid('genuine receipt and authoritative ledger required');
    const currency = receipt.originalAccount.currency,
      allowed = new Set(receipt.subaccounts.map((s) => s.account.accountId));
    if (
      !(
        positions.get(receipt.originalAccount.accountId)?.netDebitBalance ??
        Money.from('0', currency)
      ).amount.isZero()
    )
      invalid(
        'parent claim must not coexist with duplicated beneficial balances',
      );
    const subaccounts = receipt.subaccounts.map((s) => {
      const actual = accounts.get(s.account.accountId);
      if (actual && !sameAccount(actual, s.account))
        invalid('beneficial account definition changed');
      const balance =
        positions.get(s.account.accountId)?.netDebitBalance ??
        Money.from('0', currency);
      if (balance.amount.isNegative()) invalid('beneficial account overdraft');
      return { ...s, availableAmount: canonicalDecimal(balance.amount) };
    });
    for (const p of byOwner.get(receipt.householdEntityId) ?? [])
      if (
        p.account.claimId === receipt.claimId &&
        p.account.ownerId === receipt.householdEntityId &&
        !allowed.has(p.account.accountId)
      )
        invalid('unregistered/duplicated household claim');
    const total = subaccounts.reduce(
      (n, s) => n.add(Money.from(s.availableAmount, currency)),
      Money.from('0', currency),
    );
    if (
      ledger.worldVersion === '0' &&
      !total.amount.equals(Money.from(receipt.originalAmount, currency).amount)
    )
      invalid('household legal claim total changed');
    const mirror = positions.get(receipt.counterpartLiabilityAccount.accountId);
    if (!mirror) invalid('bank mirror missing');
    if (!sameAccount(mirror.account, receipt.counterpartLiabilityAccount))
      invalid('bank mirror definition changed');
    if (!mirror.netDebitBalance.amount.equals(total.amount.negated()))
      invalid('bank liability mirror changed');
    return freeze({
      worldId: ledger.worldId,
      worldVersion: ledger.worldVersion,
      ownerId: receipt.householdEntityId,
      countryId: receipt.countryId,
      claimId: receipt.claimId,
      currency,
      originalAccountId: receipt.originalAccount.accountId,
      counterpartLiabilityAccountId:
        receipt.counterpartLiabilityAccount.accountId,
      availableAmount: canonicalDecimal(total.amount),
      subaccounts,
    });
  };
}
export interface BeneficialRentPaidReceipt {
  readonly leaseId: string;
  readonly periodIndex: string;
  readonly batchId: string;
  readonly batchFingerprint: CanonicalSha256;
  readonly commandFingerprint: CanonicalSha256;
  readonly transitionFingerprint: CanonicalSha256;
  readonly amount: string;
}
export interface BeneficialHousingRentState {
  readonly schemaVersion: 'beneficial-housing-rent-state.v1';
  readonly genesisReceiptFingerprint: CanonicalSha256;
  readonly worldVersion: string;
  /** Contiguous fully discharged periods only. For V2 the final receipt
   * references the actual last installment. All cash and principal are
   * separately available in rentJournal, including incomplete periods. */
  readonly paid: readonly BeneficialRentPaidReceipt[];
  readonly rentJournal?: readonly BeneficialRentEntry[];
}
const journalHeads = new WeakMap<
  readonly BeneficialRentEntry[],
  CanonicalSha256
>();
function assertJournalHead(
  ledger: FinancialLedgerState,
  receipt: BeneficialHousingReclassificationReceipt,
  state: BeneficialHousingRentState,
) {
  const actual = rentHead(ledger, receipt.countryId);
  const expected = state.rentJournal
    ? journalHeads.get(state.rentJournal)
    : undefined;
  if ((state.rentJournal && !expected) || actual !== expected)
    invalid('unrecorded rent installment or accrual requires domain replay');
}
// Pure validation reuse along a genuine rights state, never balances or source
// admission. Head-only sibling frames retain the exact immutable ledger arrays;
// any posting/rebuild changes those references and runs the full checks again.
const synchronizedLedgers = new WeakMap<
  BeneficialHousingRentState,
  {
    readonly receipt: BeneficialHousingReclassificationReceipt;
    readonly financial: FinancialLedgerState;
  }
>();
export function createBeneficialHousingRentState(
  receipt: BeneficialHousingReclassificationReceipt,
): BeneficialHousingRentState {
  if (!receipts.has(receipt)) invalid('genuine genesis receipt required');
  const state = freeze({
    schemaVersion: 'beneficial-housing-rent-state.v1' as const,
    genesisReceiptFingerprint: receipt.fingerprint,
    worldVersion: '0',
    paid: [],
  });
  states.add(state);
  return state;
}
/** Follow unrelated actual World events without inventing paid periods. */
export function synchronizeBeneficialHousingRentState(
  input: {
    receipt: BeneficialHousingReclassificationReceipt;
    state: BeneficialHousingRentState;
    financial: FinancialLedgerState;
  },
  sha: Sha256Hex,
): BeneficialHousingRentState {
  return synchronizeBeneficialHousingRentStates(
    { financial: input.financial, values: [input] },
    sha,
  )[0]!;
}
/** Synchronize a batch against one genuine ledger, checking each receipt/state
 * while sharing only the local account/position lookup and applied-batch index. */
export function synchronizeBeneficialHousingRentStates(
  input: {
    financial: FinancialLedgerState;
    values: readonly {
      receipt: BeneficialHousingReclassificationReceipt;
      state: BeneficialHousingRentState;
    }[];
  },
  sha: Sha256Hex,
): readonly BeneficialHousingRentState[] {
  const { financial } = input;
  if (!isAuthoritativeFinancialLedgerState(financial))
    invalid('genuine receipt and authoritative ledger required');
  let aggregate: ReturnType<typeof liquidClaimReader> | undefined;
  const batches = new Map<string, CanonicalSha256>(
      financial.appliedBatches.map((b) => [b.batchId, b.fingerprint]),
    ),
    hasCollections = financial.appliedBatches.some((b) =>
      b.batchId.startsWith('BATCH_BENEFICIAL_RENT_COLLECTION_'),
    ),
    hasRent = financial.appliedBatches.some((b) =>
      b.batchId.startsWith('BATCH_BENEFICIAL_RENT_'),
    );
  return Object.freeze(
    input.values.map(({ receipt, state }) => {
      if (
        !receipts.has(receipt) ||
        !states.has(state) ||
        state.genesisReceiptFingerprint !== receipt.fingerprint ||
        uint(financial.worldVersion) < uint(state.worldVersion)
      )
        invalid('genuine non-regressing rights/financial head required');
      if (financial.worldId !== receipt.worldId)
        invalid('genuine receipt and authoritative ledger required');
      assertJournalHead(financial, receipt, state);
      const checked = synchronizedLedgers.get(state);
      const unchanged =
        checked &&
        checked.receipt === receipt &&
        checked.financial.accounts === financial.accounts &&
        checked.financial.positions === financial.positions &&
        checked.financial.appliedBatches === financial.appliedBatches;
      if (!unchanged) {
        (aggregate ??= liquidClaimReader(financial))(receipt);
        for (const paid of state.paid)
          if (batches.get(paid.batchId) !== paid.batchFingerprint)
            invalid('paid rights receipt missing from actual ledger');
        let paymentNumber = 0;
        for (const entry of state.rentJournal ?? []) {
          if (!entry.payment) continue;
          const batch = entry.payment;
          if (
            batch.batchId !==
              rentCollectionBatch(receipt, paymentNumber, sha) ||
            batches.get(batch.batchId) !== batch.batchFingerprint
          )
            invalid('installment missing from actual ledger');
          paymentNumber++;
        }
        if (
          hasCollections &&
          batches.has(rentCollectionBatch(receipt, paymentNumber, sha))
        )
          invalid('unrecorded rent installment requires domain replay');
        // Without an actual rent batch, no lease's derived rent batch ID can match.
        // Once any rent exists, retain the exact per-period replay check below.
        const closedCounts = new Map<string, number>();
        if (hasRent)
          for (const paid of state.paid)
            closedCounts.set(
              paid.leaseId,
              (closedCounts.get(paid.leaseId) ?? 0) + 1,
            );
        if (hasRent)
          for (const lease of receipt.leases) {
            const periodIndex = (
                closedCounts.get(lease.leaseId) ?? 0
              ).toString(),
              logical = id(
                {
                  receipt: receipt.fingerprint,
                  leaseId: lease.leaseId,
                  periodIndex,
                },
                sha,
              );
            if (batches.has(`BATCH_BENEFICIAL_RENT_${logical}`))
              invalid(
                'unrecorded actual rent settlement requires domain replay',
              );
          }
      }
      const result = freeze({ ...state, worldVersion: financial.worldVersion });
      states.add(result);
      synchronizedLedgers.set(result, { receipt, financial });
      return result;
    }),
  );
}
export interface BeneficialHousingRentDraft {
  readonly batchId: FinancialPostingBatchId;
  readonly idempotencyKey: string;
  readonly commandPayload: {
    readonly schemaVersion: string;
    readonly genesisReceiptFingerprint: CanonicalSha256;
    readonly leaseId: string;
    readonly periodIndex: string;
  };
  readonly eventPayload: {
    readonly schemaVersion: string;
    readonly genesisReceiptFingerprint: CanonicalSha256;
    readonly leaseId: string;
    readonly periodIndex: string;
    readonly landlordGroupId: string;
    readonly tenantGroupId: string;
    readonly landlordAccountId: string;
    readonly tenantAccountId: string;
    readonly amount: string;
    readonly currency: string;
  };
  readonly amount: Money;
  readonly tenantAccount: Readonly<FinancialAccount>;
  readonly landlordAccount: Readonly<FinancialAccount>;
}
/** Pure due discovery from the exact genuine rights/ledger objects.
 * A pending period is not a payment, publication, balance authorization or
 * new economic obligation. The existing settle command rechecks all funds,
 * exact head and authority. Return only the earliest unpaid period per lease
 * so a later period cannot skip or duplicate its predecessor. */
export interface BeneficialHousingRentDuePeriod {
  readonly leaseId: string;
  readonly countryId: string;
  readonly periodIndex: string;
  readonly dueSimTime: string;
  readonly genesisReceiptFingerprint: CanonicalSha256;
}
/** Deadline source for the registered scheduler. This includes not-yet-due
 * periods but never a second unpaid period for the same lease. It grants no
 * publication authority and does not resolve insufficient-funds payments. */
export function deriveBeneficialHousingRentNextUnpaidPeriods(input: {
  readonly receipt: BeneficialHousingReclassificationReceipt;
  readonly state: BeneficialHousingRentState;
  readonly financialBefore: FinancialLedgerState;
}): readonly BeneficialHousingRentDuePeriod[] {
  const { receipt, state, financialBefore } = input;
  if (
    !receipts.has(receipt) ||
    !states.has(state) ||
    state.genesisReceiptFingerprint !== receipt.fingerprint ||
    state.worldVersion !== financialBefore.worldVersion
  )
    invalid('genuine current rights/financial state required');
  assertJournalHead(financialBefore, receipt, state);
  aggregateBeneficialHousingLiquidClaim(financialBefore, receipt);
  // Keep the original receipt order and check each lease's complete history
  // below, without scanning every other lease's payments for each one.
  const byLease = new Map<string, BeneficialRentPaidReceipt[]>();
  for (const payment of state.paid) {
    const group = byLease.get(payment.leaseId);
    if (group) group.push(payment);
    else byLease.set(payment.leaseId, [payment]);
  }
  const due: BeneficialHousingRentDuePeriod[] = [];
  for (const lease of receipt.leases) {
    const paid = byLease.get(lease.leaseId) ?? [];
    // Genuine state guarantees exact append-only settlement lineage; check
    // contiguity explicitly before deriving the next period.
    const periods = new Set(paid.map((p) => p.periodIndex));
    if (
      periods.size !== paid.length ||
      paid.some((p) => uint(p.periodIndex) >= BigInt(paid.length))
    )
      invalid('rent period already paid or skipped');
    const index = BigInt(paid.length);
    const at = uint(lease.startTick) + (index + 1n) * uint(lease.periodTicks);
    if (at > uint(lease.endTick)) continue;
    due.push(
      Object.freeze({
        leaseId: lease.leaseId,
        countryId: receipt.countryId,
        periodIndex: index.toString(),
        dueSimTime: at.toString(),
        genesisReceiptFingerprint: receipt.fingerprint,
      }),
    );
  }
  return Object.freeze(
    due.sort((a, b) => {
      const x = BigInt(a.dueSimTime),
        y = BigInt(b.dueSimTime);
      return x < y
        ? -1
        : x > y
          ? 1
          : a.leaseId < b.leaseId
            ? -1
            : a.leaseId > b.leaseId
              ? 1
              : 0;
    }),
  );
}

export function deriveBeneficialHousingRentDuePeriods(input: {
  readonly receipt: BeneficialHousingReclassificationReceipt;
  readonly state: BeneficialHousingRentState;
  readonly financialBefore: FinancialLedgerState;
  readonly simTime: SimTime;
}): readonly BeneficialHousingRentDuePeriod[] {
  if (!isSimTime(input.simTime))
    invalid('genuine current rights/financial state required');
  const periods = deriveBeneficialHousingRentNextUnpaidPeriods(input);
  return Object.freeze(
    input.simTime.ticks === 0n
      ? []
      : periods.filter((p) => BigInt(p.dueSimTime) <= input.simTime.ticks),
  );
}

export function prepareBeneficialHousingRent(
  input: {
    receipt: BeneficialHousingReclassificationReceipt;
    state: BeneficialHousingRentState;
    financialBefore: FinancialLedgerState;
    leaseId: string;
    periodIndex: string;
    simTime: SimTime;
  },
  sha: Sha256Hex,
): Readonly<BeneficialHousingRentDraft> {
  const { receipt, state, financialBefore } = input;
  if (
    !receipts.has(receipt) ||
    !states.has(state) ||
    state.genesisReceiptFingerprint !== receipt.fingerprint ||
    state.worldVersion !== financialBefore.worldVersion
  )
    invalid('genuine current rights/financial state required');
  assertJournalHead(financialBefore, receipt, state);
  aggregateBeneficialHousingLiquidClaim(financialBefore, receipt);
  const firstCollection = rentCollectionBatch(receipt, 0, sha);
  if (
    state.rentJournal?.length ||
    financialBefore.appliedBatches.some((b) => b.batchId === firstCollection)
  )
    invalid('recorded arrears require the collection protocol');
  if (!isSimTime(input.simTime)) invalid('canonical SimTime required');
  const lease = receipt.leases.find((l) => l.leaseId === input.leaseId);
  if (!lease) invalid('unknown genesis lease');
  const index = uint(input.periodIndex),
    paid = state.paid.filter((p) => p.leaseId === lease.leaseId);
  if (index !== BigInt(paid.length)) invalid('period already paid or skipped');
  const due = uint(lease.startTick) + (index + 1n) * uint(lease.periodTicks);
  if (
    due > uint(lease.endTick) ||
    input.simTime.ticks < due ||
    input.simTime.ticks === 0n
  )
    invalid('rent period not yet due/outside lease');
  const tenant = receipt.subaccounts.find(
      (s) => s.groupId === lease.tenantGroupId,
    ),
    landlord = receipt.subaccounts.find(
      (s) => s.groupId === lease.landlordGroupId,
    );
  if (
    !tenant ||
    !landlord ||
    tenant.groupId === landlord.groupId ||
    tenant.account.accountId === landlord.account.accountId
  )
    invalid('self-transfer is not beneficial rent');
  const amount = Money.from(
    canonicalDecimal(
      Money.from(lease.rentPerHouseholdPerPeriod, lease.currency).amount.times(
        lease.households,
      ),
    ),
    lease.currency,
  );
  if (
    position(
      financialBefore,
      tenant.account.accountId,
      lease.currency,
    ).amount.lessThan(amount.amount)
  )
    invalid('insufficient tenant beneficial funds');
  const logical = id(
      {
        receipt: receipt.fingerprint,
        leaseId: lease.leaseId,
        periodIndex: input.periodIndex,
      },
      sha,
    ),
    batchId = financialPostingBatchId(`BATCH_BENEFICIAL_RENT_${logical}`);
  if (financialBefore.appliedBatches.some((b) => b.batchId === batchId))
    invalid('rights state missing an already applied rent period');
  return freeze({
    batchId,
    idempotencyKey: `BENEFICIAL_RENT_${logical}`,
    commandPayload: {
      schemaVersion: 'beneficial-housing-rent-command.v1',
      genesisReceiptFingerprint: receipt.fingerprint,
      leaseId: lease.leaseId,
      periodIndex: input.periodIndex,
    },
    eventPayload: {
      schemaVersion: 'beneficial-housing-rent-event.v1',
      genesisReceiptFingerprint: receipt.fingerprint,
      leaseId: lease.leaseId,
      periodIndex: input.periodIndex,
      landlordGroupId: landlord.groupId,
      tenantGroupId: tenant.groupId,
      landlordAccountId: landlord.account.accountId,
      tenantAccountId: tenant.account.accountId,
      amount: canonicalDecimal(amount.amount),
      currency: lease.currency,
    },
    amount,
    tenantAccount: tenant.account,
    landlordAccount: landlord.account,
  });
}
/** Actual narrow payment: two distinct beneficial accounts, one retained HH
 * legal claimant. Real Core financial posting; joint V08 lineage can replay it. */
export function settleBeneficialHousingRent(
  input: {
    receipt: BeneficialHousingReclassificationReceipt;
    state: BeneficialHousingRentState;
    financialBefore: FinancialLedgerState;
    command: CanonicalCommand;
    transition: AuthoritativeTransition;
    leaseId: string;
    periodIndex: string;
  },
  sha: Sha256Hex,
) {
  const transition = validateAuthoritativeTransition(input.transition),
    previous = input.state.paid.find(
      (p) => p.leaseId === input.leaseId && p.periodIndex === input.periodIndex,
    );
  const authoritativeBinding = bindAuthoritativeTransition(
    { command: input.command, transition },
    sha,
  );
  if (
    !states.has(input.state) ||
    !receipts.has(input.receipt) ||
    input.state.genesisReceiptFingerprint !== input.receipt.fingerprint ||
    input.command.commandType !== BENEFICIAL_HOUSING_RENT_COMMAND
  )
    invalid('genuine rent state/receipt and V1 command required');
  if (previous) {
    // Equal batches do not identify a journal after a cashless V2 charge.
    assertJournalHead(input.financialBefore, input.receipt, input.state);
    if (
      previous.commandFingerprint !== input.command.fingerprint ||
      previous.transitionFingerprint !==
        fingerprint(authoritativeBinding, sha) ||
      input.state.worldVersion !== input.financialBefore.worldVersion
    )
      invalid('period settlement conflict');
    aggregateBeneficialHousingLiquidClaim(input.financialBefore, input.receipt);
    if (
      !input.financialBefore.appliedBatches.some(
        (b) =>
          b.batchId === previous.batchId &&
          b.fingerprint === previous.batchFingerprint,
      )
    )
      invalid('paid receipt absent from real financial ledger');
    return freeze({
      outcome: 'EXACT_DUPLICATE' as const,
      state: input.state,
      financial: input.financialBefore,
      posting: null,
      paidReceipt: previous,
    });
  }
  const draft = prepareBeneficialHousingRent(
    { ...input, simTime: input.command.simTime },
    sha,
  );
  if (
    input.command.worldId !== input.receipt.worldId ||
    input.command.countryId !== input.receipt.countryId ||
    input.command.expectedWorldVersion !== input.financialBefore.worldVersion ||
    input.command.idempotencyKey !== draft.idempotencyKey ||
    input.command.officeId !== null
  )
    invalid('wrong narrow rent command scope/head/idempotency');
  equal(
    JSON.parse(input.command.canonicalPayload),
    draft.commandPayload,
    'rent command payload differs',
  );
  if (
    transition.events.length !== 1 ||
    transition.events[0]!.eventType !== BENEFICIAL_HOUSING_RENT_EVENT
  )
    invalid('one exact beneficial rent event required');
  equal(
    JSON.parse(transition.events[0]!.canonicalPayload),
    draft.eventPayload,
    'rent event payload differs',
  );
  const posting = rentTransfer(draft, input.command, transition, sha);
  const totalBefore = aggregateBeneficialHousingLiquidClaim(
    input.financialBefore,
    input.receipt,
  ).availableAmount;
  const applied = applyFinancialPostingBatch(input.financialBefore, posting);
  if (applied.receipt.outcome !== 'APPLIED')
    invalid('new period unexpectedly duplicated');
  if (
    aggregateBeneficialHousingLiquidClaim(applied.state, input.receipt)
      .availableAmount !== totalBefore
  )
    invalid('rent changed total legal household funds');
  const paidReceipt = freeze({
    leaseId: input.leaseId,
    periodIndex: input.periodIndex,
    batchId: posting.batchId,
    batchFingerprint: posting.fingerprint,
    commandFingerprint: input.command.fingerprint,
    transitionFingerprint: fingerprint(authoritativeBinding, sha),
    amount: canonicalDecimal(draft.amount.amount),
  });
  const state = freeze({
    ...input.state,
    worldVersion: applied.state.worldVersion,
    paid: [...input.state.paid, paidReceipt],
  });
  states.add(state);
  return freeze({
    outcome: 'APPLIED' as const,
    state,
    financial: applied.state,
    posting,
    paidReceipt,
  });
}
/** Domain-specific replay validates rights and actual posting, then independently
 * reconciles the joint V08 financial projection from the retained child seed. */
export function replayBeneficialHousingRent(
  input: {
    seed: OpeningSeed;
    receipt: BeneficialHousingReclassificationReceipt;
    steps: readonly {
      command: CanonicalCommand;
      transition: AuthoritativeTransition;
      leaseId: string;
      periodIndex: string;
      posting: FinancialPostingBatch | null;
    }[];
  },
  sha: Sha256Hex,
) {
  if (input.seed.fingerprint !== input.receipt.childSeedFingerprint)
    invalid('wrong reclassified seed');
  let state = createBeneficialHousingRentState(input.receipt),
    financial = rebuildV08LedgersFromLineage({
      seed: input.seed,
      sha256Hex: sha,
    }).financial;
  const transitions: V08AuthoritativeLedgerTransition[] = [];
  for (const step of input.steps) {
    const scope = {
      ...step,
      receipt: input.receipt,
      state,
      financialBefore: financial,
    };
    const collection =
      step.command.commandType === BENEFICIAL_RENT_COLLECTION_COMMAND;
    const applied = collection
      ? settleBeneficialRentCollection(scope, sha)
      : settleBeneficialHousingRent(scope, sha);
    if (applied.outcome !== 'APPLIED' || (!collection && !applied.posting))
      invalid('duplicate transition in rent lineage');
    if (
      'entry' in applied &&
      (applied.entry.leaseId !== step.leaseId ||
        applied.entry.periodIndex !== step.periodIndex)
    )
      invalid('historical rent obligation differs');
    equal(applied.posting, step.posting, 'historical rent posting differs');
    state = applied.state;
    financial = applied.financial;
    transitions.push({
      command: step.command,
      transition: step.transition,
      inventoryPostings: [],
      financialPostingBatches: step.posting ? [step.posting] : [],
    });
  }
  const rebuilt = rebuildV08LedgersFromLineage({
    seed: input.seed,
    transitions,
    sha256Hex: sha,
  });
  equal(rebuilt.financial, financial, 'joint V08 rent replay differs');
  return freeze({
    state,
    financial: rebuilt.financial,
    inventory: rebuilt.inventory,
  });
}

function rentTransfer(
  draft: Pick<
    BeneficialHousingRentDraft,
    'amount' | 'batchId' | 'tenantAccount' | 'landlordAccount'
  >,
  command: CanonicalCommand,
  transition: AuthoritativeTransition,
  sha: Sha256Hex,
) {
  return createFinancialPostingBatch(
    {
      schemaVersion: FINANCIAL_POSTING_SCHEMA_VERSION,
      batchId: draft.batchId,
      worldId: command.worldId,
      causationCommandId: command.commandId,
      causationEventIds: transition.eventIds,
      worldVersionBefore: transition.worldVersionBefore,
      worldVersionAfter: transition.worldVersionAfter,
      simTime: command.simTime,
      command: command,
      transition,
      settlementCurrency: draft.amount.currency,
      legs: [
        {
          legId: financialPostingLegId(`${draft.batchId}_CREDIT`),
          account: draft.tenantAccount,
          direction: 'CREDIT',
          amount: draft.amount,
          counterpartyAccountId: draft.landlordAccount.accountId,
        },
        {
          legId: financialPostingLegId(`${draft.batchId}_DEBIT`),
          account: draft.landlordAccount,
          direction: 'DEBIT',
          amount: draft.amount,
          counterpartyAccountId: draft.tenantAccount.accountId,
        },
      ],
    },
    sha,
  );
}

/** Contractual liabilities are derived from the verified finite lease, even
 * when its holder has no cash. Cash is recognized solely from replayed batches.
 * Expiry stops new accruals; it neither moves anyone out nor cancels arrears. */
type RentObservation = Readonly<{
  receipt: BeneficialHousingReclassificationReceipt;
  state: BeneficialHousingRentState;
  financialBefore: FinancialLedgerState;
  simTime: SimTime;
}>;
export function readBeneficialRentStatement(
  input: RentObservation,
  sha: Sha256Hex,
) {
  if (!isSimTime(input.simTime)) invalid('canonical rent clock required');
  const { receipt, state, financialBefore } = input;
  if (state.worldVersion !== financialBefore.worldVersion)
    invalid('current rent head required');
  // Verify receipt provenance, ledger mirrors, all recorded payments and
  // the absence of an actual payment the supplied prefix did not replay.
  synchronizeBeneficialHousingRentState(
    { receipt, state, financial: financialBefore },
    sha,
  );
  return freeze({
    genesisReceiptFingerprint: receipt.fingerprint,
    worldId: receipt.worldId,
    countryId: receipt.countryId,
    worldVersion: state.worldVersion,
    observedSimTime: input.simTime.toCanonicalValue(),
    leases: rentTermsAt(receipt, state, input.simTime.ticks),
  });
}

function rentCollectionBatch(
  receipt: BeneficialHousingReclassificationReceipt,
  paymentNumber: number,
  sha: Sha256Hex,
) {
  const key = id(
    {
      receipt: receipt.fingerprint,
      payment: paymentNumber.toString(),
      family: BENEFICIAL_RENT_COLLECTION_COMMAND,
    },
    sha,
  );
  return financialPostingBatchId('BATCH_BENEFICIAL_RENT_COLLECTION_' + key);
}

export interface BeneficialRentCollectionDraft {
  readonly commandType: typeof BENEFICIAL_RENT_COLLECTION_COMMAND;
  readonly idempotencyKey: string;
  readonly commandPayload: {
    readonly schemaVersion: 'beneficial-rent-collection-command.v2';
    readonly genesisReceiptFingerprint: CanonicalSha256;
    readonly leaseId: string;
    readonly periodIndex: string;
    readonly obligationId: string;
    readonly priorPaid: string;
    readonly newCharge: boolean;
    readonly amount: string;
  };
  readonly batchId: FinancialPostingBatchId | null;
  readonly amount: Money;
  readonly tenantAccount: Readonly<FinancialAccount>;
  readonly landlordAccount: Readonly<FinancialAccount>;
  readonly eventPayload: {
    readonly schemaVersion: 'beneficial-rent-collection-event.v2';
    readonly obligationId: string;
    readonly charge: BeneficialRentEntry['charge'];
    readonly payment: {
      readonly obligationId: string;
      readonly batchId: FinancialPostingBatchId;
      readonly amount: string;
      readonly currency: string;
      readonly tenantAccountId: string;
      readonly landlordAccountId: string;
    } | null;
    readonly outstanding: string;
  };
}
export function prepareBeneficialRentCollection(
  input: RentObservation & { readonly tenantGroupId: string },
  sha: Sha256Hex,
): BeneficialRentCollectionDraft | null {
  const { receipt, state, financialBefore } = input;
  const statement = readBeneficialRentStatement(input, sha);
  const tenant = receipt.subaccounts.find(
    (s) => s.groupId === input.tenantGroupId,
  );
  if (
    !tenant ||
    !receipt.leases.some((l) => l.tenantGroupId === tenant.groupId)
  )
    invalid('private tenant with verified contractual rights required');
  const cash = position(
    financialBefore,
    tenant.account.accountId,
    tenant.account.currency,
  );
  // With funds, follow actual due time across every lease of this debtor.
  // Without funds only new accruals are actionable. Never poll the same
  // already-recorded cashless period as a new charge.
  const funded = cash.amount.greaterThan(0);
  const eligible = statement.leases
    .filter((l) => l.tenantGroupId === tenant.groupId)
    .flatMap((l) => {
      const tick = funded ? l.oldestDueSimTime : l.nextUnrecordedSimTime;
      return tick === null ? [] : [{ l, tick: BigInt(tick) }];
    })
    .sort((a, b) =>
      a.tick < b.tick
        ? -1
        : a.tick > b.tick
          ? 1
          : a.l.leaseId < b.l.leaseId
            ? -1
            : a.l.leaseId > b.l.leaseId
              ? 1
              : 0,
    );
  const first = eligible[0];
  if (!first) return null;
  const { l, tick } = first;
  const landlord = receipt.subaccounts.find(
    (s) => s.groupId === l.landlordGroupId,
  );
  if (!landlord || landlord.account.accountId === tenant.account.accountId)
    invalid('distinct beneficial rent accounts required');
  const periodIndex = funded ? l.closedPeriods : l.recordedPeriods;
  const newCharge = periodIndex === l.recordedPeriods;
  const already = funded ? l.paidOnOldest : '0';
  const due = Money.from(l.principal, l.currency).subtract(
    Money.from(already, l.currency),
  );
  const amount = cash.amount.lessThan(due.amount) ? cash : due;
  const outstanding = canonicalDecimal(due.subtract(amount).amount);
  const obligationId =
    'RENT_DUE_' +
    id({ receipt: receipt.fingerprint, leaseId: l.leaseId, periodIndex }, sha);
  const commandPayload = {
    schemaVersion: 'beneficial-rent-collection-command.v2' as const,
    genesisReceiptFingerprint: receipt.fingerprint,
    leaseId: l.leaseId,
    periodIndex,
    obligationId,
    priorPaid: already,
    newCharge,
    amount: canonicalDecimal(amount.amount),
  };
  const charge = newCharge
    ? {
        obligationId,
        leaseId: l.leaseId,
        periodIndex,
        dueSimTime: tick.toString(),
        genesisRightsRef: l.genesisRightsRef,
        tenantGroupId: tenant.groupId,
        landlordGroupId: landlord.groupId,
        tenantAccountId: tenant.account.accountId,
        landlordAccountId: landlord.account.accountId,
        principal: l.principal,
        currency: l.currency,
      }
    : null;
  const batchId = funded
    ? rentCollectionBatch(
        receipt,
        state.rentJournal?.filter((e) => e.payment !== null).length ?? 0,
        sha,
      )
    : null;
  const payment =
    batchId === null
      ? null
      : {
          obligationId,
          batchId,
          amount: commandPayload.amount,
          currency: l.currency,
          tenantAccountId: tenant.account.accountId,
          landlordAccountId: landlord.account.accountId,
        };
  return freeze({
    commandType: BENEFICIAL_RENT_COLLECTION_COMMAND,
    idempotencyKey:
      'RENT_COLLECT_' +
      id({ obligationId, newCharge, priorPaid: already }, sha),
    commandPayload,
    batchId,
    amount,
    tenantAccount: tenant.account,
    landlordAccount: landlord.account,
    eventPayload: {
      schemaVersion: 'beneficial-rent-collection-event.v2' as const,
      obligationId,
      charge,
      payment,
      outstanding,
    },
  });
}

/** Distinct V2 event and command. Historical V1 payments retain their
 * original bytes and all-or-nothing meaning. Zero cash advances the verified
 * event head only, without any financial posting or PAID receipt. */
export function settleBeneficialRentCollection(
  input: Omit<RentObservation, 'simTime'> & {
    readonly command: CanonicalCommand;
    readonly transition: AuthoritativeTransition;
  },
  sha: Sha256Hex,
) {
  const { receipt, state, financialBefore, command } = input;
  const transition = validateAuthoritativeTransition(input.transition);
  const binding = bindAuthoritativeTransition({ command, transition }, sha);
  const transitionFingerprint = fingerprint(binding, sha);
  if (
    !states.has(state) ||
    !receipts.has(receipt) ||
    receipt.fingerprint !== state.genesisReceiptFingerprint ||
    state.worldVersion !== financialBefore.worldVersion ||
    command.commandType !== BENEFICIAL_RENT_COLLECTION_COMMAND ||
    command.worldId !== receipt.worldId ||
    command.countryId !== receipt.countryId ||
    command.officeId !== null
  )
    invalid('exact collection rights and scope required');
  const prior = state.rentJournal?.find(
    (r) => r.commandFingerprint === command.fingerprint,
  );
  if (prior) {
    if (prior.transitionFingerprint !== transitionFingerprint)
      invalid('conflicting collection retry');
    synchronizeBeneficialHousingRentState(
      { receipt, state, financial: financialBefore },
      sha,
    );
    return freeze({
      outcome: 'EXACT_DUPLICATE' as const,
      state,
      financial: financialBefore,
      posting: null,
      entry: prior,
    });
  }
  if (
    command.expectedWorldVersion !== state.worldVersion ||
    transition.worldVersionBefore !== state.worldVersion ||
    BigInt(transition.worldVersionAfter) !== BigInt(state.worldVersion) + 1n
  )
    invalid('exact collection head required');
  const leaseId = (
    JSON.parse(command.canonicalPayload) as { leaseId?: unknown } | null
  )?.leaseId;
  const lease = receipt.leases.find((l) => l.leaseId === leaseId);
  if (!lease) invalid('genuine collection lease required');
  const draft = prepareBeneficialRentCollection(
    {
      receipt,
      state,
      financialBefore,
      tenantGroupId: lease.tenantGroupId,
      simTime: command.simTime,
    },
    sha,
  );
  if (!draft || draft.idempotencyKey !== command.idempotencyKey)
    invalid('oldest actionable rent obligation required');
  equal(
    JSON.parse(command.canonicalPayload),
    draft.commandPayload,
    'collection command differs',
  );
  const [event] = transition.events;
  if (
    !event ||
    transition.events.length !== 1 ||
    event.eventType !== BENEFICIAL_RENT_COLLECTION_EVENT ||
    event.simTime.ticks !== command.simTime.ticks ||
    event.correctsEventId !== null
  )
    invalid('one exact collection event required');
  equal(
    JSON.parse(event.canonicalPayload),
    draft.eventPayload,
    'collection event differs',
  );
  let financial: FinancialLedgerState;
  let posting: FinancialPostingBatch | null = null;
  let payment: BeneficialRentPaidReceipt | null = null;
  const { obligationId, periodIndex } = draft.commandPayload;
  if (draft.batchId) {
    posting = rentTransfer(
      { ...draft, batchId: draft.batchId },
      command,
      transition,
      sha,
    );
    const applied = applyFinancialPostingBatch(financialBefore, posting);
    if (applied.receipt.outcome !== 'APPLIED')
      invalid('duplicate collection posting');
    financial = applied.state;
    if (
      aggregateBeneficialHousingLiquidClaim(financialBefore, receipt)
        .availableAmount !==
      aggregateBeneficialHousingLiquidClaim(financial, receipt).availableAmount
    )
      invalid('collection changed household money');
    payment = {
      leaseId: lease.leaseId,
      periodIndex,
      batchId: posting.batchId,
      batchFingerprint: posting.fingerprint,
      commandFingerprint: command.fingerprint,
      transitionFingerprint,
      amount: draft.commandPayload.amount,
    };
  } else {
    if (!draft.eventPayload.charge || !draft.amount.amount.isZero())
      invalid('empty rent event');
    financial = authorizeFinancialLedgerState(
      Object.freeze({
        ...financialBefore,
        worldVersion: transition.worldVersionAfter,
      }),
    );
    inheritProductionDepositInstruments(financial, financialBefore);
  }
  const entry: BeneficialRentEntry = freeze({
    obligationId,
    leaseId: lease.leaseId,
    periodIndex,
    recordedSimTime: command.simTime.toCanonicalValue(),
    commandFingerprint: command.fingerprint,
    transitionFingerprint,
    charge: draft.eventPayload.charge,
    payment,
    outstanding: draft.eventPayload.outstanding,
  });
  const closed = payment && entry.outstanding === '0';
  const digest = advanceRentHead(
    financial,
    receipt.countryId,
    transitionFingerprint,
    sha,
  );
  const next = freeze({
    ...state,
    worldVersion: financial.worldVersion,
    paid: closed ? [...state.paid, payment!] : state.paid,
    rentJournal: [...(state.rentJournal ?? []), entry],
  });
  journalHeads.set(next.rentJournal, digest);
  states.add(next);
  return freeze({
    outcome: 'APPLIED' as const,
    state: next,
    financial,
    posting,
    entry,
  });
}
