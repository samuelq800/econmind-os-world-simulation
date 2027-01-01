/** Metadata-only disposable fixture. Real production verifier uses the actual
 * existing continuous work source/live session proof, not this test oracle. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
const native = process.env.ECONMIND_WAGE_COVERAGE_PG17 === '1',
  H = (x) => createHash('sha256').update(x).digest('hex');
let db;
if (native) {
  assert.equal(process.env.FIXTURE_PORT, '55491');
  const c = new Client({
    host: '127.0.0.1',
    port: 55491,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-wage-coverage-fixture-password',
    statement_timeout: 15000,
  });
  await c.connect();
  const p = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(p.cluster, 'econmind_industry_wage_coverage_fixture');
  assert.equal(p.session_user, 'supabase_admin');
  assert.equal(p.ip, '127.0.0.1');
  assert.equal(p.port, 55491);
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
const world = 'WORLD_FIXTURE',
  adapter = 'a'.repeat(64),
  source = 'b'.repeat(64);
const p = 'world_v2_industry_source_publisher',
  o = 'world_v2_industry_source_owner',
  rd = 'world_v2_industry_source_reader';
const rules = [
  [
    'world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text)',
    o,
    'publisher_sql_sha256',
  ],
  [
    'world_v2.lock_postwar_industry_wage_publication(text,text,text)',
    o,
    'cutoff_sql_sha256',
  ],
  [
    'private.continuous_industry_wage_due_source(text,jsonb)',
    'postgres',
    'wage_source_sql_sha256',
  ],
  [
    'private.continuous_industry_wage_due_publication(text,jsonb)',
    'postgres',
    'wage_link_sql_sha256',
  ],
  [
    'world_v2.read_continuous_industry_wage_source_owner(text,jsonb)',
    o,
    'wage_owner_source_sql_sha256',
  ],
  [
    'world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)',
    o,
    'wage_owner_link_sql_sha256',
  ],
  [
    'private.capture_continuous_industry_wage_schedule()',
    'postgres',
    'capture_sql_sha256',
  ],
  [
    'world_v2.register_next_continuous_industry_schedule(text,text,bigint,text)',
    'postgres',
    'drain_sql_sha256',
  ],
  [
    'world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)',
    'postgres',
    'stage_sql_sha256',
  ],
  [
    'world_v2.read_continuous_industry_wage_due_source(text,text,bigint,text)',
    'postgres',
    'reader_sql_sha256',
  ],
];
const query = async (reg = 'REG_FIXTURE', digest = adapter, lock = false) =>
  (
    await db.query(
      'select world_v2.assert_continuous_industry_wage_registration($1,$2,$3,$4) ok',
      [world, reg, digest, lock],
    )
  ).rows[0].ok;
const setAdmin = () => db.exec('SET SESSION AUTHORIZATION supabase_admin');
const setInstaller = () => db.exec('SET SESSION AUTHORIZATION postgres');
const custody = 'private.season1_continuous_industry_wage_custody';
try {
  if (!native)
    await db.exec(
      'CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;SET SESSION AUTHORIZATION supabase_admin;',
    );
  await db.exec(`
 CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS NOINHERIT;
 GRANT CREATE ON DATABASE postgres TO postgres;
 CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE ROLE ${o} NOLOGIN;CREATE ROLE ${p} NOLOGIN;CREATE ROLE ${rd} NOLOGIN;
 CREATE ROLE fixture_worker LOGIN NOINHERIT;CREATE ROLE fixture_writer LOGIN NOINHERIT;CREATE ROLE fixture_pub_login LOGIN NOINHERIT;
 GRANT ${p} TO fixture_pub_login WITH ADMIN FALSE,INHERIT FALSE,SET TRUE;
 GRANT ${rd} TO fixture_worker WITH ADMIN FALSE,INHERIT FALSE,SET TRUE;
 CREATE SCHEMA world_v2 AUTHORIZATION postgres;CREATE SCHEMA private AUTHORIZATION postgres;
 GRANT USAGE ON SCHEMA world_v2 TO ${o},${p},${rd},fixture_worker,fixture_pub_login;
 SET SESSION AUTHORIZATION postgres;
 CREATE TABLE private.season1_continuous_ticket(world_id text primary key,registration_ref text,due_adapter_sha256 text,server_start timestamptz,worker_oid oid,writer_oid oid,worker_pid int,writer_pid int,valid_from timestamptz default (clock_timestamp()-interval '1 hour'),valid_until timestamptz default (clock_timestamp()+interval '1 hour'));
 CREATE TABLE private.season1_runtime_clock_start(world_id text);
 CREATE TABLE private.season1_continuous_host_release(world_id text);
 CREATE TABLE private.season1_continuous_control(world_id text);
 CREATE TABLE private.season1_continuous_domain_family(world_id text);
 CREATE TABLE private.season1_continuous_industry_work_custody(world_id text primary key,registration_ref text,publisher_oid oid,publisher_pid int,publisher_backend_start timestamptz,server_start timestamptz,source_scope_sha256 text);
 CREATE TABLE world_v2.command_receipt(world_id text);
 CREATE FUNCTION world_v2.reject_authoritative_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'immutable';END$$;
 CREATE FUNCTION private.continuous_live_sessions(private.season1_continuous_ticket) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT current_setting('fixture.live',true)='yes'$$;
 CREATE FUNCTION world_v2.assert_continuous_industry_work_registration(text,text,text,boolean) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT current_setting('fixture.work',true)='yes'$$;
 SET SESSION AUTHORIZATION supabase_admin;
 CREATE TABLE world_v2.postwar_industry_wage_publication(world_id text);
 ALTER TABLE world_v2.postwar_industry_wage_publication OWNER TO ${o};
 ALTER TABLE world_v2.postwar_industry_wage_publication ENABLE ROW LEVEL SECURITY;
 ALTER TABLE world_v2.postwar_industry_wage_publication FORCE ROW LEVEL SECURITY;
 REVOKE ALL ON world_v2.postwar_industry_wage_publication FROM PUBLIC,anon,authenticated,service_role;
 `);
  for (const [sig, owner] of rules) {
    const isTrigger = sig.includes('capture_continuous_industry_wage_schedule');
    await db.exec(
      isTrigger
        ? `CREATE FUNCTION ${sig} RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$BEGIN RETURN NEW;END$$;`
        : `CREATE FUNCTION ${sig} RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$SELECT '{}'::jsonb$$;`,
    );
    await db.exec(
      `ALTER FUNCTION ${sig} OWNER TO ${owner};REVOKE ALL ON FUNCTION ${sig} FROM PUBLIC,anon,authenticated,service_role;`,
    );
  }
  await db.exec(`
 GRANT EXECUTE ON FUNCTION ${rules[0][0]} TO ${p};
 GRANT EXECUTE ON FUNCTION ${rules[1][0]} TO ${rd};
 GRANT EXECUTE ON FUNCTION ${rules[4][0]},${rules[5][0]} TO postgres;
 GRANT EXECUTE ON FUNCTION ${rules[7][0]},${rules[9][0]} TO fixture_worker;
 CREATE TRIGGER capture_continuous_industry_wage_schedule AFTER INSERT ON world_v2.command_receipt FOR EACH ROW EXECUTE FUNCTION private.capture_continuous_industry_wage_schedule();
 SET SESSION AUTHORIZATION postgres;
 INSERT INTO private.season1_continuous_ticket VALUES ('${world}','REG_FIXTURE','${adapter}','2026-01-01T00:00Z','fixture_worker'::regrole::oid,'fixture_writer'::regrole::oid,101,102);
 INSERT INTO private.season1_continuous_industry_work_custody VALUES ('${world}','REG_FIXTURE','fixture_pub_login'::regrole::oid,103,'2026-01-01T00:01Z','2026-01-01T00:00Z','${source}');
 SELECT set_config('fixture.live','yes',false),set_config('fixture.work','yes',false);
 `);
  const sql = readFileSync(
    new URL(
      '../../database/proposals/continuous-owner/industry-wage-coverage-verifier-review.sql',
      import.meta.url,
    ),
    'utf8',
  );
  assert.equal(
    H(sql),
    'b9bb5ec9184f40580f4f3f673d8f791c0e6c0180af4ad58eae4518791f6a7acb',
  );
  await assert.rejects(
    db.exec(sql),
    /CONTINUOUS_INDUSTRY_WAGE_COVERAGE_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  const sentinel =
    "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_WAGE_COVERAGE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
  assert.equal(sql.split(sentinel).length, 2);
  await db.exec(sql.replace(sentinel, ''));
  assert.equal(await query(), false);
  const digests = rules
    .map(
      ([sig]) =>
        "encode(sha256(convert_to(pg_get_functiondef('" +
        sig +
        "'::regprocedure::oid),'UTF8')),'hex')",
    )
    .join(',');
  await db.exec(
    'INSERT INTO ' +
      custody +
      " VALUES ('" +
      world +
      "','REG_FIXTURE','fixture_pub_login'::regrole::oid,103,'2026-01-01T00:01Z','2026-01-01T00:00Z','" +
      source +
      "'," +
      digests +
      ')',
  );
  assert.equal(await query(), true);
  assert.equal(await query('REG_FIXTURE', adapter, true), true);
  // Reuse this same disposable metadata proof for the exact successor
  // attachment fragment; no additional fake production authority.
  const attachment = readFileSync(
    new URL(
      '../../docs/reviews/preopen-recovery-20261224/wage-capture-attachment-review.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(attachment);
  const ticketPin = async () =>
    (
      await db.query(
        "select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') pin from private.season1_continuous_ticket t where world_id=$1",
        [world],
      )
    ).rows[0].pin;
  const procPin = async (sig) =>
    (
      await db.query(
        "select encode(sha256(convert_to(pg_get_functiondef($1::regprocedure::oid),'UTF8')),'hex') pin",
        [sig],
      )
    ).rows[0].pin;
  const capturePin = await procPin(rules[6][0]);
  const verifierPin = await procPin(
    'world_v2.assert_continuous_industry_wage_registration(text,text,text,boolean)',
  );
  const attachArgs = [
    world,
    'REG_FIXTURE',
    await ticketPin(),
    capturePin,
    verifierPin,
  ];
  const attach = (args = attachArgs) =>
    db.query(
      'select pg_temp.attach_industry_wage_capture($1,$2,$3,$4,$5)',
      args,
    );
  const rejectedAttach = async (expected, args = attachArgs) => {
    await db.exec('SAVEPOINT rejected_attachment');
    await assert.rejects(attach(args), expected);
    await db.exec(
      'ROLLBACK TO SAVEPOINT rejected_attachment; RELEASE SAVEPOINT rejected_attachment',
    );
  };
  await db.exec('BEGIN');
  try {
    await rejectedAttach(/WAGE_CAPTURE_ALREADY_PRESENT/);
    await db.exec(
      'DROP TRIGGER capture_continuous_industry_wage_schedule ON world_v2.command_receipt',
    );
    assert.equal(await query(), false);
    for (const index of [3, 4]) {
      const wrong = attachArgs.slice();
      wrong[index] = 'f'.repeat(64);
      await rejectedAttach(
        /WAGE_ATTACHMENT_REVIEWED_DEFINITIONS_REQUIRED/,
        wrong,
      );
    }
    const wrongTicket = attachArgs.slice();
    wrongTicket[2] = 'f'.repeat(64);
    await rejectedAttach(
      /WAGE_ATTACHMENT_UNRELEASED_LIVE_TICKET_REQUIRED/,
      wrongTicket,
    );
    await db.exec("SELECT set_config('fixture.live','no',false)");
    await rejectedAttach(/WAGE_ATTACHMENT_UNRELEASED_LIVE_TICKET_REQUIRED/);
    await db.exec("SELECT set_config('fixture.live','yes',false)");
    await db.exec('SAVEPOINT expired_ticket');
    await db.exec(
      "UPDATE private.season1_continuous_ticket SET valid_until=clock_timestamp()-interval '1 second'",
    );
    const expired = attachArgs.slice();
    expired[2] = await ticketPin();
    await rejectedAttach(
      /WAGE_ATTACHMENT_UNRELEASED_LIVE_TICKET_REQUIRED/,
      expired,
    );
    await db.exec(
      'ROLLBACK TO SAVEPOINT expired_ticket; RELEASE SAVEPOINT expired_ticket',
    );
    for (const table of [
      'season1_runtime_clock_start',
      'season1_continuous_host_release',
      'season1_continuous_control',
      'season1_continuous_domain_family',
    ]) {
      await db.query('INSERT INTO private.' + table + ' VALUES ($1)', [
        world,
      ]);
      await rejectedAttach(/WAGE_ATTACHMENT_UNRELEASED_LIVE_TICKET_REQUIRED/);
      await db.exec('DELETE FROM private.' + table);
    }
    await db.exec("SELECT set_config('fixture.work','no',false)");
    await rejectedAttach(/WAGE_ATTACHMENT_LIVE_CUSTODY_REQUIRED/);
    // The rejected custody call must not leave the new trigger behind.
    assert.equal(
      Number(
        (
          await db.query(
            "select count(*) n from pg_trigger where tgrelid='world_v2.command_receipt'::regclass and tgname='capture_continuous_industry_wage_schedule'",
          )
        ).rows[0].n,
      ),
      0,
    );
    await db.exec("SELECT set_config('fixture.work','yes',false)");
    await attach();
    assert.equal(await query('REG_FIXTURE', adapter, true), true);
    await rejectedAttach(/WAGE_CAPTURE_ALREADY_PRESENT/);
  } finally {
    // Restore the original fixture trigger and all pre-attachment state.
    await db.exec('ROLLBACK');
  }
  assert.equal(await query(), true);
  assert.equal(await query('OTHER'), false);
  assert.equal(await query('REG_FIXTURE', 'b'.repeat(64)), false);
  for (const k of ['fixture.live', 'fixture.work']) {
    await db.exec("SELECT set_config('" + k + "','no',false)");
    assert.equal(await query(), false);
    await db.exec("SELECT set_config('" + k + "','yes',false)");
    assert.equal(await query(), true);
  }
  const deny = async (before, after) => {
    await setAdmin();
    await db.exec(before);
    await setInstaller();
    assert.equal(await query(), false);
    await setAdmin();
    await db.exec(after);
    await setInstaller();
    assert.equal(await query(), true);
  };
  await deny(
    'GRANT SELECT ON world_v2.postwar_industry_wage_publication TO fixture_worker',
    'REVOKE SELECT ON world_v2.postwar_industry_wage_publication FROM fixture_worker',
  );
  await deny(
    'GRANT EXECUTE ON FUNCTION ' + rules[0][0] + ' TO fixture_pub_login',
    'REVOKE EXECUTE ON FUNCTION ' + rules[0][0] + ' FROM fixture_pub_login',
  );
  await deny(
    'GRANT EXECUTE ON FUNCTION ' + rules[1][0] + ' TO fixture_worker',
    'REVOKE EXECUTE ON FUNCTION ' + rules[1][0] + ' FROM fixture_worker',
  );
  await deny(
    'REVOKE EXECUTE ON FUNCTION ' + rules[4][0] + ' FROM postgres',
    'GRANT EXECUTE ON FUNCTION ' + rules[4][0] + ' TO postgres',
  );
  await deny(
    'GRANT EXECUTE ON FUNCTION ' + rules[5][0] + ' TO PUBLIC',
    'REVOKE EXECUTE ON FUNCTION ' + rules[5][0] + ' FROM PUBLIC',
  );
  await deny(
    'ALTER TABLE world_v2.command_receipt DISABLE TRIGGER capture_continuous_industry_wage_schedule',
    'ALTER TABLE world_v2.command_receipt ENABLE TRIGGER capture_continuous_industry_wage_schedule',
  );
  await deny(
    'GRANT EXECUTE ON FUNCTION ' + rules[8][0] + ' TO fixture_worker',
    'REVOKE EXECUTE ON FUNCTION ' + rules[8][0] + ' FROM fixture_worker',
  );
  // Altering a reviewed definition (even if ordinary ACLs unchanged) must HOLD.
  await setAdmin();
  await db.exec('ALTER FUNCTION ' + rules[4][0] + ' SECURITY INVOKER');
  await setInstaller();
  assert.equal(await query(), false);
  assert.equal(
    Number((await db.query('SELECT count(*) n FROM ' + custody)).rows[0].n),
    1,
  );
  console.log(
    'CONTINUOUS_WAGE_COVERAGE_EXACT_METADATA_FIXTURE_PASS',
    native ? 'PG17' : 'PGLITE',
  );
} finally {
  await db.close();
}
