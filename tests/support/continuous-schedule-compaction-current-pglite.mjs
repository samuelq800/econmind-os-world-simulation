// Disposable PGlite test. No production DSN, network or credentials.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import {
  createSimulationScheduler,
  startSimulationSeason,
  serializeSimulationSchedulerState,
  scheduleSimulationEvent,
  scheduleEventInput,
  scheduledEventId,
  schedulerPriorityId,
  SimTime,
  advanceRunningSimulationScheduler,
  advanceClockInput,
  completeDueSimulationEvent,
  canonicalSerialize,
} from '@econmind/core';
const MOCK = `-- Disposable native fixture only; exact DDL from current repository, synthetic owner/command records.
create schema private; create schema world_v2;
create role anon; create role authenticated; create role service_role;
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table world_v2.command_submission(world_id text,command_id text,command_fingerprint text, primary key(world_id,command_id,command_fingerprint));
create table world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text, primary key(world_id,command_id,command_fingerprint));
create function private.season1_continuous_owner(text,text,text,boolean) returns jsonb language sql as $$select case when $1='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and $2='REG_FIXTURE' and $3='CONSUME' then jsonb_build_object('mode','RUNNING','startReceiptId','START_FIXTURE') else null end$$;
create function private.continuous_industry_due_source(text,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
`;
const SQL_TEMPLATE = `
insert into private.season1_runtime_clock_binding values('WORLD_POSTWAR_GCU_OPENING_20261029_V1','sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a','REG_FIXTURE',repeat('1',64),'ADM_FIXTURE','WORKER_FIXTURE',1,repeat('2',64),'BATCH_FIXTURE',repeat('3',64),repeat('4',64),__CORE_PRE__,__CORE_START__);
insert into private.season1_runtime_clock_start values('WORLD_POSTWAR_GCU_OPENING_20261029_V1','START_FIXTURE',encode(sha256(convert_to('START_ORIGINAL','UTF8')),'hex'),'START_ORIGINAL','START_KEY','READY_FIXTURE','00000000-0000-0000-0000-000000000001','2026-12-22T00:00:00Z',__CORE_START__,encode(sha256(convert_to(__CORE_START__,'UTF8')),'hex'));
insert into world_v2.command_submission select 'WORLD_POSTWAR_GCU_OPENING_20261029_V1','CMD_'||lpad(i::text,3,'0'),'sha256:'||encode(sha256(convert_to('CMD_'||i,'UTF8')),'hex') from generate_series(0,64)i;
insert into world_v2.command_receipt select *, 'COMMITTED' from world_v2.command_submission;
insert into private.season1_runtime_due_link select s.world_id,'START_FIXTURE',encode(sha256(convert_to('DUE_'||(n-1),'UTF8')),'hex'),e->>'scheduledEventId',jsonb_set(e,'{status}','"PENDING"'),s.command_id,s.command_fingerprint from jsonb_array_elements(__CORE_BYTES__::jsonb->'scheduledEvents') with ordinality a(e,n) join world_v2.command_submission s on s.command_id='CMD_'||lpad((n-1)::text,3,'0') where n<=65;

BEGIN;

insert into private.season1_runtime_due_fact select l.world_id,n,'START_FIXTURE',repeat('a',64),'2026-12-22T00:00:00Z',1000,encode(sha256(convert_to(__CORE_BYTES__,'UTF8')),'hex'),l.due_key,CASE WHEN n=1 AND true THEN repeat('b',64) ELSE encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') END,'FACT_'||n,encode(sha256(convert_to('FACT_'||n,'UTF8')),'hex') from private.season1_runtime_due_link l join world_v2.command_receipt r using(world_id,command_id,command_fingerprint) join generate_series(1,65)n on l.event_id='EVENT_'||lpad((n-1)::text,3,'0');
insert into private.season1_runtime_clock_head values('WORLD_POSTWAR_GCU_OPENING_20261029_V1','START_FIXTURE',65,'2026-12-22T00:00:00Z',1000,__CORE_BYTES__,encode(sha256(convert_to(__CORE_BYTES__,'UTF8')),'hex'),encode(sha256(convert_to('FACT_65','UTF8')),'hex'));
DO $$DECLARE h jsonb;BEGIN h:=private.season1_runtime_clock_current('WORLD_POSTWAR_GCU_OPENING_20261029_V1');begin perform world_v2.compact_completed_continuous_schedule('WORLD_POSTWAR_GCU_OPENING_20261029_V1','REG_FIXTURE',65,h->>'factSha256');raise exception 'unexpected success';exception when others then if SQLERRM<>'COMPACTION_IMMUTABLE_RECEIPT_REQUIRED' then raise;end if;end;if (select count(*) from private.season1_runtime_completed_archive)<>0 then raise exception 'wrong receipt mutated';end if; RAISE NOTICE 'NEGATIVE_WRONG_RECEIPT_PASS';END$$;
ROLLBACK;

insert into private.season1_runtime_due_fact select l.world_id,n,'START_FIXTURE',repeat('a',64),'2026-12-22T00:00:00Z',1000,encode(sha256(convert_to(__CORE_BYTES__,'UTF8')),'hex'),l.due_key,CASE WHEN n=1 AND false THEN repeat('b',64) ELSE encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') END,'FACT_'||n,encode(sha256(convert_to('FACT_'||n,'UTF8')),'hex') from private.season1_runtime_due_link l join world_v2.command_receipt r using(world_id,command_id,command_fingerprint) join generate_series(1,65)n on l.event_id='EVENT_'||lpad((n-1)::text,3,'0');
insert into private.season1_runtime_clock_head values('WORLD_POSTWAR_GCU_OPENING_20261029_V1','START_FIXTURE',65,'2026-12-22T00:00:00Z',1000,__CORE_BYTES__,encode(sha256(convert_to(__CORE_BYTES__,'UTF8')),'hex'),encode(sha256(convert_to('FACT_65','UTF8')),'hex'));

DO $$DECLARE h jsonb;res jsonb;after jsonb;old_event jsonb;new_event jsonb;BEGIN
h:=private.season1_runtime_clock_current('WORLD_POSTWAR_GCU_OPENING_20261029_V1');
begin perform world_v2.compact_completed_continuous_schedule('WORLD_POSTWAR_GCU_OPENING_20261029_V1','WRONG_REG',65,h->>'factSha256');raise exception 'unexpected success';exception when others then if SQLERRM<>'COMPACTION_CHECKPOINT_CHANGED' then raise;end if;end;
res:=world_v2.compact_completed_continuous_schedule('WORLD_POSTWAR_GCU_OPENING_20261029_V1','REG_FIXTURE',65,h->>'factSha256');
after:=private.season1_runtime_clock_current('WORLD_POSTWAR_GCU_OPENING_20261029_V1');
if res->>'state'<>'COMPACTED' or after->>'schedulerBytes' IS DISTINCT FROM __CORE_EXPECTED__ or after->>'revision'<>'66' or res->'checkpoint' IS DISTINCT FROM after then raise exception 'compaction result mismatch';end if;
if (select count(*) from private.season1_runtime_completed_archive)<>64 or (select count(*) from private.season1_runtime_due_fact)<>65 or (select count(*) from world_v2.command_receipt)<>65 then raise exception 'original loss';end if;
old_event:=(__CORE_BYTES__::jsonb->'scheduledEvents'->0)||'{"dueSimTime":"1001","status":"PENDING"}'::jsonb;
if private.continuous_archived_schedule_append_allowed('WORLD_POSTWAR_GCU_OPENING_20261029_V1',old_event) IS DISTINCT FROM false then raise exception 'duplicate archived key accepted';end if;
new_event:=old_event||'{"scheduledEventId":"EVENT_NEW","idempotencyKey":"KEY_NEW"}'::jsonb;
if private.continuous_archived_schedule_append_allowed('WORLD_POSTWAR_GCU_OPENING_20261029_V1',new_event) IS DISTINCT FROM true then raise exception 'valid new rejected';end if;
if private.continuous_archived_schedule_append_allowed('WORLD_POSTWAR_GCU_OPENING_20261029_V1',new_event||'{"dueSimTime":"999"}'::jsonb) IS DISTINCT FROM false then raise exception 'frontier bypass';end if;
begin perform world_v2.compact_completed_continuous_schedule('WORLD_POSTWAR_GCU_OPENING_20261029_V1','REG_FIXTURE',65,h->>'factSha256');raise exception 'unexpected success';exception when others then if SQLERRM<>'COMPACTION_CHECKPOINT_CHANGED' then raise;end if;end;
if world_v2.compact_completed_continuous_schedule('WORLD_POSTWAR_GCU_OPENING_20261029_V1','REG_FIXTURE',66,after->>'factSha256') IS DISTINCT FROM '{"state":"CURRENT"}'::jsonb then raise exception 'expected current';end if;
begin delete from private.season1_runtime_completed_archive;raise exception 'unexpected success';exception when others then if SQLERRM<>'immutable' then raise;end if;end;
if has_function_privilege('anon','world_v2.compact_completed_continuous_schedule(text,text,bigint,text)','EXECUTE') or has_function_privilege('authenticated','world_v2.compact_completed_continuous_schedule(text,text,bigint,text)','EXECUTE') or has_function_privilege('service_role','world_v2.compact_completed_continuous_schedule(text,text,bigint,text)','EXECUTE') then raise exception 'unauthorized ACL';end if;
RAISE NOTICE 'NATIVE_FIXTURE_EXACT_64_PREFIX_AND_ORIGINAL_RECEIPTS_PASS';
END$$;
begin;
insert into world_v2.command_submission values('WORLD_POSTWAR_GCU_OPENING_20261029_V1','CMD_ARCHIVE_REPLAY','sha256:'||repeat('d',64));
insert into world_v2.command_receipt select *,'COMMITTED' from world_v2.command_submission where command_id='CMD_ARCHIVE_REPLAY';
insert into private.season1_runtime_schedule_intent select world_id,'START_FIXTURE',command_id,command_fingerprint,encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex'),jsonb_build_object('dueSimTime','1001','eventType','INDUSTRY_FIRST_DAY_WORK_DUE_V1','idempotencyKey','KEY_000','priorityId','ORDER_PRIORITY_000','scheduledEventId','EVENT_000','status','PENDING') from world_v2.command_receipt r where command_id='CMD_ARCHIVE_REPLAY';
DO $$DECLARE h jsonb;BEGIN h:=private.season1_runtime_clock_current('WORLD_POSTWAR_GCU_OPENING_20261029_V1');begin perform world_v2.register_next_continuous_industry_schedule('WORLD_POSTWAR_GCU_OPENING_20261029_V1','REG_FIXTURE',66,h->>'factSha256');raise exception 'unexpected success';exception when others then if SQLERRM<>'CONTINUOUS_ARCHIVED_SCHEDULE_PREFIX_CONFLICT' then raise;end if;end;if (select count(*) from private.season1_runtime_schedule_fact)<>0 then raise exception 'replay mutated';end if; RAISE NOTICE 'ACTUAL_V1_REGISTRAR_ARCHIVED_DUPLICATE_REJECTED';END$$;
rollback;
begin;
insert into world_v2.command_submission values('WORLD_POSTWAR_GCU_OPENING_20261029_V1','CMD_NEW_VALID','sha256:'||repeat('e',64));
insert into world_v2.command_receipt select *,'COMMITTED' from world_v2.command_submission where command_id='CMD_NEW_VALID';
insert into private.season1_runtime_schedule_intent select world_id,'START_FIXTURE',command_id,command_fingerprint,encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex'),jsonb_build_object('dueSimTime','1001','eventType','INDUSTRY_FIRST_DAY_WORK_DUE_V1','idempotencyKey','KEY_NEW','priorityId','ORDER_PRIORITY_000','scheduledEventId','EVENT_NEW','status','PENDING') from world_v2.command_receipt r where command_id='CMD_NEW_VALID';
DO $$DECLARE h jsonb;res jsonb;BEGIN h:=private.season1_runtime_clock_current('WORLD_POSTWAR_GCU_OPENING_20261029_V1');res:=world_v2.register_next_continuous_industry_schedule('WORLD_POSTWAR_GCU_OPENING_20261029_V1','REG_FIXTURE',66,h->>'factSha256');if res->>'state'<>'REGISTERED' or res->'checkpoint'->>'revision'<>'67' or (select count(*) from private.season1_runtime_schedule_fact)<>1 then raise exception 'new original registration failed';end if;RAISE NOTICE 'ACTUAL_V1_REGISTRAR_NEW_VALID_REGISTERED';END$$;
rollback;
`;
const base = new URL('../../', import.meta.url);
const read = (path) => readFile(new URL(path, base), 'utf8');
const cut = (s, next) => {
  const a = s.indexOf('create table'),
    b = s.indexOf(next);
  assert.ok(a >= 0 && b > a);
  return s.slice(a, b);
};
const root = 'database/proposals/';
const owner = root + 'continuous-owner/';
// Native mode is only for the existing CI disposable local PG17 fixture.
const fixturePort = process.env.FIXTURE_PORT;
const db = fixturePort
  ? await (async () => {
      assert.equal(fixturePort, '55483');
      const { default: pg } = await import('pg');
      const client = new pg.Client({
        host: '127.0.0.1',
        port: 55483,
        database: 'postgres',
        user: 'postgres',
        password: 'fixture-only-password',
        statement_timeout: 10000,
      });
      try {
        await client.connect();
        const identity = (
          await client.query(
            "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
          )
        ).rows[0];
        assert.equal(identity.n, 'econmind_continuous_disposable');
        assert.equal(identity.host, '127.0.0.1');
        assert.match(identity.v, /PostgreSQL 17\./);
        return {
          exec: (sql) => client.query(sql),
          query: (sql) => client.query(sql),
          close: () => client.end(),
        };
      } catch (e) {
        await client.end();
        throw e;
      }
    })()
  : new PGlite();
try {
  const [start, clock, due, industry, canon, review] = await Promise.all([
    read(root + 'season1-runtime-clock-start.sql'),
    read(root + 'season1-runtime-clock-continuous.sql'),
    read(owner + 'registered-due-receipt.sql'),
    read(owner + 'industry-schedule-registration.sql'),
    read(
      'database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
    ),
    read(owner + 'completed-schedule-compaction-review.sql'),
  ]);
  const canonEnd = canon.indexOf(
    'create or replace function world_v2.authoritative_sha256',
  );
  assert.ok(canonEnd > 0);
  await db.exec(
    MOCK +
      cut(start, '-- Exact contract owned') +
      cut(clock, 'create function private.season1_runtime_clock_current') +
      cut(due, '-- Extend head validation') +
      cut(
        industry,
        'create or replace function private.season1_runtime_clock_current',
      ) +
      canon.slice(0, canonEnd),
  );
  const guard =
    "DO $$BEGIN RAISE EXCEPTION 'REVIEW_ONLY_NOT_AUTHORIZED_FOR_INSTALLATION'; END$$;";
  assert.equal(review.split(guard).length, 2);
  assert.ok(review.trim().endsWith('rollback;'));
  await assert.rejects(
    db.exec(review),
    /REVIEW_ONLY_NOT_AUTHORIZED_FOR_INSTALLATION/,
  );
  await db.exec('ROLLBACK;');
  assert.equal(
    (
      await db.query(
        "select to_regclass('private.season1_runtime_completed_archive') is null n",
      )
    ).rows[0].n,
    true,
  );
  // Strip only the known explicit guard and terminal rollback in this in-memory fixture.
  await db.exec(review.replace(guard, '').replace(/rollback;\s*$/, 'commit;'));
  let s = createSimulationScheduler();
  const pre = serializeSimulationSchedulerState(s);
  s = startSimulationSeason(s);
  const initial = serializeSimulationSchedulerState(s);
  for (let i = 0; i < 66; i++)
    s = scheduleSimulationEvent(
      s,
      scheduleEventInput(
        scheduledEventId('EVENT_' + String(i).padStart(3, '0')),
        'INDUSTRY_FIRST_DAY_WORK_DUE_V1',
        SimTime.fromTicks('1000'),
        'KEY_' + String(i).padStart(3, '0'),
        schedulerPriorityId('ORDER_PRIORITY_000'),
      ),
    );
  s = advanceRunningSimulationScheduler(s, advanceClockInput('100')).state;
  for (let i = 0; i < 65; i++)
    s = completeDueSimulationEvent(
      s,
      scheduledEventId('EVENT_' + String(i).padStart(3, '0')),
    ).state;
  const bytes = serializeSimulationSchedulerState(s),
    parsed = JSON.parse(bytes),
    expected = canonicalSerialize({
      ...parsed,
      scheduledEvents: parsed.scheduledEvents.slice(64),
    });
  assert.equal(s.clock.simTime.toCanonicalValue(), '1000');
  const quoted = (value) => "'" + value.replaceAll("'", "''") + "'";
  const values = { PRE: pre, START: initial, BYTES: bytes, EXPECTED: expected };
  const sql = SQL_TEMPLATE.replace(
    /__CORE_(PRE|START|BYTES|EXPECTED)__/g,
    (_, k) => quoted(values[k]),
  );
  assert.ok(!sql.includes('__CORE_'));
  // Separate native transaction boundaries: PGlite exec otherwise wraps a multi-statement batch.
  for (const part of sql.split(/(^\s*(?:begin|rollback);\s*$)/gim))
    if (part.trim()) await db.exec(part);
  const readback = await db.query(
    'select (select count(*)::int from private.season1_runtime_completed_archive) archived,(select count(*)::int from private.season1_runtime_due_fact) due,(select count(*)::int from world_v2.command_receipt) receipts,(select revision::text from private.season1_runtime_clock_head) revision',
  );
  assert.deepEqual(readback.rows[0], {
    archived: 64,
    due: 65,
    receipts: 65,
    revision: '66',
  });
  console.log(
    fixturePort
      ? 'TEST_ONLY_DISPOSABLE_PG17_CURRENT_V1_ARCHIVE_AND_REGISTRATION_PASS'
      : 'TEST_ONLY_DISPOSABLE_PGLITE_CURRENT_V1_ARCHIVE_AND_REGISTRATION_PASS',
  );
} finally {
  await db.close();
}
