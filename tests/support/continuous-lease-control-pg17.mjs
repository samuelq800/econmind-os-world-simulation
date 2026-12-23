// Disposable native PG17 fixture. Real continuous owner lease functions,
// real direct SCRAM identities; isolated substitute for full domain authority.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { bindContinuousRunningLease } from '../../apps/world-api/src/runtime/registered-continuous-lease-postgres.ts';
import { createRegisteredContinuousControlRead } from '../../apps/world-api/src/runtime/registered-continuous-control-read.ts';
const port = Number(process.env.FIXTURE_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const conn = (user, database = 'postgres') =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database,
    password: 'fixture-only-password',
    statement_timeout: 10000,
  });
const root = conn('postgres');
await root.connect();
let admin, writer, fact, state, worker, rogue;
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  reg = 'CONTINUOUS_REF',
  pre = 'PREOPEN_REF',
  holder = 'WORKER_FIXTURE',
  start = 'START_' + 'A'.repeat(64),
  h = 'b'.repeat(64);
try {
  const ck = (
    await root.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(ck.n, 'econmind_continuous_disposable');
  assert.equal(ck.host, '127.0.0.1');
  assert.match(ck.v, /PostgreSQL 17\./);
  await root.query('create database lease_control_fixture');
  admin = conn('postgres', 'lease_control_fixture');
  await admin.connect();
  await admin.query(`
 create schema private;create schema world_v2;
 do $$declare n text;begin
 foreach n in array array['anon','authenticated','service_role'] loop if not exists(select from pg_roles where rolname=n) then execute format('create role %I nologin',n);end if;end loop;
 foreach n in array array['world_v2_preopen_writer','world_v2_preopen_fact','world_v2_preopen_state','continuous_lease_worker_fixture'] loop
 if not exists(select from pg_roles where rolname=n) then execute format('create role %I login noinherit nosuperuser nocreaterole nocreatedb nobypassrls password %L',n,'fixture-only-password');end if;end loop;
 end$$;
 grant usage on schema world_v2 to world_v2_preopen_writer,world_v2_preopen_fact,world_v2_preopen_state,continuous_lease_worker_fixture;
 create table private.season1_runtime_clock_binding(world_id text primary key);
 create table private.season1_runtime_clock_start(world_id text,receipt_id text,anchor_real timestamptz);
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.world_writer_lease(world_id text primary key,holder_id text,fencing_token bigint,acquired_at_real timestamptz,renewed_at_real timestamptz,lease_expires_at_real timestamptz);
 create function world_v2.inspect_continuous_preopen_predecessor(text,text,bool)returns jsonb language sql as $$select null::jsonb$$;
 create function world_v2.consume_continuous_preopen_predecessor(text,text,text,text)returns void language plpgsql as $$begin return;end$$;
 create function world_v2.continuous_opening_authority(text,text,text,bool)returns bool language sql as $$select true$$;
 create function world_v2.reject_authoritative_history_mutation()returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
 create function private.continuous_consumer_clear(text)returns bool language sql as $$select true$$;
 `);
  await admin.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/registered-continuous-owner.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  // Only the authority oracle is synthetic; the exact native renewal and
  // independent readback functions above are unmodified.
  await admin.query(`
 create function private.season1_continuous_owner(w text,r text,op text,l bool)returns jsonb language plpgsql security definer as $$
 declare t private.season1_continuous_ticket;c private.season1_continuous_control;wl world_v2.world_writer_lease;
 begin
 select * into t from private.season1_continuous_ticket where world_id=w and registration_ref=r;
 select * into c from private.season1_continuous_control where world_id=w;
 select * into wl from world_v2.world_writer_lease where world_id=w;
 if t is null or c.revoked_at is not null or wl.lease_expires_at_real<=clock_timestamp() then return null;end if;
 if op='RENEW' and pg_backend_pid()<>t.writer_pid or op='READ_CLOCK' and pg_backend_pid()<>t.worker_pid then return null;end if;
 return jsonb_build_object('mode','RUNNING','worldId',w,'registrationRef',r,'holderId',t.worker_id,'fencingToken','1','controlRevision','1','intake','CLOSED','startReceiptId',c.start_receipt_id,'validUntil',wl.lease_expires_at_real);
 end$$;
 create or replace function world_v2.season1_continuous_execution_authority(p_world text,p_registration text,p_operation text,p_lock boolean) returns jsonb language sql volatile security definer set search_path=pg_catalog as $$select private.season1_continuous_owner(p_world,p_registration,p_operation,p_lock)$$;
 `);
  await admin.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/registered-resident-control.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    'grant execute on function world_v2.read_continuous_registered_control(text,text) to continuous_lease_worker_fixture',
  );
  writer = conn('world_v2_preopen_writer', 'lease_control_fixture');
  fact = conn('world_v2_preopen_fact', 'lease_control_fixture');
  state = conn('world_v2_preopen_state', 'lease_control_fixture');
  worker = conn('continuous_lease_worker_fixture', 'lease_control_fixture');
  await Promise.all([writer, fact, state, worker].map((c) => c.connect()));
  await Promise.all(
    [fact, state].map((c) => c.query('set default_transaction_read_only=on')),
  );
  const identity = async (c) =>
    (
      await c.query(
        'select pg_backend_pid() session_pid,(select usesysid::text from pg_stat_activity where pid=pg_backend_pid()) login_oid,(select backend_start::text from pg_stat_activity where pid=pg_backend_pid()) backend_start,pg_postmaster_start_time()::text server_start',
      )
    ).rows[0];
  const w = await identity(writer),
    k = await identity(worker);
  await admin.query(
    "insert into private.season1_continuous_ticket values($1,$2,$3,$4,'BATCH','ADMISSION',$4,'SEED','FINGERPRINT','MODEL',$5,'continuous_lease_worker_fixture',$6,$7,$8,$9,$10,$11,$12,'CLOCK',$4,'CONTROL',$4,'SOLE',$4,$4,clock_timestamp()-interval '1 minute',clock_timestamp()+interval '20 minutes',60000)",
    [
      world,
      reg,
      pre,
      h,
      holder,
      k.login_oid,
      k.session_pid,
      k.backend_start,
      w.login_oid,
      w.session_pid,
      w.backend_start,
      w.server_start,
    ],
  );
  await admin.query(
    'insert into private.season1_runtime_clock_binding values($1)',
    [world],
  );
  await admin.query(
    "insert into private.season1_continuous_control values($1,$2,$3,1,date_trunc('milliseconds',clock_timestamp()),null,null)",
    [world, reg, start],
  );
  await admin.query(
    "insert into world_v2.world_writer_lease values($1,$2,1,date_trunc('milliseconds',clock_timestamp())-interval '10 seconds',date_trunc('milliseconds',clock_timestamp())-interval '1 second',date_trunc('milliseconds',clock_timestamp())+interval '20 seconds')",
    [world, holder],
  );
  await admin.query(
    'insert into private.season1_continuous_lease_fact select world_id,1,$2,$3,holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real from world_v2.world_writer_lease where world_id=$1',
    [world, reg, start],
  );
  const input = {
    writer,
    fact,
    state,
    worldId: world,
    workerId: holder,
    registrationRef: reg,
    preopenWriterSession: w,
  };
  rogue = conn('world_v2_preopen_writer', 'lease_control_fixture');
  await rogue.connect();
  await assert.rejects(
    bindContinuousRunningLease({ ...input, writer: rogue }),
    /CONTINUOUS_LEASE_PREOPEN_WRITER_REPLACED/,
  );
  const bound = await bindContinuousRunningLease(input);
  const observe = createRegisteredContinuousControlRead({
    database: { query: (q, a) => worker.query(q, a) },
    worldId: world,
    workerId: holder,
    registrationRef: reg,
    preopenRegistrationRef: pre,
  });
  const control = await observe();
  assert.equal(control.mode, 'RUNNING');
  assert.equal(control.intake, 'CLOSED');
  assert.equal(control.recovery, 'CLEAR');
  const before = await bound.refresh();
  assert.equal(before.ordinal, '1');
  const after = await bound.lease.renewCommitted(
    control.observedAtReal,
    before.lease,
  );
  assert.ok(after.lease.expiresAtReal > before.lease.expiresAtReal);
  assert.equal(after.lease.acquiredAtReal, before.lease.acquiredAtReal);
  assert.equal((await bound.refresh()).ordinal, '2');
  await admin.query(
    "update private.season1_continuous_control set revoked_at=clock_timestamp(),reason_ref='FIXTURE' where world_id=$1",
    [world],
  );
  await assert.rejects(
    bound.refresh(),
    /CONTINUOUS_LEASE_DUAL_READBACK_MISMATCH/,
  );
  assert.equal(bound.lease.status().ready, false);
  await assert.rejects(observe(), /CONTINUOUS_REGISTERED_CONTROL_AUTHORITY/);
  await assert.rejects(observe(), /CONTINUOUS_CONTROL_RECOVERY_REQUIRED/);
  await bound.lease.drain();
  writer = fact = state = undefined;
  console.log(
    'TEST_ONLY_PG17_SAME_PREOPEN_PID_NATIVE_RUNNING_LEASE_CONTROL_PASS',
  );
} finally {
  await Promise.allSettled(
    [writer, fact, state, worker, rogue, admin, root]
      .filter(Boolean)
      .map((c) => c.end()),
  );
}
