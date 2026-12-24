import { Client } from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
process.on('uncaughtException', (e) => {
  console.error(e.code, e.message);
  process.exit(1);
});
const H = (x) => createHash('sha256').update(x).digest('hex');
const read = (x) => readFile(x, 'utf8');
const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const root = path.join(
  repo,
  'database/proposals/beneficial-rent-chunked-opening',
);
const fixturePassword = 'disposable-rent-compact-fixture-password';
if (
  process.env.ECONMIND_RENT_COMPACT_TEST !== '1' ||
  process.env.FIXTURE_PORT !== '55487'
)
  throw Error('REFUSE_NON_ISOLATED_FIXTURE');
const clientFor = (user) =>
  new Client({
    host: '127.0.0.1',
    port: 55487,
    database: 'postgres',
    user,
    password: fixturePassword,
    statement_timeout: 25000,
  });
const assertFixture = async (c, user) => {
  const r = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(r.cluster, 'econmind_rent_compact_disposable_fixture');
  assert.equal(r.session_user, user);
  assert.equal(r.ip, '127.0.0.1');
  assert.equal(r.port, 55487);
  assert.equal(r.db, 'postgres');
  assert.equal(r.recovery, false);
  assert.match(r.version, /^17[0-9]{4}$/);
};
const superClient = clientFor('fixture_super');
await superClient.connect();
await assertFixture(superClient, 'fixture_super');
assert.equal(
  Number(
    (
      await superClient.query(
        "select count(*) n from pg_namespace where nspname='world_v2'",
      )
    ).rows[0].n,
  ),
  0,
);
await superClient.query(
  "CREATE ROLE postgres LOGIN NOSUPERUSER CREATEROLE BYPASSRLS NOCREATEDB NOREPLICATION PASSWORD '" +
    fixturePassword +
    "'; GRANT CREATE ON DATABASE postgres TO postgres;",
);
await superClient.end();
const native = clientFor('postgres');
await native.connect();
await assertFixture(native, 'postgres');
const superAudit = clientFor('fixture_super');
await superAudit.connect();
await assertFixture(superAudit, 'fixture_super');
const role = (
  await native.query(
    'select rolsuper,rolcreaterole,rolbypassrls from pg_roles where rolname=session_user',
  )
).rows[0];
assert.deepEqual(role, {
  rolsuper: false,
  rolcreaterole: true,
  rolbypassrls: true,
});
const db = {
  exec: (sql) => native.query(sql),
  query: (sql, values) => native.query(sql, values),
  close: () => native.end(),
};
const manifest = JSON.parse(await read(process.env.RENT_MANIFEST_FILE));
const bundle = await read(process.env.RENT_BUNDLE_FILE);
const rows = await read(process.env.RENT_490_JSONL);
assert.equal(
  H(rows),
  '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
);
assert.equal(H(bundle), manifest.bundle_sha256);
const w = manifest.world_id,
  seed = manifest.seed_id,
  fp = manifest.seed_fingerprint;
const admission =
  'ADMISSION_AF850F6576EE68BB0621AB0F40F9C515EA5B88F0B4E28E968E7571EAF3667D7F';
const owner = 'world_v2_beneficial_rent_source_owner',
  publisher = 'world_v2_beneficial_rent_source_publisher',
  reader = 'world_v2_beneficial_rent_source_reader';
const sqlFile = await read(
  path.join(
    repo,
    'database/proposals/postwar-beneficial-housing-rent-custody.sql',
  ),
);
const canonical = (
  await read(
    path.join(
      repo,
      'database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
    ),
  )
).split('create or replace function world_v2.authoritative_sha256')[0];
const immutable = (
  await read(
    path.join(
      repo,
      'database/migrations/artifacts/0002_world_v2_command_event_ledger.sql',
    ),
  )
)
  .split('create function world_v2.reject_authoritative_history_mutation()')[1]
  .split('create trigger command_submission_is_immutable')[0];
await db.exec(`
CREATE SCHEMA world_v2;
CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
CREATE ROLE ${owner} NOLOGIN;CREATE ROLE ${publisher} NOLOGIN;CREATE ROLE ${reader} NOLOGIN;
GRANT USAGE ON SCHEMA world_v2 TO ${owner},${publisher},${reader};
GRANT CREATE ON SCHEMA world_v2 TO ${owner};
GRANT ${owner},${publisher} TO postgres WITH SET TRUE, INHERIT FALSE, ADMIN FALSE GRANTED BY postgres;
CREATE TABLE world_v2.opening_seed_payload_manifest(world_id text PRIMARY KEY,seed_fingerprint text,canonical_sha256 text,native_run_id bigint,authorization_manifest_sha256 text,release_manifest_sha256 text,chunk_count integer,canonical_bytes bigint);
CREATE TABLE world_v2.opening_seed(world_id text PRIMARY KEY,seed_id text,seed_fingerprint text,replay_binding text,canonical_payload text,payload_storage text);
CREATE TABLE world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,native_run_id bigint,authorization_manifest_sha256 text,release_manifest_sha256 text,rows_jsonl text);
CREATE TABLE world_v2.world_head(world_id text PRIMARY KEY,world_version bigint,event_sequence bigint);
CREATE TABLE world_v2.world_writer_lease(world_id text);
CREATE TABLE world_v2.command_submission(world_id text);
CREATE TABLE world_v2.authoritative_event(world_id text);
CREATE TABLE world_v2.runtime_read_seat(world_id text);
CREATE TABLE world_v2.runtime_opening_admission(world_id text PRIMARY KEY,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admission_ref text,authorization_kind text,admitted_at_real timestamptz);
CREATE TABLE world_v2.runtime_admission_publication_permit(world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,authorization_sha256 text,authorization_id text PRIMARY KEY,authorization_kind text,valid_from timestamptz,valid_until timestamptz);
CREATE TABLE world_v2.runtime_admission_publication_revocation(authorization_id text PRIMARY KEY);
${canonical}
create function world_v2.reject_authoritative_history_mutation()${immutable}
`);
const replay = '{"modelVersion":"FIXTURE_ONLY_MODEL"}';
await db.query(
  'INSERT INTO world_v2.opening_seed_payload_manifest VALUES($1,$2,$3,$4,$5,$6,60,125315740)',
  [
    w,
    fp,
    manifest.canonical_seed_sha256,
    manifest.source_native_run_id,
    manifest.source_authorization_sha256,
    manifest.source_release_sha256,
  ],
);
await db.query(
  "INSERT INTO world_v2.opening_seed VALUES($1,$2,$3,$4,NULL,'CHUNKED')",
  [w, seed, fp, replay],
);
await db.query(
  'INSERT INTO world_v2.opening_seed_simulation_source VALUES($1,$2,$3,$4,$5,$6)',
  [
    w,
    fp,
    manifest.source_native_run_id,
    manifest.source_authorization_sha256,
    manifest.source_release_sha256,
    rows,
  ],
);
await db.query('INSERT INTO world_v2.world_head VALUES($1,0,0)', [w]);
await db.query(
  "INSERT INTO world_v2.runtime_opening_admission VALUES($1,$2,$3,'FIXTURE_ONLY_MODEL',$4,$5,'DUAL_ADMIN_NATIVE','2026-12-20T00:00:00Z')",
  [w, seed, fp, replay, admission],
);
await db.query(
  "INSERT INTO world_v2.runtime_admission_publication_permit VALUES($1,$2,$3,'FIXTURE_ONLY_MODEL',$4,$5,'FIXTURE_ONLY_PERMIT','DUAL_ADMIN_NATIVE','2026-12-19T00:00:00Z','2026-12-22T00:00:00Z')",
  [w, seed, fp, replay, admission.slice(10).toLowerCase()],
);
const srcTable = sqlFile.slice(
  sqlFile.indexOf('create table world_v2.postwar_beneficial_rent_source('),
  sqlFile.indexOf('create table world_v2.postwar_beneficial_rent_revocation('),
);
const originalHelpers = sqlFile.slice(
  sqlFile.indexOf('create function world_v2.beneficial_rent_role('),
  sqlFile.indexOf(
    'create function world_v2.register_postwar_beneficial_rent_source(',
  ),
);
const originalReg = sqlFile.slice(
  sqlFile.indexOf(
    'create function world_v2.register_postwar_beneficial_rent_source(',
  ),
  sqlFile.indexOf(
    'create function world_v2.lock_postwar_beneficial_rent_header(',
  ),
);
await db.exec(`
${srcTable}
ALTER TABLE world_v2.postwar_beneficial_rent_source OWNER TO ${owner};
SET ROLE ${owner};
ALTER TABLE world_v2.postwar_beneficial_rent_source ENABLE ROW LEVEL SECURITY;
ALTER TABLE world_v2.postwar_beneficial_rent_source FORCE ROW LEVEL SECURITY;
CREATE POLICY rent_source_read ON world_v2.postwar_beneficial_rent_source FOR SELECT TO ${owner} USING(current_user='${owner}' AND world_id=current_setting('econmind.beneficial_rent_world',true));
CREATE POLICY rent_source_insert ON world_v2.postwar_beneficial_rent_source FOR INSERT TO ${owner} WITH CHECK(current_user='${owner}' AND world_id=current_setting('econmind.beneficial_rent_world',true));
RESET ROLE;
GRANT SELECT ON world_v2.world_head,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation TO ${owner};
GRANT SELECT(world_id,seed_id,seed_fingerprint,replay_binding,canonical_payload) ON world_v2.opening_seed TO ${owner};
GRANT UPDATE(world_version) ON world_v2.world_head TO ${owner};
GRANT UPDATE(seed_id) ON world_v2.runtime_opening_admission TO ${owner};
GRANT UPDATE(authorization_id) ON world_v2.runtime_admission_publication_permit TO ${owner};
${originalHelpers}
${originalReg}
ALTER FUNCTION world_v2.beneficial_rent_role(name) OWNER TO ${owner};
ALTER FUNCTION world_v2.beneficial_rent_admission(text) OWNER TO ${owner};
ALTER FUNCTION world_v2.register_postwar_beneficial_rent_source(text,text,text) OWNER TO ${owner};
SET ROLE ${owner};
REVOKE ALL ON FUNCTION world_v2.beneficial_rent_role(name),world_v2.beneficial_rent_admission(text),world_v2.register_postwar_beneficial_rent_source(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION world_v2.register_postwar_beneficial_rent_source(text,text,text) TO ${publisher};
RESET ROLE;
`);
const compact = await read(root + '/beneficial-rent-compact-scope.sql');
const adapter = await read(
  root + '/beneficial-rent-chunked-register-adapter.sql',
);
async function sentinel(sql, expected) {
  await assert.rejects(db.exec(sql), new RegExp(expected));
  await db.exec('ROLLBACK');
}
await sentinel(compact, 'BENEFICIAL_RENT_COMPACT_SCOPE_REVIEW_ONLY_UNBOUND');
await sentinel(
  adapter,
  'BENEFICIAL_RENT_CHUNKED_REGISTRAR_REVIEW_ONLY_UNBOUND',
);
await db.exec(
  compact.replace(
    "DO $review_only$ BEGIN RAISE EXCEPTION 'BENEFICIAL_RENT_COMPACT_SCOPE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n",
    '',
  ),
);
await db.exec('SET ROLE ' + owner);
await db.exec(
  adapter.replace(
    "DO $review_only$ BEGIN RAISE EXCEPTION 'BENEFICIAL_RENT_CHUNKED_REGISTRAR_REVIEW_ONLY_UNBOUND'; END $review_only$;\n",
    '',
  ),
);
await db.exec('RESET ROLE');
await db.exec('REVOKE CREATE ON SCHEMA world_v2 FROM ' + owner);
const observed = (
  await db.query(
    "select (select datcollate from pg_database where datname=current_database()) locale,encode(sha256(convert_to(world_v2.canonical_json($1::jsonb-'manifest_sha256'),'UTF8')),'hex') prior_digest,encode(sha256(convert_to(world_v2.beneficial_rent_compact_canonical_json($1::jsonb-'manifest_sha256'),'UTF8')),'hex') binary_digest,world_v2.assert_beneficial_rent_compact_scope_original(jsonb_populate_record(NULL::world_v2.beneficial_rent_compact_scope,$1::jsonb)) exact",
    [JSON.stringify(manifest)],
  )
).rows[0];
console.log(JSON.stringify(observed));
assert.equal(observed.binary_digest, manifest.manifest_sha256);
assert.equal(observed.exact, true);
const insertScope = async (m) =>
  db.query(
    'INSERT INTO world_v2.beneficial_rent_compact_scope SELECT * FROM jsonb_populate_record(NULL::world_v2.beneficial_rent_compact_scope,$1::jsonb)',
    [JSON.stringify(m)],
  );
const count = async () =>
  Number(
    (
      await superAudit.query(
        'SELECT count(*) n FROM world_v2.postwar_beneficial_rent_source',
      )
    ).rows[0].n,
  );
const call = async (raw = bundle, sha = manifest.bundle_sha256) => {
  await db.exec('SET ROLE ' + publisher);
  try {
    return (
      await db.query(
        'SELECT world_v2.register_postwar_beneficial_rent_source($1,$2,$3) n',
        [w, raw, sha],
      )
    ).rows[0].n;
  } finally {
    await db.exec('RESET ROLE');
  }
};
await assert.rejects(
  call(),
  /permission denied for function read_beneficial_rent_compact_scope/,
);
assert.equal(await count(), 0);
await assert.rejects(
  insertScope({ ...manifest, scope_tuple_sha256: '0'.repeat(64) }),
  /ORIGINAL_MISMATCH/,
);
await db.query(
  'UPDATE world_v2.world_head SET world_version=1 WHERE world_id=$1',
  [w],
);
await assert.rejects(insertScope(manifest), /H0_REQUIRED/);
await db.query(
  'UPDATE world_v2.world_head SET world_version=0 WHERE world_id=$1',
  [w],
);
await insertScope(manifest);
await assert.rejects(
  db.exec('UPDATE world_v2.beneficial_rent_compact_scope SET bundle_bytes=1'),
  /append-only/,
);
await db.exec('SET ROLE ' + publisher);
await assert.rejects(
  db.query('SELECT * FROM world_v2.beneficial_rent_compact_scope'),
  /permission denied/,
);
await db.exec('RESET ROLE; SET ROLE ' + owner);
await assert.rejects(
  db.query('SELECT * FROM world_v2.beneficial_rent_compact_scope'),
  /permission denied/,
);
await db.exec(
  'RESET ROLE; REVOKE ' + owner + ' FROM postgres GRANTED BY postgres',
);
assert.equal(
  (await db.query("select pg_has_role(session_user,$1,'SET') a", [owner]))
    .rows[0].a,
  false,
);
await db.exec(
  'GRANT EXECUTE ON FUNCTION world_v2.read_beneficial_rent_compact_scope(text,text,text,text,text,integer),world_v2.beneficial_rent_compact_canonical_json(jsonb) TO ' +
    owner,
);
assert.equal(
  (
    await db.query(
      "SELECT has_function_privilege($1,'world_v2.read_beneficial_rent_compact_scope(text,text,text,text,text,integer)','EXECUTE') a",
      [publisher],
    )
  ).rows[0].a,
  false,
);
const wrong = bundle.replace('COUNTRY_01', 'COUNTRY_00');
await assert.rejects(call(wrong, H(wrong)), /COMPACT_SCOPE_NOT_BOUND/);
assert.equal(await count(), 0);
assert.equal(await call(), 70);
assert.equal(await count(), 70);
assert.equal(await call(), 70);
assert.equal(await count(), 70);
const q = await superAudit.query(
  "SELECT count(*) n,count(distinct country_id) c, bool_and(bundle_sha256=$1 AND canonical_seed_sha256=$2 AND receipt_fingerprint='sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||world_v2.beneficial_rent_compact_canonical_json(receipt_bytes::jsonb-'fingerprint'),'UTF8')),'hex')) ok FROM world_v2.postwar_beneficial_rent_source",
  [manifest.bundle_sha256, manifest.canonical_seed_sha256],
);
assert.equal(Number(q.rows[0].n), 70);
assert.equal(Number(q.rows[0].c), 70);
assert.equal(q.rows[0].ok, true);
await db.exec(
  "INSERT INTO world_v2.runtime_admission_publication_revocation VALUES('FIXTURE_ONLY_PERMIT')",
);
await assert.rejects(call(), /REAL_ADMISSION_REQUIRED/);
assert.equal(await count(), 70);
await db.close();
await superAudit.end();
console.log(
  'BENEFICIAL_RENT_COMPACT_ACTUAL_SOURCE_FIXTURE_PASS: 70 actual scope/receipt rows, repeated exact insert idempotent; sentinel, ACL, H0, tamper, revocation all refused; no production state',
);
