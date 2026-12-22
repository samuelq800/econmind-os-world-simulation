import { Client } from 'pg';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

// This harness deliberately transforms the reviewed SQL only inside an isolated fixture.
// It tests behavior under synthetic identities and values, not the fixed real source pins.
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
const world = 'WORLD_FIXTURE',
  seed = 'SEED_FIXTURE';
const fp = 'sha256:' + sha256('synthetic seed');
const actor = 101;
const data =
  Array.from({ length: 490 }, (_, i) =>
    JSON.stringify({ recordId: `FIXTURE_${i + 1}`, value: i }),
  ).join('\n') + '\n';
function exactReplace(source, pattern, replacement, count) {
  const matches = [...source.matchAll(pattern)];
  assert.equal(
    matches.length,
    count,
    'fixture pin mapping must remain precise',
  );
  return source.replace(pattern, replacement);
}
const fixtureNamespace = (source) =>
  source
    .replaceAll('world_v2', 'fixture_world')
    .replaceAll('supabase_admin', 'fixture_super');
function fixtureMigration(source) {
  // The old values are captured structurally, never embedded in the fixture or output.
  source = exactReplace(source, /'WORLD_[A-Z0-9_]+'/g, `'${world}'`, 3);
  source = exactReplace(source, /'SEED_[A-Z0-9_]+'/g, `'${seed}'`, 2);
  source = exactReplace(source, /'sha256:[a-f0-9]{64}'/g, `'${fp}'`, 3);
  source = exactReplace(
    source,
    /approval_actor_id=\d+/g,
    `approval_actor_id=${actor}`,
    1,
  );
  source = exactReplace(source, /'([a-f0-9]{64})'/g, `'${sha256(data)}'`, 1);
  return fixtureNamespace(source);
}
const host = '127.0.0.1',
  port = Number(process.env.FIXTURE_PORT);
const password = 'isolated-fixture-password-lease-only';
const c = (user) =>
  new Client({
    host,
    port,
    database: 'postgres',
    user,
    password,
    statement_timeout: 10000,
  });
const src = (id) =>
  fixtureNamespace(
    fs.readFileSync(
      path.join(root, 'database/migrations/artifacts', id),
      'utf8',
    ),
  );
const qq = (s) => "'" + s.replaceAll("'", "''") + "'";
const hex = 'a'.repeat(64),
  auth = 'b'.repeat(64),
  batch = 'DUALADMIN_' + auth.toUpperCase(),
  admission = 'ADMISSION_' + hex.toUpperCase();
const conf = {
  w: 'fixture_world_preopen_writer',
  r: 'fixture_world_preopen_release',
  f: 'fixture_world_preopen_fact',
  s: 'fixture_world_preopen_state',
};
const migration = fixtureMigration(
  fs.readFileSync(
    path.join(root, 'database/proposals/preopen-owner/registered-preopen.sql'),
    'utf8',
  ),
);
(async () => {
  const superuser = c('fixture_super');
  await superuser.connect();
  const check = (
    await superuser.query(
      "select current_setting('cluster_name') as cluster, current_database() as db, host(inet_server_addr()) as host",
    )
  ).rows[0];
  if (
    check.cluster !== 'synthetic_preopen_disposable_fixture' ||
    check.db !== 'postgres' ||
    check.host !== '127.0.0.1'
  ) {
    await superuser.end();
    throw Error('DISPOSABLE_PREOPEN_FIXTURE_REQUIRED');
  }
  let all = [superuser];
  await superuser.query(
    "create role postgres login noinherit createrole createdb bypassrls password '" +
      password +
      "'; grant create on database postgres to postgres; grant pg_read_all_stats to postgres with inherit true; grant execute on function pg_control_system() to postgres",
  );
  const admin = c('postgres');
  await admin.connect();
  all.push(admin);
  try {
    assert.match(
      (await admin.query('select version()')).rows[0].version,
      /PostgreSQL 17\./,
    );
    await admin.query(`
create schema fixture_world;
create table fixture_world.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
create function fixture_world.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable' using errcode='55000'; end$$;
create table fixture_world.runtime_read_seat(world_id text);
create table fixture_world.command_submission(world_id text);
create table fixture_world.authoritative_event(world_id text);
create table fixture_world.world_command_execution_registration(world_id text);
create table fixture_world.opening_seed(world_id text,seed_fingerprint text,seed_id text,opening_world_version bigint);
create table fixture_world.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_reference text,release_manifest_sha256 text,authorization_manifest_sha256 text,target_sha256 text,native_run_id bigint,approval_actor_id bigint,rows_jsonl text);
create table fixture_world.runtime_opening_admission(world_id text,admission_ref text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
create table fixture_world.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
create table fixture_world.runtime_admission_publication_revocation(authorization_id text);
create table fixture_world.finance_budget_capacity_original(world_id text,country_id text,capacity_ref text,seed_fingerprint text,admission_ref text,source_sha256 text);
create table fixture_world.finance_budget_capacity_revocation(capacity_ref text);
${src('0005_world_v2_writer_lease_fencing.sql')}
${src('0006_world_v2_writer_lease_lineage_guard.sql')}
insert into fixture_world.world_head values(${qq(world)},0,0);
insert into fixture_world.opening_seed values(${qq(world)},${qq(fp)},${qq(seed)},0);
insert into fixture_world.runtime_opening_admission values(${qq(world)},${qq(admission)},${qq(seed)},${qq(fp)},'MODEL_FIXTURE','REPLAY_FIXTURE',clock_timestamp());
insert into fixture_world.runtime_admission_publication_permit values('TEST_ONLY_ID',${qq(hex)},${qq(world)},${qq(seed)},${qq(fp)},'MODEL_FIXTURE','REPLAY_FIXTURE',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour');
insert into fixture_world.finance_budget_capacity_original select ${qq(world)},'COUNTRY_'||lpad(i::text,2,'0'),'TEST_CAPACITY_'||i,${qq(fp)},${qq(admission)},encode(sha256(convert_to(i::text,'UTF8')),'hex') from generate_series(1,70) i;
`);
    // Use a synthetic separation-of-duties graph, not a fixture in
    // which postgres owns the authority tables or has UPDATE by coincidence.
    await admin.query(
      "set createrole_self_grant=''; create role fixture_world_admission_owner nologin; create role fixture_world_finance_budget_source_owner nologin; grant usage on schema fixture_world to fixture_world_admission_owner,fixture_world_finance_budget_source_owner",
    );
    await superuser.query(`alter table fixture_world.runtime_admission_publication_permit owner to fixture_world_admission_owner;
      alter table fixture_world.runtime_admission_publication_revocation owner to fixture_world_admission_owner;
      alter table fixture_world.finance_budget_capacity_original owner to fixture_world_finance_budget_source_owner;
      alter table fixture_world.finance_budget_capacity_revocation owner to fixture_world_finance_budget_source_owner;
      grant select on fixture_world.runtime_opening_admission to fixture_world_admission_owner;
      grant select on fixture_world.runtime_admission_publication_permit,fixture_world.runtime_admission_publication_revocation,
        fixture_world.finance_budget_capacity_original,fixture_world.finance_budget_capacity_revocation to postgres;
      alter table fixture_world.runtime_opening_admission enable row level security;
      alter table fixture_world.runtime_opening_admission force row level security;
      create policy admission_owner_read on fixture_world.runtime_opening_admission for select to fixture_world_admission_owner using (true);`);
    const ownerGraph = async () =>
      (
        await admin.query(`select r.rolname,
      pg_get_userbyid(m.grantor) grantor,m.admin_option,m.inherit_option,m.set_option,
      pg_has_role('postgres',r.oid,'SET') can_set,pg_has_role('postgres',r.oid,'USAGE') can_inherit,
      has_schema_privilege(r.oid,'fixture_world','CREATE') schema_create
      from pg_auth_members m join pg_roles r on r.oid=m.roleid where m.member='postgres'::regrole
      and r.rolname in ('fixture_world_admission_owner','fixture_world_finance_budget_source_owner') order by r.rolname,m.grantor`)
      ).rows;
    const graphBaseline = await ownerGraph();
    assert.deepEqual(
      graphBaseline.map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(([key]) => key !== 'rolname'),
        ),
      ),
      Array(2).fill({
        grantor: 'fixture_super',
        admin_option: true,
        inherit_option: false,
        set_option: false,
        can_set: false,
        can_inherit: false,
        schema_create: false,
      }),
    );
    const tableAcl = async () =>
      (
        await admin.query(`select n,has_table_privilege('postgres',n,'SELECT') sel,
        has_any_column_privilege('postgres',n,'UPDATE') upd from unnest(array['fixture_world.runtime_admission_publication_permit','fixture_world.finance_budget_capacity_original']) n order by n`)
      ).rows;
    const aclBaseline = await tableAcl();
    assert.deepEqual(
      aclBaseline.map((row) =>
        Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'n')),
      ),
      Array(2).fill({ sel: true, upd: false }),
    );
    for (const table of aclBaseline)
      await assert.rejects(
        admin.query('select 1 from ' + table.n + ' for share'),
        { code: '42501' },
      );
    const t = (
      await admin.query(
        `select encode(sha256(convert_to(jsonb_build_array(system_identifier::text,current_database(),(select oid::text from pg_database where datname=current_database()))::text,'UTF8')),'hex') target from pg_control_system()`,
      )
    ).rows[0].target;
    await admin.query(
      'insert into fixture_world.opening_seed_simulation_source values ($1,$2,$3,$4,$5,$6,1001,101,$7)',
      [world, fp, batch, hex, auth, t, data],
    );
    await admin.query(migration);
    assert.deepEqual(await ownerGraph(), graphBaseline);
    assert.deepEqual(await tableAcl(), aclBaseline);
    for (const table of aclBaseline)
      await assert.rejects(
        admin.query('select 1 from ' + table.n + ' for share'),
        { code: '42501' },
      );
    const helpers = (
      await admin.query(`select p.proname,pg_get_userbyid(p.proowner) owner,p.prosecdef,
       has_function_privilege('postgres',p.oid,'EXECUTE') admin_exec,
       has_function_privilege('fixture_world_preopen_owner',p.oid,'EXECUTE') custodian_exec,
       has_function_privilege('fixture_world_preopen_writer',p.oid,'EXECUTE') writer_exec
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='fixture_world'
         and p.proname in ('preopen_admission_scope','preopen_capacity_scope') order by p.proname`)
    ).rows;
    assert.deepEqual(helpers, [
      {
        proname: 'preopen_admission_scope',
        owner: 'fixture_world_admission_owner',
        prosecdef: true,
        admin_exec: false,
        custodian_exec: true,
        writer_exec: false,
      },
      {
        proname: 'preopen_capacity_scope',
        owner: 'fixture_world_finance_budget_source_owner',
        prosecdef: true,
        admin_exec: false,
        custodian_exec: true,
        writer_exec: false,
      },
    ]);
    for (const n of Object.values(conf))
      await superuser.query(
        'alter role ' + n + ' login password ' + qq(password),
      );
    const writer = c(conf.w),
      release = c(conf.r),
      fact = c(conf.f),
      state = c(conf.s);
    all.push(writer, release, fact, state);
    await Promise.all([writer, release, fact, state].map((x) => x.connect()));
    const ident = (
      await writer.query(
        'select pg_backend_pid() pid,pg_postmaster_start_time()::text started,backend_start::text backend,usesysid::text oid,system_user auth from pg_stat_activity where pid=pg_backend_pid()',
      )
    ).rows[0];
    assert.equal(ident.auth, 'scram-sha-256:' + conf.w);
    const witness = (
      await admin.query(
        `select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(line::json->>'recordId',encode(sha256(convert_to(line,'UTF8')),'hex')) order by n)::text,'UTF8')),'hex') digest from fixture_world.opening_seed_simulation_source s cross join lateral string_to_table(left(s.rows_jsonl,-1),E'\\n') with ordinality as records(line,n)`,
      )
    ).rows[0].digest;
    const cap = (
      await admin.query(
        `select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(country_id,source_sha256) order by country_id)::text,'UTF8')),'hex') digest from fixture_world.finance_budget_capacity_original`,
      )
    ).rows[0].digest;
    const params = [
      world,
      'TEST_ONLY_REG',
      'TEST_HOLDER',
      batch,
      admission,
      cap,
      t,
      hex,
      witness,
      hex,
      ident.oid,
      ident.pid,
      ident.started,
      ident.backend,
    ];
    await admin.query(
      `insert into fixture_world.preopen_ticket (world_id,registration_ref,holder_id,batch_id,admission_ref,capacity_binding_sha256,target_sha256,release_sha256,witness_sha256,instance_sha256,login_oid,session_pid,server_start,backend_start,revision,ttl_ms,valid_from,valid_until) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,7,30000,clock_timestamp()-interval '1 min',clock_timestamp()+interval '1 hour')`,
      params,
    );
    await assert.rejects(
      writer.query('select * from fixture_world.preopen_ticket'),
      { code: '42501' },
    );
    await assert.rejects(
      writer.query('select fixture_world.register_preopen($1,$2)', [
        world,
        'TEST_ONLY_REG',
      ]),
      { code: '42501' },
    );
    const checkScopes = (
      await superuser.query(
        'select fixture_world.preopen_admission_scope($1,$2,false) admission, fixture_world.preopen_capacity_scope($1,$2,$3,false) capacity, fixture_world.preopen_scope_current($1,true) source',
        [world, admission, cap],
      )
    ).rows[0];
    assert.deepEqual(checkScopes, {
      admission: true,
      capacity: true,
      source: true,
    });
    await release.query('select fixture_world.register_preopen($1,$2)', [
      world,
      'TEST_ONLY_REG',
    ]);
    const queryf = 'select * from fixture_world.read_preopen_fact($1)',
      querys = 'select * from fixture_world.read_preopen_current($1)';
    const read = async () => [
      (await fact.query(queryf, [world])).rows[0],
      (await state.query(querys, [world])).rows[0],
    ];
    let [f, s] = await read();
    assert.equal(f.ordinal, '1');
    assert.equal(s.revoked, false);
    assert.equal(f.expiry, s.expiry);
    await new Promise((r) => setTimeout(r, 50));
    const extend =
      'select fixture_world.extend_preopen_held($1,$2,$3,$4,$5,$6,$7,$8)';
    const args = [
      world,
      f.holder_id,
      f.registration_ref,
      f.revision,
      '2',
      f.acquired,
      f.renewed,
      f.expiry,
    ];
    // A real concurrent write lock with the same lock mode as each
    // revocation RPC must block while renewal holds the original owner locks.
    await writer.query('begin');
    await writer.query(extend, args);
    for (const table of aclBaseline) {
      await superuser.query('begin; set local lock_timeout=150');
      await assert.rejects(
        superuser.query('select 1 from ' + table.n + ' for update'),
        { code: '55P03' },
      );
      await superuser.query('rollback');
    }
    await writer.query('rollback');
    assert.equal((await read())[0].ordinal, '1');
    await writer.query(extend, args);
    let [next, snext] = await read();
    assert.equal(next.ordinal, '2');
    assert.equal(next.expiry, snext.expiry);
    assert(Date.parse(next.expiry) > Date.parse(f.expiry));
    assert.equal(next.acquired, f.acquired);
    await assert.rejects(writer.query(extend, args), { code: '55000' });
    await assert.rejects(
      release.query('select fixture_world.register_preopen($1,$2)', [
        world,
        'TEST_ONLY_REG',
      ]),
      { code: '23505' },
    );
    const revokeMode = process.env.REVOKE_MODE || 'registration';
    if (revokeMode === 'admission')
      await superuser.query(
        "begin; select 1 from fixture_world.runtime_admission_publication_permit for update; insert into fixture_world.runtime_admission_publication_revocation values('TEST_ONLY_ID'); commit",
      );
    else if (revokeMode === 'capacity')
      await superuser.query(
        "begin; select 1 from fixture_world.finance_budget_capacity_original where country_id='COUNTRY_01' for update; insert into fixture_world.finance_budget_capacity_revocation values('TEST_CAPACITY_1'); commit",
      );
    else
      await release.query('select fixture_world.revoke_preopen($1,$2,$3)', [
        world,
        'TEST_ONLY_REG',
        'TEST_ONLY',
      ]);
    const [fr, sr] = await read();
    assert.equal(sr.revoked, true);
    assert.equal(fr.ordinal, '2');
    await assert.rejects(
      writer.query(extend, [
        world,
        next.holder_id,
        next.registration_ref,
        next.revision,
        '3',
        next.acquired,
        next.renewed,
        next.expiry,
      ]),
      { code: revokeMode === 'registration' ? '42501' : '55000' },
    );
    assert.equal((await read())[0].ordinal, '2');
    const head = (
      await admin.query(
        'select world_version,event_sequence from fixture_world.world_head',
      )
    ).rows[0];
    assert.deepEqual(head, { world_version: '0', event_sequence: '0' });
    const role = (
      await admin.query(
        "select count(*)::int n from pg_auth_members where roleid='fixture_world_preopen_owner'::regrole or member='fixture_world_preopen_owner'::regrole",
      )
    ).rows[0];
    assert.equal(role.n, 0);
    console.log(
      'PASS: PG17 synthetic ACL; direct locks denied, original memberships restored; true scoped lock blocks both revokers; rollback, first issue, synthetic 490, dual readers, renew/replay, revoke=' +
        revokeMode +
        ', H0 unchanged',
    );
  } finally {
    await Promise.allSettled(all.map((x) => x.end()));
  }
})().catch((e) => {
  console.error(e.message, e.code, e.where, e.position);
  process.exitCode = 1;
});
