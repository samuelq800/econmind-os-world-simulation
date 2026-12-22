// Native isolated compact frontier RPC fixture. Synthetic owner/head/source
// oracle; actual SQL adapter, strict transaction and scoped worker privileges.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
const port = Number(process.env.FIXTURE_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const conn = (user, database = 'postgres') =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database,
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
const root = conn('postgres');
await root.connect();
let a, w;
const world = 'WORLD_FIXTURE',
  reg = 'REG_FIXTURE',
  fact = 'a'.repeat(64);
try {
  const c = (
    await root.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(c.n, 'econmind_continuous_disposable');
  assert.equal(c.host, '127.0.0.1');
  assert.match(c.v, /PostgreSQL 17\./);
  await root.query('create database rent_runtime_frontier_fixture');
  a = conn('postgres', 'rent_runtime_frontier_fixture');
  await a.connect();
  await a.query(`
 create schema world_v2;create schema private;
 do $$declare n text;begin foreach n in array array['anon','authenticated','service_role'] loop if not exists(select from pg_roles where rolname=n)then execute format('create role %I nologin',n);end if;end loop;end$$;
 create role rent_frontier_worker_fixture login noinherit password 'fixture-only-password';
 grant usage on schema world_v2 to rent_frontier_worker_fixture;
 create table private.season1_continuous_ticket(world_id text,registration_ref text,seed_id text,seed_fingerprint text,admission_ref text);
 create table world_v2.opening_beneficial_rent_manifest(world_id text,seed_id text,canonical_sha256 text,manifest_sha256 text,country_count int,lease_count int);
 create table world_v2.world_head(world_id text,world_version bigint,event_sequence bigint);
 create table world_v2.opening_beneficial_rent_lease_index(world_id text,country_id text,lease_id text,receipt_fingerprint text,start_tick bigint,end_tick bigint,period_ticks bigint);
 create table private.fixture_cohort_state(state text);insert into private.fixture_cohort_state values('FIRST');
 create function private.season1_continuous_owner(w text,r text,op text,l boolean) returns jsonb language sql security definer as $$
 select case when session_user='rent_frontier_worker_fixture' and op='READ_CLOCK' and not l and w='WORLD_FIXTURE' and r='REG_FIXTURE'
 then jsonb_build_object('mode','RUNNING','startReceiptId','START_FIXTURE')end$$;
 create function private.season1_runtime_clock_current(w text)returns jsonb language sql security definer as $$
 select jsonb_build_object('startReceiptId','START_FIXTURE','revision','1','factSha256',repeat('a',64),'simTime','100')$$;
 create function private.continuous_rent_cohort_state(text,jsonb)returns text language sql security definer as $$select state from private.fixture_cohort_state$$;
 create function world_v2.opening_beneficial_rent_compact_complete(text,text)returns bool language sql as $$select true$$;
 create function world_v2.read_beneficial_rent_paid_frontier(p_world text,p_manifest text,p_tick bigint,p_version bigint)
 returns table(country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint) language sql as $$
 select l.country_id,l.lease_id,l.receipt_fingerprint,0::bigint from world_v2.opening_beneficial_rent_lease_index l where l.world_id=p_world$$;
 insert into private.season1_continuous_ticket values('WORLD_FIXTURE','REG_FIXTURE','SEED_FIXTURE','sha256:'||repeat('b',64),'ADMISSION_'||repeat('C',64));
 insert into world_v2.opening_beneficial_rent_manifest values('WORLD_FIXTURE','SEED_FIXTURE',repeat('d',64),repeat('e',64),70,244);
 insert into world_v2.world_head values('WORLD_FIXTURE',0,0);
 insert into world_v2.opening_beneficial_rent_lease_index select 'WORLD_FIXTURE','COUNTRY_'||(i%70+1),'LEASE_'||i,'sha256:'||repeat('f',64),0,300,100 from generate_series(1,244)i;
 `);
  await a.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/beneficial-rent-runtime-frontier-read.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await a.query(
    'grant execute on function world_v2.read_continuous_beneficial_rent_frontier(text,text,bigint,text) to rent_frontier_worker_fixture',
  );
  w = conn('rent_frontier_worker_fixture', 'rent_runtime_frontier_fixture');
  await w.connect();
  const q = (r = 1, f = fact) =>
    w.query(
      'select world_v2.read_continuous_beneficial_rent_frontier($1,$2,$3,$4) s',
      [world, reg, r, f],
    );
  await assert.rejects(q(), { code: '25001' });
  await w.query('begin isolation level repeatable read read only');
  await assert.rejects(q(2), { code: '40001' });
  await w.query('rollback');
  await w.query('begin isolation level repeatable read read only');
  const first = (await q()).rows[0].s;
  assert.equal(first.state, 'FIRST');
  assert.equal(first.rows.length, 244);
  assert.equal(first.worldVersion, '0');
  await w.query('rollback');
  await a.query("update private.fixture_cohort_state set state='PENDING'");
  await w.query('begin isolation level repeatable read read only');
  const pending = (await q()).rows[0].s;
  assert.equal(pending.state, 'PENDING');
  assert.equal(pending.rows, null);
  await w.query('rollback');
  await a.query(
    "update private.fixture_cohort_state set state='COMPLETE';delete from world_v2.opening_beneficial_rent_lease_index where lease_id='LEASE_1'",
  );
  await w.query('begin isolation level repeatable read read only');
  await assert.rejects(q(), /RENT_FRONTIER_EXACT_LEASES_REQUIRED/);
  await w.query('rollback');
  await assert.rejects(
    w.query('select * from world_v2.opening_beneficial_rent_lease_index'),
    { code: '42501' },
  );
  console.log(
    'TEST_ONLY_PG17_RENT_FRONTIER_PINNED_SNAPSHOT_AND_PENDING_SKIP_PASS',
  );
} finally {
  await w?.end();
  await a?.end();
  await root.end();
}
