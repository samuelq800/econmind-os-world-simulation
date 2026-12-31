import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
const native = process.env.ECONMIND_SOCIAL_CAPTURE_PG17 === '1';
const hash = (x) => createHash('sha256').update(x).digest('hex');
let db;
if (native) {
  assert.equal(process.env.FIXTURE_PORT, '55496');
  const c = new Client({
    host: '127.0.0.1',
    port: 55496,
    database: 'postgres',
    user: 'supabase_admin',
    password: 'disposable-social-capture-fixture',
    statement_timeout: 15000,
  });
  await c.connect();
  const p = (
    await c.query(
      "select current_setting('cluster_name') cluster,current_setting('server_version_num') version,host(inet_server_addr()) ip,inet_server_port() port,current_database() db,pg_is_in_recovery() recovery,session_user",
    )
  ).rows[0];
  assert.equal(p.cluster, 'econmind_social_capture_fixture');
  assert.match(p.version, /^17[0-9]{4}$/);
  assert.equal(p.ip, '127.0.0.1');
  assert.equal(p.port, 55496);
  assert.equal(p.db, 'postgres');
  assert.equal(p.recovery, false);
  assert.equal(p.session_user, 'supabase_admin');
  assert.equal(
    Number(
      (
        await c.query(
          "select count(*) n from pg_namespace where nspname in ('world_v2','private')",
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
const sql = readFileSync(
  process.argv[2] ??
    new URL(
      '../../database/proposals/continuous-owner/social-match-day-zero-capture-review.sql',
      import.meta.url,
    ),
  'utf8',
);
const canonical = readFileSync(
  process.argv[3] ??
    new URL(
      '../../database/proposals/canonical-json-scalar-fast-path.sql',
      import.meta.url,
    ),
  'utf8',
);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_MATCH_CAPTURE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
const world = 'WORLD_FIXTURE',
  country = 'COUNTRY_01',
  user = '11111111-1111-4111-8111-111111111111';
const fp = 'sha256:' + 'a'.repeat(64),
  ef = 'sha256:' + 'b'.repeat(64);
const encode = async (x) =>
  (
    await db.query('select world_v2.canonical_json($1::jsonb) s', [
      JSON.stringify(x),
    ])
  ).rows[0].s;
const rows = async (s, v) => (await db.query(s, v)).rows;
try {
  await db.exec(`
CREATE SCHEMA world_v2;CREATE SCHEMA private;CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
CREATE ROLE fixture_worker;
CREATE TABLE world_v2.command_submission(world_id text,command_id text,command_type text,office_id text,country_id text,command_fingerprint text,sim_time bigint,canonical_payload text,idempotency_key text,payload_sha256 text,expected_world_version bigint,actor_id text,auth_subject uuid,schema_version text,correlation_id text,primary key(world_id,command_id));
CREATE TABLE world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,event_ids jsonb,world_version_after bigint,primary key(world_id,command_id));
CREATE TABLE world_v2.authoritative_event(world_id text,event_id text,causation_command_id text,event_type text,corrects_event_id text,world_version bigint,payload_sha256 text,event_fingerprint text,canonical_payload text,sim_time bigint,schema_version text,correlation_id text,event_sequence bigint,primary key(world_id,event_id));
CREATE TABLE world_v2.financial_posting_batch(world_id text,causation_command_id text);
CREATE TABLE world_v2.inventory_posting(world_id text,causation_command_id text);
CREATE FUNCTION world_v2.authoritative_sha256(value text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$SELECT encode(sha256(convert_to(value,'UTF8')),'hex')$$;
CREATE TABLE private.season1_continuous_control(world_id text,registration_ref text,start_receipt_id text,revoked_at timestamptz);
CREATE TABLE private.season1_runtime_clock_binding(world_id text);
CREATE TABLE private.fixture_clock(world_id text,state jsonb,owner_state jsonb);
CREATE FUNCTION private.season1_continuous_owner(p_world text,p_reg text,p_mode text,p_lock boolean) RETURNS jsonb LANGUAGE sql VOLATILE AS $$SELECT owner_state FROM private.fixture_clock WHERE world_id=p_world$$;
CREATE FUNCTION private.season1_runtime_clock_current(p_world text) RETURNS jsonb LANGUAGE sql VOLATILE AS $$SELECT state FROM private.fixture_clock WHERE world_id=p_world$$;
CREATE TABLE private.season1_runtime_schedule_intent(world_id text,start_receipt_id text,schedule_command_id text,command_fingerprint text,receipt_sha256 text,event_original jsonb,primary key(world_id,schedule_command_id));
INSERT INTO private.season1_continuous_control VALUES ('WORLD_FIXTURE','REG','START',NULL);
INSERT INTO private.season1_runtime_clock_binding VALUES ('WORLD_FIXTURE');
INSERT INTO private.fixture_clock VALUES ('WORLD_FIXTURE','{"startReceiptId":"START","simTime":"60000"}','{"startReceiptId":"START","mode":"RUNNING"}');
`);
  await db.exec(canonical);
  await assert.rejects(
    db.exec(sql),
    /CONTINUOUS_SOCIAL_MATCH_CAPTURE_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  assert.equal(sql.split(sentinel).length, 2);
  await db.exec(sql.replace(sentinel, ''));
  assert.equal(
    (
      await rows(
        "select count(*) n from pg_trigger where tgname='social_capture_fixture'",
      )
    )[0].n.toString(),
    '0',
  );
  // The real installer must refuse the missing full-season verifier. No
  // authorizing stub is installed, even in this disposable fixture.
  const attachment = readFileSync(
    'docs/reviews/preopen-recovery-20261224/social-capture-attachment-review.sql',
    'utf8',
  );
  await db.exec(attachment);
  await assert.rejects(
    db.query(
      'select pg_temp.attach_social_day_zero_capture($1,$2,NULL,NULL,NULL)',
      [world, 'REG'],
    ),
    /FULL_SEASON_SOCIAL_OWNER_REQUIRED/,
  );
  const installed = async () =>
    rows(`select tgname, tgtype, tgenabled, tgnargs, tgqual is null as unconditional
      from pg_trigger where tgrelid='world_v2.command_receipt'::regclass
      and tgfoid='private.capture_continuous_social_match_day_zero()'::regprocedure`);
  assert.deepEqual(await installed(), []);
  // Exercise only the exact DDL in the existing disposable capture test.
  const statements = attachment.match(/CREATE TRIGGER[^;]+;/gu);
  assert.equal(statements?.length, 1);
  await db.exec('BEGIN');
  await db.exec(statements[0]);
  assert.deepEqual(await installed(), [
    {
      tgname: 'capture_continuous_social_match_day_zero',
      tgtype: 5,
      tgenabled: 'O',
      tgnargs: 0,
      unconditional: true,
    },
  ]);
  await db.exec('ROLLBACK');
  assert.deepEqual(await installed(), []);
  await db.exec(statements[0]);
  async function plan(id, patch = {}, eventPatch = {}) {
    const terms = {
      schemaVersion: 'social-employment-service-plan-v1',
      locationId: 'CITY',
      skill: 'GENERAL',
      positionId: 'POSITION',
      servicePoolId: 'POOL',
      requestedMatches: '2',
      dueDayIndex: '0',
      ...patch,
    };
    const body = {
      schemaVersion: 'social-employment-service-event-v1',
      command: {
        worldId: world,
        commandId: id,
        countryId: country,
        officeId: 'SOCIAL',
        commandType: 'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1',
        simTime: '60000',
        payload: terms,
        idempotencyKey: id,
        expectedWorldVersion: '0',
        actorId: 'ACTOR',
        authSubject: user,
        schemaVersion: 'command-v1',
        correlationId: 'CORR',
      },
      readFacts: { boundary: { dayIndex: '0', kind: 'E01_DAILY' } },
      beforeStateHash: fp,
      afterStateHash: ef,
      ...eventPatch,
    };
    const p = await encode(terms),
      b = await encode(body);
    const cfp =
      'sha256:' +
      hash(
        'SHA-256\n' +
          (await encode({
            actorId: 'ACTOR',
            authSubject: user,
            commandId: id,
            commandType: 'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1',
            countryId: country,
            expectedWorldVersion: '0',
            idempotencyKey: id,
            officeId: 'SOCIAL',
            canonicalPayload: p,
            schemaVersion: 'command-v1',
            simTime: '60000',
            worldId: world,
          })),
      );
    const efp =
      'sha256:' +
      hash(
        'SHA-256\n' +
          (await encode({
            causationCommandId: id,
            correlationId: 'CORR',
            correctsEventId: null,
            eventId: id + '_EVENT',
            eventType: 'SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1',
            canonicalPayload: b,
            schemaVersion: 'event-v1',
            sequence: '1',
            simTime: '60000',
            worldId: world,
            worldVersion: '1',
          })),
      );
    await db.query(
      "INSERT INTO world_v2.command_submission VALUES ($1,$2,'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1','SOCIAL',$3,$4,60000,$5,$2,$6,0,'ACTOR',$7::uuid,'command-v1','CORR')",
      [world, id, country, cfp, p, 'sha256:' + hash('SHA-256\n' + p), user],
    );
    await db.query(
      "INSERT INTO world_v2.authoritative_event VALUES ($1,$2,$3,'SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1',NULL,1,$4,$5,$6,60000,'event-v1','CORR',1)",
      [world, id + '_EVENT', id, 'sha256:' + hash('SHA-256\n' + b), efp, b],
    );
    const receipt = (outcome = 'COMMITTED') =>
      db.query(
        'INSERT INTO world_v2.command_receipt VALUES ($1,$2,$3,$4,$5::jsonb,1)',
        [world, id, cfp, outcome, JSON.stringify([id + '_EVENT'])],
      );
    return receipt;
  }
  let good = await plan('PLAN_A');
  await good();
  let s = (
    await rows('select * from private.season1_runtime_schedule_intent')
  )[0];
  assert.equal(s.schedule_command_id, 'PLAN_A');
  assert.equal(s.event_original.eventType, 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1');
  assert.equal(s.event_original.dueSimTime, '60000');
  assert.equal(s.event_original.priorityId, 'ORDER_PRIORITY_000');
  let read = (
    await rows(
      "select private.continuous_social_match_day_zero_plan('WORLD_FIXTURE','PLAN_A') s",
    )
  )[0].s;
  assert.equal(read.schedulerKey, s.event_original.idempotencyKey);
  assert.equal(
    read.planFingerprint,
    (
      await rows(
        "select command_fingerprint from world_v2.command_submission where command_id='PLAN_A'",
      )
    )[0].command_fingerprint,
  );
  // A filtered posting table cannot prove this plan has no postings.
  // Exercise the real SECURITY DEFINER under an isolated non-bypass owner.
  for (const table of ['financial_posting_batch', 'inventory_posting']) {
    await db.exec('BEGIN');
    try {
      await db.exec(`
        CREATE ROLE social_visibility_probe NOLOGIN NOBYPASSRLS;
        GRANT USAGE ON SCHEMA world_v2,private TO social_visibility_probe;
        GRANT SELECT ON world_v2.command_submission,world_v2.command_receipt,
          world_v2.authoritative_event,world_v2.financial_posting_batch,
          world_v2.inventory_posting TO social_visibility_probe;
        ALTER FUNCTION private.continuous_social_match_day_zero_plan(text,text)
          OWNER TO social_visibility_probe;
      `);
      const reread = async () =>
        (
          await rows(
            "select private.continuous_social_match_day_zero_plan('WORLD_FIXTURE','PLAN_A') s",
          )
        )[0].s;
      assert.deepEqual(await reread(), read);
      await db.exec(
        `INSERT INTO world_v2.${table} VALUES ('WORLD_FIXTURE','PLAN_A')`,
      );
      assert.equal(await reread(), null);
      await db.exec(`ALTER TABLE world_v2.${table} ENABLE ROW LEVEL SECURITY;
        SET LOCAL ROLE social_visibility_probe`);
      const visibility = (
        await rows(`SELECT row_security_active('world_v2.${table}') active,
        count(*)::integer visible FROM world_v2.${table}`)
      )[0];
      assert.deepEqual(visibility, { active: true, visible: 0 });
      await db.exec('RESET ROLE');
      assert.equal(await reread(), null, 'filtered posting accepted: ' + table);
      console.log('PASS visible and hidden posting rejected', table);
    } finally {
      await db.exec('ROLLBACK');
    }
  }
  for (const version of [1, 2]) {
    await db.query(
      "insert into world_v2.authoritative_event select world_id,'UNRECEIPTED_EVENT',causation_command_id,event_type,corrects_event_id,$1,payload_sha256,event_fingerprint,canonical_payload,sim_time,schema_version,correlation_id,event_sequence+1 from world_v2.authoritative_event where world_id=$2 and event_id='PLAN_A_EVENT'",
      [version, world],
    );
    assert.equal(
      (
        await rows(
          "select private.continuous_social_match_day_zero_plan('WORLD_FIXTURE','PLAN_A') s",
        )
      )[0].s,
      null,
    );
    await db.query(
      "delete from world_v2.authoritative_event where event_id='UNRECEIPTED_EVENT' and world_id=$1",
      [world],
    );
  }
  assert.deepEqual(
    (
      await rows(
        "select private.continuous_social_match_day_zero_plan('WORLD_FIXTURE','PLAN_A') s",
      )
    )[0].s,
    read,
  );
  await assert.rejects(good(), /duplicate key/i);
  let future = await plan('PLAN_FUTURE', { dueDayIndex: '1' });
  await assert.rejects(future(), /EXACT_DAY_ZERO_PLAN_REQUIRED/);
  let wrong = await plan('PLAN_WRONG', {}, { schemaVersion: 'wrong' });
  await assert.rejects(wrong(), /EXACT_DAY_ZERO_PLAN_REQUIRED/);
  let corrupted = await plan('PLAN_CORRUPTED');
  await db.query(
    "UPDATE world_v2.authoritative_event SET event_fingerprint=$1 WHERE causation_command_id='PLAN_CORRUPTED'",
    [ef],
  );
  await assert.rejects(corrupted(), /EXACT_DAY_ZERO_PLAN_REQUIRED/);
  assert.equal(
    (
      await rows(
        "select count(*) n from world_v2.command_receipt where command_id in ('PLAN_FUTURE','PLAN_WRONG','PLAN_CORRUPTED')",
      )
    )[0].n.toString(),
    '0',
  );
  let no = await plan('PLAN_REJECT');
  await no('REJECTED');
  let revoked = await plan('PLAN_REVOKED');
  await db.exec(
    'UPDATE private.season1_continuous_control SET revoked_at=clock_timestamp()',
  );
  await assert.rejects(revoked(), /OWNER_REQUIRED/);
  await db.exec(
    'UPDATE private.season1_continuous_control SET revoked_at=NULL; UPDATE private.fixture_clock SET state=\'{"startReceiptId":"START","simTime":"86400000"}\'',
  );
  let late = await plan('PLAN_LATE');
  await assert.rejects(late(), /EXACT_DAY_ZERO_PLAN_REQUIRED/);
  assert.equal(
    (
      await rows(
        'select count(*) n from private.season1_runtime_schedule_intent',
      )
    )[0].n.toString(),
    '1',
  );
  assert.equal(
    (
      await rows(
        "select has_function_privilege('authenticated','private.continuous_social_match_day_zero_plan(text,text)','EXECUTE') ok",
      )
    )[0].ok,
    false,
  );
  console.log(
    'CONTINUOUS_SOCIAL_DAY_ZERO_CAPTURE_COMMITTED_ATOMIC_FAIL_CLOSED_PASS',
    native ? 'PG17' : 'PGLITE',
    JSON.stringify({
      oneIntent: true,
      receiptAtomic: true,
      dayZeroOnly: true,
      revokedBlocked: true,
      publicExec: false,
    }),
  );
} finally {
  await db.close();
}
