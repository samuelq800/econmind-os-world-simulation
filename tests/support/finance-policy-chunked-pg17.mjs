// Actual existing bounded publishers, only isolated PG17 synthetic admissions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { renderPostwarFinanceSocialChunked } from '../../database/proposals/helpers/render-postwar-finance-social-chunked.mjs';
import { renderPostwarFinancePolicyChunked } from '../../database/proposals/helpers/render-postwar-finance-policy-chunked.mjs';
const host = '127.0.0.1',
  port = Number(process.env.FIXTURE_PORT),
  password = 'disposable-finance-social-fixture';
assert.equal(port, 55498);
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
  assert.equal(check.cluster, 'econmind_finance_policy_chunked_disposable');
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
  for (const line of capacitySql
    .split('\n')
    .filter((x) => x.startsWith('create trigger budget_capacity_')))
    await admin.query(line);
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

  // Original approved rule publisher; all envelopes/periods below are explicit TEST_ONLY.
  const normative =
    '6152e2c87a5545e1c354c8a6dbe8b948bbfcb3d396ef54624d9326d0bc1b8385';
  const policySource = fs.readFileSync(
    new URL(
      '../../database/proposals/finance-budget-custody.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const start = 'create function world_v2.publish_finance_budget_policy(',
    end = 'create function world_v2.revoke_finance_budget_policy(';
  await root.query(
    'grant world_v2_finance_budget_source_owner to postgres with inherit true',
  );
  await admin.query(
    'grant create on schema world_v2 to world_v2_finance_budget_source_owner',
  );
  await admin.query(
    definitions(
      policySource,
      'create table world_v2.finance_budget_policy_original(',
      'grant select on world_v2.world_head',
    ),
  );
  await admin.query(
    policySource
      .split('\n')
      .filter(
        (x) =>
          x.startsWith('create trigger budget_policy_') ||
          x.startsWith('create trigger budget_revocation_'),
      )
      .join('\n'),
  );
  await admin.query(definitions(policySource, start, end));
  const fn =
    'world_v2.publish_finance_budget_policy(text,text,text,text,text,text)';
  await admin.query(
    'revoke all on function ' +
      fn +
      ' from public;grant execute on function ' +
      fn +
      ' to world_v2_finance_budget_source_publisher',
  );
  const args = (i, patch = {}) => {
    const cap = JSON.parse(docs[i].derivedText).capacity;
    const policy = {
      schemaVersion: 'finance-native-budget-policy-v1',
      ruleRef: 'FINANCE_ORDINARY_SELF_ADMINISTRATION_FULL_V1',
      worldId: world,
      countryId: cap.countryId,
      governmentEntityId: cap.governmentEntityId,
      currency: cap.treasury.assetAccount.currency,
      requestingOfficeId: 'FINANCE',
      programmeOwnerOfficeId: 'FINANCE',
      classification: 'ORDINARY_DEPARTMENTAL',
      funding: 'FULL_UNCONDITIONAL',
      requiredApprovalOffices: ['FINANCE'],
      sourceDocumentSHA256: 'sha256:' + normative,
      normativeUnits: [
        'FINANCE-U0247',
        'FINANCE-U0252',
        'FINANCE-U0265',
        'FINANCE-U0295',
      ],
      envelopeRef: 'TEST_ONLY_ENVELOPE_' + i,
      effectivePeriodRef: 'TEST_ONLY_PERIOD',
      validFromSimTime: '0',
      validUntilSimTime: '1',
      ...patch,
    };
    return [
      'TEST_ONLY_POLICY_' + i,
      'TEST_ONLY_EXISTING_RULE_PUBLISHER',
      JSON.stringify(policy),
      fp,
      permit,
      normative,
    ];
  };
  const call =
    'select world_v2.publish_finance_budget_policy($1,$2,$3,$4,$5,$6) as ref';
  await assert.rejects(finance.query(call, args(0)), { code: 'P0002' });
  console.log(
    'TEST_ONLY_ORIGINAL_FINANCE_POLICY_CHUNKED_SOURCE_REJECTION_REPRODUCED',
  );
  await admin.query('drop function ' + fn);
  await admin.query(
    definitions(renderPostwarFinancePolicyChunked(policySource), start, end),
  );
  await admin.query(
    'revoke all on function ' +
      fn +
      ' from public;grant execute on function ' +
      fn +
      ' to world_v2_finance_budget_source_publisher',
  );
  await admin.query(
    'revoke create on schema world_v2 from world_v2_finance_budget_source_owner',
  );
  await root.query(
    'grant world_v2_finance_budget_source_owner to postgres with inherit false',
  );
  for (const [patch, label] of [
    [{ governmentEntityId: 'WRONG' }, 'government'],
    [{ currency: 'WRONG' }, 'currency'],
    [{ validUntilSimTime: '0' }, 'period'],
    [{ requiredApprovalOffices: null }, 'rule'],
    [{ schemaVersion: null }, 'null'],
  ]) {
    await assert.rejects(
      finance.query(call, args(0, patch)),
      { code: '23514' },
      label,
    );
  }
  for (let i = 0; i < 70; i++)
    assert.equal(
      (await finance.query(call, args(i))).rows[0].ref,
      'TEST_ONLY_POLICY_' + i,
    );
  assert.equal(
    (await finance.query(call, args(0))).rows[0].ref,
    'TEST_ONLY_POLICY_0',
  );
  await assert.rejects(reader.query(call, args(0)), { code: '42501' });
  await assert.rejects(rogue.query(call, args(0)), { code: '42501' });
  await assert.rejects(
    finance.query('select * from world_v2.finance_budget_capacity_original'),
    { code: '42501' },
  );
  await admin.query('set role world_v2_finance_budget_source_owner');
  const policies = (
    await admin.query(
      'select * from world_v2.finance_budget_policy_original order by country_id',
    )
  ).rows;
  assert.equal(policies.length, 70);
  for (let i = 0; i < 70; i++) {
    assert.equal(policies[i].policy_text, args(i)[2]);
    assert.equal(policies[i].policy_sha256, hash(args(i)[2]));
  }
  await admin.query(
    'insert into world_v2.finance_budget_capacity_revocation(capacity_ref,reason_ref)values($1,$2)',
    [fRead[0].capacity_ref, 'TEST_ONLY'],
  );
  await admin.query('reset role');
  await assert.rejects(finance.query(call, args(0)), { code: '23514' });
  console.log(
    'TEST_ONLY_PG17_REAL_70_FINANCE_CAPACITY_BOUND_POLICY_PUBLICATION_IDEMPOTENCE_NO_RAW_ACL_PASS',
  );
} finally {
  await Promise.allSettled(sessions.map((c) => c.end()));
}
