// Actual existing bounded publishers, only isolated PG17 synthetic admissions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { renderPostwarFinanceSocialChunked } from '../../database/proposals/helpers/render-postwar-finance-social-chunked.mjs';
import { renderPostwarSocialStartupChunked } from '../../database/proposals/helpers/render-postwar-social-startup-chunked.mjs';
import { renderPostwarSocialLicenceChunked } from '../../database/proposals/helpers/render-postwar-social-licence-chunked.mjs';
import { renderPostwarSocialPrefixChunked } from '../../database/proposals/helpers/render-postwar-social-prefix-chunked.mjs';
const host = '127.0.0.1',
  port = Number(process.env.FIXTURE_PORT),
  password = 'disposable-finance-social-fixture';
assert.equal(port, 55499);
const hash = (x) => createHash('sha256').update(x).digest('hex');
const docs = JSON.parse(
  fs.readFileSync(process.env.FIN_SOC_FIXTURE_COUNTRY_FILE, 'utf8'),
);
assert.equal(docs.length, 70);
const manifest = JSON.parse(
  fs.readFileSync(
    new URL(
      '../../config/postwar-genesis/finance-social-source-manifest.beneficial-child.v1.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
for (const q of docs)
  assert.equal(
    hash(q.derivedText),
    manifest.countries.find((c) => c.countryId === q.countryId).derivedSha256,
  );
const world = manifest.worldId,
  seed = manifest.seedId,
  fp = manifest.seedFingerprint,
  digest = manifest.canonicalSeedSha256;
const replay =
  '{"domainRegistryVersion":"world-v2-registry-1","engineVersion":"world-v2-engine-foundation-1","eventSchemaVersion":"event-v1","modelVersion":"world-v2-foundation-1","numericPolicyVersion":"world-decimal-exact-or-reject-1","reducerRegistryVersion":"v07-reducer-registry-1","replaySchemaVersion":"replay-v1","worldSchemaVersion":"world-v2-schema-1"}';
const replaySha = hash(replay);
assert.equal(
  replaySha,
  'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc',
);
const sessions = [];
async function open(user) {
  const c = new pg.Client({
    host,
    port,
    user,
    password,
    database: 'postgres',
    statement_timeout: 15000,
  });
  await c.connect();
  sessions.push(c);
  return c;
}
const root = await open('supabase_admin');
try {
  const check = (
    await root.query(
      "select current_setting('cluster_name') cluster,host(inet_server_addr()) host,version() version",
    )
  ).rows[0];
  assert.equal(check.cluster, 'econmind_social_licence_chunked_disposable');
  assert.equal(check.host, host);
  assert.match(check.version, /PostgreSQL 17\./);
  await root.query(`create role postgres login noinherit createrole createdb bypassrls password 'disposable-finance-social-fixture';grant create on database postgres to postgres;
 create role anon;create role authenticated;create role service_role;
 create role world_v2_postwar_projection_owner nologin;create role world_v2_postwar_projection_publisher nologin;create role world_v2_postwar_projection_reader nologin;
 grant world_v2_postwar_projection_owner to postgres with admin option;grant world_v2_postwar_projection_owner to postgres with inherit true;
 create role fixture_projection_publisher login password 'disposable-finance-social-fixture';grant world_v2_postwar_projection_publisher to fixture_projection_publisher;
 create role world_v2_finance_budget_source_owner nologin;create role world_v2_finance_budget_source_publisher nologin;create role world_v2_finance_budget_source_reader nologin;
 create role world_v2_social_source_owner nologin;create role world_v2_social_source_publisher nologin;create role world_v2_social_source_reader nologin;
 grant world_v2_finance_budget_source_owner,world_v2_social_source_owner to postgres with admin option;
 grant world_v2_finance_budget_source_owner,world_v2_social_source_owner to postgres with inherit true;
 create role fixture_finance_publisher login password 'disposable-finance-social-fixture';create role fixture_social_publisher login password 'disposable-finance-social-fixture';create role fixture_finance_reader login password 'disposable-finance-social-fixture';create role fixture_social_reader login password 'disposable-finance-social-fixture';create role fixture_rogue login password 'disposable-finance-social-fixture';
 grant world_v2_finance_budget_source_publisher to fixture_finance_publisher;grant world_v2_social_source_publisher to fixture_social_publisher;grant world_v2_finance_budget_source_reader to fixture_finance_reader;grant world_v2_social_source_reader to fixture_social_reader;`);
  const admin = await open('postgres');
  await admin.query(`create schema world_v2;
 grant usage,create on schema world_v2 to world_v2_finance_budget_source_owner,world_v2_social_source_owner,world_v2_postwar_projection_owner;
 grant usage on schema world_v2 to world_v2_postwar_projection_publisher,world_v2_postwar_projection_reader;
 grant usage on schema world_v2 to world_v2_finance_budget_source_publisher,world_v2_finance_budget_source_reader,world_v2_social_source_publisher,world_v2_social_source_reader,fixture_rogue;
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.opening_seed(world_id text primary key,seed_id text,seed_fingerprint text,payload_storage text,canonical_payload text,replay_binding text,opening_world_version bigint,unique(world_id,seed_fingerprint));
 create table world_v2.opening_seed_payload_manifest(world_id text,seed_fingerprint text,canonical_sha256 text,replay_sha256 text,canonical_bytes bigint,chunk_count int,authorization_manifest_sha256 text,release_manifest_sha256 text,native_run_id bigint);
 create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_manifest_sha256 text,release_manifest_sha256 text,native_run_id bigint);
 create table world_v2.runtime_opening_admission(world_id text primary key,admission_ref text unique,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.runtime_admission_publication_permit(authorization_id text primary key,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,source_bundle_sha256 text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable fixture' using errcode='55000';end$$;
 create trigger opening_seed_is_immutable before update or delete on world_v2.opening_seed for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_simulation_immutable before update or delete on world_v2.opening_seed_simulation_source for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_simulation_no_truncate before truncate on world_v2.opening_seed_simulation_source for each statement execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_seed_payload_manifest_no_truncate before truncate on world_v2.opening_seed_payload_manifest for each statement execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_seed_payload_manifest_immutable before update or delete on world_v2.opening_seed_payload_manifest for each row execute function world_v2.reject_authoritative_history_mutation();
 alter table world_v2.opening_seed_payload_manifest enable row level security;
 alter table world_v2.opening_seed_payload_manifest force row level security;
 revoke all on world_v2.opening_seed_payload_manifest from public,anon,authenticated,service_role;
 grant select on world_v2.world_head,world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_finance_budget_source_owner;
 grant update(world_version) on world_v2.world_head to world_v2_finance_budget_source_owner;
 grant update(authorization_id) on world_v2.runtime_admission_publication_permit to world_v2_finance_budget_source_owner;
 grant select on world_v2.world_head,world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_social_source_owner;
 grant update(world_version) on world_v2.world_head to world_v2_social_source_owner;
 grant update(seed_id) on world_v2.runtime_opening_admission to world_v2_social_source_owner;
 grant update(authorization_id) on world_v2.runtime_admission_publication_permit to world_v2_social_source_owner;`);
  // Exact table definitions from the existing source proposals, isolated owner.
  const capacitySql = fs.readFileSync(
    new URL(
      '../../database/proposals/finance-budget-capacity-source.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const mixedSql = fs.readFileSync(
    new URL(
      '../../database/proposals/finance-budget-mixed-source.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const socialSql = fs.readFileSync(
    new URL(
      '../../database/proposals/social-operating-custody.sql',
      import.meta.url,
    ),
    'utf8',
  );
  function definitions(source, first, end) {
    const a = source.indexOf(first),
      b = source.indexOf(end, a);
    assert(a >= 0 && b > a);
    return source.slice(a, b);
  }
  await admin.query(
    definitions(
      capacitySql,
      'create table world_v2.finance_budget_capacity_original(',
      'alter table world_v2.finance_budget_capacity_original',
    ),
  );
  await admin.query(
    definitions(
      mixedSql,
      'create table world_v2.finance_budget_mixed_social_original(',
      'alter table world_v2.finance_budget_mixed_social_original',
    ),
  );
  await admin.query(
    definitions(
      socialSql,
      'create table world_v2.social_operating_source_registration(',
      'alter table world_v2.social_operating_source_registration',
    ),
  );
  for (const [table, owner] of [
    [
      'finance_budget_capacity_original',
      'world_v2_finance_budget_source_owner',
    ],
    [
      'finance_budget_capacity_revocation',
      'world_v2_finance_budget_source_owner',
    ],
    [
      'finance_budget_mixed_social_original',
      'world_v2_finance_budget_source_owner',
    ],
    ['social_operating_source_registration', 'world_v2_social_source_owner'],
    ['social_operating_source_revocation', 'world_v2_social_source_owner'],
  ]) {
    await admin.query(
      `alter table world_v2.${table} owner to ${owner};revoke all on world_v2.${table} from public;`,
    );
  }
  // Retain the exact original Finance mixed immutability function and triggers.
  const custodySql = fs.readFileSync(
    new URL(
      '../../database/proposals/finance-budget-custody.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const custodyTrigger = custodySql
    .split('\n')
    .find((x) =>
      x.startsWith(
        'create function world_v2.finance_budget_original_immutable()',
      ),
    );
  assert.ok(custodyTrigger);
  await admin.query(custodyTrigger);
  for (const line of mixedSql
    .split('\n')
    .filter((x) => x.startsWith('create trigger budget_mixed_original_')))
    await admin.query(line);
  await admin.query(
    definitions(
      socialSql,
      'create function world_v2.social_source_admission(',
      'create function world_v2.register_social_operating_source(',
    ),
  );
  await admin.query(
    definitions(
      socialSql,
      'create function world_v2.lock_social_operating_source(',
      '-- Fixed lock-read only.',
    ),
  );
  await admin.query(
    'revoke all on function world_v2.social_source_admission(text),world_v2.lock_social_operating_source(text,text) from public;grant execute on function world_v2.lock_social_operating_source(text,text) to world_v2_social_source_reader',
  );
  const originalStartup = fs.readFileSync(
    new URL(
      '../../database/proposals/postwar-social-startup-seed-header.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await admin.query(originalStartup);
  // Temporary fixture install scope for the following original Finance/Social DDL.
  await admin.query(
    'grant create on schema world_v2 to world_v2_social_source_owner',
  );
  await admin.query(`create table world_v2.postwar_office_projection_document(document_ref text primary key,world_id text,country_id text,office_id text,seed_id text,seed_fingerprint text,admission_ref text,source_bundle_sha256 text,canonical_seed_sha256 text,source_id text,source_payload_hash text,world_version bigint,event_sequence bigint);
 create table world_v2.postwar_office_projection_revocation(document_ref text);
 grant select on world_v2.world_head,world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation,world_v2.postwar_office_projection_document,world_v2.postwar_office_projection_revocation to world_v2_postwar_projection_owner;
 grant update(authorization_id) on world_v2.runtime_admission_publication_permit to world_v2_postwar_projection_owner;`);
  const prefixSource = fs.readFileSync(
    new URL(
      '../../database/proposals/postwar-social-current-prefix-read.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const prefixBridge = fs.readFileSync(
    new URL(
      '../../database/proposals/social-prefix-compact-source-bridge.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const officeSource = fs.readFileSync(
    new URL(
      '../../database/proposals/postwar-office-derived-read.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await admin.query(
    definitions(
      officeSource,
      'create function world_v2.postwar_projection_admission_header(',
      'create function world_v2.read_postwar_office_projection_seats(',
    ),
  );
  await admin.query(
    'revoke all on function world_v2.postwar_projection_admission_header(text) from public',
  );
  await admin.query(
    definitions(
      prefixSource,
      'create table world_v2.postwar_social_prefix_scope(',
      'create table world_v2.postwar_social_current_coverage(',
    ),
  );
  await admin.query(`alter table world_v2.postwar_social_prefix_scope owner to world_v2_postwar_projection_owner;
 alter table world_v2.postwar_social_prefix_scope enable row level security;alter table world_v2.postwar_social_prefix_scope force row level security;
 revoke all on world_v2.postwar_social_prefix_scope from public,world_v2_postwar_projection_reader,world_v2_postwar_projection_publisher;
 create policy postwar_social_prefix_scope_owner on world_v2.postwar_social_prefix_scope to world_v2_postwar_projection_owner using(current_user='world_v2_postwar_projection_owner' and world_id=current_setting('econmind.postwar_projection_world',true)) with check(current_user='world_v2_postwar_projection_owner' and world_id=current_setting('econmind.postwar_projection_world',true));
 create policy postwar_social_prefix_scope_world on world_v2.postwar_social_prefix_scope as restrictive to world_v2_postwar_projection_owner using(world_id=current_setting('econmind.postwar_projection_world',true)) with check(world_id=current_setting('econmind.postwar_projection_world',true));
 create trigger postwar_social_prefix_scope_immutable before update or delete on world_v2.postwar_social_prefix_scope for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger postwar_social_prefix_scope_truncate before truncate on world_v2.postwar_social_prefix_scope for each statement execute function world_v2.reject_authoritative_history_mutation();`);
  const canonicalSql = fs
    .readFileSync(
      new URL(
        '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
        import.meta.url,
      ),
      'utf8',
    )
    .split('create or replace function world_v2.authoritative_sha256')[0];
  await admin.query(canonicalSql);
  const a = '1'.repeat(64),
    rel = '2'.repeat(64),
    pn = '3'.repeat(64),
    bundle = '4'.repeat(64);
  const permit = 'ADMISSION_' + pn.toUpperCase();
  await admin.query('insert into world_v2.world_head values($1,0,0)', [world]);
  await admin.query(
    "insert into world_v2.opening_seed values($1,$2,$3,'CHUNKED',null,$4,0)",
    [world, seed, fp, replay],
  );
  await admin.query(
    'insert into world_v2.opening_seed_simulation_source values($1,$2,$3,$4,10)',
    [world, fp, a, rel],
  );
  await admin.query(
    "insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,'world-v2-foundation-1',$5,clock_timestamp())",
    [world, permit, seed, fp, replay],
  );
  await admin.query(
    "insert into world_v2.runtime_admission_publication_permit values('TEST_AUTH',$1,$2,$3,$4,'world-v2-foundation-1',$5,$6,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour')",
    [pn, world, seed, fp, replay, bundle],
  );
  const source = fs.readFileSync(
      new URL(
        '../../database/proposals/postwar-finance-social-source-publication.sql',
        import.meta.url,
      ),
      'utf8',
    ),
    helper = fs.readFileSync(
      new URL(
        '../../database/proposals/postwar-finance-social-chunked-opening-header.sql',
        import.meta.url,
      ),
      'utf8',
    );
  const finance = await open('fixture_finance_publisher'),
    social = await open('fixture_social_publisher'),
    reader = await open('fixture_finance_reader'),
    socialReader = await open('fixture_social_reader'),
    rogue = await open('fixture_rogue');
  await socialReader.query('set role world_v2_social_source_reader');
  const pFinance =
      'select * from world_v2.publish_postwar_finance_source_bounded($1)',
    pSocial =
      'select * from world_v2.publish_postwar_social_source_bounded($1)';
  // Exact original source: this test ONLY demonstrates NULL three-valued
  // logic, without making a real source or committing any publication.
  await admin.query(source);
  await social.query('begin');
  assert.equal(
    (await social.query(pSocial, [docs[0].derivedText])).rows.length,
    1,
  );
  await social.query('rollback');
  console.log('TEST_ONLY_ORIGINAL_NULL_RAW_SHA_BYPASS_REPRODUCED');
  // Replace only this owned disposable fixture's three original functions.
  await admin.query(
    'drop function world_v2.publish_postwar_social_source_bounded(text);drop function world_v2.publish_postwar_finance_source_bounded(text);drop function world_v2.verify_postwar_finance_social_publication(text,text)',
  );
  await admin.query(renderPostwarFinanceSocialChunked(source, helper));
  await admin.query(
    'revoke create on schema world_v2 from world_v2_finance_budget_source_owner,world_v2_social_source_owner',
  );
  await root.query(
    'grant world_v2_finance_budget_source_owner,world_v2_social_source_owner to postgres with inherit false',
  );
  // Missing manifest cannot produce a legitimate source.
  await assert.rejects(social.query(pSocial, [docs[0].derivedText]));
  await admin.query(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2,$3,$4,125315740,60,$5,$6,10)',
    [world, fp, digest, replaySha, a, rel],
  );
  const tampered = {
    ...JSON.parse(docs[0].derivedText),
    canonicalSeedSha256: '0'.repeat(64),
  };
  await assert.rejects(finance.query(pFinance, [JSON.stringify(tampered)]), {
    code: '23514',
  });
  const fRows = [],
    sRows = [];
  for (const doc of docs) {
    const f = (await finance.query(pFinance, [doc.derivedText])).rows,
      sr = (await social.query(pSocial, [doc.derivedText])).rows;
    assert.equal(f.length, 1);
    assert.equal(sr.length, 1);
    fRows.push(f[0]);
    sRows.push(sr[0]);
  }
  assert.equal(new Set(fRows.map((x) => x.source_ref)).size, 70);
  assert.equal(new Set(sRows.map((x) => x.source_ref)).size, 70);
  assert.deepEqual(
    (await finance.query(pFinance, [docs[0].derivedText])).rows,
    [fRows[0]],
  );
  assert.deepEqual((await social.query(pSocial, [docs[0].derivedText])).rows, [
    sRows[0],
  ]);
  await admin.query('set role world_v2_finance_budget_source_owner');
  const fRead = (
    await admin.query(
      'select * from world_v2.finance_budget_capacity_original order by country_id',
    )
  ).rows;
  const mixed = (
    await admin.query(
      'select * from world_v2.finance_budget_mixed_social_original order by country_id',
    )
  ).rows;
  assert.equal(fRead.length, 70);
  assert.equal(mixed.length, 70);
  for (let i = 0; i < 70; i++) {
    assert.equal(hash(fRead[i].source_text), fRows[i].source_sha256);
    assert.equal(
      fRead[i].source_ref ?? fRead[i].capacity_ref,
      fRows[i].source_ref,
    );
    assert.equal(hash(mixed[i].source_text), mixed[i].source_sha256);
    assert.equal(hash(mixed[i].scope_document), mixed[i].scope_sha256);
    assert.deepEqual(
      JSON.parse(mixed[i].scope_document),
      JSON.parse(docs[i].derivedText).scope,
    );
    const expected = {
      ...JSON.parse(docs[i].derivedText).capacity,
      admissionRef: permit,
    };
    assert.deepEqual(JSON.parse(fRead[i].source_text), expected);
  }
  await assert.rejects(
    admin.query('select * from world_v2.opening_seed_payload_manifest'),
    { code: '42501' },
  );
  await admin.query('reset role;set role world_v2_social_source_owner');
  const sr = (
    await admin.query(
      'select * from world_v2.social_operating_source_registration order by country_id',
    )
  ).rows;
  assert.equal(sr.length, 70);
  for (let i = 0; i < 70; i++)
    assert.equal(sr[i].registration_ref, sRows[i].source_ref);
  await assert.rejects(
    admin.query('select * from world_v2.opening_seed_payload_manifest'),
    { code: '42501' },
  );
  await admin.query('reset role');
  const startup =
    'select * from world_v2.lock_social_startup_seed_header($1,$2)';
  // Prove the original header returns NULL despite a genuine bounded source
  // registration in this disposable fixture, then install original-owner splice.
  assert.equal(
    (await socialReader.query(startup, [world, docs[0].countryId])).rows[0]
      .canonical_seed_sha256,
    null,
  );
  await root.query(
    'grant world_v2_social_source_owner to postgres with inherit true',
  );
  await admin.query(
    'drop function world_v2.lock_social_startup_seed_header(text,text)',
  );
  await admin.query(renderPostwarSocialStartupChunked(originalStartup));
  await root.query(
    'grant world_v2_social_source_owner to postgres with inherit false',
  );
  for (const doc of docs) {
    const startupRows = (
      await socialReader.query(startup, [world, doc.countryId])
    ).rows;
    assert.equal(startupRows.length, 1);
    assert.equal(startupRows[0].canonical_seed_sha256, digest);
    assert.equal(startupRows[0].seed_fingerprint, fp);
    assert.equal(startupRows[0].admission_ref, permit);
  }
  await assert.rejects(social.query(startup, [world, docs[0].countryId]), {
    code: '42501',
  });
  await assert.rejects(
    socialReader.query(
      'select world_v2.finance_social_exact_chunked_opening_sha($1,$2)',
      [world, fp],
    ),
    { code: '42501' },
  );
  console.log(
    'TEST_ONLY_PG17_SOCIAL_COLD_STARTUP_ALL_70_EXACT_CHUNKED_HEADER_PASS',
  );
  await assert.rejects(finance.query(pSocial, [docs[0].derivedText]), {
    code: '42501',
  });
  await assert.rejects(social.query(pFinance, [docs[0].derivedText]), {
    code: '42501',
  });
  await assert.rejects(reader.query(pFinance, [docs[0].derivedText]), {
    code: '42501',
  });
  await assert.rejects(rogue.query(pFinance, [docs[0].derivedText]), {
    code: '42501',
  });
  for (const c of [finance, social, reader, rogue]) {
    await assert.rejects(
      c.query(
        'select world_v2.finance_social_exact_chunked_opening_sha($1,$2)',
        [world, fp],
      ),
      { code: '42501' },
    );
    await assert.rejects(
      c.query('select * from world_v2.opening_seed_payload_manifest'),
      { code: '42501' },
    );
  }
  // The H0 projection metadata in this isolated fixture is a synthetic
  // TEST_ONLY binding to the actual source digest, not a production document.
  const sample = JSON.parse(docs[0].derivedText);
  await admin.query(
    "insert into world_v2.postwar_office_projection_document values('TEST_SOCIAL_H0',$1,$2,'SOCIAL',$3,$4,$5,$6,$7,$8,$9,0,0)",
    [
      world,
      docs[0].countryId,
      seed,
      fp,
      permit,
      bundle,
      digest,
      sample.operatingSourceId,
      sample.operatingSourcePayloadHash,
    ],
  );
  const prepStart =
    'create function world_v2.prepare_postwar_social_prefix_scopes(';
  const prepEnd = '-- Check actual typed Social effects';
  await admin.query(definitions(prefixSource, prepStart, prepEnd));
  await admin.query(
    'revoke all on function world_v2.prepare_postwar_social_prefix_scopes(text) from public',
  );
  await admin.query('set role world_v2_postwar_projection_owner');
  await assert.rejects(
    admin.query('select world_v2.prepare_postwar_social_prefix_scopes($1)', [
      world,
    ]),
    { code: '23514' },
  );
  await admin.query('reset role');
  console.log(
    'TEST_ONLY_ORIGINAL_SOCIAL_PREFIX_CHUNKED_STORED_SOURCE_REJECTION_REPRODUCED',
  );
  await root.query(
    'grant world_v2_finance_budget_source_owner to postgres with inherit true',
  );
  await admin.query(
    'drop function world_v2.prepare_postwar_social_prefix_scopes(text)',
  );
  // Renderer pins the actual original file. Install only the exact bridge
  // and exact target function in this disposable source-focused fixture.
  const prefixRendered = renderPostwarSocialPrefixChunked(
    prefixSource,
    prefixBridge,
  );
  await admin.query(prefixBridge);
  await admin.query(definitions(prefixRendered, prepStart, prepEnd));
  await admin.query(
    'revoke all on function world_v2.prepare_postwar_social_prefix_scopes(text) from public',
  );
  await admin.query(`create function world_v2.fixture_call_prepare_social_prefix(p_world text) returns void language sql security definer set search_path=pg_catalog as $$select world_v2.prepare_postwar_social_prefix_scopes(p_world)$$;
 alter function world_v2.fixture_call_prepare_social_prefix(text) owner to world_v2_postwar_projection_owner;
 revoke all on function world_v2.fixture_call_prepare_social_prefix(text) from public;
 grant execute on function world_v2.fixture_call_prepare_social_prefix(text) to world_v2_postwar_projection_publisher;`);
  await admin.query(
    'revoke create on schema world_v2 from world_v2_postwar_projection_owner',
  );
  await root.query(
    'grant world_v2_finance_budget_source_owner,world_v2_postwar_projection_owner to postgres with inherit false',
  );
  const projection = await open('fixture_projection_publisher');
  const sealStarted = Date.now();
  await projection.query(
    'select world_v2.fixture_call_prepare_social_prefix($1)',
    [world],
  );
  console.log(
    'TEST_ONLY_SOCIAL_PREFIX_COLD_SEAL_MILLISECONDS',
    Date.now() - sealStarted,
  );
  await projection.query(
    'select world_v2.fixture_call_prepare_social_prefix($1)',
    [world],
  );
  await assert.rejects(
    projection.query(
      'select * from world_v2.finance_budget_mixed_social_original',
    ),
    { code: '42501' },
  );
  await assert.rejects(
    projection.query(
      'select * from world_v2.read_social_prefix_compact_scope_for_projection($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        world,
        docs[0].countryId,
        fp,
        permit,
        bundle,
        digest,
        sample.operatingSourceId,
        sample.operatingSourcePayloadHash,
      ],
    ),
    { code: '42501' },
  );
  await admin.query('set role world_v2_postwar_projection_owner');
  await admin.query(
    "select set_config('econmind.postwar_projection_world',$1,false)",
    [world],
  );
  const scopes = (
    await admin.query(
      'select * from world_v2.postwar_social_prefix_scope order by country_id',
    )
  ).rows;
  assert.equal(scopes.length, 70);
  for (let i = 0; i < 70; i++) {
    assert.equal(scopes[i].scope_document, mixed[i].scope_document);
    assert.equal(scopes[i].scope_sha256, mixed[i].scope_sha256);
    assert.deepEqual(
      JSON.parse(scopes[i].scope_document),
      JSON.parse(docs[i].derivedText).scope,
    );
  }
  await assert.rejects(
    admin.query('select * from world_v2.finance_budget_mixed_social_original'),
    { code: '42501' },
  );
  await assert.rejects(
    admin.query('select * from world_v2.opening_seed_payload_manifest'),
    { code: '42501' },
  );
  await admin.query('reset role');
  await admin.query('set role world_v2_finance_budget_source_owner');
  await assert.rejects(
    admin.query(
      "update world_v2.finance_budget_mixed_social_original set scope_document=scope_document where country_id='COUNTRY_01'",
    ),
    { code: '42501' },
  );
  await admin.query(
    'alter table world_v2.finance_budget_mixed_social_original disable trigger budget_mixed_original_immutable',
  );
  await admin.query('reset role');
  await assert.rejects(
    projection.query('select world_v2.fixture_call_prepare_social_prefix($1)', [
      world,
    ]),
    { code: '23514' },
  );
  await admin.query('set role world_v2_finance_budget_source_owner');
  await admin.query(
    'alter table world_v2.finance_budget_mixed_social_original enable trigger budget_mixed_original_immutable',
  );
  await admin.query('reset role');
  console.log(
    'TEST_ONLY_PG17_REAL_70_SOCIAL_PREFIX_SCOPES_BYTE_MATCH_IDEMPOTENCE_NO_RAW_PASS',
  );
  const licenceDocs = JSON.parse(
    fs.readFileSync(process.env.SOCIAL_LICENCE_FIXTURE_COUNTRIES, 'utf8'),
  );
  const licencePins = fs.readFileSync(
    new URL(
      '../../config/postwar-genesis/social-employment-creation-chunked-pins.v1.json',
      import.meta.url,
    ),
    'utf8',
  );
  assert.equal(licenceDocs.length, 70);
  const licenceSource = fs.readFileSync(
    new URL(
      '../../database/proposals/postwar-social-employment-creation.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await root.query(
    'grant world_v2_postwar_projection_owner to postgres with inherit true',
  );
  await admin.query(
    'grant create on schema world_v2 to world_v2_postwar_projection_owner',
  );
  await admin.query(
    definitions(
      licenceSource,
      'create table world_v2.postwar_social_employment_creation_licence(',
      '-- Offline controlled publication only',
    ),
  );
  const originalStart =
    'create function world_v2.prepare_postwar_social_employment_creation_licences(';
  const boundedStart =
    'create function world_v2.prepare_postwar_social_employment_creation_licences_bounded(';
  const originalEnd = '\n-- Private source/effect validation';
  await admin.query(definitions(licenceSource, originalStart, originalEnd));
  await admin.query(
    'revoke all on function world_v2.prepare_postwar_social_employment_creation_licences(text) from public;grant execute on function world_v2.prepare_postwar_social_employment_creation_licences(text) to world_v2_postwar_projection_publisher',
  );
  await assert.rejects(
    projection.query(
      'select world_v2.prepare_postwar_social_employment_creation_licences($1)',
      [world],
    ),
    { code: '23514' },
  );
  console.log('TEST_ONLY_ORIGINAL_SOCIAL_LICENCE_CHUNKED_REJECTION_REPRODUCED');
  const rendered = renderPostwarSocialLicenceChunked(
    licenceSource,
    licencePins,
  );
  await admin.query(definitions(rendered, boundedStart, originalEnd));
  await admin.query(
    'revoke create on schema world_v2 from world_v2_postwar_projection_owner',
  );
  await root.query(
    'grant world_v2_postwar_projection_owner to postgres with inherit false',
  );
  const publishLicence =
    'select world_v2.prepare_postwar_social_employment_creation_licences_bounded($1,$2,$3) as n';
  const fixtureCountry = licenceDocs.find((d) => d.licences.length > 0);
  assert.ok(fixtureCountry);
  await assert.rejects(
    projection.query(publishLicence, [
      world,
      fixtureCountry.countryId,
      fixtureCountry.text + ' ',
    ]),
    { code: '23514' },
  );
  await assert.rejects(
    projection.query(publishLicence, [
      world,
      fixtureCountry.countryId === 'COUNTRY_01' ? 'COUNTRY_02' : 'COUNTRY_01',
      fixtureCountry.text,
    ]),
    { code: '23514' },
  );
  await assert.rejects(
    rogue.query(publishLicence, [
      world,
      fixtureCountry.countryId,
      fixtureCountry.text,
    ]),
    { code: '42501' },
  );
  let count = 0;
  for (const d of licenceDocs) {
    const result = (
      await projection.query(publishLicence, [world, d.countryId, d.text])
    ).rows[0].n;
    assert.equal(result, d.licences.length);
    count += result;
  }
  assert.equal(count, 122);
  assert.equal(
    (
      await projection.query(publishLicence, [
        world,
        fixtureCountry.countryId,
        fixtureCountry.text,
      ])
    ).rows[0].n,
    fixtureCountry.licences.length,
  );
  await admin.query('set role world_v2_postwar_projection_owner');
  await admin.query(
    "select set_config('econmind.postwar_projection_world',$1,false)",
    [world],
  );
  const actualLicences = (
    await admin.query(
      'select * from world_v2.postwar_social_employment_creation_licence order by country_id,licence_ref',
    )
  ).rows;
  assert.equal(actualLicences.length, 122);
  const expected = new Map(
    licenceDocs.flatMap((d) =>
      d.licences.map((x) => [d.countryId + ':' + x.id, x]),
    ),
  );
  for (const row of actualLicences) {
    const x = expected.get(row.country_id + ':' + row.licence_ref);
    assert.ok(x);
    assert.equal(row.canonical_licence, x.canonical);
    assert.equal(row.licence_sha256, x.sha256);
  }
  await admin.query('reset role');
  await assert.rejects(
    projection.query(
      'select * from world_v2.postwar_social_employment_creation_licence',
    ),
    { code: '42501' },
  );
  console.log(
    'TEST_ONLY_PG17_REAL_70_COUNTRIES_122_T0_SOCIAL_LICENCES_BYTE_MATCH_NO_RAW_ACL_PASS',
  );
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
  await assert.rejects(finance.query(pFinance, [docs[0].derivedText]), {
    code: '23514',
  });
  await assert.rejects(social.query(pSocial, [docs[0].derivedText]), {
    code: '23514',
  });
  await assert.rejects(
    socialReader.query(startup, [world, docs[0].countryId]),
    { code: '23514' },
  );
  await assert.rejects(
    projection.query('select world_v2.fixture_call_prepare_social_prefix($1)', [
      world,
    ]),
    { code: '23514' },
  );
  await assert.rejects(
    projection.query(publishLicence, [
      world,
      fixtureCountry.countryId,
      fixtureCountry.text,
    ]),
    { code: '23514' },
  );
  console.log(
    'TEST_ONLY_PG17_REAL_FINANCE_SOCIAL_70_CAPACITY_MIXED_REGISTRATION_EXACT_ACL_NULL_BYPASS_REPAIR_PASS',
  );
} finally {
  await Promise.allSettled(sessions.map((c) => c.end()));
}
