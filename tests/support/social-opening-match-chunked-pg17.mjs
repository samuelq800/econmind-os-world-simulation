// Real PG17 candidate render, actual repository grant body, synthetic source.
// Test only; no production data, accounts, protected dispatch or season start.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import {
  renderSocialOpeningMatchPublisher,
  deriveSocialDayZeroMatchProof,
} from '../../database/proposals/helpers/render-social-opening-match-chunked.mjs';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const port = Number(process.env.FIXTURE_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const conn = (user, database = 'postgres') =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database,
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
const world = 'WORLD_FIXTURE',
  seedId = 'SEED_FIXTURE',
  source = 'SOURCE_FIXTURE',
  sourceHash = 'sha256:' + 'a'.repeat(64),
  admission = 'ADMISSION_' + 'B'.repeat(64);
const countries = Array.from({ length: 70 }, (_, i) => ({
  countryId: 'COUNTRY_' + String(i + 1).padStart(2, '0'),
  validationReadFacts: { facts: { boundary: { dayIndex: '0' } } },
  minimumWage: { validUntilDayIndex: '1' },
  state: { servicePools: [{ ruleVersion: 'SOCIAL_JOB_MATCH_RULE_V1' }] },
}));
const rootSeed = {
  worldId: world,
  seedId,
  sources: [
    {
      sourceId: source,
      payloadHash: sourceHash,
      canonicalPayload: JSON.stringify({
        schemaVersion: 'postwar-operating-genesis-seed-source-v1',
        carrier: { socialEmployment: { countries } },
      }),
    },
  ],
};
const seed = JSON.stringify(rootSeed),
  fp = 'sha256:' + sha('SHA-256\n' + seed),
  canonicalSha256 = sha(seed);
assert.equal(
  deriveSocialDayZeroMatchProof(seed, { canonicalSha256, seedFingerprint: fp })
    .countryCount,
  70,
);
const invalid = structuredClone(rootSeed);
const bad = JSON.parse(invalid.sources[0].canonicalPayload);
bad.carrier.socialEmployment.countries[0].minimumWage.validUntilDayIndex = '2';
invalid.sources[0].canonicalPayload = JSON.stringify(bad);
const badSeed = JSON.stringify(invalid);
assert.throws(
  () =>
    deriveSocialDayZeroMatchProof(badSeed, {
      canonicalSha256: sha(badSeed),
      seedFingerprint: 'sha256:' + sha('SHA-256\n' + badSeed),
    }),
  /ACTUAL_DAY_ZERO_RULE/,
);
assert.throws(
  () =>
    deriveSocialDayZeroMatchProof(seed, {
      canonicalSha256: '0'.repeat(64),
      seedFingerprint: fp,
    }),
  /CANONICAL_SOURCE_DIGEST/,
);
const root = conn('postgres');
await root.connect();
let admin, publisher;
try {
  const c = (
    await root.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(c.n, 'econmind_continuous_disposable');
  assert.equal(c.host, '127.0.0.1');
  assert.match(c.v, /PostgreSQL 17\./);
  await root.query('create database social_match_chunked_fixture');
  admin = conn('postgres', 'social_match_chunked_fixture');
  await admin.connect();
  await admin.query(`
 create schema world_v2;
 do $$declare n text;begin foreach n in array array['anon','authenticated','service_role','world_v2_social_source_owner','world_v2_social_source_publisher','world_v2_social_source_reader'] loop if not exists(select from pg_roles where rolname=n) then execute format('create role %I nologin',n);end if;end loop;end$$;
 create role social_chunked_publisher_fixture login noinherit password 'fixture-only-password';
 grant world_v2_social_source_publisher to social_chunked_publisher_fixture with set true,inherit false;
 grant usage on schema world_v2 to world_v2_social_source_publisher,world_v2_social_source_reader,social_chunked_publisher_fixture;
 grant usage,create on schema world_v2 to world_v2_social_source_owner;
 grant world_v2_social_source_owner to postgres with set true,inherit false;
 create table world_v2.runtime_opening_admission(world_id text,admission_ref text);
 create table world_v2.social_operating_source_registration(world_id text,country_id text,registration_ref text,admission_ref text,seed_fingerprint text,source_id text,source_payload_hash text);
 create table world_v2.social_operating_source_revocation(registration_ref text);
 create table world_v2.opening_seed(world_id text,seed_id text,seed_fingerprint text,payload_storage text,canonical_payload text);
 create table world_v2.social_operating_match_publisher(world_id text,country_id text,grant_ref text,registration_ref text,admission_ref text,issuer_role name,actor_id text,auth_subject uuid,rule_version text,valid_from_day bigint check(valid_from_day=0),valid_until_day bigint check(valid_until_day=1),revision bigint,primary key(world_id,country_id));
 create table world_v2.opening_social_registration_index(world_id text,country_id text,source_id text,source_payload_hash text);
 create table world_v2.opening_seed_payload_manifest(world_id text,seed_fingerprint text,canonical_sha256 text);
 create table world_v2.opening_seed_derivative_manifest(world_id text,kind text,canonical_sha256 text,derivative_sha256 text,record_count int,derivative_payload text,expected_rows jsonb);
 alter table world_v2.social_operating_source_registration owner to world_v2_social_source_owner;
 alter table world_v2.social_operating_source_revocation owner to world_v2_social_source_owner;
 alter table world_v2.social_operating_match_publisher owner to world_v2_social_source_owner;
 grant select on world_v2.opening_seed,world_v2.runtime_opening_admission to world_v2_social_source_owner;
 create function world_v2.social_source_admission(p_world text) returns world_v2.runtime_opening_admission language sql security definer as $$select * from world_v2.runtime_opening_admission where world_id=p_world$$;
 `);
  // The actual #265 reviewed helper is prerequisite at installation. For this
  // isolated integration fixture replicate its exact roster/manifest contract
  // without cross-owner grants (the actual separate #265 tests exercise it).
  await admin.query(`
 create function world_v2.read_opening_social_roster_v2(p_world text,p_fingerprint text)
 returns table(country_id text,source_id text,source_payload_hash text) language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $$
 begin return query select i.country_id,i.source_id,i.source_payload_hash from world_v2.opening_social_registration_index i where i.world_id=p_world order by i.country_id collate "C";end$$;
 revoke all on function world_v2.read_opening_social_roster_v2(text,text) from public;
 grant execute on function world_v2.read_opening_social_roster_v2(text,text) to world_v2_social_source_owner;
 `);
  const originalSql = readFileSync(
    new URL(
      '../../database/proposals/social-operating-match-publisher.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const def = originalSql.slice(
    originalSql.indexOf(
      'create function world_v2.register_social_operating_match_publisher',
    ),
    originalSql.indexOf(
      'alter function world_v2.register_social_operating_match_publisher',
    ),
  );
  await admin.query('set role world_v2_social_source_owner');
  await admin.query(def);
  await admin.query(
    'revoke all on function world_v2.register_social_operating_match_publisher(text,text) from public; grant execute on function world_v2.register_social_operating_match_publisher(text,text) to world_v2_social_source_publisher; reset role',
  );
  const original = (
    await admin.query(
      "select pg_get_functiondef('world_v2.register_social_operating_match_publisher(text,text)'::regprocedure) body",
    )
  ).rows[0].body;
  assert.throws(
    () =>
      renderSocialOpeningMatchPublisher({
        definition: original,
        approvedDefinitionSha256: '0'.repeat(64),
        seed,
        canonicalSha256,
        seedFingerprint: fp,
      }),
    /EXACT_REVIEWED_DEFINITION/,
  );
  const rendered = renderSocialOpeningMatchPublisher({
    definition: original,
    approvedDefinitionSha256: sha(original),
    seed,
    canonicalSha256,
    seedFingerprint: fp,
  });
  assert.equal(rendered.proof.validUntilDay, 1);
  await admin.query('set role world_v2_social_source_owner');
  await admin.query(rendered.definition);
  await admin.query(
    'reset role; revoke create on schema world_v2 from world_v2_social_source_owner; revoke world_v2_social_source_owner from postgres',
  );
  await admin.query(
    'insert into world_v2.runtime_opening_admission values($1,$2)',
    [world, admission],
  );
  await admin.query(
    "insert into world_v2.opening_seed values($1,$2,$3,'CHUNKED',null)",
    [world, seedId, fp],
  );
  for (const c of countries)
    await admin.query(
      'insert into world_v2.social_operating_source_registration values($1,$2,$3,$4,$5,$6,$7)',
      [
        world,
        c.countryId,
        'REG_' + c.countryId,
        admission,
        fp,
        source,
        sourceHash,
      ],
    );
  for (const c of countries.slice(0, 69))
    await admin.query(
      'insert into world_v2.opening_social_registration_index values($1,$2,$3,$4)',
      [world, c.countryId, source, sourceHash],
    );
  publisher = conn(
    'social_chunked_publisher_fixture',
    'social_match_chunked_fixture',
  );
  await publisher.connect();
  const issue = (c) =>
    publisher.query(
      'select (world_v2.register_social_operating_match_publisher($1,$2)).*',
      [world, c],
    );
  await assert.rejects(issue('COUNTRY_01'), { code: '42501' });
  await publisher.query('set role world_v2_social_source_publisher');
  await assert.rejects(
    issue('COUNTRY_01'),
    /SOCIAL_MATCH_CHUNKED_ORIGINAL_DAY_ZERO_ROSTER_REQUIRED/,
  );
  await admin.query(
    'insert into world_v2.opening_social_registration_index values($1,$2,$3,$4)',
    [world, 'COUNTRY_70', source, sourceHash],
  );
  const grant = (await issue('COUNTRY_01')).rows[0];
  assert.equal(grant.valid_from_day, '0');
  assert.equal(grant.valid_until_day, '1');
  assert.equal((await issue('COUNTRY_01')).rows[0].grant_ref, grant.grant_ref);
  await assert.rejects(
    publisher.query('select * from world_v2.opening_social_registration_index'),
    { code: '42501' },
  );
  await admin.query(
    "update world_v2.opening_social_registration_index set source_payload_hash=$1 where country_id='COUNTRY_70'",
    ['sha256:' + 'c'.repeat(64)],
  );
  await assert.rejects(
    issue('COUNTRY_02'),
    /SOCIAL_MATCH_CHUNKED_ORIGINAL_DAY_ZERO_ROSTER_REQUIRED/,
  );
  await admin.query(
    "update world_v2.opening_social_registration_index set source_payload_hash=$1 where country_id='COUNTRY_70'",
    [sourceHash],
  );
  await admin.query(
    "insert into world_v2.social_operating_source_revocation values('REG_COUNTRY_02')",
  );
  await assert.rejects(issue('COUNTRY_02'), /SOCIAL_MATCH_SOURCE_REVOKED/);
  assert.equal(
    (
      await admin.query(
        'select count(*) n from world_v2.social_operating_match_publisher',
      )
    ).rows[0].n,
    '1',
  );
  // Existing INLINE behavior remains the original exact SQL, unchanged.
  await admin.query(
    "update world_v2.opening_seed set payload_storage='INLINE',canonical_payload=$1",
    [seed],
  );
  const inline = (await issue('COUNTRY_03')).rows[0];
  assert.equal(inline.valid_until_day, '1');
  console.log(
    'TEST_ONLY_PG17_CHUNKED_SOCIAL_ORIGINAL_DAY_ZERO_GRANT_SCOPE_REPLAY_INLINE_PASS',
  );
} finally {
  await publisher?.end();
  await admin?.end();
  await root.end();
}
