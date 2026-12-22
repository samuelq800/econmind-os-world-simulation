import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
const port = process.env.FIXTURE_PORT;
let db;
if (port) {
  const n = Number(port);
  assert.ok(Number.isSafeInteger(n) && n > 0 && n <= 65535);
  const { default: pg } = await import('pg');
  const c = new pg.Client({
    host: '127.0.0.1',
    port: n,
    database: 'postgres',
    user: 'postgres',
    password: 'fixture-only-password',
    statement_timeout: 10000,
  });
  await c.connect();
  const v = (
    await c.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(v.n, 'econmind_legacy_index_disposable');
  assert.equal(v.host, '127.0.0.1');
  assert.match(v.v, /PostgreSQL 17\./);
  db = {
    query: (s, a) => c.query(s, a),
    exec: (s) => c.query(s),
    close: () => c.end(),
  };
} else db = new PGlite();
const digest = (x) => createHash('sha256').update(x).digest('hex');
try {
  await db.exec(
    'create schema world_v2;create role anon;create role authenticated;create role service_role;create role world_v2_finance_budget_source_owner nologin;create role world_v2_social_source_owner nologin;grant usage on schema world_v2 to world_v2_finance_budget_source_owner,world_v2_social_source_owner,anon;',
  );
  await db.exec(
    'create table world_v2.opening_seed(world_id text,seed_fingerprint text,payload_storage text);create table world_v2.opening_seed_payload_manifest(world_id text,seed_fingerprint text,canonical_sha256 text);create table world_v2.opening_seed_derivative_manifest(world_id text,kind text,canonical_sha256 text,derivative_sha256 text,record_count int,derivative_payload text,expected_rows jsonb);create table world_v2.opening_finance_identity_index(world_id text,country_id text,government_entity_id text,currency text);create table world_v2.opening_social_registration_index(world_id text,country_id text,source_id text,source_payload_hash text);',
  );
  await db.exec(
    "insert into world_v2.opening_seed values('WORLD_FIXTURE','SEED_FP','CHUNKED');insert into world_v2.opening_seed_payload_manifest values('WORLD_FIXTURE','SEED_FP','PIN');insert into world_v2.opening_finance_identity_index values('WORLD_FIXTURE','COUNTRY_01','GOV_01','AAA'),('WORLD_FIXTURE','COUNTRY_02','GOV_02','BBB');insert into world_v2.opening_social_registration_index values('WORLD_FIXTURE','COUNTRY_01','SOURCE','SOURCE_HASH'),('WORLD_FIXTURE','COUNTRY_02','SOURCE','SOURCE_HASH');",
  );
  for (const [kind, rows] of [
    [
      'FINANCE_COUNTRY_IDENTITY',
      [
        ['COUNTRY_01', 'GOV_01', 'AAA'],
        ['COUNTRY_02', 'GOV_02', 'BBB'],
      ],
    ],
    [
      'SOCIAL_REGISTRATION',
      [
        ['COUNTRY_01', 'SOURCE', 'SOURCE_HASH'],
        ['COUNTRY_02', 'SOURCE', 'SOURCE_HASH'],
      ],
    ],
  ]) {
    const payload = JSON.stringify(rows);
    await db.query(
      "insert into world_v2.opening_seed_derivative_manifest values('WORLD_FIXTURE',$1,'PIN',$2,2,$3,$4::jsonb)",
      [kind, digest(payload), payload, JSON.stringify(rows)],
    );
  }
  for (const t of [
    'opening_seed_derivative_manifest',
    'opening_finance_identity_index',
    'opening_social_registration_index',
  ])
    await db.exec(
      'alter table world_v2.' +
        t +
        ' enable row level security;alter table world_v2.' +
        t +
        ' force row level security;revoke all on world_v2.' +
        t +
        ' from public,anon,authenticated,service_role,world_v2_finance_budget_source_owner,world_v2_social_source_owner;',
    );
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/chunked-source-consumer/legacy-index-readers.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const fin = () =>
    db.query(
      "select * from world_v2.read_opening_finance_identity_v2('WORLD_FIXTURE','COUNTRY_01','SEED_FP')",
    );
  const soc = () =>
    db.query(
      "select * from world_v2.read_opening_social_roster_v2('WORLD_FIXTURE','SEED_FP')",
    );
  await db.exec('set role world_v2_finance_budget_source_owner');
  await assert.rejects(
    db.query('select * from world_v2.opening_finance_identity_index'),
    /permission denied/,
  );
  await assert.rejects(soc(), /permission denied/);
  assert.deepEqual((await fin()).rows, [
    { government_entity_id: 'GOV_01', currency: 'AAA' },
  ]);
  await db.exec('reset role;set role world_v2_social_source_owner');
  await assert.rejects(
    db.query('select * from world_v2.opening_social_registration_index'),
    /permission denied/,
  );
  await assert.rejects(fin(), /permission denied/);
  assert.deepEqual((await soc()).rows, [
    {
      country_id: 'COUNTRY_01',
      source_id: 'SOURCE',
      source_payload_hash: 'SOURCE_HASH',
    },
    {
      country_id: 'COUNTRY_02',
      source_id: 'SOURCE',
      source_payload_hash: 'SOURCE_HASH',
    },
  ]);
  await db.exec('reset role;set role anon');
  await assert.rejects(fin(), /permission denied/);
  await assert.rejects(soc(), /permission denied/);
  await db.exec(
    "reset role;update world_v2.opening_finance_identity_index set currency='FORGED' where country_id='COUNTRY_01';set role world_v2_finance_budget_source_owner",
  );
  await assert.rejects(fin(), /EXACT_INDEX_REQUIRED/);
  await db.exec(
    "reset role;delete from world_v2.opening_social_registration_index where country_id='COUNTRY_02';set role world_v2_social_source_owner",
  );
  await assert.rejects(soc(), /EXACT_INDEX_REQUIRED/);
  await db.exec('reset role');
  await db.exec(
    "alter table world_v2.opening_seed add column canonical_payload text;create table world_v2.opening_inventory_batch_index(world_id text,batch_id text);insert into world_v2.opening_inventory_batch_index values('WORLD_FIXTURE','BATCH_01'),('WORLD_FIXTURE','BATCH_02');insert into world_v2.opening_seed values('WORLD_INLINE','INLINE_FP','INLINE','{\"inventoryEntries\":[{\"account\":{\"batchId\":\"INLINE_01\"}}]}');",
  );
  const invPayload = JSON.stringify({
    worldId: 'WORLD_FIXTURE',
    canonicalSha256: 'PIN',
    batchIds: ['BATCH_01', 'BATCH_02'],
  });
  await db.query(
    "insert into world_v2.opening_seed_derivative_manifest values('WORLD_FIXTURE','INVENTORY_BATCH_IDS','PIN',$1,2,$2,$3::jsonb)",
    [
      digest(invPayload),
      invPayload,
      JSON.stringify([['BATCH_01'], ['BATCH_02']]),
    ],
  );
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/chunked-source-consumer/inventory-index-reader.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const inv = (w, b) =>
    db.query(
      'select world_v2.opening_inventory_batch_exists_v2($1,$2) present',
      [w, b],
    );
  assert.equal((await inv('WORLD_FIXTURE', 'BATCH_01')).rows[0].present, true);
  assert.equal(
    (await inv('WORLD_FIXTURE', 'NEW_BATCH')).rows[0].present,
    false,
  );
  assert.equal((await inv('WORLD_INLINE', 'INLINE_01')).rows[0].present, true);
  assert.equal((await inv('WORLD_INLINE', 'NEW_BATCH')).rows[0].present, false);
  await db.exec('set role anon');
  await assert.rejects(inv('WORLD_FIXTURE', 'BATCH_01'), /permission denied/);
  await db.exec('reset role');
  await db.exec(
    "update world_v2.opening_inventory_batch_index set batch_id='FORGED' where batch_id='BATCH_02'",
  );
  await assert.rejects(
    inv('WORLD_FIXTURE', 'NEW_BATCH'),
    /EXACT_INDEX_REQUIRED/,
  );
  await db.exec(
    "update world_v2.opening_inventory_batch_index set batch_id='BATCH_02' where batch_id='FORGED';delete from world_v2.opening_inventory_batch_index where batch_id='BATCH_02'",
  );
  await assert.rejects(
    inv('WORLD_FIXTURE', 'NEW_BATCH'),
    /EXACT_INDEX_REQUIRED/,
  );
  console.log('TEST_ONLY_LEGACY_INVENTORY_INVOKER_EXACT_INDEX_NO_GRANT_PASS');
  console.log(
    'TEST_ONLY_' +
      (port ? 'PG17' : 'PGLITE') +
      '_LEGACY_CHUNKED_OWNER_EXACT_READERS_NO_TABLE_GRANT_PASS',
  );
} finally {
  await db.close();
}
