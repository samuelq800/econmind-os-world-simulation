// Disposable PostgreSQL 17 TCP/SCRAM fixture, never production.
// Actual bridge + owner + #261 start + dynamic host attestation;
// synthetic opening/capacity and separately controlled due-ownership oracle.
import pg from 'pg';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { renderContinuousCommandCutoffReview } from '../../database/proposals/helpers/render-continuous-command-cutoff-review.mjs';
import { runContinuousHostRevocationFenceFixture } from './continuous-host-revocation-fence-pg17.mjs';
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
let w, k, reader;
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
create table world_v2.command_submission(world_id text);create table world_v2.authoritative_event(world_id text);create table world_v2.runtime_read_seat(world_id text);create table world_v2.world_command_execution_registration(world_id text);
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
  const ownerSource = await readFile(
    new URL(
      '../../database/proposals/continuous-owner/registered-continuous-owner.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await admin.query(ownerSource);
  await admin.query(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/registered-host-attestation.sql',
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
      '{"clock":{"clockVersion":"SIMULATION_CLOCK_V1","simTime":"0"},"seasonStatus":"PREOPEN"}',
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
  const registered = async () =>
    (
      await k.query(
        "select * from world_v2.lock_continuous_world_command_execution($1,'WORKER','CONTINUOUS_REF')",
        [world],
      )
    ).rows[0];
  const cutoff = await registered();
  assert.equal(JSON.parse(cutoff.registration_text).controlMode, 'CONTINUOUS');

  // TEST_ONLY. A row lock needs UPDATE on one column. The isolated reader can
  // lock the lease but cannot change any business field or call its owner.
  await admin.query(`
    create role fixture_wage_peer login noinherit nosuperuser nobypassrls password '${password}';
    alter table world_v2.world_writer_lease add column fixture_lock_only boolean;
    grant usage on schema world_v2 to fixture_wage_peer;
    grant select(world_id,holder_id,acquired_at_real,renewed_at_real,lease_expires_at_real),
      update(fixture_lock_only) on world_v2.world_writer_lease to fixture_wage_peer;
  `);
  const peer = c('fixture_wage_peer');
  const rollback = async (client, action) => {
    await client.query('begin isolation level repeatable read');
    try {
      await client.query("set local lock_timeout='250ms'");
      return await action();
    } finally {
      await client.query('rollback');
    }
  };
  try {
    await peer.connect();
    const who = (
      await peer.query(`
      select current_user as login, pg_backend_pid() as pid, rolsuper, rolbypassrls,
        has_function_privilege(current_user,
          'world_v2.season1_continuous_execution_authority(text,text,text,boolean)',
          'EXECUTE') as direct_owner
      from pg_roles where rolname=current_user
    `)
    ).rows[0];
    assert.equal(who.login, 'fixture_wage_peer');
    assert.notEqual(who.pid, ki.pid);
    assert.equal(who.rolsuper || who.rolbypassrls || who.direct_owner, false);
    const state = async () =>
      (
        await admin.query(
          `
      select l.lease_expires_at_real::text as expiry, c.revoked_at, f.ordinal::int
      from world_v2.world_writer_lease l
      join private.season1_continuous_control c using(world_id)
      join private.season1_continuous_lease_fact f using(world_id)
      where l.world_id=$1 order by f.ordinal desc limit 1
    `,
          [world],
        )
      ).rows[0];
    const before = await state();
    assert.equal(before.ordinal, 2);
    assert.equal(before.revoked_at, null);
    // Same predicate as publish_postwar_industry_wage_due. No wage is issued.
    const at = (await admin.query('select clock_timestamp()::text t')).rows[0]
      .t;
    const lease = (lock) =>
      rollback(peer, () =>
        peer.query(
          `
      select 1 from world_v2.world_writer_lease l
      where l.world_id=$1 and l.holder_id=$2 and l.acquired_at_real<=$3::timestamptz
        and l.renewed_at_real<=$3::timestamptz and l.lease_expires_at_real>$3::timestamptz
      for ${lock}
    `,
          [world, 'WORKER', at],
        ),
      );
    const renew = () =>
      w.query(
        "select world_v2.extend_continuous_held($1,'CONTINUOUS_REF',3,$2)",
        [world, before.expiry],
      );
    const revoke = () =>
      admin.query(
        "select world_v2.revoke_continuous_execution($1,'CONTINUOUS_REF','fixture')",
        [world],
      );
    const blocked = { code: '55P03', message: /lock timeout/ };
    const checkConsume = () =>
      rollback(k, async () => {
        assert.deepEqual(await registered(), cutoff);
        await assert.rejects(lease('share'), blocked);
      });
    assert.equal((await lease('share')).rowCount, 1);
    await checkConsume();

    // On this disposable cluster only, exercise the two reviewed functions
    // under the original grants. Never submit the rendered file as a script.
    const review = renderContinuousCommandCutoffReview(ownerSource);
    assert.equal(review.canInstall, false);
    assert.equal(review.canStart, false);
    const definitions = [
      ...review.sql.matchAll(
        /^create function world_v2\.(season1_continuous_execution_authority|lock_continuous_world_command_execution)\([^\n]*\n[\s\S]*?^end \$fn\$;$/gmu,
      ),
    ];
    assert.deepEqual(
      definitions.map((m) => m[1]),
      [
        'season1_continuous_execution_authority',
        'lock_continuous_world_command_execution',
      ],
    );
    const grants = async () =>
      (
        await admin.query(`
      select oid,proowner,proacl::text,prosecdef,proconfig from pg_proc where oid in (
        'world_v2.season1_continuous_execution_authority(text,text,text,boolean)'::regprocedure,
        'world_v2.lock_continuous_world_command_execution(text,text,text)'::regprocedure
      ) order by oid
    `)
      ).rows;
    const acl = await grants();
    assert.equal(acl.length, 2);
    const replace = ([sql]) =>
      admin.query(
        sql.replace(/^create function/u, 'create or replace function'),
      );
    await replace(definitions[0]);
    await checkConsume(); // The original CONSUME route must still exclude a reader.
    await replace(definitions[1]);
    assert.deepEqual(await grants(), acl);

    await rollback(k, async () => {
      assert.deepEqual(await registered(), cutoff);
      assert.equal((await lease('share')).rowCount, 1);
      await assert.rejects(lease('update nowait'), { code: '55P03' });
      await assert.rejects(rollback(w, renew), blocked);
      await assert.rejects(rollback(admin, revoke), blocked);
      assert.deepEqual(await registered(), cutoff);
    });
    assert.equal((await lease('update nowait')).rowCount, 1);
    assert.deepEqual(await state(), before);
    await rollback(w, async () => {
      assert.equal((await renew()).rowCount, 1);
      await assert.rejects(lease('share'), blocked);
    });
    await rollback(admin, async () => {
      assert.equal((await revoke()).rowCount, 1);
      assert.ok((await state()).revoked_at);
    });
    assert.deepEqual(await state(), before);
    assert.deepEqual(await registered(), cutoff);
    assert.equal((await lease('share')).rowCount, 1);
    console.log(
      'PASS: TEST_ONLY old and retained CONSUME block WAGE, command cutoff shares the lease, update/renew/revoke wait, rollback restores the original state and ACLs are unchanged.',
    );
  } finally {
    await peer.end();
  }
  await admin.query(
    "update private.season1_continuous_host_pulse set observed_at=now()-interval '16 seconds'",
  );
  await assert.rejects(pulse(3), { code: '55000' });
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
  await assert.rejects(pulse(3), { code: '42501' });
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
  console.log(
    'PASS: PG17 SCRAM exact roles, missing release/pulse/due owner HOLD, exact PID and CAS, stale pulse HOLD, bridge direct deny, atomic rollback, one start+handoff, live renewal/fact read, cutoff, revocation.',
  );
} finally {
  await Promise.allSettled([admin.end(), w?.end(), k?.end(), reader?.end()]);
}

await runContinuousHostRevocationFenceFixture();
