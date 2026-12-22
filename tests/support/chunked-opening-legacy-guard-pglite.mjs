import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
const sha = (x) => createHash('sha256').update(x).digest('hex');
let d, nativeClient;
if (process.env.FIXTURE_PORT) {
  assert.equal(Number(process.env.FIXTURE_PORT), 55495);
  const { default: pg } = await import('pg');
  const c = new pg.Client({
    host: '127.0.0.1',
    port: 55495,
    user: 'postgres',
    database: 'postgres',
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
  await c.connect();
  const result = (
    await c.query(
      "select current_setting('cluster_name') cluster,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(result.cluster, 'econmind_legacy_guard_disposable');
  assert.equal(result.host, '127.0.0.1');
  assert.match(result.v, /PostgreSQL 17\./);
  nativeClient = pg;
  d = {
    query: (s, a) => c.query(s, a),
    exec: (s) => c.query(s),
    close: () => c.end(),
  };
} else d = new PGlite();
const q = (s, a) => d.query(s, a),
  x = (s) => d.exec(s);
const file = (p) => readFile(new URL('../../' + p, import.meta.url), 'utf8');
try {
  await x(`create schema world_v2;create role anon;create role authenticated;create role service_role;
 create role world_v2_finance_budget_source_owner nologin;create role world_v2_finance_budget_source_publisher nologin;create role world_v2_finance_budget_source_reader nologin;
 create role world_v2_social_source_owner nologin;create role world_v2_social_source_publisher nologin;
 create role world_v2_admission_owner nologin;create role world_v2_admission_release nologin;
 grant usage on schema world_v2 to world_v2_finance_budget_source_owner,world_v2_finance_budget_source_publisher,world_v2_finance_budget_source_reader,world_v2_social_source_owner,world_v2_social_source_publisher;
 create table world_v2.opening_seed(world_id text,seed_id text,seed_fingerprint text,payload_storage text);
 create table world_v2.opening_seed_payload_manifest(world_id text,seed_fingerprint text,canonical_sha256 text);
 create table world_v2.opening_seed_derivative_manifest(world_id text,kind text,canonical_sha256 text,derivative_sha256 text,record_count int,derivative_payload text,expected_rows jsonb);
 create table world_v2.opening_finance_identity_index(world_id text,country_id text,government_entity_id text,currency text);
 create table world_v2.opening_social_registration_index(world_id text,country_id text,source_id text,source_payload_hash text);
 create table world_v2.runtime_opening_admission(admission_ref text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 grant usage on schema world_v2 to world_v2_admission_owner,world_v2_admission_release;
 grant select,update(authorization_id) on world_v2.runtime_admission_publication_permit to world_v2_admission_owner;
 grant insert on world_v2.runtime_admission_publication_revocation to world_v2_admission_release;
 create function world_v2.validate_runtime_admission_revocation()
 returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
  if session_user <> 'world_v2_admission_release'
    and current_setting('role') <> 'world_v2_admission_release' then
    raise exception 'ADMISSION_RELEASE_REGISTRAR_REQUIRED' using errcode = '42501';
  end if;
  perform 1 from world_v2.runtime_admission_publication_permit p
    where p.authorization_id = new.authorization_id for update;
  if not found then raise exception 'ADMISSION_PERMIT_REQUIRED' using errcode = '23503'; end if;
  return new;
end;
$$;
 alter function world_v2.validate_runtime_admission_revocation() owner to world_v2_admission_owner;
 create trigger runtime_admission_revocation_registered before insert on world_v2.runtime_admission_publication_revocation for each row execute function world_v2.validate_runtime_admission_revocation();

 create table world_v2.finance_budget_policy_original(world_id text,country_id text,seed_fingerprint text,admission_ref text,policy_text text,policy_sha256 text,envelope_ref text,period_ref text);
 create table world_v2.social_operating_source_registration(world_id text,country_id text,seed_fingerprint text,admission_ref text,source_id text,source_payload_hash text,issuer_role name,registration_ref text);
 alter table world_v2.finance_budget_policy_original owner to world_v2_finance_budget_source_owner;
 alter table world_v2.social_operating_source_registration owner to world_v2_social_source_owner;
 grant select on world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_finance_budget_source_owner,world_v2_social_source_owner;
 grant update(authorization_id) on world_v2.runtime_admission_publication_permit to world_v2_finance_budget_source_owner,world_v2_social_source_owner;
 `);
  // Scoped original definer readers, real source hashes; no direct index grant.
  await x(
    await file(
      'database/proposals/chunked-source-consumer/legacy-index-readers.sql',
    ),
  );
  const auth = 'a'.repeat(64),
    admission = 'ADMISSION_' + auth.toUpperCase();
  await q(
    "insert into world_v2.opening_seed values('WORLD_FIXTURE','S','FP','CHUNKED'),('WORLD_INLINE','I','IFP','INLINE')",
  );
  await q(
    "insert into world_v2.opening_seed_payload_manifest values('WORLD_FIXTURE','FP','PIN')",
  );
  await q(
    "insert into world_v2.runtime_opening_admission values($1,'WORLD_FIXTURE','S','FP','MODEL','REPLAY','2026-01-01')",
    [admission],
  );
  await q(
    "insert into world_v2.runtime_admission_publication_permit values('AUTH',$1,'WORLD_FIXTURE','S','FP','MODEL','REPLAY','2025-01-01','2027-01-01')",
    [auth],
  );
  await x(
    "insert into world_v2.opening_finance_identity_index values('WORLD_FIXTURE','COUNTRY_01','GOV','AAA');insert into world_v2.opening_social_registration_index values('WORLD_FIXTURE','COUNTRY_01','SRC','HASH');",
  );
  for (const [kind, rows] of [
    ['FINANCE_COUNTRY_IDENTITY', [['COUNTRY_01', 'GOV', 'AAA']]],
    ['SOCIAL_REGISTRATION', [['COUNTRY_01', 'SRC', 'HASH']]],
  ]) {
    const payload = JSON.stringify(rows);
    await q(
      "insert into world_v2.opening_seed_derivative_manifest values('WORLD_FIXTURE',$1,'PIN',$2,1,$3,$4::jsonb)",
      [kind, sha(payload), payload, payload],
    );
  }
  await x(
    await file(
      'database/proposals/chunked-source-consumer/legacy-publication-guard.sql',
    ),
  );
  const guard = (
    await q(
      "select proconfig from pg_proc where oid='world_v2.guard_chunked_legacy_source_publication()'::regprocedure",
    )
  ).rows[0].proconfig;
  assert.deepEqual(guard, ['search_path=pg_catalog, pg_temp']);
  await x(`create trigger fixture_fin_guard before insert on world_v2.finance_budget_policy_original for each row execute function world_v2.guard_chunked_legacy_source_publication();
 create trigger fixture_soc_guard before insert on world_v2.social_operating_source_registration for each row execute function world_v2.guard_chunked_legacy_source_publication();
 create function world_v2.fixture_fin(w text,c text,fp text,ad text,p text) returns void language plpgsql security definer set search_path=pg_catalog as $$begin
 perform set_config('econmind.finance_budget_source_world',w,true);
 insert into world_v2.finance_budget_policy_original values(w,c,fp,ad,p,encode(sha256(convert_to(p,'UTF8')),'hex'),'ENV','PERIOD');end$$;
 alter function world_v2.fixture_fin(text,text,text,text,text) owner to world_v2_finance_budget_source_owner;
 revoke all on function world_v2.fixture_fin(text,text,text,text,text) from public;
 grant execute on function world_v2.fixture_fin(text,text,text,text,text) to world_v2_finance_budget_source_publisher;
 create function world_v2.fixture_soc(w text,c text,fp text,ad text,src text,h text) returns void language plpgsql security definer set search_path=pg_catalog as $$begin
 perform set_config('econmind.social_custody_world',w,true);
 insert into world_v2.social_operating_source_registration values(w,c,fp,ad,src,h,'world_v2_social_source_publisher','SOCIAL_REG_'||upper(encode(sha256(convert_to(jsonb_build_array(w,c,fp,src)::text,'UTF8')),'hex')));end$$;
 alter function world_v2.fixture_soc(text,text,text,text,text,text) owner to world_v2_social_source_owner;
 revoke all on function world_v2.fixture_soc(text,text,text,text,text,text) from public;
 grant execute on function world_v2.fixture_soc(text,text,text,text,text,text) to world_v2_social_source_publisher;`);
  const policy = (g = 'GOV') =>
    JSON.stringify({
      worldId: 'WORLD_FIXTURE',
      countryId: 'COUNTRY_01',
      governmentEntityId: g,
      currency: 'AAA',
      envelopeRef: 'ENV',
      effectivePeriodRef: 'PERIOD',
    });
  const fin = (p = policy(), a = admission) =>
    q("select world_v2.fixture_fin('WORLD_FIXTURE','COUNTRY_01','FP',$1,$2)", [
      a,
      p,
    ]);
  const soc = (src = 'SRC', h = 'HASH') =>
    q(
      "select world_v2.fixture_soc('WORLD_FIXTURE','COUNTRY_01','FP',$1,$2,$3)",
      [admission, src, h],
    );
  await x('set role world_v2_finance_budget_source_publisher');
  await fin();
  await assert.rejects(fin(policy('FORGED')), /EXACT_SOURCE_REQUIRED/);
  await assert.rejects(fin(policy(), 'BAD'), /no rows/);
  await assert.rejects(soc(), /permission denied/);
  await x('reset role;set role world_v2_social_source_publisher');
  await soc();
  await assert.rejects(soc('SRC', 'FORGED'), /EXACT_SOURCE_REQUIRED/);
  await assert.rejects(fin(), /permission denied/);
  await x('reset role;set role anon');
  await assert.rejects(fin(), /permission denied/);
  await x('reset role');
  await x(
    'begin isolation level repeatable read;set local role world_v2_finance_budget_source_publisher',
  );
  await assert.rejects(fin(), /READ_COMMITTED_REQUIRED/);
  await x('rollback');
  // Direct privileged CHUNKED insert is not accepted merely because the index is valid.
  await assert.rejects(
    q(
      "insert into world_v2.finance_budget_policy_original values('WORLD_FIXTURE','COUNTRY_01','FP',$1,$2,$3,'ENV','PERIOD')",
      [admission, policy(), sha(policy())],
    ),
    /NATIVE_PUBLISHER_REQUIRED/,
  );
  if (nativeClient) {
    const pid = (await q('select pg_backend_pid() pid')).rows[0].pid;
    const revoker = new nativeClient.Client({
      host: '127.0.0.1',
      port: 55495,
      user: 'postgres',
      database: 'postgres',
      password: 'fixture-only-password',
      statement_timeout: 15000,
    });
    await revoker.connect();
    try {
      await revoker.query(
        "begin;set local role world_v2_admission_release;insert into world_v2.runtime_admission_publication_revocation values('AUTH');reset role",
      );
      await x('set role world_v2_finance_budget_source_publisher');
      const waiting = fin().then(
        () => ({ ok: true }),
        (error) => ({ ok: false, error }),
      );
      let blocked = false;
      for (let n = 0; n < 40; n++) {
        const b = (
          await revoker.query('select cardinality(pg_blocking_pids($1)) n', [
            pid,
          ])
        ).rows[0].n;
        if (b > 0) {
          blocked = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.equal(blocked, true);
      await revoker.query('commit');
      const final = await waiting;
      assert.equal(final.ok, false);
      assert.match(final.error.message, /SIGNED_ADMISSION_REQUIRED/);
      console.log(
        'TEST_ONLY_PG17_LEGACY_ADMISSION_REVOKE_RACE_READ_COMMITTED_PASS',
      );
    } finally {
      await revoker.query('rollback').catch(() => {});
      await revoker.end();
    }
  } else {
    await x(
      "set role world_v2_admission_release;insert into world_v2.runtime_admission_publication_revocation values('AUTH');reset role;set role world_v2_finance_budget_source_publisher",
    );
    await assert.rejects(fin(), /SIGNED_ADMISSION_REQUIRED/);
  }
  await x('reset role;set role world_v2_social_source_publisher');
  await assert.rejects(soc(), /SIGNED_ADMISSION_REQUIRED/);
  await x('reset role');
  assert.equal(
    (
      await q(
        'select count(*)::int n from world_v2.finance_budget_policy_original',
      )
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await q(
        'select count(*)::int n from world_v2.social_operating_source_registration',
      )
    ).rows[0].n,
    1,
  );
  console.log(
    'TEST_ONLY_' +
      (process.env.FIXTURE_PORT ? 'PG17' : 'PGLITE') +
      '_LEGACY_PUBLICATION_GUARD_EXACT_OWNER_SOURCE_REVOKE_PASS',
  );
} finally {
  await d.close();
}
