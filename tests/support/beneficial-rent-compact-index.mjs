import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deriveBeneficialRentCompactIndex as derive } from '../../database/proposals/helpers/derive-beneficial-rent-compact-index.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const norm = (x) =>
  Array.isArray(x)
    ? x.map(norm)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, norm(x[k])]),
        )
      : x;
const canon = (x) => JSON.stringify(norm(x));
const fp = (x) => 'sha256:' + sha('SHA-256\n' + canon(x));
const receipt = {
  worldId: 'WORLD_FIXTURE',
  seedId: 'SEED_FIXTURE',
  countryId: 'COUNTRY_01',
  parentSeedFingerprint: 'sha256:' + 'b'.repeat(64),
  supplementalSourceId: 'SOURCE_1',
  reclassificationBatchId: 'BATCH_1',
  rentPaidAtOpening: '0',
  rentAccruedAtOpening: '0',
  newLegalClaims: false,
  groups: [],
  subaccounts: [],
  leases: [
    { leaseId: 'LEASE_1', startTick: '1', endTick: '201', periodTicks: '100' },
  ],
};
const issue = () => ({ ...receipt, fingerprint: fp(receipt) });
const root = () => ({
  worldId: receipt.worldId,
  seedId: receipt.seedId,
  sources: [
    {
      sourceId: 'SOURCE_1',
      sourceVersion: 'POSTWAR_BENEFICIAL_HOUSING_V1',
      payloadHash: 'sha256:' + 'a'.repeat(64),
      canonicalPayload: canon({
        countryId: receipt.countryId,
        parentSeedFingerprint: receipt.parentSeedFingerprint,
        leases: receipt.leases,
        groups: receipt.groups,
        subaccounts: receipt.subaccounts,
      }),
    },
  ],
  financialBatches: [{ batchId: 'BATCH_1', sourceId: 'SOURCE_1' }],
});
function run(r = issue(), s = root()) {
  const seed = canon(s),
    receiptBytes = Buffer.from(canon([r]));
  return derive(
    { seed, receiptBytes },
    {
      canonicalSha256: sha(seed),
      seedFingerprint: 'sha256:' + sha('SHA-256\n' + seed),
      receiptSha256: sha(receiptBytes),
      countryCount: 1,
    },
  );
}
test('verified exact original receipt/lease gives bounded deterministic pins', () => {
  const r = run();
  assert.deepEqual(r, run());
  assert.equal(r.countryCount, 1);
  assert.equal(r.leaseCount, 1);
  assert.deepEqual(JSON.parse(r.bytes).leaseRows, [
    ['COUNTRY_01', 'LEASE_1', '1', '201', '100', issue().fingerprint],
  ]);
});
test('refuses wrong receipt digest, conflicting rights and missing batch', () => {
  assert.throws(
    () => run({ ...issue(), fingerprint: 'sha256:' + 'f'.repeat(64) }),
    /RENT_INDEX_RECEIPT/,
  );
  const a = root();
  a.financialBatches = [];
  assert.throws(() => run(issue(), a), /RENT_INDEX_SOURCE_BATCH/);
  const b = root();
  b.sources[0].canonicalPayload = canon({
    countryId: 'COUNTRY_02',
    parentSeedFingerprint: receipt.parentSeedFingerprint,
    leases: receipt.leases,
    groups: [],
    subaccounts: [],
  });
  assert.throws(() => run(issue(), b), /RENT_INDEX_SOURCE_RIGHTS/);
});
