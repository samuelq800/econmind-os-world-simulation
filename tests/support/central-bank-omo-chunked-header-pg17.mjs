// Local PostgreSQL 17 disposable fixture only: original publisher/reader, no
// production access. Opening digest pinned to the independently verified A
// digest; all inserted metadata and economic rows are isolated TEST_ONLY.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { renderCentralBankOmoChunked } from '../../database/proposals/helpers/render-central-bank-omo-chunked.mjs';
const host = '127.0.0.1',
  port = Number(process.env.FIXTURE_PORT),
  password = 'disposable-omo-header-fixture';
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const chunkedWorld = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const chunkedSeed = 'SEED_POSTWAR_GCU_OPENING_20261029_V1';
const fp =
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const digest =
  'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4';
const replayDigest =
  'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc';
const hash = (x) => createHash('sha256').update(x).digest('hex');
// Generic CI uses the fixed public version tuple and a disposable metadata
// fixture. An independently supplied locally verified real seed may also
// be rehashed; it is not committed, published or required by this test.
const replay = JSON.stringify({
  domainRegistryVersion: 'world-v2-registry-1',
  engineVersion: 'world-v2-engine-foundation-1',
  eventSchemaVersion: 'event-v1',
  modelVersion: 'world-v2-foundation-1',
  numericPolicyVersion: 'world-decimal-exact-or-reject-1',
  reducerRegistryVersion: 'v07-reducer-registry-1',
  replaySchemaVersion: 'replay-v1',
  worldSchemaVersion: 'world-v2-schema-1',
});
assert.equal(hash(replay), replayDigest);
if (process.env.OMO_FIXTURE_CANONICAL_SEED) {
  const parsed = JSON.parse(
    readFileSync(process.env.OMO_FIXTURE_CANONICAL_SEED, 'utf8'),
  );
  assert.equal(parsed.fingerprint, fp);
  delete parsed.fingerprint;
  const canonical = JSON.stringify(parsed);
  assert.equal(Buffer.byteLength(canonical), 125315740);
  assert.equal(hash(canonical), digest);
  const actualReplay =
    typeof parsed.replayBinding === 'string'
      ? parsed.replayBinding
      : JSON.stringify(parsed.replayBinding);
  assert.equal(actualReplay, replay);
  console.log('TEST_ONLY_INDEPENDENT_REAL_A_CANONICAL_DIGEST_MATCH');
}
const root = new pg.Client({
  host,
  port,
  user: 'supabase_admin',
  password,
  database: 'postgres',
});
const start = async (user) => {
  const c = new pg.Client({ host, port, user, password, database: 'postgres' });
  await c.connect();
  sessions.push(c);
  return c;
};
await root.connect();
const sessions = [root];
const old = readFileSync(
  new URL(
    '../../database/proposals/central-bank-omo-custody.sql',
    import.meta.url,
  ),
  'utf8',
);
const helper = readFileSync(
  new URL(
    '../../database/proposals/central-bank-omo-chunked-opening-header.sql',
    import.meta.url,
  ),
  'utf8',
);
const rendered = renderCentralBankOmoChunked(old, helper);
try {
  const check = (
    await root.query(
      "select current_setting('cluster_name') cluster,host(inet_server_addr()) host,version() version",
    )
  ).rows[0];
  assert.equal(check.cluster, 'econmind_omo_header_disposable');
  assert.equal(check.host, host);
  assert.match(check.version, /PostgreSQL 17\./);
  await root.query(`
 create role postgres login noinherit createrole createdb bypassrls password 'disposable-omo-header-fixture';
 grant create on database postgres to postgres;
 create role anon;create role authenticated;create role service_role;
 create role world_v2_cb_omo_source_owner nologin;
 create role world_v2_cb_omo_source_publisher nologin;
 create role world_v2_cb_omo_source_reader nologin;
 grant world_v2_cb_omo_source_owner to postgres with admin option;
 grant world_v2_cb_omo_source_owner to postgres with inherit true;
 create role fixture_omo_reader login password 'disposable-omo-header-fixture';
 create role fixture_omo_publisher login password 'disposable-omo-header-fixture';
 create role fixture_untrusted_login login password 'disposable-omo-header-fixture';
 grant world_v2_cb_omo_source_reader to fixture_omo_reader;
 grant world_v2_cb_omo_source_publisher to fixture_omo_publisher;
 `);
  const admin = await start('postgres');
  await admin.query(`
 create schema world_v2;
 grant usage on schema world_v2 to world_v2_cb_omo_source_owner,fixture_untrusted_login;
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.opening_seed(world_id text primary key,seed_id text,seed_fingerprint text,payload_storage text,canonical_payload text,replay_binding text,opening_world_version bigint,unique(world_id,seed_fingerprint));
 create table world_v2.opening_seed_payload_manifest(world_id text,seed_fingerprint text,canonical_sha256 text,replay_sha256 text,canonical_bytes bigint,chunk_count int,authorization_manifest_sha256 text,release_manifest_sha256 text,native_run_id bigint);
 create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_manifest_sha256 text,release_manifest_sha256 text,native_run_id bigint);
 create table world_v2.runtime_opening_admission(world_id text primary key,admission_ref text unique,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.runtime_admission_publication_permit(authorization_id text primary key,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 create table world_v2.current_commit_authorization(world_id text,authorization_version text);
 create table world_v2.world_writer_lease(world_id text,fencing_token bigint);
 create table world_v2.authoritative_event(world_id text);
 create table world_v2.command_submission(world_id text);
 create table world_v2.command_receipt(world_id text);
 create table world_v2.financial_posting_batch(world_id text);
 create table world_v2.inventory_posting(world_id text);
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable fixture' using errcode='55000';end$$;
 create trigger opening_seed_is_immutable before update or delete on world_v2.opening_seed for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_simulation_immutable before update or delete on world_v2.opening_seed_simulation_source for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_simulation_no_truncate before truncate on world_v2.opening_seed_simulation_source for each statement execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_seed_payload_manifest_no_truncate before truncate on world_v2.opening_seed_payload_manifest for each statement execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_seed_payload_manifest_immutable before update or delete on world_v2.opening_seed_payload_manifest for each row execute function world_v2.reject_authoritative_history_mutation();
 alter table world_v2.opening_seed_payload_manifest enable row level security;
 alter table world_v2.opening_seed_payload_manifest force row level security;
 revoke all on world_v2.opening_seed_payload_manifest from public,anon,authenticated,service_role;
 `);
  const a = '1'.repeat(64),
    rel = '2'.repeat(64),
    pn = '3'.repeat(64);
  await admin.query(
    "insert into world_v2.opening_seed values($1,$2,$3,'CHUNKED',null,$4,0)",
    [chunkedWorld, chunkedSeed, fp, replay],
  );
  await admin.query(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2,$3,$4,125315740,60,$5,$6,10)',
    [chunkedWorld, fp, digest, replayDigest, a, rel],
  );
  await admin.query(
    'insert into world_v2.opening_seed_simulation_source values($1,$2,$3,$4,10)',
    [chunkedWorld, fp, a, rel],
  );
  const inlineWorld = 'WORLD_FIXTURE_INLINE',
    inlineSeed = 'SEED_FIXTURE_INLINE',
    inlineBody = '{"fixture":"inline"}',
    inlineFp = 'sha256:' + hash('SHA-256\n' + inlineBody),
    inlineReplay = '{}';
  await admin.query(
    "insert into world_v2.opening_seed values($1,$2,$3,'INLINE',$4,$5,0)",
    [inlineWorld, inlineSeed, inlineFp, inlineBody, inlineReplay],
  );
  await admin.query(rendered);
  await root.query(
    'grant world_v2_cb_omo_source_owner to postgres with inherit false',
  );
  const acl =
    await admin.query(`select n.proname,pg_get_userbyid(n.proowner) owner,n.prosecdef,
 has_function_privilege('fixture_omo_reader',n.oid,'EXECUTE') rd,
 has_function_privilege('fixture_omo_publisher',n.oid,'EXECUTE') pub,
 exists(select 1 from aclexplode(coalesce(n.proacl,acldefault('f',n.proowner))) e where e.grantee=0 and e.privilege_type='EXECUTE') public_exec
 from pg_proc n join pg_namespace ns on ns.oid=n.pronamespace where ns.nspname='world_v2' and n.proname in ('cb_omo_exact_chunked_opening_sha','publish_central_bank_omo_originals','lock_central_bank_omo_startup_header') order by n.proname`);
  assert.deepEqual(acl.rows, [
    {
      proname: 'cb_omo_exact_chunked_opening_sha',
      owner: 'postgres',
      prosecdef: true,
      rd: false,
      pub: false,
      public_exec: false,
    },
    {
      proname: 'lock_central_bank_omo_startup_header',
      owner: 'world_v2_cb_omo_source_owner',
      prosecdef: true,
      rd: true,
      pub: false,
      public_exec: false,
    },
    {
      proname: 'publish_central_bank_omo_originals',
      owner: 'world_v2_cb_omo_source_owner',
      prosecdef: true,
      rd: false,
      pub: true,
      public_exec: false,
    },
  ]);
  const reader = await start('fixture_omo_reader'),
    publisher = await start('fixture_omo_publisher'),
    rogue = await start('fixture_untrusted_login');
  const publish =
    'select world_v2.publish_central_bank_omo_originals($1,$2,$3)';
  const read =
    'select * from world_v2.lock_central_bank_omo_startup_header($1,$2)';
  const all = [
    {
      world: chunkedWorld,
      seed: chunkedSeed,
      fp,
      replay,
      digest,
      ref: 'TEST_CHUNKED_ADOPTION',
      sha: pn,
    },
    {
      world: inlineWorld,
      seed: inlineSeed,
      fp: inlineFp,
      replay: inlineReplay,
      digest: hash(inlineBody),
      ref: 'TEST_INLINE_ADOPTION',
      sha: '4'.repeat(64),
    },
  ];
  for (const q of all) {
    const permit = 'ADMISSION_' + q.sha.toUpperCase();
    await admin.query(
      "insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,'MODEL_TEST',$5,clock_timestamp())",
      [q.world, permit, q.seed, q.fp, q.replay],
    );
    await admin.query(
      "insert into world_v2.runtime_admission_publication_permit values($1,$2,$3,$4,$5,'MODEL_TEST',$6,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour')",
      ['AUTH_' + q.ref, q.sha, q.world, q.seed, q.fp, q.replay],
    );
    const o = JSON.stringify({
      schemaVersion: 'central-bank-omo-original-v1',
      worldId: q.world,
      countryId: 'COUNTRY_01',
      seedFingerprint: q.fp,
      sourceRef: 'TEST_OMO_SOURCE',
      sourceRevision: '1',
      domesticTreasuryRef: 'TEST_TREASURY',
    });
    const quote = JSON.stringify({
      quoteRef: 'TEST_QUOTE',
      sourceRef: 'TEST_OMO_SOURCE',
      issuerRef: 'TEST_TREASURY',
      worldVersion: '0',
      validAtSimTime: '0',
      securityRef: 'TEST_SECURITY',
      batchRef: 'TEST_BATCH',
    });
    await admin.query('set role world_v2_cb_omo_source_owner');
    await admin.query(
      `insert into world_v2.central_bank_omo_adoption values($1,$2,'COUNTRY_01',$3,$4,$5,'1','TEST_ISSUER','TEST_CUSTODIAN','TEST_OMO_SOURCE','1','TEST_ONLY',$6,$7)`,
      [q.ref, q.world, q.seed, q.fp, permit, a, hash(o)],
    );
    await admin.query(
      "insert into world_v2.central_bank_omo_quote_adoption values($1,'TEST_QUOTE',$2,$3)",
      [q.ref, hash(quote), a],
    );
    await admin.query('reset role');
    await publisher.query(publish, [q.ref, o, quote]);
    await publisher.query(publish, [q.ref, o, quote]);
    const d = (await reader.query(read, [q.world, 'COUNTRY_01'])).rows;
    assert.equal(d.length, 1);
    assert.equal(d[0].canonical_seed_sha256, q.digest);
    await admin.query('set role world_v2_cb_omo_source_owner');
    const persisted = (
      await admin.query(
        'select canonical_seed_sha256 from world_v2.central_bank_omo_original where adoption_ref=$1',
        [q.ref],
      )
    ).rows;
    assert.deepEqual(persisted, [{ canonical_seed_sha256: q.digest }]);
    await admin.query('reset role');
    await assert.rejects(reader.query(publish, [q.ref, o, quote]), {
      code: '42501',
    });
    await assert.rejects(publisher.query(read, [q.world, 'COUNTRY_01']), {
      code: '42501',
    });
  }
  await assert.rejects(rogue.query(read, [chunkedWorld, 'COUNTRY_01']), {
    code: '42501',
  });
  for (const c of [reader, publisher, rogue]) {
    await assert.rejects(
      c.query('select world_v2.cb_omo_exact_chunked_opening_sha($1,$2)', [
        chunkedWorld,
        fp,
      ]),
      { code: '42501' },
    );
    await assert.rejects(
      c.query('select * from world_v2.opening_seed_payload_manifest'),
      { code: '42501' },
    );
  }
  await admin.query('set role world_v2_cb_omo_source_owner');
  await assert.rejects(
    admin.query('select * from world_v2.opening_seed_payload_manifest'),
    { code: '42501' },
  );
  await assert.rejects(
    admin.query('select world_v2.cb_omo_exact_chunked_opening_sha($1,$2)', [
      chunkedWorld,
      fp.replace(/.$/, '0'),
    ]),
    { code: '42501' },
  );
  await admin.query('reset role');
  await admin.query(
    'alter table world_v2.opening_seed_payload_manifest disable trigger opening_seed_payload_manifest_immutable',
  );
  await admin.query(
    'update world_v2.opening_seed_payload_manifest set canonical_sha256=$1',
    ['0'.repeat(64)],
  );
  await admin.query(
    'alter table world_v2.opening_seed_payload_manifest enable trigger opening_seed_payload_manifest_immutable',
  );
  await assert.rejects(reader.query(read, [chunkedWorld, 'COUNTRY_01']), {
    code: '23514',
  });
  assert.equal(
    (await reader.query(read, [inlineWorld, 'COUNTRY_01'])).rows[0]
      .canonical_seed_sha256,
    hash(inlineBody),
  );
  console.log(
    'TEST_ONLY_PG17_CB_OMO_REAL_ORIGINAL_PUBLISH_READ_CHUNKED_INLINE_ACL_TAMPER_PASS',
  );
} finally {
  await Promise.allSettled(sessions.map((s) => s.end()));
}
