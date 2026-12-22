// Source/link and shared schedule integration against a synthetic isolated
// PGlite custody oracle. Not production enrollment or a full-domain proof.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { installAdditionalOwnerSplices } from './continuous-additional-owner-splices-fixture.mjs';
const db = new PGlite();
const sha = (x) => createHash('sha256').update(x).digest('hex');
const world = 'WORLD_FIXTURE',
  fp = 'sha256:' + 'a'.repeat(64),
  workFp = 'sha256:' + 'b'.repeat(64),
  eventFp = 'sha256:' + 'c'.repeat(64),
  seed = 'sha256:' + 'd'.repeat(64);
const fetchSql = async (name) =>
  readFile(
    new URL(
      '../../database/proposals/continuous-owner/' + name,
      import.meta.url,
    ),
    'utf8',
  );
const first = async (q, args = []) => (await db.query(q, args)).rows[0];
try {
  await db.exec(`create schema world_v2;create schema private;
create role anon;create role authenticated;create role service_role;
create table world_v2.command_submission(world_id text,command_id text,command_fingerprint text,command_type text,office_id text,country_id text,canonical_payload text,sim_time bigint,idempotency_key text,primary key(world_id,command_id));
create table world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,world_version_after bigint,event_ids jsonb);
create table world_v2.authoritative_event(world_id text,event_id text,world_version bigint,causation_command_id text,event_type text,sim_time bigint,event_fingerprint text,canonical_payload text,payload_sha256 text,corrects_event_id text);
create table world_v2.financial_posting_batch(world_id text,causation_command_id text);
create table world_v2.inventory_posting(world_id text,causation_command_id text);
create table world_v2.runtime_opening_admission(world_id text,seed_id text,seed_fingerprint text,admission_ref text);
create table world_v2.postwar_industry_first_day_source(world_id text,country_id text,facility_id text,source_ref text,source_sha256 text,source_text text,seed_id text,seed_fingerprint text,admission_ref text,registration_ref text);
create table world_v2.postwar_industry_first_day_source_revocation(world_id text,source_ref text);
create table world_v2.postwar_industry_original_revocation(world_id text,registration_ref text);
create table world_v2.postwar_industry_wage_publication(world_id text,country_id text,facility_id text,run_id text,work_event_id text,work_event_fingerprint text,command_id text,command_fingerprint text,policy_version text,source_ref text,seed_fingerprint text,admission_ref text);
create table world_v2.social_operating_match_publisher(world_id text,country_id text,grant_ref text,registration_ref text,rule_version text);
create table world_v2.social_operating_match_publisher_revocation(grant_ref text);
create table world_v2.social_operating_source_revocation(registration_ref text);
create table world_v2.social_operating_match_publication(world_id text,plan_command_id text,rule_version text,grant_ref text,command_id text,command_fingerprint text);

create table world_v2.postwar_industry_work_publication(world_id text,schedule_command_id text,command_id text,command_fingerprint text,source_ref text,rule_version text);
create table private.season1_continuous_control(world_id text,registration_ref text,start_receipt_id text,revoked_at timestamptz);
create table private.season1_runtime_clock_binding(world_id text);
create table private.season1_runtime_schedule_intent(world_id text,start_receipt_id text,schedule_command_id text,command_fingerprint text,receipt_sha256 text,event_original jsonb,primary key(world_id,schedule_command_id));
create table private.season1_runtime_schedule_fact(world_id text,revision bigint,start_receipt_id text,predecessor_sha256 text,observed_at timestamptz,sim_time bigint,scheduler_sha256 text,schedule_command_id text,fact_original text,fact_sha256 text,primary key(world_id,revision),unique(world_id,schedule_command_id));
create table private.season1_runtime_clock_head(world_id text primary key,start_receipt_id text,revision bigint,observed_at timestamptz,sim_time bigint,scheduler_bytes text,scheduler_sha256 text,fact_sha256 text);
create table private.season1_runtime_due_link(world_id text,event_id text);
create table private.fixture_owner(ok boolean);insert into private.fixture_owner values(true);
create function private.season1_continuous_owner(text,text,text,boolean) returns jsonb language sql as $$select case when $1='WORLD_FIXTURE' and $2='REG_FIXTURE' and $3='CONSUME' and (select ok from private.fixture_owner) then jsonb_build_object('mode','RUNNING','startReceiptId','START_1') end$$;
create function private.season1_runtime_clock_current(p_world text) returns jsonb language sql as $$select jsonb_build_object('startReceiptId',start_receipt_id,'revision',revision::text,'observedAt',to_char(observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'simTime',sim_time::text,'schedulerBytes',scheduler_bytes,'schedulerSha256',scheduler_sha256,'factSha256',fact_sha256) from private.season1_runtime_clock_head where world_id=p_world$$;
create function private.continuous_industry_due_source(text,jsonb) returns jsonb language sql as $$select null::jsonb$$;
`);
  const canon = await readFile(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(
    canon.slice(
      0,
      canon.indexOf('create or replace function world_v2.authoritative_sha256'),
    ),
  );
  await db.exec(
    "create function world_v2.authoritative_sha256(value text) returns text language sql immutable as $$select encode(sha256(convert_to(value,'UTF8')),'hex')$$",
  );
  await installAdditionalOwnerSplices(db, 'BOTH');
  await db.exec(await fetchSql('social-match-due-publication-link.sql'));
  await db.exec(await fetchSql('industry-wage-due-publication-link.sql'));
  await db.exec(await fetchSql('additional-schedule-registration.sql'));
  await db.exec(
    "insert into private.season1_continuous_control values('WORLD_FIXTURE','REG_FIXTURE','START_1',null);insert into private.season1_runtime_clock_binding values('WORLD_FIXTURE')",
  );
  const initial = {
    scheduledEvents: [
      {
        scheduledEventId: 'PLAN_A',
        eventType: 'SOCIAL_JOB_MATCH_DUE_V1',
        priorityId: 'ORDER_PRIORITY_000',
        status: 'COMPLETED',
        dueSimTime: '1000',
        idempotencyKey: 'OLD',
      },
    ],
  };
  const raw = (
    await first('select world_v2.canonical_json($1::jsonb) r', [initial])
  ).r;
  await db.query(
    "insert into private.season1_runtime_clock_head values($1,'START_1',1,'2026-01-01T00:00:00Z',1000,$2,$3,$4)",
    [world, raw, sha(raw), 'e'.repeat(64)],
  );
  await db.query(
    "insert into world_v2.social_operating_match_publisher values($1,'COUNTRY_01','GRANT_1','REG_1','SOCIAL_JOB_MATCH_RULE_V1')",
    [world],
  );
  const plan = async (id, sim) => {
    const planFp = id === 'PLAN_B' ? fp : 'sha256:' + sha(id);
    await db.query(
      "insert into world_v2.command_submission values($1,$2,$3,'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1','SOCIAL','COUNTRY_01','{\"dueDayIndex\":\"0\"}',$4,$2)",
      [world, id, planFp, sim],
    );
    await db.query(
      "insert into world_v2.authoritative_event(world_id,event_id,world_version,causation_command_id,event_type,sim_time) values($1,$2,1,$3,'SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1',$4)",
      [world, id + '_EVENT', id, sim],
    );
    return db.query(
      "insert into world_v2.command_receipt values($1,$2,$3,'COMMITTED',1,$4::jsonb)",
      [world, id, planFp, JSON.stringify([id + '_EVENT'])],
    );
  };
  const register = async (rev, fact) =>
    (
      await first(
        "select world_v2.register_next_continuous_industry_schedule($1,'REG_FIXTURE',$2,$3) r",
        [world, rev, fact],
      )
    ).r;
  await assert.rejects(
    plan('PLAN_LATE', 999),
    /CONTINUOUS_IMMEDIATE_SCHEDULE_LATE_OR_ORIGINAL_MISSING/,
  );
  await assert.rejects(
    plan('PLAN_INVALID', 1001),
    /CONTINUOUS_IMMEDIATE_SCHEDULE_LATE_OR_ORIGINAL_MISSING/,
  );
  await plan('PLAN_B', 1000);
  assert.equal(
    (
      await first(
        'select count(*)::int n from private.season1_runtime_schedule_intent',
      )
    ).n,
    1,
  );
  await assert.rejects(
    register(0, 'e'.repeat(64)),
    /CONTINUOUS_SCHEDULE_CHECKPOINT_CHANGED/,
  );
  let out = await register(1, 'e'.repeat(64));
  assert.equal(out.state, 'REGISTERED');
  assert.equal(out.event.scheduledEventId, 'PLAN_B');
  assert.equal((await register(2, out.checkpoint.factSha256)).state, 'CURRENT');
  const key = (
    await first(
      "select 'COMMAND_SOCIAL_MATCH_'||upper(encode(sha256(convert_to(jsonb_build_array('GRANT_1'::text,$1::text,'SOCIAL_JOB_MATCH_RULE_V1'::text)::text,'UTF8')),'hex')) k",
      [fp],
    )
  ).k;
  assert.equal(out.event.idempotencyKey, key);
  const sourceText = 'synthetic source',
    sourceSha = sha(sourceText);
  await db.query(
    "insert into world_v2.runtime_opening_admission values($1,'SEED_1',$2,'ADMISSION_1')",
    [world, seed],
  );
  await db.query(
    "insert into world_v2.postwar_industry_first_day_source values($1,'COUNTRY_01','FACILITY_1','SOURCE_1',$2,$3,'SEED_1',$4,'ADMISSION_1','REG_1')",
    [world, sourceSha, sourceText, seed],
  );
  const body = JSON.stringify({
    schemaVersion: 'postwar-industry-completed-work-v1',
    seedId: 'SEED_1',
    seedFingerprint: seed,
    admissionRef: 'ADMISSION_1',
    worldId: world,
    countryId: 'COUNTRY_01',
    facilityId: 'FACILITY_1',
    runId: 'RUN_1',
    policy: { sourceRef: 'SOURCE_1', sourceRawSha256: sourceSha },
  });
  await db.query(
    "insert into world_v2.command_submission values($1,'WORK_1',$2,'CORE_INDUSTRY_FIRST_DAY_WORK_V1',null,'COUNTRY_01','{}',1000,'WORK_1')",
    [world, workFp],
  );
  await db.query(
    "insert into world_v2.authoritative_event values($1,'WORK_EVENT_1',2,'WORK_1','INDUSTRY_FIRST_DAY_WORK_COMPLETED_V1',1000,$2,$3,$4,null)",
    [world, eventFp, body, 'sha256:' + sha('SHA-256\n' + body)],
  );
  await db.query(
    "insert into world_v2.command_receipt values($1,'WORK_1',$2,'COMMITTED',2,'[\"WORK_EVENT_1\"]')",
    [world, workFp],
  );
  out = await register(2, out.checkpoint.factSha256);
  assert.equal(out.state, 'REGISTERED');
  assert.equal(out.event.scheduledEventId, 'WORK_EVENT_1');
  assert.equal(out.event.eventType, 'INDUSTRY_OPERATING_WAGE_DUE_V1');
  await plan('PLAN_0', 1000);
  await assert.rejects(
    register(3, out.checkpoint.factSha256),
    /CONTINUOUS_SCHEDULE_PREFIX_CONFLICT/,
  );
  const wrongKey = 'f'.repeat(64);
  await assert.rejects(
    db.query(
      "select world_v2.stage_continuous_due_intent($1,'REG_FIXTURE',$2,$3,'START_1')",
      [world, wrongKey, out.event],
    ),
    /INDUSTRY_DUE_CURRENT_OWNER_REQUIRED/,
  );
  assert.equal(
    (
      await first(
        'select count(*)::int n from private.season1_runtime_schedule_fact',
      )
    ).n,
    2,
  );
  console.log(
    'TEST_ONLY_PGLITE_IMMEDIATE_SOCIAL_WAGE_REGISTRATION_CAS_AND_PREFIX_PASS',
  );
} finally {
  await db.close();
}
