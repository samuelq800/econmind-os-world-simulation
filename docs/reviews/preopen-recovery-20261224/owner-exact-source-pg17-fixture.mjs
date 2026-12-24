const { default: pg } = await import(
  process.env.FIXTURE_PG_MODULE ??
    '../../../apps/world-api/node_modules/pg/lib/index.js'
);
const { Client } = pg;
import fs from 'node:fs';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  seed = 'SEED_POSTWAR_GCU_OPENING_20261029_V1',
  fp =
    'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const data = fs.readFileSync(process.env.PREOPEN_FIXTURE_JSONL, 'utf8');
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
  fs.readFileSync(path.join(root, 'database/migrations/artifacts', id), 'utf8');
const qq = (s) => "'" + s.replaceAll("'", "''") + "'";
const hex = 'a'.repeat(64),
  auth = 'b'.repeat(64),
  batch = 'DUALADMIN_' + auth.toUpperCase(),
  admission = 'ADMISSION_' + hex.toUpperCase();
const conf = {
  w: 'world_v2_preopen_writer',
  r: 'world_v2_preopen_release',
  f: 'world_v2_preopen_fact',
  s: 'world_v2_preopen_state',
};
const migration = fs.readFileSync(
  path.join(root, 'database/proposals/preopen-owner/registered-preopen.sql'),
  'utf8',
);
(async () => {
  const superuser = c('supabase_admin');
  await superuser.connect();
  const check = (
    await superuser.query(
      "select current_setting('cluster_name') as cluster, current_database() as db, host(inet_server_addr()) as host",
    )
  ).rows[0];
  if (
    check.cluster !== 'econmind_preopen_disposable_fixture' ||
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
      /PostgreSQL (17|18)\./,
    );
    await admin.query(`
create schema world_v2;
${src('0002_world_v2_command_event_ledger.sql')}
${src('0003_world_v2_command_receipts_outbox.sql')}
create table world_v2.runtime_read_seat(world_id text);
create table world_v2.world_command_execution_registration(world_id text);
create table world_v2.opening_seed(world_id text,seed_fingerprint text,seed_id text,opening_world_version bigint);
create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_reference text,release_manifest_sha256 text,authorization_manifest_sha256 text,target_sha256 text,native_run_id bigint,approval_actor_id bigint,rows_jsonl text);
create table world_v2.runtime_opening_admission(world_id text,admission_ref text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
create table world_v2.runtime_admission_publication_revocation(authorization_id text);
create table world_v2.finance_budget_capacity_original(world_id text,country_id text,capacity_ref text,seed_fingerprint text,admission_ref text,source_sha256 text);
create table world_v2.finance_budget_capacity_revocation(capacity_ref text);
${src('0005_world_v2_writer_lease_fencing.sql')}
${src('0006_world_v2_writer_lease_lineage_guard.sql')}
insert into world_v2.world_head values(${qq(world)},0,0);
insert into world_v2.opening_seed values(${qq(world)},${qq(fp)},${qq(seed)},0);
insert into world_v2.runtime_opening_admission values(${qq(world)},${qq(admission)},${qq(seed)},${qq(fp)},'MODEL_FIXTURE','REPLAY_FIXTURE',clock_timestamp());
insert into world_v2.runtime_admission_publication_permit values('TEST_ONLY_ID',${qq(hex)},${qq(world)},${qq(seed)},${qq(fp)},'MODEL_FIXTURE','REPLAY_FIXTURE',clock_timestamp()-interval '1 hour',date_trunc('milliseconds',clock_timestamp())+interval '1 hour');
insert into world_v2.finance_budget_capacity_original select ${qq(world)},'COUNTRY_'||lpad(i::text,2,'0'),'TEST_CAPACITY_'||i,${qq(fp)},${qq(admission)},encode(sha256(convert_to(i::text,'UTF8')),'hex') from generate_series(1,70) i;
`);
    // Reproduce the observed production actor/owner graph, not a fixture in
    // which postgres owns the authority tables or has UPDATE by coincidence.
    await admin.query(
      "set createrole_self_grant=''; create role world_v2_admission_owner nologin; create role world_v2_finance_budget_source_owner nologin; grant usage on schema world_v2 to world_v2_admission_owner,world_v2_finance_budget_source_owner",
    );
    await superuser.query(`alter table world_v2.runtime_admission_publication_permit owner to world_v2_admission_owner;
      alter table world_v2.runtime_admission_publication_revocation owner to world_v2_admission_owner;
      alter table world_v2.finance_budget_capacity_original owner to world_v2_finance_budget_source_owner;
      alter table world_v2.finance_budget_capacity_revocation owner to world_v2_finance_budget_source_owner;
      grant select on world_v2.runtime_opening_admission to world_v2_admission_owner;
      grant select on world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation,
        world_v2.finance_budget_capacity_original,world_v2.finance_budget_capacity_revocation to postgres;
      alter table world_v2.runtime_opening_admission enable row level security;
      alter table world_v2.runtime_opening_admission force row level security;
      create policy admission_owner_read on world_v2.runtime_opening_admission for select to world_v2_admission_owner using (true);`);
    const ownerGraph = async () =>
      (
        await admin.query(`select r.rolname,
      pg_get_userbyid(m.grantor) grantor,m.admin_option,m.inherit_option,m.set_option,
      pg_has_role('postgres',r.oid,'SET') can_set,pg_has_role('postgres',r.oid,'USAGE') can_inherit,
      has_schema_privilege(r.oid,'world_v2','CREATE') schema_create
      from pg_auth_members m join pg_roles r on r.oid=m.roleid where m.member='postgres'::regrole
      and r.rolname in ('world_v2_admission_owner','world_v2_finance_budget_source_owner') order by r.rolname,m.grantor`)
      ).rows;
    const graphBaseline = await ownerGraph();
    assert.deepEqual(
      graphBaseline.map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(([k]) => k !== 'rolname'),
        ),
      ),
      Array(2).fill({
        grantor: 'supabase_admin',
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
        has_any_column_privilege('postgres',n,'UPDATE') upd from unnest(array['world_v2.runtime_admission_publication_permit','world_v2.finance_budget_capacity_original']) n order by n`)
      ).rows;
    const aclBaseline = await tableAcl();
    assert.deepEqual(
      aclBaseline.map((row) => ({ sel: row.sel, upd: row.upd })),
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
      'insert into world_v2.opening_seed_simulation_source values ($1,$2,$3,$4,$5,$6,1001,258837680,$7)',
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
       has_function_privilege('world_v2_preopen_owner',p.oid,'EXECUTE') custodian_exec,
       has_function_privilege('world_v2_preopen_writer',p.oid,'EXECUTE') writer_exec
       from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='world_v2'
         and p.proname in ('preopen_admission_scope','preopen_capacity_scope') order by p.proname`)
    ).rows;
    assert.deepEqual(helpers, [
      {
        proname: 'preopen_admission_scope',
        owner: 'world_v2_admission_owner',
        prosecdef: true,
        admin_exec: false,
        custodian_exec: true,
        writer_exec: false,
      },
      {
        proname: 'preopen_capacity_scope',
        owner: 'world_v2_finance_budget_source_owner',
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
    // Synthetic native permit insert only in this disposable cluster; the genuine issuer is not yet implemented.
    await admin.query(
      fs.readFileSync(
        path.join(
          root,
          'docs/reviews/preopen-recovery-20261224/preopen-epoch-owner-review-candidate.sql',
        ),
        'utf8',
      ),
    );
    await fact.query('set default_transaction_read_only=on');
    await state.query('set default_transaction_read_only=on');
    const witness = (
      await admin.query(
        `select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(line::json->>'recordId',encode(sha256(convert_to(line,'UTF8')),'hex')) order by n)::text,'UTF8')),'hex') digest from world_v2.opening_seed_simulation_source s cross join lateral string_to_table(left(s.rows_jsonl,-1),E'\\n') with ordinality as records(line,n)`,
      )
    ).rows[0].digest;
    const cap = (
      await admin.query(
        `select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(country_id,source_sha256) order by country_id)::text,'UTF8')),'hex') digest from world_v2.finance_budget_capacity_original`,
      )
    ).rows[0].digest;
    const issue = async (client, epoch) => {
      const ident = (
        await client.query(
          'select pg_backend_pid() pid,pg_postmaster_start_time()::text started,backend_start::text backend,usesysid::text oid,system_user auth from pg_stat_activity where pid=pg_backend_pid()',
        )
      ).rows[0];
      assert.equal(ident.auth, 'scram-sha-256:' + conf.w);
      const times = (
        await admin.query(
          "select (date_trunc('milliseconds',clock_timestamp())-interval '1 second')::text valid_from,(date_trunc('milliseconds',clock_timestamp())+interval '30 seconds')::text valid_until,(date_trunc('milliseconds',clock_timestamp())+interval '1 hour')::text authority_until",
        )
      ).rows[0];
      const expected = {
        world_id: world,
        registration_ref: 'TEST_REG_' + epoch,
        holder_id: 'TEST_HOLDER_' + epoch,
        batch_id: batch,
        admission_ref: admission,
        capacity_binding_sha256: cap,
        target_sha256: t,
        release_sha256: hex,
        witness_sha256: witness,
        instance_sha256: hex,
        login_oid: ident.oid,
        session_pid: ident.pid,
        server_start: ident.started,
        backend_start: ident.backend,
        revision: 7,
        ttl_ms: 3000,
        ...times,
        authority_epoch: epoch,
        native_run_id: 9000 + epoch,
        authority_sha256: String(epoch).repeat(64),
      };
      await admin.query(
        'insert into world_v2.preopen_epoch_ticket select (jsonb_populate_record(null::world_v2.preopen_epoch_ticket,$1::jsonb)).*',
        [JSON.stringify(expected)],
      );
      return expected;
    };
    const read = async () => [
      (
        await fact.query('select * from world_v2.read_preopen_epoch_fact($1)', [
          world,
        ])
      ).rows[0],
      (
        await state.query(
          'select * from world_v2.read_preopen_epoch_current($1)',
          [world],
        )
      ).rows[0],
    ];
    const extend =
      'select world_v2.extend_preopen_epoch_held($1,$2,$3,$4,$5,$6,$7,$8,$9)';
    const args = (f) => [
      world,
      f.holder_id,
      f.registration_ref,
      f.revision,
      String(Number(f.ordinal) + 1),
      f.acquired,
      f.renewed,
      f.expiry,
      f.fencing_token,
    ];
    const checkpoint = async (epoch) =>
      (
        await admin.query(
          'select world_v2.review_preopen_epoch_issuer_checkpoint($1,$2) state',
          [world, epoch],
        )
      ).rows[0].state;
    // Cross-repo native installer catalog plan, generated from the exact
    // reviewed SQL; all observations occur in a disposable read-only transaction.
    const catalog = fs.readFileSync(
      path.join(
        root,
        'docs/reviews/preopen-recovery-20261224/epoch-install-catalog-pg17-fixture.sql',
      ),
      'utf8',
    );
    const inspectCatalog = async () => {
      await admin.query('begin read only');
      try {
        return (await admin.query(catalog)).rows[0];
      } finally {
        await admin.query('rollback');
      }
    };
    const cat = await inspectCatalog();
    assert.deepEqual(cat, {
      exact_functions: true,
      isolated_owner: true,
      exact_v1_cutover: true,
      no_ticket: true,
      no_lease: true,
      h0: true,
    });
    console.log('EXACT_INSTALL_CATALOG_PG17_PASS', JSON.stringify(cat));
    // A stale native V1 workflow must fail even before a V2 permit exists.
    await assert.rejects(
      admin.query('insert into world_v2.preopen_ticket default values'),
      { code: '55000' },
    );
    await assert.rejects(
      writer.query('insert into world_v2.preopen_ticket default values'),
      { code: '42501' },
    );
    console.log('V1_INSERT_CLOSED_V2_CUTOVER_PASS');
    const zero = await checkpoint(1);
    assert.equal(zero.prior, null);
    assert.equal(zero.expiredAttempt, null);
    await assert.rejects(
      writer.query(
        'select world_v2.review_preopen_epoch_issuer_checkpoint($1,$2)',
        [world, 1],
      ),
      { code: '42501' },
    );
    const scope =
      'select world_v2.assert_preopen_epoch_issuer_sources($1,$2,$3)';
    await assert.rejects(writer.query(scope, [world, admission, cap]), {
      code: '42501',
    });
    await assert.rejects(
      admin.query(scope, [world, admission, '0'.repeat(64)]),
    );
    await admin.query('begin');
    await checkpoint(1);
    await admin.query(scope, [world, admission, cap]);
    for (const table of aclBaseline) {
      await superuser.query('begin;set local lock_timeout=150');
      await assert.rejects(
        superuser.query('select 1 from ' + table.n + ' for update'),
        { code: '55P03' },
      );
      await superuser.query('rollback');
    }
    await admin.query('rollback');
    // Native approval whose host died before registration must not burn the fence.
    const dead = (
      await writer.query(
        'select pg_backend_pid() pid,pg_postmaster_start_time()::text started,backend_start::text backend,usesysid::text oid from pg_stat_activity where pid=pg_backend_pid()',
      )
    ).rows[0];
    await admin.query(
      `insert into world_v2.preopen_epoch_ticket(world_id,registration_ref,holder_id,batch_id,admission_ref,capacity_binding_sha256,target_sha256,release_sha256,witness_sha256,instance_sha256,login_oid,session_pid,server_start,backend_start,revision,ttl_ms,valid_from,valid_until,authority_epoch,native_run_id,authority_sha256,authority_until) values($1,'TEST_EXPIRED_REG_1','TEST_DEAD_HOLDER',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,7,3000,date_trunc('milliseconds',clock_timestamp())-interval '2 minutes',date_trunc('milliseconds',clock_timestamp())-interval '1 minute',1,8001,$13,date_trunc('milliseconds',clock_timestamp())+interval '1 hour')`,
      [
        world,
        batch,
        admission,
        cap,
        t,
        hex,
        witness,
        hex,
        dead.oid,
        dead.pid,
        dead.started,
        dead.backend,
        'd'.repeat(64),
      ],
    );
    await assert.rejects(
      release.query('select world_v2.register_preopen_epoch($1,$2)', [
        world,
        'TEST_EXPIRED_REG_1',
      ]),
    );
    const expired = await checkpoint(1);
    assert.equal(expired.expiredAttempt.registrationRef, 'TEST_EXPIRED_REG_1');
    assert.equal(expired.expiredAttempt.registered, false);
    assert.match(expired.expiredAttempt.validUntil, /\.\d{3}Z$/);
    const expected1 = await issue(writer, 1);
    assert.equal((await inspectCatalog()).no_ticket, false);
    const readbackSql =
      'select world_v2.verify_preopen_epoch_issued_permit($1,$2,$3,$4,$5,$6) exact';
    const permitArgs = (epoch, prior) => [
      world,
      epoch,
      'TEST_REG_' + epoch,
      9000 + epoch,
      String(epoch).repeat(64),
      prior,
    ];
    const reconcile = async (args) => {
      await admin.query('begin read only');
      try {
        return (await admin.query(readbackSql, args)).rows[0].exact;
      } finally {
        await admin.query('rollback');
      }
    };
    await assert.rejects(admin.query(readbackSql, permitArgs(1, null)), {
      code: '42501',
    });
    await assert.rejects(writer.query(readbackSql, permitArgs(1, null)), {
      code: '42501',
    });
    assert.equal(await reconcile(permitArgs(1, null)), true);
    const fullSql =
      'select world_v2.verify_preopen_epoch_issued_permit_full($1,$2,$3,$4,$5,$6,$7) exact';
    const full = async (args, expected) => {
      await admin.query('begin read only');
      try {
        return (await admin.query(fullSql, [...args, JSON.stringify(expected)]))
          .rows[0].exact;
      } finally {
        await admin.query('rollback');
      }
    };
    assert.equal(await full(permitArgs(1, null), expected1), true);
    for (const key of Object.keys(expected1))
      assert.equal(
        await full(permitArgs(1, null), { ...expected1, [key]: null }),
        false,
        key,
      );
    assert.equal(
      await full(permitArgs(1, null), { ...expected1, extra: 'x' }),
      false,
    );
    await assert.rejects(
      admin.query(fullSql, [...permitArgs(1, null), JSON.stringify(expected1)]),
      { code: '42501' },
    );
    await assert.rejects(
      writer.query(fullSql, [
        ...permitArgs(1, null),
        JSON.stringify(expected1),
      ]),
      { code: '42501' },
    );
    console.log(
      'FULL_PERMIT_22_FIELDS_PG17_PASS',
      Object.keys(expected1).length,
    );
    const wrong = permitArgs(1, null);
    wrong[4] = 'f'.repeat(64);
    assert.equal(await reconcile(wrong), false);
    assert.equal(
      await reconcile([world, 1, 'TEST_ABSENT', 9001, '1'.repeat(64), null]),
      false,
    );
    await assert.rejects(checkpoint(1));
    await assert.rejects(
      writer.query('select * from world_v2.preopen_epoch_ticket'),
      { code: '42501' },
    );
    await release.query('select world_v2.register_preopen_epoch($1,$2)', [
      world,
      'TEST_REG_1',
    ]);
    assert.equal((await inspectCatalog()).no_lease, false);
    assert.equal(await reconcile(permitArgs(1, null)), false);
    let [f, s] = await read();
    assert.equal(f.fencing_token, '1');
    assert.equal(f.ordinal, '1');
    assert.equal(s.revoked, false);
    assert.equal(f.expiry, s.expiry);
    const bridgeSql =
      'select world_v2.inspect_continuous_preopen_epoch_predecessor($1,$2,$3,$4) evidence';
    const inspect = async (ref, epoch, lock = false) =>
      (await admin.query(bridgeSql, [world, ref, epoch, lock])).rows[0]
        .evidence;
    await assert.rejects(inspect('TEST_REG_1', 1), { code: '55000' });
    await assert.rejects(
      writer.query(bridgeSql, [world, 'TEST_REG_1', 1, false]),
      { code: '42501' },
    );
    await new Promise((r) => setTimeout(r, 80));
    await writer.query(extend, args(f));
    let [renewed] = await read();
    assert.equal(renewed.ordinal, '2');
    assert.equal(renewed.fencing_token, '1');
    assert(Date.parse(renewed.expiry) > Date.parse(f.expiry));
    await assert.rejects(writer.query(extend, args(f)));
    await assert.rejects(checkpoint(2));
    const writer2 = c(conf.w);
    await writer2.connect();
    all.push(writer2);
    const expected2 = await issue(writer2, 2);
    await assert.rejects(
      release.query('select world_v2.register_preopen_epoch($1,$2)', [
        world,
        'TEST_REG_2',
      ]),
    );
    await new Promise((r) =>
      setTimeout(r, Math.max(0, Date.parse(renewed.expiry) - Date.now()) + 250),
    );
    const previous = {
      authorityEpoch: '1',
      authoritySha256: '1'.repeat(64),
      fencingToken: '1',
      nativeRunId: '9001',
      registrationRef: 'TEST_REG_1',
    };
    assert.equal(await reconcile(permitArgs(2, previous)), true);
    assert.equal(await full(permitArgs(2, previous), expected2), true);
    assert.equal(
      await full(permitArgs(2, previous), {
        ...expected2,
        session_pid: 999999,
      }),
      false,
    );
    assert.equal(
      await reconcile(permitArgs(2, { ...previous, nativeRunId: '9000' })),
      false,
    );
    await release.query('select world_v2.register_preopen_epoch($1,$2)', [
      world,
      'TEST_REG_2',
    ]);
    assert.equal(await reconcile(permitArgs(2, previous)), false);
    let [f2, s2] = await read();
    assert.equal(f2.fencing_token, '2');
    assert.equal(f2.ordinal, '1');
    assert.equal(s2.revoked, false);
    assert.equal(f2.expiry, s2.expiry);
    await assert.rejects(writer.query(extend, args(renewed)));
    await assert.rejects(writer.query(extend, args(f2)));
    await new Promise((r) => setTimeout(r, 80));
    await writer2.query(extend, args(f2));
    const [final] = await read();
    assert.equal(final.fencing_token, '2');
    assert.equal(final.ordinal, '2');
    const successor = await inspect('TEST_REG_2', 2);
    assert.equal(successor.authorityEpoch, '2');
    assert.equal(successor.latestFact.ordinal, 2);
    assert.equal(successor.ticket.registration_ref, 'TEST_REG_2');
    assert.equal(successor.lease.fencing_token, 2);
    assert.match(successor.bindingSha256, /^[a-f0-9]{64}$/);
    await assert.rejects(inspect('TEST_REG_1', 1), { code: '55000' });
    await assert.rejects(inspect('TEST_REG_2', 1), { code: '55000' });
    const locked = await inspect('TEST_REG_2', 2, true);
    assert.equal(locked.bindingSha256, successor.bindingSha256);
    // Use the actual C table DDL (with only the reviewed explicit-epoch
    // correction) and actual verifier source. No application start endpoint
    // is called; all synthetic receipt/control/fact writes roll back.
    await admin.query('create schema private');
    await superuser.query(`do $$ begin
      if not exists(select from pg_roles where rolname='anon') then create role anon nologin;end if;
      if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;
      if not exists(select from pg_roles where rolname='service_role') then create role service_role nologin;end if;
    end $$`);
    // The complete rendered C owner and clock SQL is parsed and installed
    // only on the checked disposable PG17 fixture. The published artifact
    // itself must fail at its unconditional abort; no real endpoint is called.
    const {
      renderContinuousEpochFoundationReview,
      readFoundationSources,
      reviewEnvelope: envelope,
    } = await import('./continuous-epoch-foundation-renderer.mjs');
    const foundationSources = readFoundationSources(root);
    const rendered = renderContinuousEpochFoundationReview(foundationSources);
    const { reviewFreshContinuousFoundationCatalog } =
      await import('./continuous-fresh-core-catalog-review.mjs');
    const { clock: clockHead, ...parts } = foundationSources.parts;
    const exactFoundationCatalog = reviewFreshContinuousFoundationCatalog({
      ...foundationSources.base,
      clockHead,
      ...parts,
    });
    const catalogRead = async (sql) => {
      const results = await admin.query(sql);
      assert.ok(Array.isArray(results));
      const row = results.find((v) => v.command === 'SELECT')?.rows;
      assert.equal(row?.length, 1);
      return Object.values(row[0])[0];
    };
    assert.equal(rendered.canInstall, false);
    await assert.rejects(admin.query(rendered.sql), (e) => {
      if (e.position)
        console.error(
          'REVIEW_SQL_PARSE_CONTEXT',
          e.position,
          rendered.sql.slice(
            Number(e.position) - 130,
            Number(e.position) + 130,
          ),
        );
      return /CONTINUOUS_EPOCH_FOUNDATION_REVIEW_ONLY/.test(e.message);
    });
    await admin.query('rollback');
    const consume =
      'select world_v2.consume_continuous_preopen_epoch_predecessor($1,$2,$3,$4,$5)';
    const verify =
      'select world_v2.verify_continuous_epoch_start_receipt($1,$2,$3,$4,$5) ok';
    const readiness = 'e'.repeat(64);
    const receipt = (
      await admin.query(
        "select 'START_'||upper(encode(sha256(convert_to($1||chr(10)||$2,'UTF8')),'hex')) id",
        [world, readiness],
      )
    ).rows[0].id;
    const params = [world, 'TEST_REG_2', 2, successor.bindingSha256, receipt];
    await assert.rejects(admin.query(consume, params), { code: '42501' });
    const oldBridge = fs.readFileSync(
      path.join(root, 'database/proposals/continuous-owner/preopen-bridge.sql'),
      'utf8',
    );
    const { createHash } = await import('node:crypto');
    assert.equal(
      createHash('sha256').update(oldBridge).digest('hex'),
      '24797efb935bb623a7a2f57b0b7ba6562f70b8008c63dd2bf979e0c69a7b5438',
    );
    const bridgeHelper = oldBridge.slice(
      oldBridge.indexOf(
        'create function world_v2.continuous_opening_authority',
      ),
      oldBridge.indexOf(
        'revoke all on function world_v2.inspect_continuous_preopen_predecessor',
      ),
    );
    await admin.query(bridgeHelper);
    // Explicit test fixture gate: verified cluster marker, loopback,
    // exact pinned source, and no production connection or user credentials.
    assert.equal(rendered.sql.split(envelope).length, 2);
    assert.ok(rendered.sql.endsWith('\nrollback;\n'));
    await superuser.query('grant usage,create on schema public to postgres');
    // Exact OS launch-check table shape from migration 20261204050000, no attestation row.

    await admin.query(
      "create table public.season1_world_launch_check (\r\n  season_code text primary key check (season_code = 'season-1'),\r\n  world_id text not null check (world_id ~ '^[A-Z][A-Z0-9_-]{0,99}$'),\r\n  candidate_sha256 text not null check (candidate_sha256 ~ '^[a-f0-9]{64}$' and candidate_sha256 !~ '^0+$'),\r\n  evidence_sha256 text not null check (evidence_sha256 ~ '^[a-f0-9]{64}$' and evidence_sha256 !~ '^0+$'),\r\n  database_connected boolean not null,\r\n  opening_verified boolean not null,\r\n  runtime_authorized boolean not null,\r\n  checked_at timestamptz not null default clock_timestamp()\r\n);",
    );
    const fixtureSQL = rendered.sql
      .replace(envelope, 'begin;\n')
      .replace(/\nrollback;\n$/, '\ncommit;\n');
    const beforeFoundation = await catalogRead(
      exactFoundationCatalog.preflight,
    );
    assert.deepEqual(beforeFoundation, {
      read_only: true,
      h0: true,
      tables_absent: true,
      functions_absent: true,
      epoch_bridge_present: true,
    });
    await admin.query(fixtureSQL);
    const expectedFoundation = {
      read_only: true,
      h0: true,
      tables_count: 17,
      function_bodies_count: 27,
      function_acl_owner_and_definer_count: 27,
      tables_rls_and_raw_acl: true,
      all_empty: true,
    };
    assert.deepEqual(
      await catalogRead(exactFoundationCatalog.postflight),
      expectedFoundation,
    );
    // Prove the exact readback rejects an unintended raw application grant.
    const targetTable = exactFoundationCatalog.tables[0];
    await admin.query('grant select on ' + targetTable + ' to authenticated');
    try {
      assert.equal(
        (await catalogRead(exactFoundationCatalog.postflight))
          .tables_rls_and_raw_acl,
        false,
      );
    } finally {
      await admin.query(
        'revoke select on ' + targetTable + ' from authenticated',
      );
    }
    assert.deepEqual(
      await catalogRead(exactFoundationCatalog.postflight),
      expectedFoundation,
    );
    console.log(
      'C_FRESH_EXACT_CATALOG_READBACK_PG17_PASS',
      JSON.stringify(expectedFoundation),
    );
    // Actual source schemas, not fabricated target columns. All target
    // relations are initially empty and closed to ordinary application roles.
    for (const tab of rendered.tables) {
      const [ns, rel] = tab.split('.');
      const cat = (
        await admin.query(
          `select c.relrowsecurity,pg_get_userbyid(c.relowner) as owner,
        has_table_privilege('anon',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') as anon_write,
        has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE') as auth_write
        from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname=$1 and c.relname=$2`,
          [ns, rel],
        )
      ).rows;
      assert.equal(cat.length, 1, tab);
      assert.equal(cat[0].owner, 'postgres', tab);
      assert.equal(cat[0].relrowsecurity, true, tab);
      assert.equal(cat[0].anon_write, false, tab);
      assert.equal(cat[0].auth_write, false, tab);
      assert.equal(
        (await admin.query('select count(*)::int n from ' + tab)).rows[0].n,
        0,
        tab,
      );
    }
    for (const fn of rendered.functions) {
      const [ns, name] = fn.split('.');
      assert.equal(
        (
          await admin.query(
            'select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname=$1 and p.proname=$2',
            [ns, name],
          )
        ).rows[0].n,
        1,
        fn,
      );
    }
    assert.equal(
      (
        await admin.query(
          'select private.season1_runtime_ready_version(false) ver',
        )
      ).rows[0].ver,
      null,
    );
    await assert.rejects(
      admin.query(fixtureSQL),
      /CONTINUOUS_FOUNDATION_FRESH_CATALOG_REQUIRED/,
    );
    await admin.query('rollback');
    console.log(
      'C_FRESH_RUNTIME_FOUNDATION_PG17_PASS',
      JSON.stringify({
        tables: rendered.tables.length,
        functions: rendered.functions.length,
        allEmpty: true,
        ready: false,
        noDuplicateInstall: true,
      }),
    );
    const installed = await admin.query(
      "select count(*)::int n from pg_proc where proname in ('season1_continuous_execution_authority','commit_continuous_season1_start','verify_continuous_epoch_start_receipt','start_world_season1_runtime')",
    );
    assert.equal(installed.rows[0].n, 4);
    console.log('COMPLETE_C_EPOCH_OWNER_DDL_PG17_PASS', {
      guardAbort: true,
      fixtureOnly: true,
      installed: 4,
    });
    await assert.rejects(writer2.query(consume, params), { code: '42501' });
    await assert.rejects(writer2.query(verify, params), { code: '42501' });
    await assert.rejects(admin.query(consume, params), { code: '42501' });
    const reg = 'TEST_CONTINUOUS_2',
      scheduler0 = JSON.stringify({
        seasonStatus: 'PREOPEN',
        clock: { simTime: '0', clockVersion: 'SIMULATION_CLOCK_V1' },
      }),
      scheduler1 = JSON.stringify({
        seasonStatus: 'RUNNING',
        clock: { simTime: '0', clockVersion: 'SIMULATION_CLOCK_V1' },
      });
    await admin.query(
      `insert into private.season1_continuous_ticket(world_id,registration_ref,preopen_epoch,preopen_ref,preopen_binding_sha256,opening_batch_id,admission_ref,preopen_capacity_sha256,seed_id,seed_fingerprint,model_version,worker_id,worker_role,worker_oid,worker_pid,worker_backend_start,writer_oid,writer_pid,writer_backend_start,server_start,clock_source_ref,clock_source_sha256,control_source_ref,control_source_sha256,sole_consumer_ref,due_adapter_sha256,host_candidate_sha256,valid_from,valid_until,ttl_ms)
     values($1,$2,2,'TEST_REG_2',$3,$4,$5,$6,$7,$8,'MODEL_FIXTURE','TEST_HOLDER_2','fixture_worker',9999,9999,clock_timestamp()-interval '1 second',$9,$10,$11,$12,'FIXTURE_CLOCK',$13,'FIXTURE_CONTROL',$13,'FIXTURE_CONSUMER',$13,$13,clock_timestamp()-interval '1 minute',clock_timestamp()+interval '5 minutes',3000)`,
      [
        world,
        reg,
        successor.bindingSha256,
        batch,
        admission,
        cap,
        seed,
        fp,
        successor.ticket.login_oid,
        successor.ticket.session_pid,
        successor.ticket.backend_start,
        successor.ticket.server_start,
        hex,
      ],
    );
    await admin.query(
      `insert into private.season1_runtime_clock_binding(world_id,seed_fingerprint,registration_ref,registration_sha256,admission_ref,worker_id,fence,candidate_sha256,opening_batch_id,independent_readback_sha256,capacity_sha256,preopen_scheduler,running_scheduler)
     select $1,$2,$3,encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex'),$4,t.worker_id,2,$5,$6,$5,$7,$8,$9
     from private.season1_continuous_ticket t where t.world_id=$1`,
      [world, fp, reg, admission, hex, batch, cap, scheduler0, scheduler1],
    );
    const stageReceipt = () =>
      admin.query(
        `with raw as(select jsonb_build_object('receiptId',$2::text,'worldId',$1::text,'registrationRef',$3::text)::text body)
     insert into private.season1_runtime_clock_start(world_id,receipt_id,receipt_sha256,receipt_original,idempotency_key,readiness_version,operator_id,anchor_real,scheduler_bytes,scheduler_sha256)
     select $1,$2,encode(sha256(convert_to(body,'UTF8')),'hex'),body,'fixture-idempotency-2',$4,'11111111-1111-1111-1111-111111111111',date_trunc('milliseconds',clock_timestamp()),$5,encode(sha256(convert_to($5,'UTF8')),'hex') from raw`,
        [world, receipt, reg, readiness, scheduler1],
      );
    const stageSuccessor = () =>
      admin.query(`insert into private.season1_continuous_control select world_id,'TEST_CONTINUOUS_2',receipt_id,1,anchor_real,null,null from private.season1_runtime_clock_start;
      insert into private.season1_continuous_lease_fact select l.world_id,1,c.registration_ref,c.start_receipt_id,l.holder_id,l.fencing_token,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real from world_v2.world_writer_lease l join private.season1_continuous_control c using(world_id)`);
    await admin.query('begin');
    await stageReceipt();
    assert.equal((await admin.query(verify, params)).rows[0].ok, false);
    await stageSuccessor();
    assert.equal((await admin.query(verify, params)).rows[0].ok, true);
    assert.equal(
      (
        await admin.query(verify, [
          ...params.slice(0, 3),
          'f'.repeat(64),
          receipt,
        ])
      ).rows[0].ok,
      false,
    );
    await admin.query(consume, params);
    assert.equal(
      (
        await state.query(
          'select * from world_v2.read_preopen_epoch_current($1)',
          [world],
        )
      ).rows[0].revoked,
      false,
    ); // uncommitted receipt/revocation invisible
    const sameTxn = (
      await superuser.query(
        'select count(*)::int n from world_v2.preopen_epoch_revocation',
      )
    ).rows[0];
    assert.equal(sameTxn.n, 0);
    await assert.rejects(admin.query(consume, params), { code: '55000' }); // consumed exactly once, even in same xact
    await admin.query('rollback');
    assert.equal(
      (
        await state.query(
          'select * from world_v2.read_preopen_epoch_current($1)',
          [world],
        )
      ).rows[0].revoked,
      false,
    );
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
        await superuser.query(
          'select count(*)::int n from world_v2.preopen_epoch_revocation',
        )
      ).rows[0].n,
      0,
    );
    assert.equal((await admin.query(verify, params)).rows[0].ok, false);
    await admin.query('begin');
    await stageReceipt();
    await assert.rejects(checkpoint(3), /PREOPEN_EPOCH_ISSUER_H0/);
    await admin.query('rollback');
    assert.equal(
      (
        await admin.query(
          'select count(*)::int n from private.season1_runtime_clock_start',
        )
      ).rows[0].n,
      0,
    );
    console.log(
      'CONTINUOUS_EPOCH_HANDOFF_ROLLBACK_PASS',
      JSON.stringify({
        epoch: 2,
        exactSameXact: true,
        duplicateDenied: true,
        postStartIssuerDenied: true,
        committedReceipts: 0,
        committedRevocations: 0,
      }),
    );

    await new Promise((r) =>
      setTimeout(r, Math.max(0, Date.parse(final.expiry) - Date.now()) + 250),
    );
    await assert.rejects(inspect('TEST_REG_2', 2), { code: '55000' });
    const third = await checkpoint(3);
    assert.equal(third.prior.fencingToken, '2');
    assert.equal(third.prior.registrationRef, 'TEST_REG_2');
    assert.equal(third.prior.nativeRunId, '9002');
    assert.equal(third.expiredAttempt, null);
    await assert.rejects(
      admin.query('select count(*) from world_v2.preopen_epoch_registration'),
      { code: '42501' },
    );
    const counts = (
      await superuser.query(
        'select (select count(*)::int from world_v2.preopen_epoch_registration) registrations,(select count(*)::int from world_v2.preopen_epoch_lease_fact) facts,(select count(*)::int from world_v2.preopen_epoch_ticket) permits,(select count(*)::int from world_v2.preopen_ticket) old_permits,(select world_version::int from world_v2.world_head) world_version,(select event_sequence::int from world_v2.world_head) event_sequence',
      )
    ).rows[0];
    assert.deepEqual(counts, {
      registrations: 2,
      facts: 4,
      permits: 3,
      old_permits: 0,
      world_version: 0,
      event_sequence: 0,
    });
    console.log('EXACT_SOURCE_TWO_EPOCH_PASS', JSON.stringify(counts));
  } finally {
    await Promise.allSettled(all.map((x) => x.end()));
  }
})().catch((e) => {
  console.error(e.message, e.code, e.where, e.position);
  process.exitCode = 1;
});
