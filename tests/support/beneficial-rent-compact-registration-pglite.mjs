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
      assert.equal(c.n, 'econmind_rent_registered_disposable');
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
create table world_v2.opening_seed(world_id text primary key,seed_id text,payload_storage text,canonical_payload text,seed_fingerprint text);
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
    "insert into world_v2.opening_seed values($1,$2,'CHUNKED',null,$3)",
    [manifest.worldId, manifest.seedId, fp(root())],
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
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/beneficial-rent-compact-bundle-verification.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const bundle = {
    schemaVersion: 'postwar-beneficial-housing-rent-source-v1',
    worldId: manifest.worldId,
    seedId: manifest.seedId,
    seedFingerprint: fp(root()),
    parentSeedFingerprint: receipt.parentSeedFingerprint,
    receipts: [issue()],
  };
  const verify = (b, pin = result.sha256) => {
    const text = canon(b);
    return db.query(
      'select * from world_v2.verify_beneficial_rent_compact_bundle($1,$2,$3,$4)',
      [manifest.worldId, pin, text, sha(text)],
    );
  };
  const verified = (await verify(bundle)).rows;
  assert.equal(verified.length, 1);
  assert.equal(verified[0].source_id, 'SOURCE_1');
  assert.equal(verified[0].receipt_fingerprint, issue().fingerprint);
  assert.deepEqual(JSON.parse(verified[0].receipt_bytes), issue());
  await assert.rejects(verify(bundle, 'f'.repeat(64)), /COMPLETE_PIN_REQUIRED/);
  await assert.rejects(
    verify({ ...bundle, seedFingerprint: 'sha256:' + 'f'.repeat(64) }),
    /BUNDLE_SCOPE/,
  );
  await assert.rejects(
    verify({ ...bundle, receipts: [issue(), issue()] }),
    /CARDINALITY/,
  );
  await assert.rejects(
    verify({ ...bundle, receipts: [{ ...issue(), leases: [] }] }),
    /RECEIPT_ORIGINAL/,
  );
  const changed = {
    ...receipt,
    leases: [{ ...receipt.leases[0], endTick: '301' }],
  };
  await assert.rejects(
    verify({ ...bundle, receipts: [{ ...changed, fingerprint: fp(changed) }] }),
    /RECEIPT_ORIGINAL/,
  );
  for (const role of ['anon', 'authenticated', 'service_role']) {
    assert.equal(
      (
        await db.query(
          "select has_function_privilege($1,'world_v2.verify_beneficial_rent_compact_bundle(text,text,text,text)','EXECUTE') allowed",
          [role],
        )
      ).rows[0].allowed,
      false,
    );
  }

  await db.exec(`
create role world_v2_beneficial_rent_source_owner nologin;
create role world_v2_beneficial_rent_source_publisher nologin;
create role world_v2_beneficial_rent_source_reader nologin;
create table world_v2.runtime_opening_admission(world_id text primary key,seed_id text,seed_fingerprint text,admission_ref text,authorization_kind text);
create function world_v2.beneficial_rent_admission(text) returns world_v2.runtime_opening_admission language sql as $$select * from world_v2.runtime_opening_admission where world_id=$1$$;
create table world_v2.postwar_beneficial_rent_source(world_id text,country_id text,registration_ref text unique,seed_id text,seed_fingerprint text,parent_seed_fingerprint text,admission_ref text,canonical_seed_sha256 text,bundle_sha256 text,receipt_fingerprint text,receipt_bytes text,source_id text,source_payload_hash text,primary key(world_id,country_id));
create table world_v2.postwar_beneficial_rent_revocation(world_id text,registration_ref text primary key);
`);
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/beneficial-rent-compact-source-registration.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const register = (b = bundle, pin = result.sha256) => {
    const text = canon(b);
    return db.query(
      'select world_v2.register_beneficial_rent_compact_opening_source($1,$2,$3,$4) n',
      [manifest.worldId, pin, text, sha(text)],
    );
  };
  await assert.rejects(register(), /PROTECTED_RELEASE_REQUIRED/);
  await db.exec(
    'grant world_v2_beneficial_rent_source_owner to postgres with admin false, inherit true, set true granted by postgres',
  );
  await assert.rejects(register(), /REAL_NATIVE_ADMISSION_REQUIRED/);
  await db.query(
    "insert into world_v2.runtime_opening_admission values($1,$2,$3,'ADMISSION_FIXTURE','SIGNED')",
    [manifest.worldId, manifest.seedId, fp(root())],
  );
  await assert.rejects(register(), /REAL_NATIVE_ADMISSION_REQUIRED/);
  await db.exec(
    "update world_v2.runtime_opening_admission set authorization_kind='DUAL_ADMIN_NATIVE'",
  );
  await assert.rejects(register(bundle, 'f'.repeat(64)));
  assert.equal(Number((await register()).rows[0].n), 1);
  const source = (
    await db.query('select * from world_v2.postwar_beneficial_rent_source')
  ).rows[0];
  assert.equal(source.source_id, 'SOURCE_1');
  assert.equal(source.receipt_fingerprint, issue().fingerprint);
  assert.equal(source.admission_ref, 'ADMISSION_FIXTURE');
  assert.equal(source.bundle_sha256, sha(canon(bundle)));
  assert.deepEqual(JSON.parse(source.receipt_bytes), issue());
  assert.equal(Number((await register()).rows[0].n), 1);
  await assert.rejects(
    register({ ...bundle, receipts: [{ ...issue(), leases: [] }] }),
    /RECEIPT_ORIGINAL/,
  );
  await db.query(
    'insert into world_v2.postwar_beneficial_rent_revocation values($1,$2)',
    [manifest.worldId, source.registration_ref],
  );
  await assert.rejects(register(), /EXACT_SOURCE_CONFLICT/);
  await db.exec(
    'revoke world_v2_beneficial_rent_source_owner from postgres granted by postgres',
  );
  await assert.rejects(register(), /PROTECTED_RELEASE_REQUIRED/);
  for (const role of [
    'anon',
    'authenticated',
    'service_role',
    'world_v2_beneficial_rent_source_publisher',
    'world_v2_beneficial_rent_source_reader',
  ]) {
    assert.equal(
      (
        await db.query(
          "select has_function_privilege($1,'world_v2.register_beneficial_rent_compact_opening_source(text,text,text,text)','EXECUTE') allowed",
          [role],
        )
      ).rows[0].allowed,
      false,
    );
  }
  console.log(
    fixturePort
      ? 'TEST_ONLY_PG17_RENT_COMPACT_PROTECTED_REGISTRATION_EXACT_AND_NO_GRANT_PASS'
      : 'TEST_ONLY_PGLITE_RENT_COMPACT_PROTECTED_REGISTRATION_EXACT_AND_NO_GRANT_PASS',
  );
  console.log(
    fixturePort
      ? 'TEST_ONLY_PG17_RENT_COMPLETE_BUNDLE_EXACT_ORIGINAL_PASS'
      : 'TEST_ONLY_PGLITE_RENT_COMPLETE_BUNDLE_EXACT_ORIGINAL_PASS',
  );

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
