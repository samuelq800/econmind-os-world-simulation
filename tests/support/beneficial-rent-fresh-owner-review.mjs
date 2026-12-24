import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { renderBeneficialRentFreshOwnerReview as render } from '../../database/proposals/helpers/render-beneficial-rent-fresh-owner-review.mjs';
process.on('uncaughtException', (e) => {
  console.error(e.code, e.message);
  process.exit(1);
});
const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const dir = path.join(repo, 'database/'),
  tmp = path.join(repo, 'database/proposals/beneficial-rent-chunked-opening/');
const load = (x) => readFile(x, 'utf8');
const native = process.env.ECONMIND_RENT_FRESH_PG17_TEST === '1';
let db;
if (native) {
  if (process.env.FIXTURE_PORT !== '55488')
    throw Error('REFUSE_NON_ISOLATED_FIXTURE');
  const c = new Client({
    host: '127.0.0.1',
    port: 55488,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-rent-fresh-fixture-password',
    statement_timeout: 25000,
  });
  await c.connect();
  const r = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(r.cluster, 'econmind_rent_fresh_disposable_fixture');
  assert.equal(r.session_user, 'supabase_admin');
  assert.equal(r.ip, '127.0.0.1');
  assert.equal(r.port, 55488);
  assert.equal(r.db, 'postgres');
  assert.equal(r.recovery, false);
  assert.match(r.version, /^17[0-9]{4}$/);
  assert.equal(
    Number(
      (
        await c.query(
          "select count(*) n from pg_namespace where nspname='world_v2'",
        )
      ).rows[0].n,
    ),
    0,
  );
  db = {
    exec: (s) => c.query(s),
    query: (s, v) => c.query(s, v),
    close: () => c.end(),
  };
} else {
  db = new PGlite();
  await db.waitReady;
}

const w = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
await db.exec(`
${native ? '' : `CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;`}
CREATE ROLE postgres NOLOGIN CREATEROLE CREATEDB BYPASSRLS NOINHERIT;
GRANT CREATE ON DATABASE postgres TO postgres;
CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE ROLE world_v2_admission_owner NOLOGIN NOINHERIT;
SET SESSION AUTHORIZATION supabase_admin;
GRANT world_v2_admission_owner TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
SET SESSION AUTHORIZATION postgres;
CREATE SCHEMA world_v2;GRANT USAGE ON SCHEMA world_v2 TO world_v2_admission_owner;
CREATE TABLE world_v2.opening_seed_payload_manifest(world_id text PRIMARY KEY,seed_fingerprint text,canonical_sha256 text,native_run_id bigint,authorization_manifest_sha256 text,release_manifest_sha256 text,chunk_count integer,canonical_bytes bigint);
CREATE TABLE world_v2.opening_seed(world_id text PRIMARY KEY,seed_id text,seed_fingerprint text,replay_binding text,canonical_payload text,payload_storage text,opening_world_version bigint);
CREATE TABLE world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,native_run_id bigint,authorization_manifest_sha256 text,release_manifest_sha256 text,rows_jsonl text);
CREATE TABLE world_v2.world_head(world_id text PRIMARY KEY,world_version bigint,event_sequence bigint);
CREATE TABLE world_v2.world_writer_lease(world_id text);
CREATE TABLE world_v2.command_submission(actor_id text,auth_subject uuid,canonical_payload text,country_id text,expected_world_version bigint,command_fingerprint text,command_id text,idempotency_key text,office_id text,payload_sha256 text,schema_version text,sim_time bigint,submitted_at_real timestamptz,command_type text,world_id text,correlation_id text);
CREATE TABLE world_v2.authoritative_event(event_id text,event_type text,schema_version text,world_id text,causation_command_id text,correlation_id text,world_version bigint,event_sequence bigint,sim_time bigint,recorded_at_real timestamptz,corrects_event_id text,canonical_payload text,payload_sha256 text,event_fingerprint text);
CREATE TABLE world_v2.command_receipt(world_id text,command_id text,idempotency_key text,schema_version text,command_fingerprint text,outcome text,reason_code text,transition_id text,world_version_before bigint,world_version_after bigint,sim_time bigint,event_ids jsonb,recorded_at_real timestamptz);
CREATE TABLE world_v2.financial_posting_batch(world_id text,batch_id text,causation_command_id text,canonical_payload text,batch_fingerprint text);
CREATE TABLE world_v2.inventory_posting(world_id text,posting_id text);
CREATE TABLE world_v2.current_commit_authorization(world_id text,auth_subject uuid,country_id text,office_id text,team_id text,authorization_version text,active boolean);
CREATE TABLE world_v2.runtime_read_seat(world_id text,auth_subject uuid,country_id text,office_id text,team_id text,authorization_revision text);
CREATE TABLE world_v2.runtime_opening_admission(world_id text PRIMARY KEY,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admission_ref text,authorization_kind text,admitted_at_real timestamptz);
CREATE TABLE world_v2.runtime_admission_publication_permit(world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,authorization_sha256 text,authorization_id text PRIMARY KEY,authorization_kind text,valid_from timestamptz,valid_until timestamptz);
CREATE TABLE world_v2.runtime_admission_publication_revocation(authorization_id text PRIMARY KEY);
ALTER TABLE world_v2.opening_seed ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.opening_seed FORCE ROW LEVEL SECURITY;
ALTER TABLE world_v2.opening_seed_payload_manifest ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.opening_seed_payload_manifest FORCE ROW LEVEL SECURITY;
ALTER TABLE world_v2.opening_seed_simulation_source ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.opening_seed_simulation_source FORCE ROW LEVEL SECURITY;
ALTER TABLE world_v2.runtime_read_seat ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.runtime_read_seat FORCE ROW LEVEL SECURITY;
ALTER TABLE world_v2.runtime_opening_admission ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.runtime_opening_admission FORCE ROW LEVEL SECURITY;
INSERT INTO world_v2.world_head VALUES('${w}',0,0);
SET SESSION AUTHORIZATION supabase_admin;
ALTER TABLE world_v2.runtime_admission_publication_permit OWNER TO world_v2_admission_owner;
ALTER TABLE world_v2.runtime_admission_publication_revocation OWNER TO world_v2_admission_owner;
SET SESSION AUTHORIZATION postgres;
`);
const immune = (
  await load(
    dir + 'migrations/artifacts/0002_world_v2_command_event_ledger.sql',
  )
)
  .split('create function world_v2.reject_authoritative_history_mutation()')[1]
  .split('create trigger command_submission_is_immutable')[0];
const canonical = (
  await load(
    dir + 'migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
  )
).split('create or replace function world_v2.authoritative_sha256')[0];
await db.exec(
  'create function world_v2.reject_authoritative_history_mutation()' +
    immune +
    canonical,
);
const binding = await load(dir + 'proposals/runtime-read-binding-storage.sql');
for (const name of [
  'runtime_read_seat_current_subject_select',
  'runtime_opening_admission_current_subject_select',
]) {
  const start = binding.indexOf('create policy ' + name + ' '),
    end = binding.indexOf('\n);', start);
  assert.ok(start >= 0 && end >= 0);
  await db.exec(binding.slice(start, end + 3));
}
const src = await Promise.all(
  [
    dir + 'proposals/postwar-beneficial-housing-rent-custody.sql',
    dir + 'proposals/postwar-beneficial-rent-paged-custody.sql',
    tmp + 'beneficial-rent-compact-scope.sql',
    tmp + 'beneficial-rent-chunked-register-adapter.sql',
  ].map(load),
);
const reviewed = render(...src);
assert.throws(
  () => render(src[0] + ' ', ...src.slice(1)),
  /EXACT_SOURCE_REQUIRED/,
);
assert.throws(
  () => render(...src.slice(0, 3), src[3] + ' '),
  /EXACT_SOURCE_REQUIRED/,
);
await assert.rejects(
  db.exec(reviewed),
  /BENEFICIAL_RENT_FRESH_OWNER_REVIEW_ONLY_UNBOUND/,
);
await db.exec('ROLLBACK');
const unbound = reviewed.replace(
  "DO $review_only$ BEGIN RAISE EXCEPTION 'BENEFICIAL_RENT_FRESH_OWNER_REVIEW_ONLY_UNBOUND'; END $review_only$;\n",
  '',
);
assert.notEqual(unbound, reviewed);
await db.exec('CREATE ROLE world_v2_beneficial_rent_source_reader NOLOGIN');
await assert.rejects(db.exec(unbound), /FRESH_EXACT_BASELINE/);
await db.exec('ROLLBACK;DROP ROLE world_v2_beneficial_rent_source_reader');
await db.exec(
  'SET SESSION AUTHORIZATION supabase_admin;ALTER TABLE world_v2.runtime_read_seat OWNER TO world_v2_admission_owner;SET SESSION AUTHORIZATION postgres',
);
await assert.rejects(db.exec(unbound), /FRESH_EXACT_BASELINE/);
await db.exec(
  'ROLLBACK; SET SESSION AUTHORIZATION supabase_admin;ALTER TABLE world_v2.runtime_read_seat OWNER TO postgres;SET SESSION AUTHORIZATION postgres',
);
await db.exec(unbound);
const roles = (
  await db.query(
    "select r.rolname,g.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles r on r.oid=m.roleid join pg_roles g on g.oid=m.grantor where m.member='postgres'::regrole and (r.rolname like 'world_v2_beneficial_rent_source_%' or r.rolname='world_v2_admission_owner') order by r.rolname",
  )
).rows;
assert.equal(roles.length, 4);
assert.ok(
  roles.every(
    (x) =>
      x.grantor === 'supabase_admin' &&
      x.admin_option &&
      !x.inherit_option &&
      !x.set_option,
  ),
);
const owner = 'world_v2_beneficial_rent_source_owner';
const q = (
  await db.query(
    "select not has_table_privilege($1,'world_v2.opening_seed_payload_manifest','SELECT') no_raw,not has_table_privilege($1,'world_v2.beneficial_rent_compact_scope','SELECT') no_scope,not has_function_privilege($1,'world_v2.read_beneficial_rent_compact_scope(text,text,text,text,text,integer)','EXECUTE') no_read_exec,not has_function_privilege($1,'world_v2.beneficial_rent_compact_canonical_json(jsonb)','EXECUTE') no_canonical_exec,not has_schema_privilege($1,'world_v2','CREATE') no_create",
    [owner],
  )
).rows[0];
assert.deepEqual(q, {
  no_raw: true,
  no_scope: true,
  no_read_exec: true,
  no_canonical_exec: true,
  no_create: true,
});
await db.exec('SET SESSION AUTHORIZATION supabase_admin');
for (const f of [
  'postwar_beneficial_rent_source',
  'postwar_beneficial_rent_revocation',
  'postwar_beneficial_rent_publication',
  'postwar_beneficial_rent_publication_revocation',
  'beneficial_rent_compact_scope',
]) {
  assert.equal(
    Number((await db.query('select count(*) n from world_v2.' + f)).rows[0].n),
    0,
  );
}
await db.close();
console.log(
  'BENEFICIAL_RENT_FRESH_OWNER_SCHEMA_ONLY_PASS: exact original 4 tables, compact 1, original roles restored, no access enrollment, H0',
);
