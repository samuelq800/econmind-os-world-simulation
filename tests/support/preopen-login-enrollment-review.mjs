import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
import {
  generatePreopenFixtureCredentials,
  renderPreopenLoginEnrollmentReview,
  roles,
} from '../../database/proposals/helpers/render-preopen-login-enrollment-review.mjs';
const native = process.env.ECONMIND_PREOPEN_LOGIN_PG17 === '1';
let db;
if (native) {
  assert.equal(process.env.FIXTURE_PORT, '55492');
  const c = new Client({
    host: '127.0.0.1',
    port: 55492,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-preopen-login-fixture-password',
    statement_timeout: 15000,
  });
  await c.connect();
  const p = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(p.cluster, 'econmind_preopen_login_fixture');
  assert.equal(p.session_user, 'supabase_admin');
  assert.equal(p.ip, '127.0.0.1');
  assert.equal(p.port, 55492);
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
const creds = generatePreopenFixtureCredentials(),
  v = Object.fromEntries(roles.map((r) => [r, creds[r].verifier]));
const plan = renderPreopenLoginEnrollmentReview(v);
assert.equal(plan.classification, 'REVIEW_ONLY_NOT_EXECUTABLE');
assert.throws(
  () => renderPreopenLoginEnrollmentReview({ ...v, postgres: v[roles[0]] }),
  /FIXED_ROLE_SET/,
);
assert.throws(
  () => renderPreopenLoginEnrollmentReview({ ...v, [roles[1]]: v[roles[0]] }),
  /DISTINCT_CREDENTIALS/,
);
assert.throws(
  () => renderPreopenLoginEnrollmentReview({ ...v, [roles[0]]: 'plaintext' }),
  /SCRAM_VERIFIER_FORMAT/,
);
for (const r of roles) assert.ok(!plan.sql.includes(creds[r].password));
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'PREOPEN_LOGIN_ENROLLMENT_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(plan.sql.split(sentinel).length, 2);
const bound = plan.sql.replace(sentinel, '');
const pre = 'world_v2_preopen_owner',
  proj = 'world_v2_postwar_projection_owner',
  group = 'world_v2_postwar_projection_reader';
const signatures = [
  [
    'world_v2.register_preopen(text,text)',
    'world_v2.revoke_preopen(text,text,text)',
  ],
  [
    'world_v2.extend_preopen_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz)',
  ],
  ['world_v2.read_preopen_fact(text)'],
  ['world_v2.read_preopen_current(text)'],
  [
    'world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text)',
    'world_v2.postwar_projection_reader_allowed()',
    'world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text)',
    'world_v2.read_postwar_office_projection_seats(text)',
  ],
];
try {
  if (!native)
    await db.exec(
      'CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;SET SESSION AUTHORIZATION supabase_admin;',
    );
  await db.exec(`
 CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;
 CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE ROLE ${pre} NOLOGIN;CREATE ROLE ${proj} NOLOGIN;CREATE ROLE ${group} NOLOGIN;
 ${roles.map((r, i) => 'CREATE ROLE ' + r + ' NOLOGIN ' + (i === 4 ? 'INHERIT' : 'NOINHERIT') + ';').join('\n')}
 ${roles
   .slice(2)
   .map((r) => 'ALTER ROLE ' + r + ' SET default_transaction_read_only=on;')
   .join('\n')}
 ${roles.map((r) => 'GRANT ' + r + ' TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;').join('\n')}
 GRANT ${group} TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
 SET SESSION AUTHORIZATION postgres;CREATE SCHEMA world_v2;GRANT USAGE ON SCHEMA world_v2 TO ${roles.slice(0, 4).join(',')},${group},${pre},${proj};
 GRANT ${group} TO ${roles[4]} WITH ADMIN FALSE,INHERIT TRUE,SET FALSE GRANTED BY postgres;
 CREATE TABLE world_v2.world_head(world_id text,world_version bigint,event_sequence bigint);
 INSERT INTO world_v2.world_head VALUES ('WORLD_POSTWAR_GCU_OPENING_20261029_V1',0,0);
 ${['preopen_ticket', 'preopen_registration', 'preopen_lease_fact', 'world_writer_lease', 'command_submission', 'authoritative_event', 'runtime_read_seat', 'opening_seed'].map((t) => 'CREATE TABLE world_v2.' + t + '(world_id text);').join('\n')}
 SET SESSION AUTHORIZATION supabase_admin;
 `);
  for (let i = 0; i < roles.length; i++)
    for (const sig of signatures[i]) {
      await db.exec(
        'CREATE FUNCTION ' +
          sig +
          ' RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$SELECT true$$; ALTER FUNCTION ' +
          sig +
          ' OWNER TO ' +
          (i === 4 ? proj : pre) +
          ';REVOKE ALL ON FUNCTION ' +
          sig +
          ' FROM PUBLIC;GRANT EXECUTE ON FUNCTION ' +
          sig +
          ' TO ' +
          (i === 4 ? group : roles[i]) +
          ';',
      );
    }
  await db.exec('SET SESSION AUTHORIZATION postgres');
  const count = async () =>
    Number(
      (
        await db.query(
          'SELECT count(*) n FROM pg_roles WHERE rolname=ANY($1::text[]) AND rolcanlogin',
          [roles],
        )
      ).rows[0].n,
    );
  assert.equal(await count(), 0);
  await assert.rejects(
    db.exec(plan.sql),
    /PREOPEN_LOGIN_ENROLLMENT_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  assert.equal(await count(), 0);
  const deny = async (before, after, pattern) => {
    await db.exec(before);
    await assert.rejects(db.exec(bound), pattern);
    await db.exec('ROLLBACK');
    assert.equal(await count(), 0);
    await db.exec(after);
  };
  await deny(
    'GRANT SELECT ON world_v2.opening_seed TO ' + roles[1],
    'REVOKE SELECT ON world_v2.opening_seed FROM ' + roles[1],
    /PREOPEN_LOGIN_ROLE_SCOPE_MISMATCH/,
  );
  await deny(
    'ALTER ROLE ' + roles[2] + ' RESET default_transaction_read_only',
    'ALTER ROLE ' + roles[2] + ' SET default_transaction_read_only=on',
    /PREOPEN_LOGIN_ROLE_SCOPE_MISMATCH/,
  );
  await deny(
    "INSERT INTO world_v2.preopen_ticket VALUES ('WORLD_POSTWAR_GCU_OPENING_20261029_V1')",
    'DELETE FROM world_v2.preopen_ticket',
    /PREOPEN_LOGIN_H0_REQUIRED/,
  );
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.exec(
    'GRANT EXECUTE ON FUNCTION ' + signatures[0][0] + ' TO ' + roles[1],
  );
  await db.exec('SET SESSION AUTHORIZATION postgres');
  await assert.rejects(db.exec(bound), /PREOPEN_LOGIN_EXACT_FUNCTION_SCOPE/);
  await db.exec('ROLLBACK');
  assert.equal(await count(), 0);
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.exec(
    'REVOKE EXECUTE ON FUNCTION ' + signatures[0][0] + ' FROM ' + roles[1],
  );
  await db.exec('SET SESSION AUTHORIZATION postgres');
  await db.exec(bound);
  assert.equal(await count(), 5);
  for (const r of roles)
    assert.equal(
      Number(
        (
          await db.query(
            'SELECT count(*) n FROM pg_auth_members WHERE roleid=$1::regrole',
            [r],
          )
        ).rows[0].n,
      ),
      1,
    );
  if (native) {
    for (const [i, r] of roles.entries()) {
      const c = new Client({
        host: '127.0.0.1',
        port: 55492,
        database: 'postgres',
        user: r,
        password: creds[r].password,
        statement_timeout: 5000,
      });
      await c.connect();
      try {
        const x = (
          await c.query(
            "select session_user::text login,current_user::text effective,system_user auth,current_setting('default_transaction_read_only') ro",
          )
        ).rows[0];
        assert.equal(x.login, r);
        assert.equal(x.effective, r);
        assert.equal(x.auth, 'scram-sha-256:' + r);
        assert.equal(x.ro, i >= 2 ? 'on' : 'off');
      } finally {
        await c.end();
      }
    }
  }
  assert.equal(
    Number(
      (await db.query('SELECT count(*) n FROM world_v2.preopen_ticket')).rows[0]
        .n,
    ),
    0,
  );
  assert.equal(
    Number(
      (await db.query('SELECT count(*) n FROM world_v2.world_writer_lease'))
        .rows[0].n,
    ),
    0,
  );
  console.log(
    'PREOPEN_FIXED_FIVE_LOGINS_NO_NEW_GRANTS_FIXTURE_PASS',
    native ? 'PG17_REAL_TCP_SCRAM' : 'PGLITE_METADATA',
  );
} finally {
  await db.close();
}
