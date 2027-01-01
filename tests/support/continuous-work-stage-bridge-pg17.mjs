import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';

// Exact source SQL exercised with disposable, synthetic command and receipt
// rows. The current owner is a fixture oracle, not a production registration.
const native = process.env.ECONMIND_WORK_STAGE_PG17 === '1';
let db;
if (native) {
  assert.equal(process.env.FIXTURE_PORT, '55483');
  const { Client } = await import('pg');
  const client = new Client({
    host: '127.0.0.1',
    port: 55483,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
  await client.connect();
  const p = (
    await client.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,session_user,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery",
    )
  ).rows[0];
  assert.equal(p.cluster, 'econmind_continuous_disposable');
  assert.equal(p.session_user, 'supabase_admin');
  assert.equal(p.ip, '127.0.0.1');
  assert.equal(p.port, 55483);
  assert.equal(p.db, 'postgres');
  assert.equal(p.recovery, false);
  assert.match(p.version, /^17[0-9]{4}$/);
  assert.equal(
    Number(
      (
        await client.query(
          "select count(*) n from pg_namespace where nspname in ('world_v2','private')",
        )
      ).rows[0].n,
    ),
    0,
  );
  db = {
    exec: (s) => client.query(s),
    query: (s, v) => client.query(s, v),
    close: () => client.end(),
  };
} else {
  db = new PGlite();
  await db.waitReady;
}
const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const work = read(
  '../../database/proposals/continuous-owner/industry-due-publication-link.sql',
);
const social = read(
  '../../database/proposals/continuous-owner/social-match-day-zero-publication-link-review.sql',
);
const pub = read(
  '../../database/proposals/postwar-industry-work-publication.sql',
);
const canon = read(
  '../../database/proposals/canonical-json-scalar-fast-path.sql',
);
const candidate = read(
  '../../docs/reviews/preopen-recovery-20261224/continuous-work-stage-publication-bridge-review.sql',
);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WORK_STAGE_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
const sig =
  'world_v2.read_continuous_industry_work_publication_owner(text,text,text,text)';
const stageSig =
  'world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)';
const owner = 'world_v2_industry_source_owner';
const world = 'WORLD_FIXTURE';
const schedule = 'SCHEDULE_1';
const scheduleFp = 'sha256:' + 'a'.repeat(64);
const commandFp = 'sha256:' + 'b'.repeat(64);
const H = (x) => createHash('sha256').update(x).digest('hex');
const one = async (s, v = []) => (await db.query(s, v)).rows[0];
const sql = String.raw;
let passed = 0;
const check = (condition, name) => {
  assert.ok(condition, name);
  passed++;
};
try {
  if (!native)
    await db.exec(
      'CREATE ROLE fixture_super SUPERUSER LOGIN; SET SESSION AUTHORIZATION fixture_super; ALTER ROLE postgres RENAME TO supabase_admin; SET SESSION AUTHORIZATION supabase_admin;',
    );
  await db.exec(sql`
CREATE ROLE postgres NOLOGIN CREATEROLE BYPASSRLS NOINHERIT;
GRANT CREATE ON DATABASE postgres TO postgres;
CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE ROLE world_v2_industry_source_owner NOLOGIN;
CREATE ROLE world_v2_industry_source_publisher NOLOGIN;
CREATE ROLE world_v2_industry_source_reader NOLOGIN;
CREATE ROLE stage_fixture_worker LOGIN;
GRANT world_v2_industry_source_owner TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;
CREATE SCHEMA world_v2 AUTHORIZATION postgres; CREATE SCHEMA private AUTHORIZATION postgres;
GRANT USAGE ON SCHEMA world_v2 TO world_v2_industry_source_owner,stage_fixture_worker,
world_v2_industry_source_publisher,world_v2_industry_source_reader;
SET SESSION AUTHORIZATION postgres;
CREATE TABLE world_v2.command_submission(world_id text,command_id text,command_type text,office_id text,country_id text,command_fingerprint text,sim_time bigint,canonical_payload text,idempotency_key text,PRIMARY KEY(world_id,command_id));
CREATE TABLE world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,event_ids jsonb,world_version_after bigint);
CREATE TABLE world_v2.authoritative_event(world_id text,event_id text,causation_command_id text,world_version bigint,event_type text);
CREATE TABLE private.season1_continuous_domain_family(world_id text);
CREATE TABLE private.season1_runtime_clock_start(world_id text);
CREATE TABLE private.season1_continuous_host_release(world_id text);
CREATE TABLE private.season1_continuous_control(world_id text);
CREATE FUNCTION world_v2.reject_authoritative_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'immutable'; END$$;
CREATE FUNCTION private.season1_continuous_owner(text,text,text,boolean) RETURNS jsonb LANGUAGE sql AS $$SELECT CASE WHEN $1='WORLD_FIXTURE' AND $2='REG' AND $3='CONSUME' AND $4 THEN '{"mode":"RUNNING","startReceiptId":"START"}'::jsonb ELSE NULL END$$;
CREATE FUNCTION private.continuous_industry_wage_due_publication(text,jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT '{"commandId":"WAGE_FIXTURE","commandFingerprint":"WAGE_FP"}'::jsonb$$;
CREATE FUNCTION private.continuous_social_match_day_zero_due_source(text,jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT '{"startReceiptId":"START","countryId":"COUNTRY_01","planCommandId":"PLAN","planFingerprint":"PLAN_FP"}'::jsonb$$;
CREATE FUNCTION world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text) RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('commandId','COMMAND_SOCIAL_MATCH_'||repeat('A',64),'commandFingerprint','sha256:'||repeat('a',64))$$;
`);
  await db.exec(canon);
  // Actual publisher table/owner, FORCE RLS policy, immutable triggers and
  // raw ACL from the adopted SQL; not a permissive imitation.
  const prefix = pub.slice(
    pub.indexOf('create table world_v2.postwar_industry_work_publication'),
    pub.indexOf('grant insert on world_v2.command_submission'),
  );
  assert.match(prefix, /force row level security/);
  await db.exec(
    'SET SESSION AUTHORIZATION supabase_admin; GRANT CREATE ON SCHEMA world_v2 TO ' +
      owner +
      ';' +
      prefix +
      'REVOKE CREATE ON SCHEMA world_v2 FROM ' +
      owner +
      '; SET SESSION AUTHORIZATION postgres;',
  );
  const sourceFn = work.match(
    /create function private\.continuous_industry_due_source\([\s\S]*?\nend \$fn\$;/u,
  )?.[0];
  const stageFn = social.match(
    /create or replace function world_v2\.stage_continuous_due_intent\([\s\S]*?\nend \$fn\$;/u,
  )?.[0];
  assert.ok(sourceFn && stageFn);
  await db.exec(
    sourceFn +
      '\n' +
      stageFn +
      '\nREVOKE ALL ON FUNCTION ' +
      stageSig +
      ' FROM PUBLIC,anon,authenticated,service_role;',
  );
  await db.exec(
    'CREATE FUNCTION world_v2.fixture_link(text,text,text,jsonb,text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$SELECT world_v2.stage_continuous_due_intent($1,$2,$3,$4,$5)$$; REVOKE ALL ON FUNCTION world_v2.fixture_link(text,text,text,jsonb,text) FROM PUBLIC; GRANT EXECUTE ON FUNCTION world_v2.fixture_link(text,text,text,jsonb,text) TO stage_fixture_worker;',
  );
  await db.query(
    "insert into world_v2.command_submission values($1,$2,'CORE_INDUSTRY_RUN_SCHEDULE_V1','INDUSTRY','COUNTRY_01',$3,0,$4,'SCHEDULE_1')",
    [
      world,
      schedule,
      scheduleFp,
      JSON.stringify({
        endsAtSimTime: '30000',
        facilityId: 'FACILITY_1',
        runId: 'RUN_1',
        sourceRef: 'SOURCE_1',
      }),
    ],
  );
  await db.query(
    "insert into world_v2.command_receipt values($1,$2,$3,'COMMITTED','[\"EVENT_1\"]',1)",
    [world, schedule, scheduleFp],
  );
  await db.query(
    "insert into world_v2.authoritative_event values($1,'EVENT_1',$2,1,'INDUSTRY_FIRST_DAY_RUN_SCHEDULED_V1')",
    [world, schedule],
  );
  const expected =
    'INDUSTRY_WORK_' +
    H(
      (
        await one(
          "select world_v2.canonical_json(jsonb_build_array($1::text,$2::text,'INDUSTRY_FIRST_DAY_WORK_RULE_V1')) s",
          [world, scheduleFp],
        )
      ).s,
    ).toUpperCase();
  const command = 'COMMAND_' + expected;
  const event = {
    eventType: 'INDUSTRY_FIRST_DAY_WORK_DUE_V1',
    status: 'PENDING',
    priorityId: 'ORDER_PRIORITY_000',
    scheduledEventId: schedule,
    idempotencyKey: expected,
    dueSimTime: '30000',
  };
  const key = async (e) =>
    (
      await one(
        "select encode(sha256(convert_to(jsonb_build_array('season1-due-v1',$1::text,'START',$2::jsonb-'status')::text,'UTF8')),'hex') s",
        [world, JSON.stringify(e)],
      )
    ).s;
  const call = async (e = event, reg = 'REG', k = undefined) =>
    (
      await one("select world_v2.fixture_link($1,$2,$3,$4::jsonb,'START') s", [
        world,
        reg,
        k ?? (await key(e)),
        JSON.stringify(e),
      ])
    ).s;
  const acl = await one(
    "select has_table_privilege('postgres','world_v2.postwar_industry_work_publication','SELECT') raw,has_any_column_privilege('postgres','world_v2.postwar_industry_work_publication','SELECT') col",
  );
  check(!acl.raw && !acl.col, 'raw SELECT absent');
  await db.exec('SET SESSION AUTHORIZATION stage_fixture_worker');
  await assert.rejects(
    call(),
    /permission denied for table postwar_industry_work_publication/i,
  );
  passed++;
  await db.exec('SET SESSION AUTHORIZATION postgres');
  await assert.rejects(
    db.exec(candidate),
    /CONTINUOUS_WORK_STAGE_BRIDGE_REVIEW_ONLY_UNBOUND/,
  );
  passed++;
  await db.exec('ROLLBACK');
  assert.equal(candidate.split(sentinel).length, 2);
  const executable = candidate.replace(sentinel, '');
  // A pre-existing release/family cannot be silently repinned.
  await db.exec(
    "insert into private.season1_continuous_domain_family values('EXISTING')",
  );
  await assert.rejects(
    db.exec(executable),
    /CONTINUOUS_WORK_STAGE_BRIDGE_EXACT_BASELINE_REQUIRED/,
  );
  passed++;
  await db.exec(
    'ROLLBACK;delete from private.season1_continuous_domain_family',
  );
  await db.exec(executable);
  const meta = await one(
    "select p.proowner::regrole::text owner,p.prosecdef def,p.proconfig config,has_function_privilege('postgres',p.oid,'EXECUTE') allowed,has_function_privilege('stage_fixture_worker',p.oid,'EXECUTE') worker,has_function_privilege('world_v2_industry_source_publisher',p.oid,'EXECUTE') publisher from pg_proc p where p.oid=to_regprocedure($1)",
    [sig],
  );
  check(
    meta.owner === owner &&
      meta.def &&
      meta.allowed &&
      !meta.worker &&
      !meta.publisher,
    'exact helper ownership/ACL',
  );
  check(
    meta.config.join(',') === 'search_path=pg_catalog, pg_temp',
    'fixed search path',
  );
  const restored = await one(
    "select has_table_privilege('postgres','world_v2.postwar_industry_work_publication','SELECT') raw,has_any_column_privilege('postgres','world_v2.postwar_industry_work_publication','SELECT') col,pg_has_role('postgres',$1,'SET') set_member,pg_has_role('postgres',$1,'USAGE') inherited,has_schema_privilege($1,'world_v2','CREATE') create_schema,has_schema_privilege($1,'private','USAGE') private_schema",
    [owner],
  );
  check(
    Object.values(restored).every((x) => x === false),
    'temporary role and schema rights restored',
  );
  await db.exec('SET SESSION AUTHORIZATION stage_fixture_worker');
  check(
    (await call()) === null,
    'not-yet-published is HOLD, never a new publication',
  );
  await assert.rejects(
    call(event, 'WRONG'),
    /INDUSTRY_DUE_CURRENT_OWNER_REQUIRED/,
  );
  passed++;
  await assert.rejects(
    call(event, 'REG', 'x'.repeat(64)),
    /INDUSTRY_DUE_CURRENT_OWNER_REQUIRED/,
  );
  passed++;
  for (const e of [
    { ...event, dueSimTime: '30001' },
    { ...event, status: 'COMPLETED' },
    { ...event, eventType: 'UNSUPPORTED' },
  ]) {
    check((await call(e)) === null, 'wrong original rejected');
  }
  await assert.rejects(
    db.query(
      'select world_v2.read_continuous_industry_work_publication_owner($1,$2,$3,$4)',
      [world, schedule, command, 'SOURCE_1'],
    ),
    /permission denied for function/,
  );
  passed++;
  await db.exec('SET SESSION AUTHORIZATION postgres');
  await db.query(
    "insert into world_v2.command_submission values($1,$2,'CORE_INDUSTRY_FIRST_DAY_WORK_V1',null,'COUNTRY_01',$3,30000,$4,$2)",
    [
      world,
      command,
      commandFp,
      JSON.stringify({
        runId: 'RUN_1',
        scheduleCommandFingerprint: scheduleFp,
      }),
    ],
  );
  // The publication is a fixture original; STAGE never writes anything.
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.query(
    "insert into world_v2.postwar_industry_work_publication values($1,$2,$3,$4,'SOURCE_1','INDUSTRY_FIRST_DAY_WORK_RULE_V1')",
    [world, schedule, command, commandFp],
  );
  await db.exec(
    "SET SESSION AUTHORIZATION stage_fixture_worker; BEGIN; SELECT set_config('econmind.industry_source_world','PREVIOUS',true)",
  );
  const intended = {
    dueKey: await key(event),
    commandId: command,
    commandFingerprint: commandFp,
  };
  assert.deepEqual(await call(), intended);
  passed++;
  assert.deepEqual(await call(), intended);
  passed++;
  check(
    (
      await one(
        "select current_setting('econmind.industry_source_world',true) s",
      )
    ).s === 'PREVIOUS',
    'scope restored on success',
  );
  const wage = { ...event, eventType: 'INDUSTRY_OPERATING_WAGE_DUE_V1' };
  assert.deepEqual(await call(wage), {
    dueKey: await key(wage),
    commandId: 'WAGE_FIXTURE',
    commandFingerprint: 'WAGE_FP',
  });
  passed++;
  const socialEvent = {
    ...event,
    eventType: 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1',
  };
  assert.deepEqual(await call(socialEvent), {
    dueKey: await key(socialEvent),
    commandId: 'COMMAND_SOCIAL_MATCH_' + 'A'.repeat(64),
    commandFingerprint: 'sha256:' + 'a'.repeat(64),
  });
  passed++;
  await db.exec('COMMIT; SET SESSION AUTHORIZATION postgres');
  // In a transaction, a mismatched publication source still fails closed.
  await db.exec(
    "SET SESSION AUTHORIZATION supabase_admin; BEGIN; ALTER TABLE world_v2.postwar_industry_work_publication DISABLE TRIGGER industry_work_publication_immutable; UPDATE world_v2.postwar_industry_work_publication SET source_ref='WRONG'; SET SESSION AUTHORIZATION stage_fixture_worker; SAVEPOINT mismatch",
  );
  await assert.rejects(call(), /INDUSTRY_DUE_PUBLICATION_SCOPE_INVALID/);
  passed++;
  await db.exec(
    'ROLLBACK TO mismatch; ROLLBACK; SET SESSION AUTHORIZATION supabase_admin',
  );
  check(
    Number(
      (
        await one(
          'select count(*) n from world_v2.postwar_industry_work_publication',
        )
      ).n,
    ) === 1,
    'no duplicate publication',
  );
  check(
    Number(
      (await one('select count(*) n from world_v2.command_submission')).n,
    ) === 2,
    'no duplicate commands',
  );
  check(
    Number((await one('select count(*) n from world_v2.command_receipt')).n) ===
      1,
    'no new receipt',
  );
  // A helper grant or changed body invalidates the stage pin.
  await db.exec(
    'BEGIN; GRANT EXECUTE ON FUNCTION ' +
      sig +
      ' TO stage_fixture_worker; SET SESSION AUTHORIZATION stage_fixture_worker; SAVEPOINT leaked',
  );
  await assert.rejects(call(), /INDUSTRY_DUE_REVIEWED_WORK_BRIDGE_REQUIRED/);
  passed++;
  await db.exec(
    'ROLLBACK TO leaked; ROLLBACK; SET SESSION AUTHORIZATION supabase_admin',
  );
  console.log(
    'CONTINUOUS_WORK_STAGE_FORCE_RLS_BRIDGE_PASS',
    native ? 'PG17' : 'PGLITE',
    passed,
  );
} finally {
  await db.close();
}
