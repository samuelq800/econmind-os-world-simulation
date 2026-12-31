import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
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
const fixturePort = process.env.FIXTURE_PORT;
const db = fixturePort
  ? await (async () => {
      const port = Number(fixturePort);
      assert.ok(Number.isSafeInteger(port) && port > 0 && port <= 65535);
      const { default: pg } = await import('pg');
      const client = new pg.Client({
        host: '127.0.0.1',
        port,
        database: 'postgres',
        user: 'postgres',
        password: 'fixture-only-password',
        statement_timeout: 10000,
      });
      await client.connect();
      const c = (
        await client.query(
          "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
        )
      ).rows[0];
      assert.equal(c.n, 'econmind_rent_disposable');
      assert.equal(c.host, '127.0.0.1');
      assert.match(c.v, /PostgreSQL 17\./);
      return {
        exec: (sql) => client.query(sql),
        query: (sql, args) => client.query(sql, args),
        close: () => client.end(),
      };
    })()
  : new PGlite();
try {
  await db.exec(`
create schema world_v2;
create role anon;create role authenticated;create role service_role;
create table world_v2.opening_seed_payload_manifest(world_id text primary key,canonical_sha256 text not null);
create table world_v2.opening_seed(world_id text primary key,seed_id text,payload_storage text,canonical_payload text);
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
`);
  const migration = await readFile(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(
    migration.slice(
      0,
      migration.indexOf(
        'create or replace function world_v2.authoritative_sha256',
      ),
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/beneficial-rent-compact-source.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const result = run(),
    manifest = JSON.parse(result.bytes);
  await db.query(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2)',
    [manifest.worldId, manifest.canonicalSha256],
  );
  await db.query(
    "insert into world_v2.opening_seed values($1,$2,'CHUNKED',null)",
    [manifest.worldId, manifest.seedId],
  );
  const writeManifest = (canonicalSha = manifest.canonicalSha256) =>
    db.query(
      'insert into world_v2.opening_beneficial_rent_manifest values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        manifest.worldId,
        manifest.seedId,
        canonicalSha,
        manifest.receiptSha256,
        result.bytes,
        result.sha256,
        result.countryRowsSha256,
        result.leaseRowsSha256,
        result.countryCount,
        result.leaseCount,
      ],
    );
  await assert.rejects(
    writeManifest('f'.repeat(64)),
    /BENEFICIAL_RENT_MANIFEST_SCOPE_INVALID/,
  );
  await writeManifest();
  const complete = async (s = result.sha256) =>
    (
      await db.query(
        'select world_v2.opening_beneficial_rent_compact_complete($1,$2) ok',
        [manifest.worldId, s],
      )
    ).rows[0].ok;
  assert.equal(await complete(), false);
  const c = manifest.countryRows[0],
    l = manifest.leaseRows[0];
  const writeCountry = (row) =>
    db.query(
      'insert into world_v2.opening_beneficial_rent_country_index values($1,$2,$3,$4,$5,$6,$7)',
      [manifest.worldId, ...row],
    );
  const writeLease = (row) =>
    db.query(
      'insert into world_v2.opening_beneficial_rent_lease_index values($1,$2,$3,$4,$5,$6,$7)',
      [manifest.worldId, ...row],
    );
  await assert.rejects(
    writeCountry([c[0], c[1], c[2], 'WRONG_BATCH', c[4], c[5]]),
    /BENEFICIAL_RENT_COUNTRY_ORIGINAL_MISMATCH/,
  );
  await writeCountry(c);
  assert.equal(await complete(), false);
  await assert.rejects(
    writeLease([l[0], l[1], '1', '301', '100', l[5]]),
    /BENEFICIAL_RENT_LEASE_ORIGINAL_MISMATCH/,
  );
  await writeLease(l);
  assert.equal(await complete(), true);
  assert.equal(await complete('f'.repeat(64)), false);
  await assert.rejects(writeLease(l), /duplicate key/);
  await assert.rejects(
    db.exec(
      'update world_v2.opening_beneficial_rent_lease_index set end_tick=301',
    ),
    /immutable/,
  );
  await assert.rejects(
    db.exec('truncate world_v2.opening_beneficial_rent_country_index cascade'),
    /immutable/,
  );
  for (const role of ['anon', 'authenticated', 'service_role']) {
    const checked = (
      await db.query(
        "select has_table_privilege($1,'world_v2.opening_beneficial_rent_manifest','SELECT') allowed,has_function_privilege($1,'world_v2.opening_beneficial_rent_compact_complete(text,text)','EXECUTE') execute_allowed",
        [role],
      )
    ).rows[0];
    assert.deepEqual(checked, { allowed: false, execute_allowed: false });
  }
  console.log(
    fixturePort
      ? 'TEST_ONLY_PG17_RENT_COMPACT_SCOPE_EXACT_TUPLES_COMPLETENESS_AND_IMMUTABILITY_PASS'
      : 'TEST_ONLY_PGLITE_RENT_COMPACT_SCOPE_EXACT_TUPLES_COMPLETENESS_AND_IMMUTABILITY_PASS',
  );
} finally {
  await db.close();
}
