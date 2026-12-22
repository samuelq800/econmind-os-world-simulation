import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { installFixtureOwnerSplices } from './beneficial-rent-compact-owner-splices-fixture.mjs';
import * as C from '@econmind/core';
import { verifyRegisteredRentCohort } from '../../apps/world-api/src/runtime/registered-continuous-rent-cohort.ts';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const fixturePort = process.env.FIXTURE_PORT;
const db = fixturePort
  ? await (async () => {
      const port = Number(fixturePort);
      assert.ok(Number.isSafeInteger(port) && port > 0 && port <= 65535);
      const { default: pg } = await import('pg');
      const c = new pg.Client({
        host: '127.0.0.1',
        port,
        database: 'postgres',
        user: 'postgres',
        password: 'fixture-only-password',
        statement_timeout: 10000,
      });
      await c.connect();
      const v = (
        await c.query(
          "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
        )
      ).rows[0];
      assert.equal(v.n, 'econmind_rent_cohort_disposable');
      assert.equal(v.host, '127.0.0.1');
      assert.match(v.v, /PostgreSQL 17\./);
      return {
        exec: (s) => c.query(s),
        query: (s, a) => c.query(s, a),
        close: () => c.end(),
      };
    })()
  : new PGlite();
const world = 'WORLD_FIXTURE',
  start = 'START_FIXTURE',
  at = '2026-12-22T00:00:00.000Z',
  reg = 'REG_FIXTURE',
  fp = 'sha256:' + 'a'.repeat(64);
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
create table private.season1_runtime_due_fact(world_id text,revision bigint,start_receipt_id text,fact_sha256 text,scheduler_sha256 text,observed_at timestamptz,sim_time bigint,due_key text,receipt_sha256 text);
create table private.season1_runtime_schedule_fact(like private.season1_runtime_clock_advance_fact including all,schedule_command_id text);
create table private.season1_runtime_compact_fact(like private.season1_runtime_clock_advance_fact including all);
create table private.season1_runtime_schedule_intent(world_id text,schedule_command_id text,event_original jsonb);
create function private.assert_continuous_schedule_registration_clear(text) returns boolean language sql as $$select true$$;
create function private.continuous_archived_schedule_append_allowed(text,jsonb) returns boolean language sql as $$select true$$;
create table private.season1_continuous_ticket(world_id text,registration_ref text,seed_id text,seed_fingerprint text,admission_ref text);
create table world_v2.opening_beneficial_rent_manifest(world_id text,seed_id text,manifest_sha256 text,lease_count int);
create function world_v2.opening_beneficial_rent_compact_complete(text,text) returns boolean language sql as $$select true$$;
create table world_v2.world_head(world_id text,world_version bigint);
create table world_v2.opening_beneficial_rent_lease_index(world_id text,country_id text,lease_id text,receipt_fingerprint text,start_tick bigint,end_tick bigint,period_ticks bigint);
create table world_v2.opening_beneficial_rent_country_index(world_id text,country_id text,receipt_fingerprint text,source_id text,source_payload_hash text);
create table world_v2.postwar_beneficial_rent_source(world_id text,country_id text,receipt_fingerprint text,source_id text,source_payload_hash text,seed_fingerprint text,admission_ref text,registration_ref text,seed_id text default 'SEED_FIXTURE');
create table world_v2.postwar_beneficial_rent_revocation(world_id text,registration_ref text);
create table world_v2.postwar_beneficial_rent_publication(world_id text,country_id text,publication_ref text,registration_ref text,command_id text,command_fingerprint text,worker_id text,clock_binding_ref text,clock_sim_time text,valid_from_real timestamptz,valid_until_real timestamptz);
create table world_v2.postwar_beneficial_rent_publication_revocation(world_id text,publication_ref text);
create table world_v2.command_submission(world_id text,country_id text,command_id text,command_type text,office_id text,command_fingerprint text,sim_time bigint,canonical_payload text);
create table world_v2.postwar_source_revocation_fence(world_id text,revision bigint);
create table world_v2.runtime_admission_publication_revocation(world_id text,authorization_id text);
create table world_v2.world_actor_binding_revocation(world_id text,binding_ref text);
create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql as $$begin update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=new.world_id;return new;end$$;
create trigger a00_postwar_revocation_fence before insert on world_v2.runtime_admission_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.world_actor_binding_revocation for each row execute function world_v2.advance_postwar_revocation_fence();

create table world_v2.mock_paid(world_id text,country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint);
create function world_v2.read_beneficial_rent_paid_frontier(text,text,bigint,bigint)
returns table(country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint)
language sql as $$select country_id,lease_id,genesis_receipt_fingerprint,paid_period_count from world_v2.mock_paid where world_id=$1$$;
`);
  await installFixtureOwnerSplices(db, false);
  await db.query(
    'insert into world_v2.postwar_source_revocation_fence values($1,0)',
    [world],
  );
  const migration = await readFile(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(
    migration.slice(
      0,
      migration.indexOf(
        'create or replace function world_v2.authoritative_sha256',
      ),
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/beneficial-rent-cohort-registration.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  let state = C.startSimulationSeason(C.createSimulationScheduler());
  const initial = C.serializeSimulationSchedulerState(state);
  await db.query(
    'insert into private.season1_runtime_clock_start values($1,$2,$3,$4,$5,$6)',
    [world, start, at, initial, sha(initial), 'a'.repeat(64)],
  );
  await db.query(
    'insert into private.season1_runtime_clock_binding values($1)',
    [world],
  );
  await db.query(
    "insert into private.season1_continuous_ticket values($1,$2,'SEED_FIXTURE','FP_SEED','ADMISSION_FIXTURE')",
    [world, reg],
  );
  await db.query(
    "insert into world_v2.opening_beneficial_rent_manifest values($1,'SEED_FIXTURE',$2,2)",
    [world, 'b'.repeat(64)],
  );
  await db.query('insert into world_v2.world_head values($1,0)', [world]);
  for (let i = 1; i <= 2; i++) {
    const country = 'COUNTRY_0' + i,
      lease = 'LEASE_' + i,
      source = 'SOURCE_' + i;
    await db.query(
      'insert into world_v2.opening_beneficial_rent_lease_index values($1,$2,$3,$4,1,21,10)',
      [world, country, lease, fp],
    );
    await db.query(
      "insert into world_v2.opening_beneficial_rent_country_index values($1,$2,$3,$4,'HASH')",
      [world, country, fp, source],
    );
    await db.query(
      "insert into world_v2.postwar_beneficial_rent_source values($1,$2,$3,$4,'HASH','FP_SEED','ADMISSION_FIXTURE',$5)",
      [world, country, fp, source, 'REG_' + i],
    );
    await db.query('insert into world_v2.mock_paid values($1,$2,$3,$4,0)', [
      world,
      country,
      lease,
      fp,
    ]);
  }
  const head = async () =>
    (
      await db.query('select private.season1_runtime_clock_current($1) h', [
        world,
      ])
    ).rows[0].h;
  const clear = async () =>
    (
      await db.query(
        'select private.assert_continuous_schedule_registration_clear($1) ok',
        [world],
      )
    ).rows[0].ok;
  const register = async (h, registration = reg) =>
    (
      await db.query(
        'select world_v2.register_next_continuous_rent_cohort($1,$2,$3,$4) r',
        [world, registration, h.revision, h.factSha256],
      )
    ).rows[0].r;
  assert.equal(await clear(), false);
  const before = await head();
  await assert.rejects(register(before, 'BAD_REG'), /CHECKPOINT_CHANGED/);
  const first = await register(before);
  assert.equal(first.state, 'REGISTERED');
  assert.equal(first.events.length, 2);
  assert.equal(first.checkpoint.revision, '1');
  function addCore(events) {
    for (const e of events)
      state = C.scheduleSimulationEvent(
        state,
        C.scheduleEventInput(
          C.scheduledEventId(e.scheduledEventId),
          e.eventType,
          C.SimTime.fromTicks(e.dueSimTime),
          e.idempotencyKey,
          C.schedulerPriorityId(e.priorityId),
        ),
      );
  }
  assert.deepEqual(
    verifyRegisteredRentCohort(before, first, first.events),
    first.checkpoint,
  );
  assert.throws(
    () => verifyRegisteredRentCohort(before, first, first.events.slice(0, 1)),
    /COHORT/,
  );
  addCore(first.events);
  assert.equal(
    C.serializeSimulationSchedulerState(state),
    first.checkpoint.schedulerBytes,
  );
  assert.equal(await clear(), true);
  await assert.rejects(register(before), /CHECKPOINT_CHANGED/);
  assert.deepEqual(await register(await head()), { state: 'CURRENT' });
  async function completeCohort(events, deltaMs, revision) {
    state = C.advanceRunningSimulationScheduler(
      state,
      C.advanceClockInput(String(deltaMs)),
    ).state;
    for (const e of events) {
      state = C.completeDueSimulationEvent(
        state,
        C.scheduledEventId(e.scheduledEventId),
      ).state;
    }
    const bytes = C.serializeSimulationSchedulerState(state),
      sim = state.clock.simTime.toCanonicalValue(),
      h = sha('fixture' + revision);
    for (const [i, e] of events.entries()) {
      const k = sha(e.scheduledEventId);
      await db.query(
        'insert into private.season1_runtime_due_link values($1,$2,$3,$4,$5)',
        [world, e.scheduledEventId, k, start, e],
      );
      await db.query(
        'insert into private.season1_runtime_due_fact values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          world,
          revision - i,
          start,
          i === 0 ? h : sha('other' + revision),
          sha(bytes),
          at,
          sim,
          k,
          sha('receipt' + e.scheduledEventId),
        ],
      );
    }
    await db.query(
      'update private.season1_runtime_clock_head set revision=$2,sim_time=$3,scheduler_bytes=$4,scheduler_sha256=$5,fact_sha256=$6 where world_id=$1',
      [world, revision, sim, bytes, sha(bytes), h],
    );
    await db.exec(
      'update world_v2.mock_paid set paid_period_count=paid_period_count+1',
    );
  }
  await completeCohort(first.events, 2, 4);
  assert.equal(await clear(), false);
  const second = await register(await head());
  assert.equal(second.state, 'REGISTERED');
  assert.equal(second.events.length, 2);
  assert.ok(second.events.every((e) => e.dueSimTime === '21'));
  addCore(second.events);
  assert.equal(
    C.serializeSimulationSchedulerState(state),
    second.checkpoint.schedulerBytes,
  );
  assert.equal(await clear(), true);
  await completeCohort(second.events, 1, 8);
  assert.equal(await clear(), true);
  assert.deepEqual(await register(await head()), { state: 'CURRENT' });
  await assert.rejects(
    db.exec('delete from private.season1_runtime_rent_schedule_event'),
    /immutable/,
  );
  const counts = (
    await db.query(
      'select count(*) n from private.season1_runtime_rent_schedule_event',
    )
  ).rows[0];
  assert.equal(Number(counts.n), 4);
  console.log(
    fixturePort
      ? 'TEST_ONLY_PG17_RENT_COHORT_CORE_CAS_AND_ADVANCE_BARRIER_PASS'
      : 'TEST_ONLY_PGLITE_RENT_COHORT_CORE_CAS_AND_ADVANCE_BARRIER_PASS',
  );
} finally {
  await db.close();
}
