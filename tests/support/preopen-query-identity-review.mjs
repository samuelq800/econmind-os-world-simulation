import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
process.on('uncaughtException', (e) => {
  console.error(e.code, e.message);
  process.exit(1);
});
const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const native = process.env.ECONMIND_PREOPEN_QUERY_PG17_TEST === '1';
let db;
if (native) {
  if (process.env.FIXTURE_PORT !== '55489')
    throw Error('REFUSE_NON_ISOLATED_FIXTURE');
  const c = new Client({
    host: '127.0.0.1',
    port: 55489,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-preopen-query-fixture-password',
    statement_timeout: 20000,
  });
  await c.connect();
  const r = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(r.cluster, 'econmind_preopen_query_disposable_fixture');
  assert.equal(r.session_user, 'supabase_admin');
  assert.equal(r.ip, '127.0.0.1');
  assert.equal(r.port, 55489);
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

await db.exec(`
${native ? '' : `CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;`}
CREATE ROLE postgres NOLOGIN CREATEROLE CREATEDB BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;
CREATE ROLE world_v2_postwar_projection_reader NOLOGIN;
CREATE ROLE world_v2_postwar_projection_owner NOLOGIN;
SET SESSION AUTHORIZATION supabase_admin;
GRANT world_v2_postwar_projection_reader TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
GRANT world_v2_postwar_projection_owner TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
SET SESSION AUTHORIZATION postgres;
CREATE SCHEMA world_v2;
GRANT USAGE ON SCHEMA world_v2 TO world_v2_postwar_projection_reader,world_v2_postwar_projection_owner;
CREATE TABLE world_v2.world_head(world_id text,world_version bigint,event_sequence bigint);
CREATE TABLE world_v2.preopen_ticket(world_id text);CREATE TABLE world_v2.preopen_registration(world_id text);
CREATE TABLE world_v2.world_writer_lease(world_id text);CREATE TABLE world_v2.command_submission(world_id text);CREATE TABLE world_v2.authoritative_event(world_id text);CREATE TABLE world_v2.runtime_read_seat(world_id text);CREATE TABLE world_v2.opening_seed(canonical_payload text);
INSERT INTO world_v2.world_head VALUES('WORLD_POSTWAR_GCU_OPENING_20261029_V1',0,0);
GRANT CREATE ON SCHEMA world_v2 TO world_v2_postwar_projection_owner;
GRANT world_v2_postwar_projection_owner TO postgres WITH ADMIN FALSE,INHERIT TRUE,SET TRUE GRANTED BY postgres;
`);
const expected = [
  'postwar_projection_document_readable(text,text,text,text,text,text,text)',
  'postwar_projection_reader_allowed()',
  'read_postwar_office_projection_page(text,text,text,integer,integer,text)',
  'read_postwar_office_projection_seats(text)',
];
for (const x of expected)
  await db.exec(
    `CREATE FUNCTION world_v2.${x} RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT false$$;ALTER FUNCTION world_v2.${x} OWNER TO world_v2_postwar_projection_owner;REVOKE ALL ON FUNCTION world_v2.${x} FROM PUBLIC;GRANT EXECUTE ON FUNCTION world_v2.${x} TO world_v2_postwar_projection_reader;`,
  );
await db.exec(
  'REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_postwar_projection_owner;REVOKE world_v2_postwar_projection_owner FROM postgres GRANTED BY postgres;',
);
const sql = await readFile(
  path.join(
    repo,
    'database/proposals/preopen-owner/preopen-query-identity-review.sql',
  ),
  'utf8',
);
await assert.rejects(db.exec(sql), /REVIEW_ONLY_UNBOUND/);
await db.exec('ROLLBACK');
const reviewed = sql.replace(
  "DO $review_only$ BEGIN RAISE EXCEPTION 'PREOPEN_QUERY_IDENTITY_REVIEW_ONLY_UNBOUND'; END $review_only$;\n",
  '',
);
async function reject(change, msg, restore) {
  await db.exec(change);
  await assert.rejects(db.exec(reviewed), msg);
  await db.exec('ROLLBACK;' + restore);
}
await reject(
  'GRANT SELECT(canonical_payload) ON world_v2.opening_seed TO world_v2_postwar_projection_reader;',
  /PROJECTION_RAW_ACL/,
  'REVOKE SELECT(canonical_payload) ON world_v2.opening_seed FROM world_v2_postwar_projection_reader;',
);
await reject(
  'CREATE FUNCTION world_v2.fixture_extra_write() RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$SELECT false$$;',
  /EXACT_READ_FUNCTIONS_REQUIRED/,
  'DROP FUNCTION world_v2.fixture_extra_write();',
);
await reject(
  "INSERT INTO world_v2.preopen_ticket VALUES('FIXTURE_ONLY');",
  /H0_NO_EXISTING_LINEAGE_REQUIRED/,
  'DELETE FROM world_v2.preopen_ticket;',
);
await db.exec(reviewed);
const q = (
  await db.query(
    "select rolcanlogin,rolinherit,rolsuper,rolbypassrls from pg_roles where rolname='world_v2_preopen_query'",
  )
).rows[0];
assert.deepEqual(q, {
  rolcanlogin: false,
  rolinherit: true,
  rolsuper: false,
  rolbypassrls: false,
});
await assert.rejects(db.exec(reviewed), /PROJECTION_ROLE_BASELINE/);
await db.exec('ROLLBACK');
await db.close();
console.log(
  'PREOPEN_QUERY_IDENTITY_SCOPE_FIXTURE_PASS: exact four read functions, NOLOGIN/read-only, no raw/SET/extra grants, all negative tests refused',
);
