// Actual bounded archive/CAS SQL and genuine Core scheduler on disposable PG.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
} from '@econmind/core';
import {
  verifyCompletedScheduleCompaction,
  createRegisteredContinuousScheduleCompaction,
} from '../../apps/world-api/src/runtime/registered-continuous-schedule-compaction.ts';
const sha = (x) => createHash('sha256').update(x).digest('hex');
// Native mode is confined to an explicitly named disposable loopback cluster.
const fixturePort = process.env.FIXTURE_PORT;
const db = fixturePort
  ? await (async () => {
      const port = Number(fixturePort);
      assert.ok(Number.isSafeInteger(port) && port > 0 && port <= 65535);
      const { default: pg } = await import('pg');
      const client = new pg.Client({
        host: '127.0.0.1',
        port,
        database: 'postgres',
        user: 'postgres',
        password: 'fixture-only-password',
        statement_timeout: 10000,
      });
      await client.connect();
      const result = await client.query(
        "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
      );
      const state = result.rows[0];
      assert.equal(state.n, 'econmind_continuous_disposable');
      assert.equal(state.host, '127.0.0.1');
      assert.match(state.v, /PostgreSQL 17\./);
      return {
        exec: (sql) => client.query(sql),
        query: (sql, args) => client.query(sql, args),
        close: () => client.end(),
      };
    })()
  : new PGlite();
const world = 'WORLD_FIXTURE',
  start = 'START_FIXTURE',
  at = '2026-12-22T00:00:00.000Z';
try {
  await db.exec(`
create schema private;create schema world_v2;create role anon;create role authenticated;create role service_role;
create table private.season1_runtime_clock_binding(world_id text primary key);
create function private.season1_continuous_owner(text,text,text,boolean) returns jsonb language sql as $$select case when $1='WORLD_FIXTURE' and $2='REG_FIXTURE' and $3='CONSUME' then jsonb_build_object('mode','RUNNING','startReceiptId','START_FIXTURE') else null end$$;
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table private.season1_runtime_clock_start(world_id text primary key,receipt_id text,anchor_real timestamptz,scheduler_bytes text,scheduler_sha256 text,receipt_sha256 text);
create table private.season1_runtime_clock_head(world_id text primary key,start_receipt_id text,revision bigint,observed_at timestamptz,sim_time bigint,scheduler_bytes text,scheduler_sha256 text,fact_sha256 text);
create table private.season1_runtime_clock_advance_fact(world_id text,revision bigint,start_receipt_id text,fact_sha256 text,scheduler_sha256 text,observed_at timestamptz,sim_time bigint);
create table private.season1_runtime_due_link(world_id text,event_id text,due_key text,start_receipt_id text,event_original jsonb);
create table private.season1_runtime_due_fact(world_id text,revision bigint,start_receipt_id text,fact_sha256 text,scheduler_sha256 text,observed_at timestamptz,sim_time bigint,due_key text,receipt_sha256 text,unique(world_id,due_key));
create table private.season1_runtime_schedule_fact(like private.season1_runtime_clock_advance_fact including all,schedule_command_id text);
create table private.season1_runtime_schedule_intent(world_id text,schedule_command_id text,event_original jsonb);
create table world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text);
create function private.continuous_registered_schedule_source(text,jsonb) returns jsonb language sql as $$select null::jsonb$$;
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
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/completed-schedule-compaction.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  let state = startSimulationSeason(createSimulationScheduler());
  const initial = serializeSimulationSchedulerState(state);
  await db.query(
    'insert into private.season1_runtime_clock_start values($1,$2,$3,$4,$5,$6)',
    [world, start, at, initial, sha(initial), 'a'.repeat(64)],
  );
  await db.query(
    'insert into private.season1_runtime_clock_binding values($1)',
    [world],
  );
  for (let i = 0; i < 66; i++)
    state = scheduleSimulationEvent(
      state,
      scheduleEventInput(
        scheduledEventId('EVENT_' + String(i).padStart(3, '0')),
        'RENT_FIXTURE_DUE',
        SimTime.fromTicks('1000'),
        'KEY_' + String(i).padStart(3, '0'),
        schedulerPriorityId('ORDER_PRIORITY_000'),
      ),
    );
  state = advanceRunningSimulationScheduler(
    state,
    advanceClockInput('100'),
  ).state;
  for (let i = 0; i < 65; i++)
    state = completeDueSimulationEvent(
      state,
      scheduledEventId('EVENT_' + String(i).padStart(3, '0')),
    ).state;
  const bytes = serializeSimulationSchedulerState(state);
  const events = JSON.parse(bytes).scheduledEvents;
  for (let i = 0; i < 65; i++) {
    const e = events[i],
      key = sha('due' + i),
      receipt = sha('receipt' + i),
      fact = sha('fact' + i);
    await db.query(
      'insert into private.season1_runtime_due_link values($1,$2,$3,$4,$5)',
      [world, e.scheduledEventId, key, start, { ...e, status: 'PENDING' }],
    );
    await db.query(
      'insert into private.season1_runtime_due_fact values($1,$2,$3,$4,$5,$6,1000,$7,$8)',
      [world, i + 1, start, fact, sha(bytes), at, key, receipt],
    );
  }
  await db.query(
    'insert into private.season1_runtime_clock_head values($1,$2,65,$3,1000,$4,$5,$6)',
    [world, start, at, bytes, sha(bytes), sha('fact64')],
  );
  const head = async () =>
    (
      await db.query('select private.season1_runtime_clock_current($1) h', [
        world,
      ])
    ).rows[0].h;
  const compact = async (h, reg = 'REG_FIXTURE') =>
    (
      await db.query(
        'select world_v2.compact_completed_continuous_schedule($1,$2,$3,$4) s',
        [world, reg, h.revision, h.factSha256],
      )
    ).rows[0].s;
  const before = await head();
  await assert.rejects(
    compact(before, 'WRONG_REG'),
    /COMPACTION_CHECKPOINT_CHANGED/,
  );
  await db.query(
    "update private.season1_runtime_due_link set event_original=jsonb_set(event_original,'{idempotencyKey}','\"WRONG\"') where event_id='EVENT_000'",
  );
  await assert.rejects(compact(before), /COMPACTION_DUE_ORIGINAL_REQUIRED/);
  assert.equal(
    (
      await db.query(
        'select count(*)::int n from private.season1_runtime_completed_archive',
      )
    ).rows[0].n,
    0,
  );
  await db.query(
    "update private.season1_runtime_due_link set event_original=jsonb_set(event_original,'{idempotencyKey}','\"KEY_000\"') where event_id='EVENT_000'",
  );
  const result = await compact(before);
  assert.equal(result.state, 'COMPACTED');
  assert.deepEqual(
    verifyCompletedScheduleCompaction(before, result),
    await head(),
  );
  assert.equal(result.checkpoint.revision, '66');
  assert.equal(
    JSON.parse(result.checkpoint.schedulerBytes).scheduledEvents.length,
    2,
  );
  assert.equal(
    JSON.parse(result.checkpoint.schedulerBytes).scheduledEvents[1].status,
    'PENDING',
  );
  assert.equal(
    (
      await db.query(
        'select count(*)::int n from private.season1_runtime_completed_archive',
      )
    ).rows[0].n,
    64,
  );
  assert.equal(
    (
      await db.query(
        'select count(*)::int n from private.season1_runtime_due_fact',
      )
    ).rows[0].n,
    65,
  );
  await assert.rejects(compact(before), /COMPACTION_CHECKPOINT_CHANGED/);
  assert.deepEqual(await compact(await head()), { state: 'CURRENT' });
  const allowed = async (e) =>
    (
      await db.query(
        'select private.continuous_archived_schedule_append_allowed($1,$2) ok',
        [world, e],
      )
    ).rows[0].ok;
  assert.equal(await allowed({ ...events[0], status: 'PENDING' }), false);
  assert.equal(
    await allowed({
      ...events[64],
      scheduledEventId: 'EVENT_NEW',
      idempotencyKey: 'KEY_NEW',
      dueSimTime: '999',
    }),
    false,
  );
  assert.equal(
    await allowed({
      ...events[64],
      scheduledEventId: 'EVENT_NEW',
      idempotencyKey: 'KEY_NEW',
      dueSimTime: '1001',
    }),
    true,
  );
  await assert.rejects(
    db.exec('delete from private.season1_runtime_completed_archive'),
    /immutable/,
  );
  // Client-side readback verifier refuses a forged list or discarded pending row.
  assert.throws(
    () =>
      verifyCompletedScheduleCompaction(before, {
        ...result,
        archived: [
          ...result.archived.slice(0, 63),
          { ...result.archived[63], eventId: 'EVENT_065' },
        ],
      }),
    /PREFIX/,
  );
  const adapter = createRegisteredContinuousScheduleCompaction({
    worldId: world,
    registrationRef: 'REG_FIXTURE',
    database: {
      query: (sql, args) =>
        sql.includes('read_season1_runtime_clock_checkpoint')
          ? db.query('select private.season1_runtime_clock_current($1) s', [
              args[0],
            ])
          : db.query(sql, args),
    },
  });
  assert.equal(await adapter(), 'CURRENT');
  console.log(
    fixturePort
      ? 'TEST_ONLY_PG17_COMPLETED_PREFIX_ARCHIVE_CORE_CAS_AND_FRONTIER_PASS'
      : 'TEST_ONLY_PGLITE_COMPLETED_PREFIX_ARCHIVE_CORE_CAS_AND_FRONTIER_PASS',
  );
} finally {
  await db.close();
}
