import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { renderChunkedRecovery } from '../../database/proposals/helpers/render-chunked-recovery.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const worldId = 'FIXTURE_WORLD',
  seedId = 'FIXTURE_SEED',
  replay = JSON.stringify({ modelVersion: 'fixture' });
const seed = JSON.stringify({
  worldId,
  seedId,
  replayBinding: JSON.parse(replay),
  test: '跨 UTF8 🐉',
});
const jsonl = '{"recordId":"A"}\n{"recordId":"B"}\n{"recordId":"C"}\n';
const canonicalSeedSha256 = sha(seed),
  replaySha256 = sha(replay),
  chunkBytes = 32;
const base = {
  worldId,
  seedId,
  canonicalSha256: canonicalSeedSha256,
  replaySha256,
};
const derivatives = {
  inventory: JSON.stringify({ ...base, batchIds: ['X', 'Y'] }),
  social: JSON.stringify({
    ...base,
    sourceId: 'TEST_SOURCE',
    sourcePayloadHash: 'fixture',
    countryIds: ['C1', 'C2'],
  }),
  finance: JSON.stringify({
    ...base,
    countries: [
      { countryId: 'C1', governmentEntityId: 'G1', currency: 'C' },
      { countryId: 'C2', governmentEntityId: 'G2', currency: 'D' },
    ],
  }),
};
const ddl = {
  chunkSchema: readFileSync(
    new URL(
      '../../database/proposals/chunked-opening-payload-representation.sql',
      import.meta.url,
    ),
    'utf8',
  ),
  compactSchema: readFileSync(
    new URL(
      '../../database/proposals/chunked-opening-compact-indexes.sql',
      import.meta.url,
    ),
    'utf8',
  ),
  inventoryPreactivationGuard: readFileSync(
    new URL(
      '../../database/proposals/chunked-opening-inventory-preactivation-guard.sql',
      import.meta.url,
    ),
    'utf8',
  ),
  legacyPublicationGuard: readFileSync(
    new URL(
      '../../database/proposals/chunked-opening-legacy-publication-preactivation-guard.sql',
      import.meta.url,
    ),
    'utf8',
  ),
};
const manifest = {
  worldId,
  seedId,
  representation: 'CHUNKED',
  oldStageManifestSha256: 'a'.repeat(64),
  canonicalSeedSha256,
  replaySha256,
  dataSha256: sha(jsonl),
  targetSha256: 'b'.repeat(64),
  releaseManifestSha256: 'c'.repeat(64),
  reviewedCommit: 'd'.repeat(40),
  expiresAt: new Date(Date.now() + 60000).toISOString(),
  seedFingerprint: 'sha256:' + sha('SHA-256\n' + seed),
  canonicalBytes: Buffer.byteLength(seed),
  jsonlBytes: Buffer.byteLength(jsonl),
  chunkBytes,
  sourceRecordCount: 3,
  seedChunkCount: Math.ceil(Buffer.byteLength(seed) / chunkBytes),
  totalStageChunkCount:
    Math.ceil(Buffer.byteLength(seed) / chunkBytes) +
    Math.ceil(Buffer.byteLength(jsonl) / chunkBytes),
  ddlSha256: Object.fromEntries(
    Object.entries(ddl).map(([k, v]) => [k, sha(v)]),
  ),
  derivativePins: {
    INVENTORY_BATCH_IDS: { sha256: sha(derivatives.inventory), count: 2 },
    SOCIAL_REGISTRATION: { sha256: sha(derivatives.social), count: 2 },
    FINANCE_COUNTRY_IDENTITY: { sha256: sha(derivatives.finance), count: 2 },
  },
};
const native = {
  authorizationManifestSha256: 'e'.repeat(64),
  runId: 1,
  reviewerId: 2,
};
const ctx = {
  pack: { seed, jsonl, replay },
  manifest,
  native,
  ddl,
  derivatives,
};
test('generic source-only renderer seals exact bounded chunks and three compacts without full aggregate', () => {
  const sql = renderChunkedRecovery(ctx);
  assert.ok(sql.includes('payload_storage'));
  assert.ok(sql.includes('CHUNKED_RECOVERY_STAGE_DIGEST'));
  assert.ok(sql.includes('canonical_payload is null'));
  assert.ok(sql.includes('CHUNKED_OPENING_INVENTORY_INDEX_NOT_ACTIVATED'));
  assert.ok(sql.includes('CHUNKED_OPENING_PUBLICATION_NOT_ACTIVATED'));
  assert.equal((sql.match(/string_agg\(/g) || []).length, 1);
  assert.ok(sql.includes("where kind='jsonl'"));
  assert.ok(!sql.includes('COMMIT;'));
  assert.ok(!sql.includes('DROP TABLE'));
});
test('bad pins, expired auth, mismatched DDL and derivatives rejected before SQL', () => {
  for (const bad of [
    { pack: { ...ctx.pack, seed: seed + ' ' } },
    {
      manifest: {
        ...manifest,
        expiresAt: new Date(Date.now() - 1).toISOString(),
      },
    },
    { ddl: { ...ddl, chunkSchema: 'SELECT 1' } },
    { derivatives: { ...derivatives, finance: derivatives.finance + ' ' } },
    { manifest: { ...manifest, oldStageManifestSha256: 'x;drop table' } },
  ])
    assert.throws(
      () => renderChunkedRecovery({ ...ctx, ...bad }),
      /CHUNKED_RECOVERY_/,
    );
});
