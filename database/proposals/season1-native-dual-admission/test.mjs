/* Local owned TCP-loopback PG17 fixture only. No production. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  admissionInstall,
  admissionPublish,
  financeInstall,
  financeCountry,
} from './protected-role-plan.mjs';
const { Client } = createRequire(
  new URL('../../../apps/world-worker/package.json', import.meta.url),
)('pg');
const port = Number(process.env.FIXTURE_PORT),
  host = '127.0.0.1';
const open = async (user) => {
  let c = new Client({
    host,
    port,
    database: 'postgres',
    user,
    statement_timeout: 120000,
  });
  await c.connect();
  return c;
};
const sha = (s) => createHash('sha256').update(s).digest('hex');
const root = import.meta.dirname;
const f = (x) => readFileSync(root + '/' + x, 'utf8');
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  fp =
    'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
  seed = 'SEED_POSTWAR_GCU_OPENING_20261029_V1';
const raw = readFileSync(process.env.FIXTURE_JSONL, 'utf8');
assert.equal(
  sha(raw),
  '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
);
const capsule = JSON.parse(readFileSync(process.env.FIXTURE_CAPSULES, 'utf8'));
const replay = '{"modelVersion":"fixture"}',
  canonical = '{"test":"fixture only"}',
  uid1 = '11111111-1111-4111-8111-111111111111',
  uid2 = '22222222-2222-4222-8222-222222222222',
  uid3 = '33333333-3333-4333-8333-333333333333';
const superuser = await open('supabase_admin'),
  cons = [superuser];
try {
  assert.equal(
    (await superuser.query("select current_setting('cluster_name') cluster"))
      .rows[0].cluster,
    'econmind_admission_disposable_fixture',
  );
  await superuser.query(
    'create role postgres login createrole bypassrls noinherit;grant create on database postgres to postgres;grant create on schema public to postgres;grant execute on function pg_control_system() to postgres;create role anon nologin;create role authenticated nologin;create role service_role nologin;create role authenticator login noinherit;grant authenticated to authenticator;',
  );
  const admin = await open('postgres');
  cons.push(admin);
  assert.match(
    (await admin.query('select version()')).rows[0].version,
    /PostgreSQL 17\./,
  );
  await admin.query(
    "set createrole_self_grant='';create role world_v2_admission_owner nologin;create role world_v2_admission_release nologin;create role world_v2_finance_budget_source_owner nologin;create role world_v2_finance_budget_source_publisher nologin;create role world_v2_finance_budget_source_reader nologin;",
  );
  await admin.query(`
 create schema world_v2; create schema private; create schema auth;
 create table public.profiles(dummy text); create table private.superme_platform_admins(dummy text);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function private.can_control_season1_world_launch(uuid) returns boolean language sql stable as $$select $1 in ('${uid1}'::uuid,'${uid2}'::uuid)$$;
 create function public.get_season1_world_launch_access() returns boolean language sql stable as $$select private.can_control_season1_world_launch(auth.uid())$$;
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable' using errcode='55000';end$$;
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.opening_seed(world_id text primary key,seed_id text,seed_fingerprint text,opening_world_version bigint,replay_binding text,canonical_payload text,unique(world_id,seed_fingerprint));
 create trigger opening_seed_is_immutable before update or delete on world_v2.opening_seed for each row execute function world_v2.reject_authoritative_history_mutation();
 create table world_v2.opening_seed_simulation_source(world_id text primary key,seed_fingerprint text,authorization_reference text,release_manifest_sha256 text,authorization_manifest_sha256 text,target_sha256 text,native_run_id bigint,approval_actor_id bigint,reviewed_os_commit text,rows_jsonl text);
 create trigger opening_simulation_immutable before update or delete on world_v2.opening_seed_simulation_source for each row execute function world_v2.reject_authoritative_history_mutation();
 create trigger opening_simulation_no_truncate before truncate on world_v2.opening_seed_simulation_source for each statement execute function world_v2.reject_authoritative_history_mutation();
 create table world_v2.runtime_opening_admission(world_id text primary key,admission_ref text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz,
 constraint season1_block_admission_until_review check(world_id <> '${world}'));
 create table world_v2.runtime_admission_publication_permit(authorization_id text primary key,authorization_sha256 text,canonical_authorization text,
 signature_base64url text not null,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,source_bundle_sha256 text,
 caller_session_role name not null,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 create function world_v2.validate_runtime_admission_permit() returns trigger language plpgsql as $$begin raise exception 'fixture signed legacy remains denied';end$$;
 create function world_v2.guard_runtime_opening_admission_publication() returns trigger language plpgsql as $$begin raise exception 'fixture signed legacy remains denied';end$$;
 create trigger runtime_admission_permit_exact before insert on world_v2.runtime_admission_publication_permit for each row execute function world_v2.validate_runtime_admission_permit();
 create trigger runtime_opening_admission_requires_real_publication before insert on world_v2.runtime_opening_admission for each row execute function world_v2.guard_runtime_opening_admission_publication();
 create table world_v2.authoritative_event(world_id text);create table world_v2.inventory_posting(world_id text);create table world_v2.financial_posting_batch(world_id text);
 create table world_v2.command_submission(world_id text);create table world_v2.world_writer_lease(world_id text);create table world_v2.world_command_execution_registration(world_id text);
 create table world_v2.runtime_read_seat(world_id text);create table world_v2.current_commit_authorization(world_id text);
 create function world_v2.finance_budget_original_immutable() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
 grant usage on schema world_v2 to world_v2_admission_owner,world_v2_finance_budget_source_owner,world_v2_finance_budget_source_publisher,world_v2_finance_budget_source_reader;
 grant select on world_v2.world_head,world_v2.runtime_opening_admission,world_v2.opening_seed to world_v2_finance_budget_source_owner;
 grant update(world_version) on world_v2.world_head to world_v2_finance_budget_source_owner;
 grant select on world_v2.runtime_opening_admission to world_v2_admission_owner;
 `);
  await superuser.query(
    'alter table world_v2.runtime_admission_publication_permit owner to world_v2_admission_owner;alter table world_v2.runtime_admission_publication_revocation owner to world_v2_admission_owner;alter table world_v2.world_command_execution_registration owner to world_v2_admission_owner;grant select on world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation,world_v2.world_command_execution_registration to postgres;grant select on world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_finance_budget_source_owner;',
  );
  const edges = async () =>
    (
      await admin.query(
        "select r.rolname,g.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles r on r.oid=m.roleid join pg_roles g on g.oid=m.grantor where m.member='postgres'::regrole and r.rolname in ('world_v2_admission_owner','world_v2_finance_budget_source_owner','world_v2_finance_budget_source_publisher') order by r.rolname,m.grantor",
      )
    ).rows;
  const baseline = await edges();
  assert.equal(baseline.length, 3);
  assert(
    baseline.every(
      (x) =>
        x.grantor === 'supabase_admin' &&
        x.admin_option &&
        !x.inherit_option &&
        !x.set_option,
    ),
  );
  await assert.rejects(
    admin.query(
      'select 1 from world_v2.runtime_admission_publication_permit for share',
    ),
    { code: '42501' },
  );
  await admin.query('insert into world_v2.world_head values($1,0,0)', [world]);
  await admin.query(
    'insert into world_v2.opening_seed values($1,$2,$3,0,$4,$5)',
    [world, seed, fp, replay, canonical],
  );
  const t = (
    await admin.query(
      "select encode(sha256(convert_to(jsonb_build_array(system_identifier::text,current_database(),(select oid::text from pg_database where datname=current_database()))::text,'UTF8')),'hex') target from pg_control_system()",
    )
  ).rows[0].target;
  await admin.query(
    "insert into world_v2.opening_seed_simulation_source values($1,$2,'DUALADMIN_'||repeat('A',64),repeat('a',64),repeat('a',64),$3,1,258837680,repeat('b',40),$4)",
    [world, fp, t, raw],
  );
  // Only fixture substitutes metadata for dummy seed; actual official 490 bytes and capsules unchanged.
  let install = f('install.sql')
    .replaceAll('125315740', String(Buffer.byteLength(canonical)))
    .replaceAll(
      'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc',
      sha(replay),
    );
  await admin.query(admissionInstall(install));
  assert.deepEqual(await edges(), baseline);
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from pg_constraint where conname='season1_block_admission_until_review'",
      )
    ).rows[0].n,
    1,
  );
  await assert.rejects(
    admin.query(admissionPublish()),
    /TWO_ACTUAL_ADMIN_REVIEWS_REQUIRED/,
  );
  await admin.query('rollback');
  assert.deepEqual(await edges(), baseline);
  const ops = [];
  for (const uid of [uid1, uid2, uid3]) {
    const c = await open('authenticator');
    cons.push(c);
    ops.push(c);
    await c.query('set role authenticated');
    await c.query("select set_config('request.jwt.claim.sub',$1,false)", [uid]);
  }
  await assert.rejects(
    ops[2].query('select public.get_season1_opening_review()'),
    /ACTUAL_ADMIN_SESSION_REQUIRED/,
  );
  for (const c of ops.slice(0, 2)) {
    const e = (await c.query('select public.get_season1_opening_review() e'))
      .rows[0].e;
    assert.equal(e.evidence.records.length, 490);
    await c.query('select public.confirm_season1_opening_review($1)', [
      e.evidenceSha256,
    ]);
  }
  await admin.query(admissionPublish());
  assert.deepEqual(await edges(), baseline);
  const ref = (
    await admin.query(
      'select admission_ref from world_v2.runtime_opening_admission',
    )
  ).rows[0].admission_ref;
  assert.match(ref, /^ADMISSION_[A-F0-9]{64}$/);
  assert.equal(
    (
      await admin.query(
        "select count(*)::int n from pg_constraint where conname='season1_block_admission_until_review'",
      )
    ).rows[0].n,
    0,
  );
  await admin.query(
    financeInstall(
      f('../finance-budget-capacity-source.sql'),
      f('capacity-review.sql'),
      f('capacity-capsule.sql'),
    ),
  );
  assert.deepEqual(await edges(), baseline);
  for (const country of Object.keys(capsule))
    await admin.query(financeCountry(country, ref, capsule[country]));
  const out = (
    await ops[1].query(
      'select public.get_season1_finance_capacity_review($1) e',
      [ref],
    )
  ).rows[0].e;
  assert.equal(out.countryCount, 70);
  assert(
    out.exactBindings && out.exactRoster && out.admissionActive && !out.revoked,
  );
  assert.deepEqual(await edges(), baseline);
  await assert.rejects(
    admin.query(financeCountry('COUNTRY_01', ref, '{}')),
    /CAPSULE_BYTES_MISMATCH/,
  );
  await admin.query('rollback');
  // Real concurrent revoker is blocked while the owner-definer lock is held,
  // including after the renderer has restored original grants.
  await admin.query(
    financeCountry('COUNTRY_01', ref, capsule.COUNTRY_01).replace(
      /COMMIT;\s*$/i,
      '',
    ),
  );
  await superuser.query("begin;set local lock_timeout='150ms'");
  await assert.rejects(
    superuser.query(
      'select 1 from world_v2.runtime_admission_publication_permit for update',
    ),
    { code: '55P03' },
  );
  await superuser.query('rollback');
  await admin.query('commit');
  // A transaction with a read before revocation must still reject publication.
  // Real append-only revoke leaves permit tuple unchanged, so RR can retain
  // stale visibility. Capture that stale snapshot explicitly on a separate login.
  const stale = await open('postgres'),
    fresh = await open('postgres');
  cons.push(stale, fresh);
  await stale.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
  await fresh.query('BEGIN ISOLATION LEVEL READ COMMITTED');
  const visible = async (c) =>
    (
      await c.query(
        'select count(*)::int n from world_v2.runtime_admission_publication_revocation',
      )
    ).rows[0].n;
  assert.equal(await visible(stale), 0);
  assert.equal(await visible(fresh), 0);
  await superuser.query(
    'begin;select 1 from world_v2.runtime_admission_publication_permit for update;insert into world_v2.runtime_admission_publication_revocation select authorization_id from world_v2.runtime_admission_publication_permit;commit',
  );
  assert.equal(await visible(stale), 0);
  assert.equal(await visible(fresh), 1);
  const rendered = financeCountry('COUNTRY_02', ref, capsule.COUNTRY_02);
  assert.match(rendered, /^BEGIN ISOLATION LEVEL READ COMMITTED;/i);
  const body = rendered
    .replace(/^BEGIN ISOLATION LEVEL READ COMMITTED;\s*/i, '')
    .replace(/COMMIT;\s*$/i, '');
  await assert.rejects(stale.query(body), /FRESH_SNAPSHOT_REQUIRED/);
  await stale.query('rollback');
  await assert.rejects(fresh.query(body), /REAL_ADMISSION_REVOKED/);
  await fresh.query('rollback');
  await assert.rejects(admin.query(rendered), /REAL_ADMISSION_REVOKED/);
  await admin.query('rollback');
  console.log(
    'PG17_RR_STALE_REVOCATION_VISIBLE_OLD_SNAPSHOT_RC_FRESH_PUBLICATION_DENIED',
  );
  assert.equal(
    (
      await ops[1].query(
        'select public.get_season1_finance_capacity_review($1) e',
        [ref],
      )
    ).rows[0].e.admissionActive,
    false,
  );
  assert.deepEqual(await edges(), baseline);
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from world_v2.world_writer_lease',
      )
    ).rows[0].n,
    0,
  );
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from world_v2.command_submission',
      )
    ).rows[0].n,
    0,
  );
  console.log(
    'PG17 fixture PASS: exact production-shaped role edges restored, genuine HOLD check+two fixture authenticated operators, real 490 bytes, all 70 actual capsule-derived SQL outputs read by second fixture operator, tamper/owner lock revocation denied, no lease/commands',
  );
} finally {
  await Promise.allSettled(cons.map((c) => c.end()));
}
