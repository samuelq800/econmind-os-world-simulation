// Disposable PG17 only; original publisher/reader under the two exact source
// representations. Every admission/role/transaction below is TEST_ONLY.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
import { renderPostwarDayOneFxChunked } from '../../database/proposals/helpers/render-postwar-day-one-fx-chunked.mjs';
const host = '127.0.0.1',
  port = Number(process.env.FIXTURE_PORT),
  password = 'disposable-fx-chunked-fixture';
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const hash = (x) => createHash('sha256').update(x).digest('hex');
const actual = fs.readFileSync(process.env.FX_FIXTURE_PUBLICATION_FILE, 'utf8');
assert.equal(
  hash(actual),
  '002f1a605c12157c87a8c62e9798c9fc7add7969aabbdb48f1c91ee35d9de8a6',
);
const d = JSON.parse(actual),
  world = d.worldId,
  seed = d.seedId,
  fp = d.seedFingerprint;
const replay =
  '{"domainRegistryVersion":"world-v2-registry-1","engineVersion":"world-v2-engine-foundation-1","eventSchemaVersion":"event-v1","modelVersion":"world-v2-foundation-1","numericPolicyVersion":"world-decimal-exact-or-reject-1","reducerRegistryVersion":"v07-reducer-registry-1","replaySchemaVersion":"replay-v1","worldSchemaVersion":"world-v2-schema-1"}';
const replaySha = hash(replay);
assert.equal(
  replaySha,
  'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc',
);
const inline = JSON.stringify({
  sources: Object.entries(d.retainedSources).map(([sourceId, payloadHash]) => ({
    sourceId,
    payloadHash,
  })),
});
const inlineDoc = JSON.stringify({ ...d, canonicalSeedSha256: hash(inline) });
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
  assert.equal(check.cluster, 'econmind_fx_chunked_disposable');
  assert.equal(check.host, host);
  assert.match(check.version, /PostgreSQL 17\./);
  await root.query(`create role postgres login noinherit createrole createdb bypassrls password 'disposable-fx-chunked-fixture';grant create on database postgres to postgres;
 create role anon;create role authenticated;create role service_role;
 create role world_v2_day_one_fx_source_owner nologin;create role world_v2_day_one_fx_source_publisher nologin;create role world_v2_day_one_fx_source_reader nologin;
 grant world_v2_day_one_fx_source_owner to postgres with admin option;grant world_v2_day_one_fx_source_owner to postgres with inherit true;
 create role fixture_fx_publisher login password 'disposable-fx-chunked-fixture';create role fixture_fx_reader login password 'disposable-fx-chunked-fixture';create role fixture_fx_rogue login password 'disposable-fx-chunked-fixture';
 grant world_v2_day_one_fx_source_publisher to fixture_fx_publisher;grant world_v2_day_one_fx_source_reader to fixture_fx_reader;`);
  const admin = await open('postgres');
  await admin.query(`create schema world_v2;
 grant usage on schema world_v2 to world_v2_day_one_fx_source_owner,fixture_fx_rogue;
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.opening_seed(world_id text primary key,seed_id text,seed_fingerprint text,payload_storage text,canonical_payload text,replay_binding text,opening_world_version bigint,unique(world_id,seed_fingerprint));
 create table world_v2.opening_seed_payload_manifest(world_id text,seed_fingerprint text,canonical_sha256 text,replay_sha256 text,canonical_bytes bigint,chunk_count int,authorization_manifest_sha256 text,release_manifest_sha256 text,native_run_id bigint);
 create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_manifest_sha256 text,release_manifest_sha256 text,native_run_id bigint);
 create table world_v2.runtime_opening_admission(world_id text primary key,admission_ref text unique,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.runtime_admission_publication_permit(authorization_id text primary key,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 create table world_v2.current_commit_authorization(world_id text,authorization_version text);
 create table world_v2.runtime_read_seat(world_id text);
 create table world_v2.projection_entitlement(world_id text,active boolean);
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable fixture' using errcode='55000';end$$;
 create trigger opening_seed_is_immutable before update or delete on world_v2.opening_seed for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_simulation_immutable before update or delete on world_v2.opening_seed_simulation_source for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_simulation_no_truncate before truncate on world_v2.opening_seed_simulation_source for each statement execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_seed_payload_manifest_no_truncate before truncate on world_v2.opening_seed_payload_manifest for each statement execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_seed_payload_manifest_immutable before update or delete on world_v2.opening_seed_payload_manifest for each row execute function world_v2.reject_authoritative_history_mutation();
 alter table world_v2.opening_seed_payload_manifest enable row level security;
 alter table world_v2.opening_seed_payload_manifest force row level security;
 revoke all on world_v2.opening_seed_payload_manifest from public,anon,authenticated,service_role;`);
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
    pn = '3'.repeat(64);
  await admin.query('insert into world_v2.world_head values($1,0,0)', [world]);
  await admin.query(
    "insert into world_v2.opening_seed values($1,$2,$3,'INLINE',$4,$5,0)",
    [world, seed, fp, inline, replay],
  );
  await admin.query(
    'insert into world_v2.opening_seed_simulation_source values($1,$2,$3,$4,10)',
    [world, fp, a, rel],
  );
  const permit = 'ADMISSION_' + pn.toUpperCase();
  await admin.query(
    "insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,'world-v2-foundation-1',$5,clock_timestamp())",
    [world, permit, seed, fp, replay],
  );
  await admin.query(
    "insert into world_v2.runtime_admission_publication_permit values('TEST_AUTH',$1,$2,$3,$4,'world-v2-foundation-1',$5,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour')",
    [pn, world, seed, fp, replay],
  );
  const orig = fs.readFileSync(
      new URL(
        '../../database/proposals/postwar-day-one-fx-custody.sql',
        import.meta.url,
      ),
      'utf8',
    ),
    helper = fs.readFileSync(
      new URL(
        '../../database/proposals/postwar-day-one-fx-chunked-source-proof.sql',
        import.meta.url,
      ),
      'utf8',
    );
  await admin.query(renderPostwarDayOneFxChunked(orig, helper));
  await root.query(
    'grant world_v2_day_one_fx_source_owner to postgres with inherit false',
  );
  const publisher = await open('fixture_fx_publisher'),
    reader = await open('fixture_fx_reader'),
    rogue = await open('fixture_fx_rogue');
  const publish =
    'select * from world_v2.publish_postwar_day_one_fx_originals($1)';
  const read =
    'select * from world_v2.lock_postwar_day_one_fx_original($1,$2,$3,$4,clock_timestamp())';
  // Exercise preserved old INLINE branch with a deliberately synthetic
  // smaller opening representation in the disposable transaction only.
  await publisher.query('begin');
  assert.equal((await publisher.query(publish, [inlineDoc])).rows.length, 70);
  assert.equal((await publisher.query(publish, [inlineDoc])).rows.length, 70);
  await publisher.query('rollback');
  // Replace only the disposable fixture with reviewed CHUNKED metadata.
  await admin.query(
    'alter table world_v2.opening_seed disable trigger opening_seed_is_immutable',
  );
  await admin.query(
    "update world_v2.opening_seed set payload_storage='CHUNKED',canonical_payload=null",
  );
  await admin.query(
    'alter table world_v2.opening_seed enable trigger opening_seed_is_immutable',
  );
  await admin.query(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2,$3,$4,125315740,60,$5,$6,10)',
    [world, fp, d.canonicalSeedSha256, replaySha, a, rel],
  );
  // No raw bytes are held by the source owner or readable by runtime.
  const key = Object.keys(d.retainedSources).find(
    (x) =>
      x.startsWith('SOURCE_') &&
      ![
        'SOURCE_GCU_BANK_67D45B1D13871199F315631C6E04333A',
        'SOURCE_POSTWAR_FINANCIAL_V1',
        'SOURCE_POSTWAR_OPERATING_V1',
      ].includes(x),
  );
  assert(key);
  await assert.rejects(
    publisher.query(publish, [
      JSON.stringify({
        ...d,
        retainedSources: {
          ...d.retainedSources,
          [key]: 'sha256:' + '0'.repeat(64),
        },
      }),
    ]),
    { code: '23514' },
  );
  await assert.rejects(
    publisher.query(publish, [
      JSON.stringify({ ...d, canonicalSeedSha256: '0'.repeat(64) }),
    ]),
    { code: '23514' },
  );
  const result = (await publisher.query(publish, [actual])).rows;
  assert.equal(result.length, 70);
  assert.deepEqual((await publisher.query(publish, [actual])).rows, result);
  assert.equal(new Set(result.map((x) => x.country_id)).size, 70);
  for (const row of result) {
    const quote = d.quotes.find(
      (q) => JSON.parse(q.quoteText).countryId === row.country_id,
    );
    const got = (
      await reader.query(read, [world, row.country_id, fp, row.quote_ref])
    ).rows;
    assert.equal(got.length, 1);
    assert.equal(got[0].quote_text, quote.quoteText);
    assert.equal(got[0].quote_text_sha256, hash(quote.quoteText));
  }
  await assert.rejects(reader.query(publish, [actual]), { code: '42501' });
  await assert.rejects(rogue.query(publish, [actual]), { code: '42501' });
  await assert.rejects(
    publisher.query(read, [
      world,
      result[0].country_id,
      fp,
      result[0].quote_ref,
    ]),
    { code: '42501' },
  );
  for (const c of [publisher, reader, rogue]) {
    await assert.rejects(
      c.query(
        'select world_v2.assert_postwar_day_one_fx_chunked_opening($1,$2,$3,$4)',
        [world, fp, d.canonicalSeedSha256, d.retainedSources],
      ),
      { code: '42501' },
    );
    await assert.rejects(
      c.query('select * from world_v2.opening_seed_payload_manifest'),
      { code: '42501' },
    );
  }
  await admin.query('set role world_v2_day_one_fx_source_owner');
  await assert.rejects(
    admin.query('select * from world_v2.opening_seed_payload_manifest'),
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
  await assert.rejects(publisher.query(publish, [actual]), { code: '23514' });
  await publisher.query(
    'select world_v2.revoke_postwar_day_one_fx_quote($1,$2,$3,$4)',
    [world, result[0].country_id, result[0].quote_ref, 'TEST_ONLY'],
  );
  await assert.rejects(
    reader.query(read, [world, result[0].country_id, fp, result[0].quote_ref]),
    { code: '55000' },
  );
  assert.equal(
    (
      await reader.query(read, [
        world,
        result[1].country_id,
        fp,
        result[1].quote_ref,
      ])
    ).rows.length,
    1,
  );
  console.log(
    'TEST_ONLY_PG17_REAL_70_FX_QUOTES_CHUNKED_INLINE_MAP_ACL_IDEMPOTENCE_REVOCATION_PASS',
  );
} finally {
  await Promise.allSettled(sessions.map((c) => c.end()));
}
