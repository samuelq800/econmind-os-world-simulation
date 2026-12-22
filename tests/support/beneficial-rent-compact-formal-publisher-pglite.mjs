import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { installFixtureOwnerSplices } from './beneficial-rent-compact-owner-splices-fixture.mjs';
const port = process.env.FIXTURE_PORT,
  clients = [];
const fixture = async (user) => {
  const n = Number(port);
  assert.ok(Number.isSafeInteger(n) && n > 0 && n <= 65535);
  const { default: pg } = await import('pg');
  const d = new pg.Client({
    host: '127.0.0.1',
    port: n,
    database: 'postgres',
    user,
    password: 'fixture-only-password',
    statement_timeout: 10000,
  });
  await d.connect();
  clients.push(d);
  const v = (
    await d.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(v.n, 'econmind_rent_publisher_disposable');
  assert.equal(v.host, '127.0.0.1');
  assert.match(v.v, /PostgreSQL 17\./);
  return d;
};
const bootstrap = port ? await fixture('rent_fixture_bootstrap') : null;
if (bootstrap)
  await bootstrap.query(
    "create role postgres login superuser password 'fixture-only-password'",
  );
const admin = port ? await fixture('postgres') : new PGlite();
const db = {
  query: (s, a) => admin.query(s, a),
  exec: (s) => (port ? admin.query(s) : admin.exec(s)),
};
const sha = (x) => createHash('sha256').update(x).digest('hex');
const world = 'WORLD_RENT_FORMAL_FIXTURE',
  reg = 'REGISTRATION',
  sourcefp = 'sha256:' + 'a'.repeat(64),
  digest = 'b'.repeat(64);
const key =
  'BENEFICIAL_RENT_' +
  sha(
    'SHA-256\n' +
      JSON.stringify({
        leaseId: 'LEASE_1',
        periodIndex: '0',
        receipt: sourcefp,
      }),
  )
    .slice(0, 48)
    .toUpperCase();
const event = {
  eventType: 'BENEFICIAL_HOUSING_RENT_DUE_V1',
  priorityId: 'ORDER_PRIORITY_000',
  scheduledEventId: key,
  idempotencyKey: key,
  status: 'PENDING',
  dueSimTime: '11',
};
const read = (path) =>
  readFile(new URL('../../' + path, import.meta.url), 'utf8');
try {
  await db.exec(
    'create schema private;create schema world_v2;create role anon;create role authenticated;create role service_role;',
  );
  for (const file of [
    '0002_world_v2_command_event_ledger.sql',
    '0003_world_v2_command_receipts_outbox.sql',
    '0005_world_v2_writer_lease_fencing.sql',
  ])
    await db.exec(await read('database/migrations/artifacts/' + file));
  const m = await read(
    'database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
  );
  await db.exec(
    m.slice(
      0,
      m.indexOf('create or replace function world_v2.authoritative_sha256'),
    ),
  );
  await db.exec(`
create role world_v2_beneficial_rent_source_owner nologin;
create role world_v2_beneficial_rent_source_publisher nologin;
create role world_v2_beneficial_rent_source_reader nologin;
create table private.season1_continuous_ticket(world_id text primary key,registration_ref text,worker_id text,worker_role name,worker_oid oid,worker_pid int,worker_backend_start timestamptz,writer_oid oid,writer_pid int,writer_backend_start timestamptz,server_start timestamptz,clock_source_ref text,seed_id text,seed_fingerprint text,admission_ref text,due_adapter_sha256 text,host_candidate_sha256 text,opening_batch_id text,preopen_capacity_sha256 text,valid_from timestamptz,valid_until timestamptz);
create table private.season1_runtime_clock_binding(world_id text,registration_ref text,registration_sha256 text,worker_id text,seed_fingerprint text,admission_ref text,opening_batch_id text,candidate_sha256 text,fence bigint);
create table private.season1_continuous_control(world_id text,registration_ref text,start_receipt_id text,anchor_real timestamptz,revoked_at timestamptz);
create table private.season1_runtime_clock_start(world_id text,receipt_id text,anchor_real timestamptz);
create table private.season1_continuous_lease_fact(world_id text,ordinal bigint,registration_ref text,start_receipt_id text,holder_id text,fencing_token bigint,acquired_at_real timestamptz,renewed_at_real timestamptz,lease_expires_at_real timestamptz);
create table private.mock_clock(world_id text,value jsonb);
create function private.season1_runtime_clock_current(text) returns jsonb language sql as $$select value from private.mock_clock where world_id=$1$$;
create table private.mock_host(world_id text,valid boolean);
create function world_v2.assert_continuous_registered_host(text,text,text,text,boolean) returns boolean language sql as $$select valid and $2='REGISTRATION' and $3=$4 and $5 from private.mock_host where world_id=$1$$;
create function world_v2.continuous_opening_authority(text,text,text,boolean) returns boolean language sql as $$select $1='WORLD_RENT_FORMAL_FIXTURE' and $2='ADMISSION' and $4$$;
create table world_v2.world_actor_binding(world_id text,binding_ref text,auth_subject uuid,actor_id text,original_sha256 text);
create table world_v2.world_actor_binding_revocation(world_id text,binding_ref text);
create table world_v2.postwar_beneficial_rent_source(world_id text,country_id text,registration_ref text,seed_id text,seed_fingerprint text,admission_ref text,receipt_fingerprint text,source_id text,source_payload_hash text);
create table world_v2.postwar_beneficial_rent_publication(world_id text,country_id text,publication_ref text,registration_ref text,command_id text,command_fingerprint text,worker_id text,clock_binding_ref text,clock_sim_time text,valid_from_real timestamptz,valid_until_real timestamptz,primary key(world_id,command_id));
create table world_v2.opening_beneficial_rent_manifest(world_id text,seed_id text,manifest_sha256 text);
create table world_v2.opening_beneficial_rent_lease_index(world_id text,country_id text,lease_id text,receipt_fingerprint text,start_tick bigint,end_tick bigint,period_ticks bigint);
create table world_v2.opening_beneficial_rent_country_index(world_id text,country_id text,receipt_fingerprint text,source_id text,source_payload_hash text);
create table world_v2.mock_paid(world_id text,country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint);
create function world_v2.read_beneficial_rent_paid_frontier(text,text,bigint,bigint) returns table(country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint) language sql as $$select country_id,lease_id,genesis_receipt_fingerprint,paid_period_count from world_v2.mock_paid where world_id=$1$$;
create table world_v2.postwar_source_revocation_fence(world_id text,revision bigint);
create table world_v2.runtime_admission_publication_revocation(world_id text,authorization_id text);
create table world_v2.postwar_beneficial_rent_revocation(world_id text,registration_ref text);
create table world_v2.postwar_beneficial_rent_publication_revocation(world_id text,publication_ref text);
create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql as $$begin update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=new.world_id;return new;end$$;
create trigger a00_postwar_revocation_fence before insert on world_v2.runtime_admission_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.world_actor_binding_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
`);
  // Exact native live-session verifier copied from reviewed #267 source
  // blob 74602d93b9cc57677cec94ab4d3e14fcbe697d82, not a permissive stub.
  // The stacked PR may not have the dependency file until normal merge.
  const liveVerifier = String.raw`create function private.continuous_live_sessions(t private.season1_continuous_ticket)
returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $fn$
 select not pg_is_in_recovery() and t.server_start=pg_postmaster_start_time()
  and exists(select 1 from pg_stat_activity a join pg_roles r on r.oid=a.usesysid
   where a.pid=t.worker_pid and a.backend_start=t.worker_backend_start and a.datname=current_database()
     and a.usesysid=t.worker_oid and a.usename=t.worker_role and a.backend_type='client backend'
     and r.rolcanlogin and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
  and exists(select 1 from pg_stat_activity a join pg_roles r on r.oid=a.usesysid
   where a.pid=t.writer_pid and a.backend_start=t.writer_backend_start and a.datname=current_database()
     and a.usesysid=t.writer_oid and a.usename='world_v2_preopen_writer' and a.backend_type='client backend'
     and r.rolcanlogin and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
$fn$;
revoke all on function private.continuous_live_sessions(private.season1_continuous_ticket) from public,anon,authenticated,service_role;

`;
  try {
    const composedOwner = await read(
      'database/proposals/continuous-owner/registered-continuous-owner.sql',
    );
    assert.equal(
      composedOwner.slice(
        composedOwner.indexOf(
          'create function private.continuous_live_sessions',
        ),
        composedOwner.indexOf('-- Called solely by #261'),
      ),
      liveVerifier,
    );
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
  await db.exec(liveVerifier);
  await installFixtureOwnerSplices(db, true);
  await db.exec(
    await read(
      'database/proposals/continuous-owner/beneficial-rent-formal-publisher.sql',
    ),
  );
  const fun =
    'world_v2.publish_continuous_beneficial_rent_due(text,text,bigint,text,bigint)';
  const acl = (
    await db.query(
      "select has_function_privilege('anon',$1,'execute') a,has_function_privilege('authenticated',$1,'execute') b,has_function_privilege('service_role',$1,'execute') c,has_function_privilege('world_v2_beneficial_rent_source_publisher',$1,'execute') p",
      [fun],
    )
  ).rows[0];
  assert.deepEqual(acl, { a: false, b: false, c: false, p: false });
  const call = (d, revision = 1, version = 0) =>
    d.query(
      'select x.* from world_v2.publish_continuous_beneficial_rent_due($1,$2,$3,$4,$5) x',
      [world, reg, revision, digest, version],
    );
  await db.exec('begin isolation level repeatable read');
  await assert.rejects(call(db), /SEPARATE_SCRAM_PUBLISHER_REQUIRED/);
  await db.exec('rollback');
  if (!port) {
    console.log(
      'TEST_ONLY_PGLITE_RENT_FORMAL_PUBLISHER_INSTALL_DENIES_UNBOUND_PASS',
    );
  } else {
    // Real SCRAM login and pinned backend identities in disposable PostgreSQL.
    // This is a fixture only: no actual production role enrollment or actor.
    await db.exec(
      "create role rent_fixture_worker login password 'fixture-only-password';create role world_v2_preopen_writer login password 'fixture-only-password';create role rent_fixture_publisher login password 'fixture-only-password';grant world_v2_beneficial_rent_source_reader to rent_fixture_worker;grant world_v2_beneficial_rent_source_publisher to rent_fixture_publisher;grant usage on schema world_v2 to world_v2_beneficial_rent_source_publisher;grant execute on function " +
        fun +
        ' to world_v2_beneficial_rent_source_publisher;',
    );
    const w = await fixture('rent_fixture_worker'),
      writer = await fixture('world_v2_preopen_writer'),
      issuer = await fixture('rent_fixture_publisher');
    const sess = async (d) =>
      (
        await d.query(
          'select pg_backend_pid() pid,session_user::regrole::oid oid,(select backend_start::text from pg_stat_activity where pid=pg_backend_pid()) started',
        )
      ).rows[0];
    const wk = await sess(w),
      wr = await sess(writer),
      ip = await sess(issuer);
    await db.query(
      "insert into private.season1_continuous_ticket values($1,$2,'WORKER','rent_fixture_worker',$3,$4,$5,$6,$7,$8,pg_postmaster_start_time(),'CLOCK_FORMAL','SEED','SEED_FP','ADMISSION',$9,$9,'BATCH',$9,clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour')",
      [
        world,
        reg,
        wk.oid,
        wk.pid,
        wk.started,
        wr.oid,
        wr.pid,
        wr.started,
        digest,
      ],
    );
    await db.query(
      "insert into private.season1_runtime_clock_binding select world_id,registration_ref,encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),worker_id,seed_fingerprint,admission_ref,opening_batch_id,host_candidate_sha256,1 from private.season1_continuous_ticket t",
    );
    await db.query(
      "insert into private.season1_continuous_control values($1,$2,'START',clock_timestamp()-interval '10 seconds',null)",
      [world, reg],
    );
    await db.query(
      'insert into private.season1_runtime_clock_start select world_id,start_receipt_id,anchor_real from private.season1_continuous_control',
    );
    await db.query('insert into private.mock_host values($1,true)', [world]);
    await db.query('insert into private.mock_clock values($1,$2::jsonb)', [
      world,
      JSON.stringify({
        startReceiptId: 'START',
        revision: '1',
        factSha256: digest,
        simTime: '11',
        schedulerBytes: JSON.stringify({ scheduledEvents: [event] }),
      }),
    ]);
    await db.query(
      'insert into world_v2.world_head(world_id,world_version,event_sequence)values($1,0,0)',
      [world],
    );
    await db.query(
      "with n as materialized (select clock_timestamp()-interval '10 seconds' t) insert into world_v2.world_writer_lease(world_id,holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real) select $1,'WORKER',1,t,t,t+interval '10 minutes' from n",
      [world],
    );
    await db.query(
      "insert into private.season1_continuous_lease_fact select world_id,1,$1,'START',holder_id,fencing_token,acquired_at_real,renewed_at_real,lease_expires_at_real from world_v2.world_writer_lease",
      [reg],
    );
    await db.query(
      'insert into world_v2.postwar_source_revocation_fence values($1,0)',
      [world],
    );
    await db.query(
      "insert into world_v2.world_actor_binding values($1,'ACTOR_BIND','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa','ACTOR_BENEFICIAL_RENT_FIXTURE',$2)",
      [world, digest],
    );
    await db.query(
      "insert into world_v2.opening_beneficial_rent_manifest values($1,'SEED',$2)",
      [world, digest],
    );
    await db.query(
      "insert into world_v2.opening_beneficial_rent_lease_index values($1,'COUNTRY_01','LEASE_1',$2,1,31,10)",
      [world, sourcefp],
    );
    await db.query(
      "insert into world_v2.opening_beneficial_rent_country_index values($1,'COUNTRY_01',$2,'SOURCE','HASH')",
      [world, sourcefp],
    );
    await db.query(
      "insert into world_v2.postwar_beneficial_rent_source values($1,'COUNTRY_01','SOURCE_REG','SEED','SEED_FP','ADMISSION',$2,'SOURCE','HASH')",
      [world, sourcefp],
    );
    await db.query(
      "insert into world_v2.mock_paid values($1,'COUNTRY_01','LEASE_1',$2,0)",
      [world, sourcefp],
    );
    await db.query(
      "insert into private.season1_continuous_beneficial_rent_custody values($1,$2,$3,$4,$5,$6,pg_postmaster_start_time(),encode(sha256(convert_to(pg_get_functiondef($7::regprocedure),'UTF8')),'hex'),'ACTOR_BIND',$3)",
      [world, reg, digest, ip.oid, ip.pid, ip.started, fun],
    );
    // Disposable cluster only: test the real installer security shape,
    // non-superuser postgres BYPASSRLS, without cross-owner table privileges.
    // The separate fixture bootstrap may inspect actual persisted rows only;
    // the issuer and all formal wrappers execute as their original principals.
    const observer = bootstrap;
    assert.ok(observer);
    await observer.query('grant pg_read_all_stats to postgres');
    await observer.query(
      'alter role postgres nosuperuser createrole bypassrls',
    );
    const baseline = (
      await db.query(
        "select rolsuper,rolbypassrls,has_table_privilege('postgres','world_v2.postwar_beneficial_rent_source','select') source_read,has_table_privilege('postgres','world_v2.postwar_beneficial_rent_publication','insert') pub_write,has_table_privilege('postgres','world_v2.postwar_source_revocation_fence','select') fence_read,has_table_privilege('postgres','world_v2.world_actor_binding','select') actor_read from pg_roles where rolname='postgres'",
      )
    ).rows[0];
    assert.deepEqual(baseline, {
      rolsuper: false,
      rolbypassrls: true,
      source_read: false,
      pub_write: false,
      fence_read: false,
      actor_read: false,
    });
    await assert.rejects(
      db.query('select * from world_v2.postwar_beneficial_rent_source'),
      /permission denied/,
    );
    assert.equal(
      (
        await db.query(
          'select private.assert_continuous_beneficial_rent_publisher($1,$2,$3,false) ok',
          [world, reg, digest],
        )
      ).rows[0].ok,
      true,
    );
    await issuer.query('set role world_v2_beneficial_rent_source_publisher');
    const run = async (revision = 1, version = 0) => {
      await issuer.query('begin isolation level repeatable read');
      try {
        const result = await call(issuer, revision, version);
        await issuer.query('commit');
        return result.rows[0];
      } catch (e) {
        await issuer.query('rollback');
        throw e;
      }
    };
    await assert.rejects(run(2), /CLOCK_CHECKPOINT_CHANGED/);
    const first = await run();
    assert.equal(first.command_id, 'COMMAND_' + key);
    assert.equal(first.idempotency_key, key);
    assert.equal(first.actor_id, 'ACTOR_BENEFICIAL_RENT_FIXTURE');
    assert.equal(first.command_type, 'POSTWAR_BENEFICIAL_HOUSING_RENT_V1');
    const c = await run();
    assert.equal(c.command_fingerprint, first.command_fingerprint);
    assert.equal(
      Number(
        (await db.query('select count(*) n from world_v2.command_submission'))
          .rows[0].n,
      ),
      1,
    );
    assert.equal(
      Number(
        (
          await observer.query(
            'select count(*) n from world_v2.postwar_beneficial_rent_publication',
          )
        ).rows[0].n,
      ),
      1,
    );
    assert.equal(
      Number(
        (await db.query('select count(*) n from world_v2.command_queue'))
          .rows[0].n,
      ),
      1,
    );
    assert.equal(
      Number(
        (await db.query('select count(*) n from world_v2.command_receipt'))
          .rows[0].n,
      ),
      0,
    );
    await observer.query(
      'insert into world_v2.postwar_beneficial_rent_publication_revocation select world_id,publication_ref from world_v2.postwar_beneficial_rent_publication',
    );
    await assert.rejects(run(), /EXISTING_PUBLICATION_REVOKED/);
    console.log(
      'TEST_ONLY_PG17_RENT_FORMAL_PUBLISHER_REAL_SCRAM_PINNED_ISSUANCE_NO_REPUBLISH_NON_SUPERUSER_ACL_PASS',
    );
  }
} finally {
  if (port) {
    await Promise.allSettled(clients.map((d) => d.end()));
  } else await admin.close();
}
