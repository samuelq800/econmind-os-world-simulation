import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { Client } from 'pg';
const native = process.env.ECONMIND_DAILY_EVIDENCE_PG17 === '1';
let db;
if (native) {
  const c = new Client({
    host: '127.0.0.1',
    port: 55501,
    database: 'postgres',
    user: 'postgres',
    password: 'disposable-daily-evidence-fixture',
    statement_timeout: 15000,
  });
  await c.connect();
  const s = (
    await c.query(
      "select current_setting('cluster_name') name,current_setting('server_version_num') version,host(inet_server_addr()) host,current_database() db",
    )
  ).rows[0];
  assert.equal(s.name, 'econmind_daily_evidence_fixture');
  assert.match(s.version, /^17[0-9]{4}$/);
  assert.equal(s.host, '127.0.0.1');
  assert.equal(s.db, 'postgres');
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
const H = (s) => createHash('sha256').update(s).digest('hex');
const sql = readFileSync(
  process.argv[2] ??
    new URL(
      '../../database/proposals/continuous-owner/continuous-daily-scheduled-evidence-review.sql',
      import.meta.url,
    ),
  'utf8',
);
const due = readFileSync(
  process.argv[3] ??
    new URL(
      '../../database/proposals/continuous-owner/registered-due-receipt.sql',
      import.meta.url,
    ),
  'utf8',
);
assert.equal(
  H(due),
  '166bb277376403601b4f2589f3cf6e869aaa24bb40360ff4acfd51c53f06beb6',
);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_DAILY_SCHEDULED_EVIDENCE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(sql.split(sentinel).length, 2);
const row = async (s, v) => (await db.query(s, v)).rows[0];
const world = 'WORLD_FIXTURE',
  original = 'a'.repeat(64),
  observed = '2026-01-01T00:00:00.000Z',
  start = 'START_FIXTURE';
const initial = {
  scheduledEventId: 'EVENT_FIXTURE',
  priorityId: 'ORDER_PRIORITY_100',
  dueSimTime: '86400000',
  status: 'PENDING',
  eventType: 'FIXTURE',
};
try {
  await db.exec(`
 CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;
 CREATE SCHEMA world_v2;CREATE SCHEMA private;
 CREATE FUNCTION world_v2.reject_authoritative_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'immutable';END$$;
 CREATE FUNCTION world_v2.canonical_json(jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$SELECT $1::text$$;
 CREATE TABLE private.season1_runtime_clock_binding(world_id text PRIMARY KEY);
 CREATE TABLE private.season1_runtime_clock_start(world_id text PRIMARY KEY,receipt_id text,anchor_real timestamptz,scheduler_bytes text,scheduler_sha256 text,receipt_sha256 text);
 CREATE TABLE private.season1_runtime_clock_head(world_id text PRIMARY KEY,start_receipt_id text,revision bigint,observed_at timestamptz,sim_time bigint,scheduler_bytes text,scheduler_sha256 text,fact_sha256 text);
 CREATE TABLE private.season1_runtime_clock_advance_fact(world_id text,revision bigint,start_receipt_id text,fact_sha256 text,scheduler_sha256 text,observed_at timestamptz,sim_time bigint);
 CREATE TABLE world_v2.command_submission(world_id text,command_id text,command_fingerprint text,sim_time bigint,PRIMARY KEY(world_id,command_id),UNIQUE(world_id,command_id,command_fingerprint));
 CREATE TABLE world_v2.command_queue(world_id text,command_id text,authority_kind text,queue_state text,available_at_sim_time bigint,priority_rank int,PRIMARY KEY(world_id,command_id));
 CREATE TABLE world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,world_version_after bigint,sim_time bigint,event_ids jsonb,PRIMARY KEY(world_id,command_id));
 CREATE TABLE world_v2.authoritative_event(world_id text,event_id text,world_version bigint,causation_command_id text,PRIMARY KEY(world_id,event_id));
 CREATE TABLE private.fixture_owner(ok boolean,clear boolean);INSERT INTO private.fixture_owner VALUES(true,true);
 CREATE FUNCTION private.season1_continuous_owner(p_world text,p_reg text,p_action text,p_lock boolean) RETURNS jsonb LANGUAGE sql AS $$SELECT CASE WHEN ok AND p_world='WORLD_FIXTURE' AND p_reg='REG_FIXTURE' AND p_action='CONSUME' AND p_lock THEN jsonb_build_object('mode','RUNNING','startReceiptId','START_FIXTURE') END FROM private.fixture_owner$$;
 `);
  await db.exec(due);
  await assert.rejects(
    db.exec(sql),
    /CONTINUOUS_DAILY_SCHEDULED_EVIDENCE_REVIEW_ONLY_UNBOUND/,
  );
  await db.exec('ROLLBACK');
  await db.exec(sql.replace(sentinel, ''));
  const initialState = JSON.stringify({
    clock: { simTime: '86400000' },
    scheduledEvents: [initial],
    seasonStatus: 'RUNNING',
  });
  await db.query(
    'insert into private.season1_runtime_clock_binding values($1)',
    [world],
  );
  await db.query(
    'insert into private.season1_runtime_clock_start values($1,$2,$3,$4,$5,$6)',
    [world, start, observed, initialState, H(initialState), original],
  );
  await db.query(
    'insert into private.season1_runtime_clock_head values($1,$2,1,$3,86400000,$4,$5,$6)',
    [world, start, observed, initialState, H(initialState), original],
  );
  await db.query(
    'insert into private.season1_runtime_clock_advance_fact values($1,1,$2,$3,$4,$5,86400000)',
    [world, start, original, H(initialState), observed],
  );
  const read = async (
    rev = '1',
    fact = original,
    boundary = '1',
    reg = 'REG_FIXTURE',
  ) =>
    (
      await row(
        'select world_v2.read_continuous_daily_scheduled_evidence($1,$2,$3::bigint,$4,$5::bigint) s',
        [world, reg, rev, fact, boundary],
      )
    ).s;
  assert.deepEqual(await read('1', original, '2'), { state: 'NOT_DUE' });
  await assert.rejects(read('0'), /DAILY_EVIDENCE_CHECKPOINT_CHANGED/);
  await assert.rejects(
    read('1', original, '1', 'OTHER'),
    /DAILY_EVIDENCE_OWNER_REQUIRED/,
  );
  assert.deepEqual(await read(), { state: 'WAIT_SCHEDULE_AUTHORITY' });
  await db.exec(
    'CREATE FUNCTION private.assert_continuous_schedule_registration_clear(text) RETURNS boolean LANGUAGE sql AS $$SELECT clear FROM private.fixture_owner$$;UPDATE private.fixture_owner SET clear=false',
  );
  assert.deepEqual(await read(), { state: 'WAIT_SCHEDULE_REGISTRATION' });
  await db.exec('UPDATE private.fixture_owner SET clear=true');
  assert.deepEqual(await read(), { state: 'WAIT_DUE_EVENTS' });
  await db.exec(`CREATE FUNCTION world_v2.stage_continuous_due_intent(text,text,text,jsonb,text) RETURNS jsonb LANGUAGE plpgsql AS $$BEGIN
 INSERT INTO world_v2.command_submission VALUES($1,'CMD_FIXTURE','sha256:'||repeat('b',64),86400000);
 INSERT INTO world_v2.command_queue VALUES($1,'CMD_FIXTURE','VERSIONED_AUTOMATIC','PENDING',86400000,100);
 RETURN jsonb_build_object('dueKey',$3,'commandId','CMD_FIXTURE','commandFingerprint','sha256:'||repeat('b',64));END$$`);
  const stage = async () =>
    (
      await row(
        "select world_v2.process_continuous_due_head($1,'REG_FIXTURE',1,$2) s",
        [world, original],
      )
    ).s;
  assert.equal((await stage()).state, 'BACKLOG');
  await db.query(
    "update world_v2.command_queue set queue_state='FINALIZED' where world_id=$1",
    [world],
  );
  await db.query(
    "insert into world_v2.command_receipt values($1,'CMD_FIXTURE','sha256:'||repeat('b',64),'COMMITTED',1,86400000,'[\"EFFECT\"]')",
    [world],
  );
  await db.query(
    "insert into world_v2.authoritative_event values($1,'EFFECT',1,'CMD_FIXTURE')",
    [world],
  );
  const done = await stage();
  assert.ok(done.completedDueKey);
  const p = await read(done.checkpoint.revision, done.checkpoint.factSha256);
  assert.equal(p.state, 'KNOWN_SCHEDULED_EVIDENCE_ONLY_NOT_PHASE_CLOSURE');
  assert.equal(p.verifiedCompletedCount, 1);
  assert.equal(p.completedAfterBoundaryCount, 0);
  assert.equal(p.stageId, 'EXECUTE_SCHEDULED_EVENTS');
  assert.equal(p.boundarySimTime, '86400000');
  assert.deepEqual(
    await read(done.checkpoint.revision, done.checkpoint.factSha256),
    p,
  );
  await db.query(
    "insert into world_v2.command_queue values($1,'OTHER','VERSIONED_AUTOMATIC','PENDING',86400000,100)",
    [world],
  );
  assert.deepEqual(
    await read(done.checkpoint.revision, done.checkpoint.factSha256),
    { state: 'WAIT_AUTOMATIC_QUEUE' },
  );
  await db.query("delete from world_v2.command_queue where command_id='OTHER'");
  await db.query(
    "update world_v2.command_receipt set outcome='REJECTED' where command_id='CMD_FIXTURE'",
  );
  await assert.rejects(
    read(done.checkpoint.revision, done.checkpoint.factSha256),
    /DAILY_EVIDENCE_RECEIPT_INVALID/,
  );
  await db.query(
    "update world_v2.command_receipt set outcome='COMMITTED' where command_id='CMD_FIXTURE'",
  );
  await db.query(
    "delete from world_v2.authoritative_event where event_id='EFFECT'",
  );
  await assert.rejects(
    read(done.checkpoint.revision, done.checkpoint.factSha256),
    /DAILY_EVIDENCE_EVENT_LINEAGE_INVALID/,
  );
  await db.query(
    "insert into world_v2.authoritative_event values($1,'EFFECT',1,'CMD_FIXTURE')",
    [world],
  );
  await db.query('UPDATE private.fixture_owner SET ok=false');
  await assert.rejects(
    read(done.checkpoint.revision, done.checkpoint.factSha256),
    /DAILY_EVIDENCE_OWNER_REQUIRED/,
  );
  assert.equal(
    Number(
      (await row('select count(*) n from private.season1_runtime_due_fact')).n,
    ),
    1,
  );
  assert.equal(
    Number((await row('select count(*) n from world_v2.command_receipt')).n),
    1,
  );
  console.log(
    'DAILY_SCHEDULED_EVIDENCE_REAL_DUE_FUNCTION_READBACK_NO_PHASE_CLOSURE_PASS',
    native ? 'PG17' : 'PGLITE',
  );
} finally {
  await db.close();
}
