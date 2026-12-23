import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
import { renderWorkScopeBridgeReview } from '../../database/proposals/helpers/render-continuous-work-scope-bridge-review.mjs';
const H = (x) => createHash('sha256').update(x).digest('hex'),
  native = process.env.ECONMIND_WORK_SCOPE_PG17 === '1';
let db;
if (native) {
  assert.equal(process.env.FIXTURE_PORT, '55494');
  const c = new Client({
    host: '127.0.0.1',
    port: 55494,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-work-scope-bridge-fixture-password',
    statement_timeout: 15000,
  });
  await c.connect();
  const p = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(p.cluster, 'econmind_work_scope_bridge_fixture');
  assert.equal(p.session_user, 'supabase_admin');
  assert.equal(p.ip, '127.0.0.1');
  assert.equal(p.port, 55494);
  assert.equal(p.db, 'postgres');
  assert.equal(p.recovery, false);
  assert.match(p.version, /^17[0-9]{4}$/);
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
const raw = readFileSync(process.argv[2], 'utf8'),
  p = renderWorkScopeBridgeReview(raw);
assert.equal(
  p.sha256,
  '6e1b55e91d7ecf607fd70057c59aea78482d84b0752e0e653d32ce03092475e4',
);
assert.equal(p.sql, readFileSync(process.argv[3], 'utf8'));
assert.throws(() => renderWorkScopeBridgeReview(raw + ' '), /EXACT_290_BYTES/);
const old = raw.match(
  /create function world_v2\.assert_continuous_industry_work_registration\([\s\S]*?\nend \$fn\$;/u,
)[0];
const own = 'world_v2_industry_source_owner',
  pub = 'world_v2_industry_source_publisher',
  rd = 'world_v2_industry_source_reader';
const w = 'WORLD_FIXTURE',
  s = 'SOURCE_FIXTURE',
  hash = H('actual-shaped-source'),
  fp = 'sha256:' + 'a'.repeat(64);
const args = [
  w,
  'COUNTRY_01',
  'FACILITY_1',
  s,
  hash,
  'SEED_FIXTURE',
  fp,
  'ADMISSION_FIXTURE',
];
const call = async (lock = false, x = args) =>
  (
    await db.query(
      'select world_v2.assert_continuous_industry_work_scope_source($1,$2,$3,$4,$5,$6,$7,$8,$9) ok',
      [...x, lock],
    )
  ).rows[0].ok;
try {
  if (!native)
    await db.exec(
      'CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;SET SESSION AUTHORIZATION supabase_admin;',
    );
  await db.exec(`
CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;
CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE ROLE ${own} NOLOGIN;CREATE ROLE ${pub} NOLOGIN;CREATE ROLE ${rd} NOLOGIN;
GRANT ${own} TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
CREATE SCHEMA world_v2 AUTHORIZATION postgres;CREATE SCHEMA private AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA world_v2 TO ${own},${pub},${rd};
CREATE TABLE world_v2.postwar_industry_first_day_source(world_id text,country_id text,facility_id text,source_ref text,source_sha256 text,source_text text,seed_id text,seed_fingerprint text,admission_ref text,registration_ref text);
CREATE TABLE world_v2.postwar_industry_first_day_source_revocation(world_id text,source_ref text);
CREATE TABLE world_v2.postwar_industry_original_revocation(world_id text,registration_ref text);
${['postwar_industry_first_day_source', 'postwar_industry_first_day_source_revocation', 'postwar_industry_original_revocation'].map((t) => 'ALTER TABLE world_v2.' + t + ' OWNER TO ' + own + ';ALTER TABLE world_v2.' + t + ' ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.' + t + ' FORCE ROW LEVEL SECURITY;CREATE POLICY actual_owner_scope ON world_v2.' + t + ' TO ' + own + " USING(world_id=current_setting('econmind.industry_source_world',true)) WITH CHECK(world_id=current_setting('econmind.industry_source_world',true));").join('\n')}
SET SESSION AUTHORIZATION postgres;
CREATE TABLE world_v2.world_head(world_id text,world_version bigint,event_sequence bigint);
INSERT INTO world_v2.world_head VALUES('WORLD_POSTWAR_GCU_OPENING_20261029_V1',0,0);
CREATE TABLE world_v2.world_writer_lease(world_id text);CREATE TABLE world_v2.command_submission(world_id text);CREATE TABLE world_v2.authoritative_event(world_id text);CREATE TABLE world_v2.runtime_read_seat(world_id text);
CREATE TABLE private.season1_continuous_ticket(world_id text PRIMARY KEY);
CREATE TABLE private.season1_continuous_industry_work_custody(world_id text PRIMARY KEY);
CREATE TABLE private.season1_continuous_industry_work_scope(world_id text);
`);
  await db.exec(old);
  await db.exec(
    'REVOKE ALL ON FUNCTION world_v2.assert_continuous_industry_work_registration(text,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;',
  );
  const oldActual = (
    await db.query(
      "SELECT encode(sha256(convert_to(prosrc,'UTF8')),'hex') h FROM pg_proc WHERE oid='world_v2.assert_continuous_industry_work_registration(text,text,text,boolean)'::regprocedure",
    )
  ).rows[0].h;
  assert.equal(oldActual, p.originalBodySha256);
  const sentinel =
    "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WORK_SCOPE_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
  assert.equal(p.sql.split(sentinel).length, 2);
  await assert.rejects(
    db.exec(p.sql),
    /CONTINUOUS_WORK_SCOPE_BRIDGE_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  await db.exec('UPDATE world_v2.world_head SET world_version=1');
  await assert.rejects(
    db.exec(p.sql.replace(sentinel, '')),
    /WORK_SCOPE_BRIDGE_EXACT_BASELINE/,
  );
  await db.exec('ROLLBACK;UPDATE world_v2.world_head SET world_version=0');
  await db.exec(p.sql.replace(sentinel, ''));
  const acl = (
    await db.query(
      "select not has_table_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') no_raw,not has_schema_privilege('world_v2_industry_source_owner','private','USAGE') private_closed,not has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE') no_create,not pg_has_role('postgres','world_v2_industry_source_owner','SET') no_set,not pg_has_role('postgres','world_v2_industry_source_owner','USAGE') no_inherit,not has_function_privilege('world_v2_industry_source_publisher','world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)','EXECUTE') no_pub",
    )
  ).rows[0];
  assert.ok(Object.values(acl).every((x) => x === true));
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.query(
    "INSERT INTO world_v2.postwar_industry_first_day_source VALUES ($1,$2,$3,$4,$5,'actual-shaped-source',$6,$7,$8,'REG_FIXTURE')",
    args,
  );
  await db.exec(
    "SET SESSION AUTHORIZATION postgres;SELECT set_config('econmind.industry_source_world','OTHER_WORLD',false)",
  );
  assert.equal(await call(), true);
  assert.equal(await call(true), true);
  for (const i of [0, 1, 2, 3, 4, 5, 6, 7]) {
    const wrong = [...args];
    wrong[i] = 'OTHER';
    assert.equal(await call(false, wrong), false);
  }
  const scope = (
    await db.query(
      "SELECT current_setting('econmind.industry_source_world',true) s",
    )
  ).rows[0];
  assert.equal(scope.s, 'OTHER_WORLD');
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.query(
    'INSERT INTO world_v2.postwar_industry_first_day_source_revocation VALUES($1,$2)',
    [w, s],
  );
  await db.exec('SET SESSION AUTHORIZATION postgres');
  assert.equal(await call(), false);
  await db.exec(
    'SET SESSION AUTHORIZATION supabase_admin;DELETE FROM world_v2.postwar_industry_first_day_source_revocation',
  );
  await db.query(
    "INSERT INTO world_v2.postwar_industry_original_revocation VALUES($1,'REG_FIXTURE')",
    [w],
  );
  await db.exec('SET SESSION AUTHORIZATION postgres');
  assert.equal(await call(), false);
  assert.equal(
    (
      await db.query(
        "SELECT current_setting('econmind.industry_source_world',true) s",
      )
    ).rows[0].s,
    'OTHER_WORLD',
  );
  console.log(
    'CONTINUOUS_WORK_SCOPE_NARROW_OWNER_BRIDGE_FIXTURE_PASS',
    native ? 'PG17' : 'PGLITE',
    JSON.stringify(acl),
  );
} finally {
  await db.close();
}
