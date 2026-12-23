// Real PG17 worker login/PID and exact data-only native identity. Synthetic
// ticket/source/lease fixture only, no production registration or START.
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
let a, w, other;
const world = 'WORLD_FIXTURE',
  worker = 'WORKER_FIXTURE',
  reg = 'REG_CONTINUOUS';
try {
  const c = (
    await root.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(c.n, 'econmind_continuous_disposable');
  assert.equal(c.host, '127.0.0.1');
  assert.match(c.v, /PostgreSQL 17\./);
  await root.query('create database continuous_preparation_fixture');
  a = conn('postgres', 'continuous_preparation_fixture');
  await a.connect();
  await a.query(`
 create schema world_v2;create schema private;
 do $$declare n text;begin foreach n in array array['anon','authenticated','service_role'] loop if not exists(select from pg_roles where rolname=n)then execute format('create role %I nologin',n);end if;end loop;end$$;
 create role preparation_worker_fixture login noinherit password 'fixture-only-password';
 grant usage on schema world_v2 to preparation_worker_fixture;
 create table private.season1_continuous_ticket(world_id text,registration_ref text,worker_id text,worker_role name,worker_pid int,worker_oid oid,
  preopen_ref text,preopen_binding_sha256 text,opening_batch_id text,admission_ref text,preopen_capacity_sha256 text,seed_id text,seed_fingerprint text,
  writer_oid oid,writer_pid int,writer_backend_start timestamptz,server_start timestamptz,valid_from timestamptz,valid_until timestamptz,
  host_candidate_sha256 text,clock_source_ref text);
 create table private.season1_runtime_clock_binding(world_id text,registration_ref text,registration_sha256 text,worker_id text,seed_fingerprint text,admission_ref text,opening_batch_id text,candidate_sha256 text);
 create table private.season1_continuous_control(world_id text,revoked_at timestamptz);
 create table world_v2.world_writer_lease(world_id text,holder_id text,fencing_token bigint,lease_expires_at_real timestamptz);
 create table private.fixture_preopen(ok bool);insert into private.fixture_preopen values(true);
 create function private.continuous_live_sessions(t private.season1_continuous_ticket)returns bool language sql security definer as $$
 select exists(select 1 from pg_stat_activity a join pg_roles p on p.oid=a.usesysid where a.pid=t.worker_pid and p.oid=t.worker_oid and p.rolcanlogin and not p.rolsuper)$$;
 create function private.current_continuous_host_release(text,text,bool)returns text language sql as $$select repeat('f',64)$$;
 create function world_v2.continuous_opening_authority(text,text,text,bool)returns bool language sql as $$select true$$;
 create function world_v2.inspect_continuous_preopen_predecessor(p_world text,p_ref text,p_lock bool)returns jsonb language sql as $$
 select case when p.ok then jsonb_build_object('bindingSha256',t.preopen_binding_sha256,'ticket',jsonb_build_object('batch_id',t.opening_batch_id,'admission_ref',t.admission_ref,'capacity_binding_sha256',t.preopen_capacity_sha256,'holder_id',t.worker_id,'login_oid',t.writer_oid::text,'session_pid',t.writer_pid,'backend_start',t.writer_backend_start,'server_start',t.server_start,'valid_until',t.valid_until))end from private.season1_continuous_ticket t cross join private.fixture_preopen p where t.world_id=p_world and t.preopen_ref=p_ref$$;
 create function world_v2.season1_continuous_execution_authority(text,text,text,bool)returns jsonb language sql as $$select null::jsonb$$;
 `);
  const sql = readFileSync(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await a.query(
    sql.slice(
      0,
      sql.indexOf('create or replace function world_v2.authoritative_sha256'),
    ),
  );
  await a.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/registered-continuous-preparation-identity.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await a.query(
    'grant execute on function world_v2.read_continuous_preparation_identity(text,text,text) to preparation_worker_fixture',
  );
  w = conn('preparation_worker_fixture', 'continuous_preparation_fixture');
  await w.connect();
  other = conn('preparation_worker_fixture', 'continuous_preparation_fixture');
  await other.connect();
  const pid = (await w.query('select pg_backend_pid() pid')).rows[0].pid;
  await a.query("set timezone='UTC';set datestyle='ISO,YMD'");
  await a.query(
    `insert into private.season1_continuous_ticket select $1,$2,$3,'preparation_worker_fixture',$4,'preparation_worker_fixture'::regrole,'REG_PREOPEN',repeat('a',64),'BATCH_FIXTURE','ADMISSION_'||repeat('B',64),repeat('c',64),'SEED_FIXTURE','sha256:'||repeat('d',64),'postgres'::regrole,9999,pg_postmaster_start_time(),pg_postmaster_start_time(),clock_timestamp()-interval '1 min',clock_timestamp()+interval '1 hour',repeat('e',64),'CLOCK_FIXTURE'`,
    [world, reg, worker, pid],
  );
  await a.query(
    `insert into private.season1_runtime_clock_binding select world_id,registration_ref,encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),worker_id,seed_fingerprint,admission_ref,opening_batch_id,host_candidate_sha256 from private.season1_continuous_ticket t`,
  );
  await a.query(
    "insert into world_v2.world_writer_lease values($1,$2,1,clock_timestamp()+interval '1 hour')",
    [world, worker],
  );
  const q = (client = w, wid = worker, r = reg) =>
    client.query(
      'select * from world_v2.read_continuous_preparation_identity($1,$2,$3)',
      [world, wid, r],
    );
  const got = (await q()).rows[0];
  const v = JSON.parse(got.identity_text);
  assert.equal(v.mode, 'PREOPEN');
  assert.equal(v.classification, 'DATA_ONLY_NOT_EXECUTION_AUTHORITY');
  assert.equal(v.clockSourceRef, 'CLOCK_FIXTURE');
  assert(!Object.hasOwn(v, 'fencingToken'));
  assert(!Object.hasOwn(v, 'simTime'));
  assert.equal((await q(other)).rowCount, 0);
  assert.equal((await q(w, 'WRONG_WORKER')).rowCount, 0);
  assert.equal((await q(w, worker, 'WRONG_REG')).rowCount, 0);
  await assert.rejects(
    w.query('select * from private.season1_continuous_ticket'),
    { code: '42501' },
  );
  await a.query('update private.fixture_preopen set ok=false');
  assert.equal((await q()).rowCount, 0);
  await a.query(
    "update private.fixture_preopen set ok=true;update world_v2.world_writer_lease set lease_expires_at_real=clock_timestamp()-interval '1 sec'",
  );
  assert.equal((await q()).rowCount, 0);
  assert.equal(
    (await a.query('select count(*) n from private.season1_continuous_control'))
      .rows[0].n,
    '0',
  );
  console.log(
    'TEST_ONLY_PG17_PREOPEN_DATA_IDENTITY_EXACT_LIVE_PID_NO_EXECUTION_PASS',
  );
} finally {
  await other?.end();
  await w?.end();
  await a?.end();
  await root.end();
}
