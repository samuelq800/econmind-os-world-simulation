import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deriveOpeningCompactIndexes as derive } from '../../database/proposals/helpers/derive-opening-compact-indexes.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const replay = '{"modelVersion":"fixture"}',
  root = {
    worldId: 'FIXTURE_WORLD',
    seedId: 'FIXTURE_SEED',
    replayBinding: JSON.parse(replay),
    inventoryEntries: [
      { account: { worldId: 'FIXTURE_WORLD', batchId: 'BATCH1' } },
      { account: { worldId: 'FIXTURE_WORLD', batchId: 'BATCH2' } },
    ],
    sources: [
      {
        sourceId: 'TEST_SOURCE',
        payloadHash: 'test_source_hash',
        canonicalPayload: JSON.stringify({
          schemaVersion: 'postwar-operating-genesis-seed-source-v1',
          carrier: {
            socialEmployment: {
              countries: [{ countryId: 'C01' }, { countryId: 'C02' }],
            },
            documents: [
              {
                documentId: 'POSTWAR_FINANCIAL_OFFICE_ORIGINALS',
                bytes: JSON.stringify({
                  contract: {
                    countries: [
                      { countryId: 'C01', localCurrency: 'A' },
                      { countryId: 'C02', localCurrency: 'B' },
                    ],
                  },
                }),
              },
            ],
          },
        }),
      },
      {
        canonicalPayload: JSON.stringify({
          schemaVersion: 'adopted-financial-opening-source-v2',
          assembly: {
            countries: [
              { countryId: 'C02', roster: { government: 'G02' } },
              { countryId: 'C01', roster: { government: 'G01' } },
            ],
          },
        }),
      },
    ],
  };
const verify = (r = root, count = 2) => {
  const seed = JSON.stringify(r);
  return derive(
    { seed, replay },
    {
      canonicalSha256: sha(seed),
      replaySha256: sha(replay),
      seedFingerprint: 'sha256:' + sha('SHA-256\n' + seed),
      countryCount: count,
    },
  );
};
test('deterministic exact three indexes and country identity ordering', () => {
  const a = verify(),
    b = verify();
  assert.deepEqual(a, b);
  assert.deepEqual(JSON.parse(a.derivatives.inventory).batchIds, [
    'BATCH1',
    'BATCH2',
  ]);
  assert.deepEqual(JSON.parse(a.derivatives.finance).countries, [
    { countryId: 'C01', currency: 'A', governmentEntityId: 'G01' },
    { countryId: 'C02', currency: 'B', governmentEntityId: 'G02' },
  ]);
  assert.equal(a.pins.SOCIAL_REGISTRATION.count, 2);
});
test('foreign World inventory, country count mismatch, wrong digest fail closed', () => {
  assert.throws(
    () =>
      verify({
        ...root,
        inventoryEntries: [{ account: { worldId: 'OTHER', batchId: 'BATCH' } }],
      }),
    /INVENTORY_IDENTITY/,
  );
  assert.throws(() => verify(root, 3), /EXACT_COUNTRY_SET/);
  assert.throws(
    () =>
      derive(
        { seed: JSON.stringify(root), replay },
        {
          canonicalSha256: '0'.repeat(64),
          replaySha256: sha(replay),
          seedFingerprint: 'sha256:' + 'a'.repeat(64),
          countryCount: 2,
        },
      ),
    /SOURCE_DIGEST/,
  );
});
