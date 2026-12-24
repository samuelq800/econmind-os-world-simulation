/** Fixed Core source reconstruction only. This private preparation proves no
 * admission, lease publication, Clock, actor or automatic execution authority. */
import { createHash } from 'node:crypto';
import {
  canonicalSerialize,
  isValidatedOpeningSeed,
  parseOpeningSeed,
  rebuildV08LedgersFromLineage,
  verifyBeneficialHousingReclassificationFamily,
  aggregateBeneficialHousingLiquidClaims,
  type OpeningSeed,
  type FinancialLedgerState,
  type BeneficialHousingReclassificationReceipt,
} from '@econmind/core';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function invalid(reason: string): never {
  throw Error('BENEFICIAL_RENT_SOURCE:' + reason);
}
const same = (a: unknown, b: unknown) =>
  canonicalSerialize(a) === canonicalSerialize(b);
declare const prepared: unique symbol;
export interface PreparedBeneficialHousingRentSource {
  readonly [prepared]: true;
}
export interface BeneficialHousingRentSourceData {
  readonly worldId: string;
  readonly seedId: string;
  readonly seedFingerprint: string;
  readonly parentSeedFingerprint: string;
  readonly canonicalSeedSha256: string;
  readonly bundleBytes: string;
  readonly bundleSha256: string;
  readonly openingFinancial: Readonly<FinancialLedgerState>;
  readonly receipts: readonly BeneficialHousingReclassificationReceipt[];
}
const sources = new WeakMap<
  object,
  Readonly<BeneficialHousingRentSourceData>
>();
/** All country children must reconstruct independently from the exact retained
 * parent, then cover the composed seed's complete additional source/batch set.
 * Finite TEST_ONLY fixtures may contain one country; a 70-country seed cannot
 * omit 69 receipts, hide an extra source, change inventory or replace its parent.
 * Independent individual replay stays exact; the common immutable parent
 * replay and composed source comparison are shared within one call. */
export function prepareBeneficialHousingRentSource(input: {
  readonly parentSeed: Readonly<OpeningSeed>;
  readonly seed: Readonly<OpeningSeed>;
  readonly receipts: readonly BeneficialHousingReclassificationReceipt[];
}): PreparedBeneficialHousingRentSource {
  if (
    !isValidatedOpeningSeed(input.seed) ||
    !isValidatedOpeningSeed(input.parentSeed)
  )
    invalid('GENUINE_CORE_SEEDS_REQUIRED');
  // Reparse with the fixed actual digest; never trust a caller SHA implementation.
  const parent = parseOpeningSeed(
    JSON.parse(canonicalSerialize(input.parentSeed)),
    sha,
  );
  const seed = parseOpeningSeed(
    JSON.parse(canonicalSerialize(input.seed)),
    sha,
  );
  if (
    seed.worldId !== parent.worldId ||
    seed.seedId !== parent.seedId ||
    seed.openingWorldVersion !== '0' ||
    parent.openingWorldVersion !== '0' ||
    !same(seed.replayBinding, parent.replayBinding) ||
    !same(seed.inventoryEntries, parent.inventoryEntries)
  )
    invalid('EXACT_IMMUTABLE_PARENT_WORLD_INVENTORY_REQUIRED');
  if (
    input.receipts.length < 1 ||
    input.receipts.length > 70 ||
    new Set(input.receipts.map((r) => r.countryId)).size !==
      input.receipts.length
  )
    invalid('COMPLETE_UNIQUE_FINITE_COUNTRY_FAMILY_REQUIRED');
  // Preserve the original Worker source-boundary failure contract before
  // the expensive Core replay. This only checks exact IDs/cardinality;
  // the shared Core verifier still independently checks every actual byte.
  const sourceIds = new Set<string>(parent.sources.map((x) => x.sourceId));
  const batchIds = new Set<string>(
    parent.financialBatches.map((x) => x.batchId),
  );
  const composedSources = new Set<string>(seed.sources.map((x) => x.sourceId));
  const composedBatches = new Set<string>(
    seed.financialBatches.map((x) => x.batchId),
  );
  for (const r of input.receipts) {
    if (r.parentSeedFingerprint !== parent.fingerprint)
      invalid('EXACT_PARENT_FINGERPRINT_REQUIRED');
    if (
      !composedSources.has(r.supplementalSourceId) ||
      !composedBatches.has(r.reclassificationBatchId) ||
      sourceIds.has(r.supplementalSourceId) ||
      batchIds.has(r.reclassificationBatchId)
    )
      invalid('UNIQUE_ACTUAL_SOURCE_AND_BATCH_REQUIRED');
    sourceIds.add(r.supplementalSourceId);
    batchIds.add(r.reclassificationBatchId);
  }
  if (
    sourceIds.size !== composedSources.size ||
    batchIds.size !== composedBatches.size ||
    [...sourceIds].some((x) => !composedSources.has(x)) ||
    [...batchIds].some((x) => !composedBatches.has(x))
  )
    invalid('COMPLETE_PARENT_AND_COMPOSED_SOURCE_BATCH_COVERAGE_REQUIRED');
  const after = rebuildV08LedgersFromLineage({ seed, sha256Hex: sha });
  const receipts = [
    ...verifyBeneficialHousingReclassificationFamily(
      parent,
      seed,
      input.receipts,
      sha,
    ),
  ].sort((a, b) => a.countryId.localeCompare(b.countryId));
  aggregateBeneficialHousingLiquidClaims(after.financial, receipts);
  const bundleBytes = canonicalSerialize({
    schemaVersion: 'postwar-beneficial-housing-rent-source-v1',
    worldId: seed.worldId,
    seedId: seed.seedId,
    seedFingerprint: seed.fingerprint,
    parentSeedFingerprint: parent.fingerprint,
    receipts,
  });
  const { fingerprint: _fp, ...intent } = seed;
  void _fp;
  const data: Readonly<BeneficialHousingRentSourceData> = Object.freeze({
    worldId: seed.worldId,
    seedId: seed.seedId,
    seedFingerprint: seed.fingerprint,
    parentSeedFingerprint: parent.fingerprint,
    canonicalSeedSha256: sha(canonicalSerialize(intent)),
    bundleBytes,
    bundleSha256: sha(bundleBytes),
    openingFinancial: after.financial,
    receipts: Object.freeze(receipts),
  });
  const token = Object.freeze({}) as PreparedBeneficialHousingRentSource;
  sources.set(token, data);
  return token;
}
export function consumeBeneficialHousingRentSource(
  value: PreparedBeneficialHousingRentSource,
): Readonly<BeneficialHousingRentSourceData> {
  const data = sources.get(value);
  if (!data) invalid('GENUINE_LIVE_PREPARED_SOURCE_REQUIRED');
  return data;
}
export function retireBeneficialHousingRentSource(
  value: PreparedBeneficialHousingRentSource,
): void {
  sources.delete(value);
}
