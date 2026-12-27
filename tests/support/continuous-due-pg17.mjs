// Disposable PostgreSQL 17 TCP/SCRAM fixture, never production.
// Actual bridge + owner + #261 start + dynamic host attestation;
// synthetic opening/capacity and separately controlled due-ownership oracle.
import pg from 'pg';
import { assertContinuousRentCheckpoint } from '../../apps/world-worker/dist/persistence/assert-continuous-rent-due-original.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
const { Client } = pg;
const port = Number(process.env.FIXTURE_PORT ?? 55483),
  password = 'fixture-only-password';
const c = (user) =>
  new Client({
    host: '127.0.0.1',
    port,
    database: 'postgres',
    user,
    password,
    statement_timeout: 10000,
  });
const admin = c('postgres');
await admin.connect();
const ck = (
  await admin.query(
    "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
  )
).rows[0];
assert.equal(ck.n, 'econmind_continuous_disposable');
assert.equal(ck.host, '127.0.0.1');
assert.match(ck.v, /PostgreSQL 17\./);
const sha = (s) => createHash('sha256').update(s).digest('hex');
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  fp =
    'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
  admission = 'ADMISSION_' + 'A'.repeat(64),
  batch = 'DUALADMIN_' + 'B'.repeat(64),
  candidate = 'c'.repeat(64);
let w, k, reader, industryPublisher;
try {
  await admin.query(`
create schema world_v2;create schema private;create schema auth;
create role authenticated;create role anon;create role service_role;
create role world_v2_preopen_owner nologin;create role world_v2_preopen_writer login noinherit password '${password}';
create role world_v2_preopen_fact login noinherit password '${password}';create role world_v2_preopen_state login noinherit password '${password}';
create role business_worker login noinherit password '${password}';
grant usage on schema world_v2 to world_v2_preopen_owner,world_v2_preopen_writer,world_v2_preopen_fact,world_v2_preopen_state,business_worker;
grant create on schema world_v2 to world_v2_preopen_owner;
create table public.profiles(user_id uuid);create table private.superme_platform_admins(user_id uuid);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
create function public.require_season1_world_launch_admin() returns void language plpgsql security definer as $$begin if auth.uid() is distinct from 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid then raise exception 'not operator' using errcode='42501';end if;end$$;
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
create table world_v2.world_writer_lease(world_id text primary key,holder_id text,fencing_token bigint,acquired_at_real timestamptz,renewed_at_real timestamptz,lease_expires_at_real timestamptz);
grant select,update(world_version) on world_v2.world_head to world_v2_preopen_owner;grant select,update(renewed_at_real,lease_expires_at_real) on world_v2.world_writer_lease to world_v2_preopen_owner;
create table world_v2.command_submission(world_id text,command_id text,command_fingerprint text,sim_time bigint,command_type text,office_id text,country_id text,canonical_payload text,idempotency_key text,primary key(world_id,command_id),unique(world_id,command_id,command_fingerprint));
create table world_v2.authoritative_event(world_id text,event_id text,world_version bigint,causation_command_id text,event_type text,primary key(world_id,event_id));
create table world_v2.command_queue(world_id text,command_id text,authority_kind text,queue_state text,available_at_sim_time bigint,priority_rank int,primary key(world_id,command_id));
create table world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,world_version_after bigint,sim_time bigint,event_ids jsonb,primary key(world_id,command_id));
create table world_v2.postwar_industry_work_publication(world_id text,schedule_command_id text,command_id text,command_fingerprint text,source_ref text,rule_version text,primary key(world_id,schedule_command_id));create table world_v2.runtime_read_seat(world_id text);create table world_v2.world_command_execution_registration(world_id text);
create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_reference text,rows_jsonl text);
create table world_v2.runtime_opening_admission(world_id text,admission_ref text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
create table world_v2.runtime_admission_publication_revocation(authorization_id text);
create table world_v2.finance_budget_capacity_original(world_id text,country_id text,seed_fingerprint text,admission_ref text,source_text text,source_sha256 text,capacity_ref text);
create table world_v2.finance_budget_capacity_revocation(capacity_ref text);
create table public.season1_world_launch_check(season_code text,world_id text,candidate_sha256 text,evidence_sha256 text,database_connected boolean,opening_verified boolean,runtime_authorized boolean,checked_at timestamptz);
create function world_v2.canonical_json(p jsonb) returns text language sql immutable as $$ select replace(p::text, ': ', ':') $$;
set role world_v2_preopen_owner;
create table world_v2.preopen_ticket(world_id text,registration_ref text,holder_id text,batch_id text,admission_ref text,capacity_binding_sha256 text,login_oid oid,session_pid int,server_start timestamptz,backend_start timestamptz,revision bigint,valid_from timestamptz,valid_until timestamptz);
create table world_v2.preopen_registration(world_id text,registration_ref text,binding bytea,revoked_at timestamptz,reason_ref text);
create table world_v2.preopen_lease_fact(world_id text,ordinal bigint,registration_ref text,revision bigint,binding bytea,holder_id text,fencing_token bigint,acquired_at_real timestamptz,renewed_at_real timestamptz,lease_expires_at_real timestamptz);
create function world_v2.preopen_authority_current(world_v2.preopen_ticket,boolean,boolean) returns boolean language sql as $$select true$$;
create function world_v2.preopen_admission_scope(text,text,boolean) returns boolean language sql as $$select true$$;
create function world_v2.preopen_capacity_scope(text,text,text,boolean) returns boolean language sql as $$select true$$;
`);
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/preopen-bridge.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    'reset role; revoke create on schema world_v2 from world_v2_preopen_owner;',
  );
  const d = (
    await readFile(
      new URL(
        '../../database/proposals/season1-runtime-clock-start.sql',
        import.meta.url,
      ),
      'utf8',
    )
  )
    .replace('2255861', '3')
    .replace(
      '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
      sha('abc'),
    );
  await admin.query(d);
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/season1-runtime-clock-continuous.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/registered-continuous-owner.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/registered-host-attestation.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/registered-due-receipt.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  w = c('world_v2_preopen_writer');
  k = c('business_worker');
  reader = c('world_v2_preopen_fact');
  await Promise.all([w.connect(), k.connect(), reader.connect()]);
  const ident = async (conn) =>
    (
      await conn.query(
        'select pg_backend_pid() pid,(select usesysid::text from pg_stat_activity where pid=pg_backend_pid()) oid, (select backend_start::text from pg_stat_activity where pid=pg_backend_pid()) backend,pg_postmaster_start_time()::text server',
      )
    ).rows[0];
  const wi = await ident(w),
    ki = await ident(k);
  await admin.query("set timezone='UTC';set datestyle='ISO, YMD';");
  await admin.query('insert into world_v2.world_head values($1,0,0)', [world]);
  await admin.query(
    "insert into world_v2.world_writer_lease values($1,'WORKER',1,now()-interval '1 minute',now()-interval '10 seconds',now()+interval '2 minutes')",
    [world],
  );
  await admin.query(
    "insert into world_v2.preopen_ticket values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,now()-interval '1 hour',now()+interval '1 hour')",
    [
      world,
      'PREOPEN_REF',
      'WORKER',
      batch,
      admission,
      'd'.repeat(64),
      wi.oid,
      wi.pid,
      wi.server,
      wi.backend,
    ],
  );
  await admin.query(
    "insert into world_v2.preopen_registration select world_id,registration_ref,sha256(convert_to(to_jsonb(t)::text,'UTF8')),null,null from world_v2.preopen_ticket t",
  );
  await admin.query(
    'insert into world_v2.preopen_lease_fact select l.world_id,2,r.registration_ref,1,r.binding,l.holder_id,l.fencing_token,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real from world_v2.world_writer_lease l join world_v2.preopen_registration r using(world_id)',
  );
  const prehash = (
    await admin.query(
      "select encode(binding,'hex') h from world_v2.preopen_registration",
    )
  ).rows[0].h;
  const caps = Array.from({ length: 70 }, (_, i) => [
      'COUNTRY_' + String(i).padStart(2, '0'),
      'cap' + i,
    ]),
    capHash = sha(caps.map(([c, s]) => c + ':' + sha(s)).join('\n'));
  await admin.query(
    "insert into world_v2.opening_seed_simulation_source values($1,$2,$3,'abc')",
    [world, fp, batch],
  );
  await admin.query(
    "insert into world_v2.runtime_opening_admission values($1,$2,'SEED',$3,'MODEL','REPLAY',now())",
    [world, admission, fp],
  );
  await admin.query(
    "insert into world_v2.runtime_admission_publication_permit values('permit',$1,$2,'SEED',$3,'MODEL','REPLAY',now()-interval '1 hour',now()+interval '1 hour')",
    ['a'.repeat(64), world, fp],
  );
  for (const [id, s] of caps)
    await admin.query(
      'insert into world_v2.finance_budget_capacity_original values($1,$2,$3,$4,$5,$6,$7)',
      [world, id, fp, admission, s, sha(s), id],
    );
  await admin.query(
    "insert into public.season1_world_launch_check values('season-1',$1,$2,$3,true,true,true,now())",
    [world, candidate, 'e'.repeat(64)],
  );
  await admin.query(
    `insert into private.season1_continuous_ticket values($1,'CONTINUOUS_REF','PREOPEN_REF',$2,$3,$4,$5,'SEED',$6,'MODEL','WORKER','business_worker',$7,$8,$9,$10,$11,$12,$13,'CLOCK',$14,'CONTROL',$14,'SOLE',$14,$15,now()-interval '1 hour',now()+interval '30 minutes',600000)`,
    [
      world,
      prehash,
      batch,
      admission,
      'd'.repeat(64),
      fp,
      ki.oid,
      ki.pid,
      ki.backend,
      wi.oid,
      wi.pid,
      wi.backend,
      ki.server,
      'e'.repeat(64),
      candidate,
    ],
  );
  const th = (
    await admin.query(
      "select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') h from private.season1_continuous_ticket t",
    )
  ).rows[0].h;
  const pre =
      '{"clock":{"clockVersion":"SIMULATION_CLOCK_V1","simTime":"0"},"scheduledEvents":[{"dueSimTime":"0","eventType":"FIXTURE_ECONOMIC","idempotencyKey":"FIXTURE_ONCE","priorityId":"ORDER_PRIORITY_100","scheduledEventId":"FIXTURE_EVENT","status":"PENDING"}],"seasonStatus":"PREOPEN"}',
    run = pre.replace('PREOPEN', 'RUNNING');
  await admin.query(
    "insert into private.season1_runtime_clock_binding values($1,$2,'CONTINUOUS_REF',$3,$4,'WORKER',1,$5,$6,$7,$8,$9,$10)",
    [
      world,
      fp,
      th,
      admission,
      candidate,
      batch,
      'f'.repeat(64),
      capHash,
      pre,
      run,
    ],
  );
  const claim = () =>
    admin.query(
      "set role authenticated;select set_config('fixture.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false)",
    );
  const status = async () =>
    (await admin.query('select public.get_world_season1_runtime_status() s'))
      .rows[0].s;
  await claim();
  assert.equal((await status()).status, 'hold');
  await admin.query('reset role');
  await assert.rejects(
    k.query(
      "select world_v2.inspect_continuous_preopen_predecessor($1,'PREOPEN_REF',false)",
      [world],
    ),
    { code: '42501' },
  );
  // Only this disposable fixture substitutes real future due-owner proof.
  await admin.query(
    'create table private.fixture_due_owner(ok boolean);insert into private.fixture_due_owner values(true);create function world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean) returns boolean language sql as $$select ok from private.fixture_due_owner$$',
  );
  await admin.query(
    'grant execute on function world_v2.observe_continuous_host_pulse(text,text,bigint) to business_worker',
  );
  await assert.rejects(
    k.query(
      "select world_v2.observe_continuous_host_pulse($1,'CONTINUOUS_REF',0)",
      [world],
    ),
    { code: '42501' },
  );
  // Test-only protected release metadata; no production evidence is represented.
  await admin.query(
    "insert into private.season1_continuous_host_release values($1,'CONTINUOUS_REF',$2,$3,$4,$5,$6,$6,$6,'SOLE','FIXTURE_RUN',$7,$8,now()-interval '1 minute',now()+interval '20 minutes')",
    [
      world,
      th,
      candidate,
      'sha256:' + '1'.repeat(64),
      '2'.repeat(40),
      'e'.repeat(64),
      '3'.repeat(64),
      '4'.repeat(64),
    ],
  );
  await claim();
  assert.equal((await status()).status, 'hold');
  await admin.query('reset role');
  let rogue = c('business_worker');
  await rogue.connect();
  try {
    await assert.rejects(
      rogue.query(
        "select world_v2.observe_continuous_host_pulse($1,'CONTINUOUS_REF',0)",
        [world],
      ),
      { code: '42501' },
    );
  } finally {
    await rogue.end();
  }
  await assert.rejects(
    w.query(
      "select world_v2.observe_continuous_host_pulse($1,'CONTINUOUS_REF',0)",
      [world],
    ),
    { code: '42501' },
  );
  const pulse = async (prior) =>
    (
      await k.query(
        "select world_v2.observe_continuous_host_pulse($1,'CONTINUOUS_REF',$2) p",
        [world, prior],
      )
    ).rows[0].p;
  assert.equal((await pulse(0)).sequence, '1');
  await assert.rejects(pulse(0), { code: '40001' });
  await admin.query(
    "update private.season1_continuous_host_pulse set observed_at=now()-interval '16 seconds'",
  );
  await claim();
  assert.equal((await status()).status, 'hold');
  await admin.query('reset role');
  assert.equal((await pulse(1)).sequence, '2');
  await admin.query('update private.fixture_due_owner set ok=false');
  await claim();
  assert.equal((await status()).status, 'hold');
  await admin.query('reset role');
  await assert.rejects(pulse(2), { code: '42501' });
  await admin.query('update private.fixture_due_owner set ok=true');
  assert.equal((await pulse(2)).sequence, '3');
  // Force exact bridge consumption failure; whole start/control must roll back.
  await admin.query(
    "create function world_v2.fixture_block_transfer() returns trigger language plpgsql as $$begin raise exception 'fixture transfer blocked';end$$;create trigger fixture_block_transfer before update on world_v2.preopen_registration for each row execute function world_v2.fixture_block_transfer()",
  );
  await claim();
  const first = await status();
  assert.equal(first.status, 'ready');
  await assert.rejects(
    admin.query(
      "select public.start_world_season1_runtime($1,'request-exact-001')",
      [first.readinessVersion],
    ),
    /fixture transfer blocked/,
  );
  await admin.query('reset role');
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_runtime_clock_start',
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_continuous_control',
      )
    ).rows[0].n,
    0,
  );
  await admin.query(
    'drop trigger fixture_block_transfer on world_v2.preopen_registration',
  );
  await claim();
  const ready = await status();
  const r = (
    await admin.query(
      "select public.start_world_season1_runtime($1,'request-exact-001') s",
      [ready.readinessVersion],
    )
  ).rows[0].s;
  assert.equal(r.status, 'started');
  const again = (
    await admin.query(
      "select public.start_world_season1_runtime($1,'request-exact-001') s",
      [ready.readinessVersion],
    )
  ).rows[0].s;
  assert.deepEqual(again, r);
  await admin.query('reset role');
  assert.ok(
    (await admin.query('select revoked_at from world_v2.preopen_registration'))
      .rows[0].revoked_at,
  );
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_continuous_control',
      )
    ).rows[0].n,
    1,
  );
  const expiry = (
    await admin.query(
      'select lease_expires_at_real::text x from world_v2.world_writer_lease',
    )
  ).rows[0].x;
  await w.query(
    "select world_v2.extend_continuous_held($1,'CONTINUOUS_REF',2,$2)",
    [world, expiry],
  );
  await reader.query('begin read only');
  const fact = (
    await reader.query('select world_v2.read_continuous_lease_fact($1) s', [
      world,
    ])
  ).rows[0].s;
  assert.equal(Number(fact.ordinal), 2);
  await reader.query('commit');
  await admin.query(
    'grant execute on function world_v2.lock_continuous_world_command_execution(text,text,text) to business_worker',
  );
  const cutoff = (
    await k.query(
      "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
      [world],
    )
  ).rows[0];
  assert.equal(JSON.parse(cutoff.registration_text).controlMode, 'CONTINUOUS');
  await k.query('begin;set local role business_worker');
  const sameRole = await k.query(
    "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
    [world],
  );
  assert.equal(sameRole.rows.length, 1);
  await k.query('commit');
  await admin.query(
    'grant execute on function world_v2.process_continuous_due_head(text,text,bigint,text),world_v2.read_season1_runtime_clock_checkpoint(text,text),world_v2.advance_season1_runtime_clock(text,text,bigint,text) to business_worker',
  );
  const head = async () =>
    (
      await k.query(
        "select world_v2.read_season1_runtime_clock_checkpoint($1,'CONTINUOUS_REF') h",
        [world],
      )
    ).rows[0].h;
  assert.equal((await pulse(3)).sequence, '4');
  const orig = await head();
  const registration = JSON.parse(cutoff.registration_text);
  const mismatch = /CONTINUOUS_WORKER_CHECKPOINT_MISMATCH/;
  // Use the actual registered SCRAM session and locked cutoff, including
  // the same SET LOCAL role restoration used by the Rent reader.
  await k.query('begin');
  try {
    const locked = (
      await k.query(
        "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
        [world],
      )
    ).rows[0];
    assert.equal(locked.registration_text, cutoff.registration_text);
    await k.query('set local role business_worker');
    await assertContinuousRentCheckpoint(k, registration);
    for (const change of [
      { consumerRole: 'other_worker' },
      { clockRevision: '1' },
      { clockFactSha256: '0'.repeat(64) },
      { simTime: '1' },
      { startReceiptId: 'START_' + '0'.repeat(64) },
    ])
      await assert.rejects(
        assertContinuousRentCheckpoint(k, { ...registration, ...change }),
        mismatch,
      );
  } finally {
    await k.query('rollback');
  }
  await k.query('begin isolation level repeatable read');
  try {
    await assert.rejects(
      assertContinuousRentCheckpoint(k, registration),
      mismatch,
    );
  } finally {
    await k.query('rollback');
  }
  // Same credentials on a fresh backend must not inherit the live ticket.
  const replacement = c('business_worker');
  await replacement.connect();
  try {
    await assert.rejects(
      assertContinuousRentCheckpoint(replacement, registration),
      { code: '42501' },
    );
  } finally {
    await replacement.end();
  }
  assert.deepEqual(await head(), orig);
  const next = (
    await k.query(
      "select world_v2.advance_season1_runtime_clock($1,'CONTINUOUS_REF',$2,$3) h",
      [world, orig.revision, orig.factSha256],
    )
  ).rows[0].h;
  await assert.rejects(
    assertContinuousRentCheckpoint(k, registration),
    mismatch,
  );
  const refreshed = JSON.parse(
    (
      await k.query(
        "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
        [world],
      )
    ).rows[0].registration_text,
  );
  await assertContinuousRentCheckpoint(k, refreshed);
  assert.deepEqual(await head(), next);
  console.log(
    'RENT_REGISTERED_CHECKPOINT_SCRAM_RESTART_AND_STALE_REVISION_PASS PG17',
  );
  const due = async (h) =>
    (
      await k.query(
        "select world_v2.process_continuous_due_head($1,'CONTINUOUS_REF',$2,$3) d",
        [world, h.revision, h.factSha256],
      )
    ).rows[0].d;
  assert.equal((await due(next)).state, 'HOLD');
  // Explicit synthetic domain publisher; real family-specific publisher must
  // validate actual economic original, exact due mapping and scoped grants.
  await admin.query(
    "create function world_v2.stage_continuous_due_intent(text,text,text,jsonb,text) returns jsonb language plpgsql as $$begin insert into world_v2.command_submission(world_id,command_id,command_fingerprint,sim_time) values($1,'FIXTURE_COMMAND','sha256:'||repeat('a',64),0);insert into world_v2.command_queue values($1,'FIXTURE_COMMAND','VERSIONED_AUTOMATIC','PENDING',0,100);return jsonb_build_object('dueKey',$3,'commandId','FIXTURE_COMMAND','commandFingerprint','sha256:'||repeat('a',64));end$$",
  );
  assert.equal((await pulse(4)).sequence, '5');
  const stage = await due(next);
  assert.equal(stage.state, 'BACKLOG');
  assert.deepEqual(await due(next), stage);
  assert.equal(
    JSON.parse((await head()).schedulerBytes).scheduledEvents[0].status,
    'PENDING',
  );
  await admin.query(
    "update world_v2.command_queue set queue_state='FINALIZED' where world_id=$1",
    [world],
  );
  await admin.query(
    "insert into world_v2.command_receipt values($1,'FIXTURE_COMMAND','sha256:'||repeat('a',64),'COMMITTED',1,0,'[\"FIXTURE_EFFECT\"]')",
    [world],
  );
  await assert.rejects(due(next), /DUE_RECEIPT_EVENT_MISMATCH/);
  await admin.query(
    "insert into world_v2.authoritative_event(world_id,event_id,world_version,causation_command_id) values($1,'FIXTURE_EFFECT',1,'FIXTURE_COMMAND')",
    [world],
  );
  assert.equal((await pulse(5)).sequence, '6');
  const completed = await due(next);
  assert.equal(completed.completedDueKey, stage.dueKey);
  assert.equal(
    JSON.parse(completed.checkpoint.schedulerBytes).scheduledEvents[0].status,
    'COMPLETED',
  );
  assert.deepEqual(await head(), completed.checkpoint);
  await assert.rejects(due(next), { code: '40001' });
  assert.equal((await due(await head())).state, 'CURRENT');
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_runtime_due_fact',
      )
    ).rows[0].n,
    1,
  );
  // First actual family mapping reads immutable publication; no generic
  // production publisher in fixture. Create isolated schedule + source ledger.
  await admin.query(
    'drop function world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)',
  );
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/industry-due-publication-link.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const scheduleFp = 'sha256:' + 'b'.repeat(64),
    workFp = 'sha256:' + 'c'.repeat(64),
    terms = {
      facilityId: 'FACILITY_1',
      runId: 'RUN_1',
      endsAtSimTime: '0',
      sourceRef: 'SOURCE_1',
    };
  await admin.query(
    "insert into world_v2.command_submission values($1,'SCHEDULE_1',$2,0,'CORE_INDUSTRY_RUN_SCHEDULE_V1','INDUSTRY','COUNTRY_00',$3,'SCHEDULE_1')",
    [world, scheduleFp, JSON.stringify(terms)],
  );
  const ik = (
    await admin.query(
      "select 'INDUSTRY_WORK_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array($1::text,$2::text,'INDUSTRY_FIRST_DAY_WORK_RULE_V1')),'UTF8')),'hex')) k",
      [world, scheduleFp],
    )
  ).rows[0].k;
  const event = {
    eventType: 'INDUSTRY_FIRST_DAY_WORK_DUE_V1',
    priorityId: 'ORDER_PRIORITY_000',
    status: 'PENDING',
    scheduledEventId: 'SCHEDULE_1',
    idempotencyKey: ik,
    dueSimTime: '0',
  };
  const src = async (e) =>
    (
      await admin.query(
        'select private.continuous_industry_due_source($1,$2) s',
        [world, e],
      )
    ).rows[0].s;
  assert.equal(await src(event), null);
  await admin.query(
    "insert into world_v2.command_receipt values($1,'SCHEDULE_1',$2,'COMMITTED',2,0,'[\"SCHEDULE_EFFECT\"]')",
    [world, scheduleFp],
  );
  await admin.query(
    "insert into world_v2.authoritative_event values($1,'SCHEDULE_EFFECT',2,'SCHEDULE_1','INDUSTRY_FIRST_DAY_RUN_SCHEDULED_V1')",
    [world],
  );
  assert.equal(await src({ ...event, idempotencyKey: 'WRONG' }), null);
  const resolved = await src(event);
  assert.equal(resolved.expectedCommandId, 'COMMAND_' + ik);
  assert.equal(resolved.facilityId, 'FACILITY_1');
  await admin.query(
    "insert into world_v2.command_submission values($1,$2,$3,0,'CORE_INDUSTRY_FIRST_DAY_WORK_V1',null,'COUNTRY_00',$4,$2)",
    [
      world,
      resolved.expectedCommandId,
      workFp,
      JSON.stringify({
        runId: 'RUN_1',
        scheduleCommandFingerprint: scheduleFp,
      }),
    ],
  );
  await admin.query(
    "insert into world_v2.postwar_industry_work_publication values($1,'SCHEDULE_1',$2,$3,'SOURCE_1','INDUSTRY_FIRST_DAY_WORK_RULE_V1')",
    [world, resolved.expectedCommandId, workFp],
  );
  const start = (await head()).startReceiptId;
  const stable = (
    await admin.query(
      "select encode(sha256(convert_to(jsonb_build_array('season1-due-v1',$1::text,$2::text,$3::jsonb-'status')::text,'UTF8')),'hex') k",
      [world, start, event],
    )
  ).rows[0].k;
  // No real runtime receives this direct privilege; only disposable test of owner linker.
  await admin.query(
    'grant execute on function world_v2.stage_continuous_due_intent(text,text,text,jsonb,text) to business_worker',
  );
  assert.equal((await pulse(6)).sequence, '7');
  const linked = (
    await k.query(
      "select world_v2.stage_continuous_due_intent($1,'CONTINUOUS_REF',$2,$3,$4) s",
      [world, stable, event, start],
    )
  ).rows[0].s;
  assert.equal(linked.commandId, resolved.expectedCommandId);
  assert.equal(linked.commandFingerprint, workFp);
  // Real receipt trigger and atomic schedule-intent registration; test schema
  // only, scoped worker direct TCP SCRAM. No production trigger/grant installed.
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/industry-schedule-registration.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const current = await head(),
    fp2 = 'sha256:' + 'd'.repeat(64),
    terms2 = {
      ...terms,
      runId: 'RUN_2',
      endsAtSimTime: (BigInt(current.simTime) + 1000000000n).toString(),
    };
  await admin.query(
    "insert into world_v2.command_submission values($1,'SCHEDULE_2',$2,$3,'CORE_INDUSTRY_RUN_SCHEDULE_V1','INDUSTRY','COUNTRY_00',$4,'SCHEDULE_2')",
    [world, fp2, current.simTime, JSON.stringify(terms2)],
  );
  await admin.query(
    "insert into world_v2.authoritative_event values($1,'SCHEDULE_EFFECT_2',3,'SCHEDULE_2','INDUSTRY_FIRST_DAY_RUN_SCHEDULED_V1')",
    [world],
  );
  const receiptSql =
    "insert into world_v2.command_receipt values($1,'SCHEDULE_2',$2,'COMMITTED',3,$3,'[\"SCHEDULE_EFFECT_2\"]')";
  await assert.rejects(admin.query(receiptSql, [world, fp2, current.simTime]), {
    code: '42501',
  });
  await admin.query(
    'grant insert on world_v2.command_receipt to business_worker;grant execute on function world_v2.register_next_continuous_industry_schedule(text,text,bigint,text) to business_worker',
  );
  assert.equal((await pulse(7)).sequence, '8');
  // Receipt and scheduler intent commit together on scoped worker.
  await k.query(receiptSql, [world, fp2, current.simTime]);
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_runtime_schedule_intent',
      )
    ).rows[0].n,
    1,
  );
  assert.deepEqual(await head(), current);
  await assert.rejects(
    k.query(
      "select world_v2.advance_season1_runtime_clock($1,'CONTINUOUS_REF',$2,$3)",
      [world, current.revision, current.factSha256],
    ),
    /CONTINUOUS_SCHEDULE_REGISTRATION_PENDING/,
  );
  const register = async (h) =>
    (
      await k.query(
        "select world_v2.register_next_continuous_industry_schedule($1,'CONTINUOUS_REF',$2,$3) s",
        [world, h.revision, h.factSha256],
      )
    ).rows[0].s;
  const registered = await register(current);
  assert.equal(registered.state, 'REGISTERED');
  assert.equal(registered.event.scheduledEventId, 'SCHEDULE_2');
  assert.equal(registered.event.dueSimTime, terms2.endsAtSimTime);
  assert.deepEqual(await head(), registered.checkpoint);
  await assert.rejects(register(current), { code: '40001' });
  assert.equal((await register(await head())).state, 'CURRENT');
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_runtime_schedule_fact',
      )
    ).rows[0].n,
    1,
  );
  const after = await k.query(
    "select world_v2.advance_season1_runtime_clock($1,'CONTINUOUS_REF',$2,$3) h",
    [world, registered.checkpoint.revision, registered.checkpoint.factSha256],
  );
  assert.equal(
    JSON.parse(after.rows[0].h.schedulerBytes).scheduledEvents.some(
      (x) => x.scheduledEventId === 'SCHEDULE_2' && x.status === 'PENDING',
    ),
    true,
  );
  await admin.query(
    "update private.season1_continuous_host_pulse set observed_at=now()-interval '16 seconds'",
  );
  await assert.rejects(pulse(8), { code: '55000' });
  await assert.rejects(assertContinuousRentCheckpoint(k, refreshed), {
    code: '42501',
  });
  await assert.rejects(
    k.query(
      "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
      [world],
    ),
    { code: '42501' },
  );
  await admin.query(
    "insert into private.season1_continuous_host_revoke values($1,now(),'FIXTURE_REVOKE')",
    [world],
  );
  await assert.rejects(pulse(8), { code: '42501' });
  await assert.rejects(
    k.query(
      "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
      [world],
    ),
    { code: '42501' },
  );
  await admin.query(
    "select world_v2.revoke_continuous_execution($1,'CONTINUOUS_REF','fixture')",
    [world],
  );
  await assert.rejects(
    k.query(
      "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
      [world],
    ),
    { code: '42501' },
  );
  await assert.rejects(
    w.query(
      "select world_v2.extend_continuous_held($1,'CONTINUOUS_REF',3,$2)",
      [world, expiry],
    ),
    { code: '42501' },
  );
  // Fixture-only exercise of the real dynamic family verifier, after all
  // earlier owner tests. Its SQL publisher is explicitly synthetic, so the
  // full gate remains HOLD with no other operational family coverage.
  await admin.query(
    'drop function world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean)',
  );
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/registered-domain-coverage.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  assert.equal(
    (
      await admin.query(
        "select world_v2.assert_continuous_due_consumer_ownership($1,'CONTINUOUS_REF',$2,false) ok",
        [world, 'e'.repeat(64)],
      )
    ).rows[0].ok,
    false,
  );
  await admin.query(`create role world_v2_industry_source_owner nologin;
 create role world_v2_industry_source_reader nologin;
 create role world_v2_industry_source_publisher nologin noinherit;
 create role fixture_industry_publisher_login login noinherit password '${password}';
 grant world_v2_industry_source_publisher to fixture_industry_publisher_login with admin false,inherit false,set true;
 grant world_v2_industry_source_reader to business_worker;
 create function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text)
 returns text language sql security definer as $$select 'FIXTURE_ONLY_NOT_QUALIFICATION'::text$$;
 alter function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text) owner to world_v2_industry_source_owner;
 revoke all on function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text) from public;
 grant execute on function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text) to world_v2_industry_source_publisher;
 create function world_v2.read_postwar_industry_work_publication_for_run(text,text,text,text) returns text language sql as $$select 'FIXTURE_ONLY'::text$$;
 create table world_v2.postwar_industry_first_day_source(world_id text,country_id text,facility_id text,source_ref text,source_sha256 text,source_text text,registration_ref text,seed_id text,seed_fingerprint text,admission_ref text);
 create table world_v2.postwar_industry_first_day_source_revocation(world_id text,source_ref text);
 create table world_v2.postwar_industry_original(world_id text);
 create table world_v2.postwar_industry_original_revocation(world_id text,registration_ref text);`);
  industryPublisher = c('fixture_industry_publisher_login');
  await industryPublisher.connect();
  const pi = await ident(industryPublisher);
  const ph = (
    await admin.query(
      "select encode(sha256(convert_to(pg_get_functiondef('world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text)'::regprocedure::oid),'UTF8')),'hex') h",
    )
  ).rows[0].h;
  const sh = sha('fixture-original');
  await admin.query(
    "insert into private.season1_continuous_industry_work_custody values($1,'CONTINUOUS_REF',$2,$3,$4,$5,$6,1,$7)",
    [
      world,
      pi.oid,
      pi.pid,
      pi.backend,
      pi.server,
      sha('COUNTRY_00:FACILITY_1:SOURCE_1:' + sh),
      ph,
    ],
  );
  await admin.query(
    "insert into private.season1_continuous_industry_work_scope values($1,'COUNTRY_00','FACILITY_1','SOURCE_1',$2)",
    [world, sh],
  );
  await admin.query(
    "insert into world_v2.postwar_industry_first_day_source values($1,'COUNTRY_00','FACILITY_1','SOURCE_1',$2,'fixture-original','SOURCE_REG','SEED',$3,$4)",
    [world, sh, fp, admission],
  );
  const family = async () =>
    (
      await admin.query(
        "select world_v2.assert_continuous_industry_work_registration($1,'CONTINUOUS_REF',$2,true) ok",
        [world, 'e'.repeat(64)],
      )
    ).rows[0].ok;
  assert.equal(await family(), true);
  await admin.query('alter role world_v2_industry_source_publisher login');
  assert.equal(await family(), false);
  await admin.query('alter role world_v2_industry_source_publisher nologin');
  await admin.query(
    'grant world_v2_industry_source_publisher to fixture_industry_publisher_login with admin false,inherit true,set true',
  );
  assert.equal(await family(), false);
  await admin.query(
    'grant world_v2_industry_source_publisher to fixture_industry_publisher_login with admin false,inherit false,set false',
  );
  assert.equal(await family(), false);
  await admin.query(
    'grant world_v2_industry_source_publisher to fixture_industry_publisher_login with admin false,inherit false,set true',
  );
  assert.equal(await family(), true);
  await admin.query(
    'grant execute on function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text) to fixture_industry_publisher_login',
  );
  assert.equal(await family(), false);
  await admin.query(
    'revoke execute on function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text) from fixture_industry_publisher_login',
  );
  await admin.query(
    'grant world_v2_industry_source_publisher to business_worker with admin false,inherit false,set true',
  );
  assert.equal(await family(), false);
  await admin.query(
    'revoke world_v2_industry_source_publisher from business_worker',
  );
  assert.equal(await family(), true);
  await admin.query('create role fixture_industry_extra_scope nologin');
  await admin.query(
    'grant fixture_industry_extra_scope to fixture_industry_publisher_login',
  );
  assert.equal(await family(), false);
  await admin.query(
    'revoke fixture_industry_extra_scope from fixture_industry_publisher_login',
  );
  await admin.query(
    'grant fixture_industry_extra_scope to world_v2_industry_source_publisher',
  );
  assert.equal(await family(), false);
  await admin.query(
    'revoke fixture_industry_extra_scope from world_v2_industry_source_publisher',
  );
  await admin.query(
    'grant create on schema world_v2 to world_v2_industry_source_publisher',
  );
  assert.equal(await family(), false);
  await admin.query(
    'revoke create on schema world_v2 from world_v2_industry_source_publisher',
  );
  await admin.query(
    'grant select on world_v2.postwar_industry_first_day_source to world_v2_industry_source_publisher',
  );
  assert.equal(await family(), false);
  await admin.query(
    'revoke select on world_v2.postwar_industry_first_day_source from world_v2_industry_source_publisher',
  );
  await admin.query(
    'grant select(world_id) on world_v2.postwar_industry_original to fixture_industry_publisher_login',
  );
  assert.equal(await family(), false);
  await admin.query(
    'revoke select(world_id) on world_v2.postwar_industry_original from fixture_industry_publisher_login',
  );
  assert.equal(await family(), true);
  const vh = (
    await admin.query(
      "select encode(sha256(convert_to(pg_get_functiondef('world_v2.assert_continuous_industry_work_registration(text,text,text,boolean)'::regprocedure::oid),'UTF8')),'hex') h",
    )
  ).rows[0].h;
  await admin.query(
    "insert into private.season1_continuous_domain_family values($1,'CONTINUOUS_REF','INDUSTRY_WORK',$2,$3)",
    [world, 'e'.repeat(64), vh],
  );
  assert.equal(
    (
      await admin.query(
        "select world_v2.assert_continuous_due_consumer_ownership($1,'CONTINUOUS_REF',$2,true) ok",
        [world, 'e'.repeat(64)],
      )
    ).rows[0].ok,
    false,
  );
  await admin.query(
    "insert into world_v2.postwar_industry_first_day_source_revocation values($1,'SOURCE_1')",
    [world],
  );
  assert.equal(await family(), false);
  console.log(
    'PASS: PG17 exact source role/PID/checksum and per-family revocation, missing full domain HOLD; Industry committed receipt atomic scheduler intent + drain CAS; real original/publication link; due staging/actual receipt completion exact once; SCRAM exact roles, missing release/pulse/due owner HOLD, exact PID and CAS, stale pulse HOLD, bridge direct deny, atomic rollback, one start+handoff, live renewal/fact read, cutoff, revocation.',
  );
} finally {
  await Promise.allSettled([
    admin.end(),
    w?.end(),
    k?.end(),
    reader?.end(),
    industryPublisher?.end(),
  ]);
}
