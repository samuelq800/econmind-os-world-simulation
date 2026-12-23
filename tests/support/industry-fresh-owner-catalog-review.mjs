import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { reviewOnlySentinel } from '../../database/proposals/helpers/industry-owner-transfer-review.mjs';
import { renderFreshRoleReview } from '../../database/proposals/helpers/industry-fresh-role-boundary-review.mjs';
const db = new PGlite();
const base = new URL(
  '../../database/proposals/postwar-industry-production-source.sql',
  import.meta.url,
);
const sources = {
  original: readFileSync(base, 'utf8'),
  adapter: readFileSync(
    new URL(
      '../../database/proposals/industry-chunked-opening/industry-chunked-register-adapter.sql',
      import.meta.url,
    ),
    'utf8',
  ),
  compact: readFileSync(
    new URL(
      '../../database/proposals/industry-chunked-opening/industry-compact-opening-custody.sql',
      import.meta.url,
    ),
    'utf8',
  ),
};
const cat = Object.fromEntries(
  [
    'world_head',
    'opening_seed',
    'runtime_opening_admission',
    'financial_posting_batch',
    'command_receipt',
    'command_submission',
    'runtime_read_seat',
    'current_commit_authorization',
  ].map((k) => [k, 'postgres']),
);
cat.runtime_admission_publication_permit = 'world_v2_admission_owner';
cat.runtime_admission_publication_revocation = 'world_v2_admission_owner';
const reviewed = renderFreshRoleReview(sources, cat);
let { sourceSqlReview: source, compactSqlReview: compact } = reviewed;
const scope = '-- REVIEW FRAGMENT ADMISSION OWNER SCOPE REQUIRED HERE\n';
const grant1 =
  'grant select on world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_industry_source_owner;';
const grant2 =
  'grant update(authorization_id)on world_v2.runtime_admission_publication_permit to world_v2_industry_source_owner;';
const dbSetup = `
 create role postgres nologin createrole bypassrls noinherit;
 create role world_v2_admission_owner nologin noinherit;
 create role anon nologin;create role authenticated nologin;create role service_role nologin;
 create schema world_v2 authorization postgres;
 grant usage on schema world_v2 to world_v2_admission_owner;
 grant world_v2_admission_owner to postgres with admin true,inherit false,set false;
 create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 alter table world_v2.runtime_admission_publication_permit owner to world_v2_admission_owner;
 alter table world_v2.runtime_admission_publication_revocation owner to world_v2_admission_owner;
 set session authorization postgres;
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.opening_seed(world_id text,seed_id text,seed_fingerprint text,canonical_payload text,payload_storage text,primary key(world_id,seed_fingerprint));
 create table world_v2.opening_seed_payload_manifest(world_id text primary key,canonical_sha256 text,seed_fingerprint text,native_run_id bigint,authorization_manifest_sha256 text,release_manifest_sha256 text);
 create table world_v2.runtime_opening_admission(admission_ref text primary key,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.financial_posting_batch(world_id text,batch_id text,batch_fingerprint text,canonical_payload text,world_version_after bigint,world_version_before bigint,causation_command_id text,event_ids jsonb,sim_time text);
 create table world_v2.command_receipt(world_id text,command_id text,outcome text,transition_id text,world_version_before bigint,world_version_after bigint,event_ids jsonb,sim_time text);
 create table world_v2.command_submission(world_id text,command_id text,country_id text);
 create table world_v2.runtime_read_seat(world_id text,auth_subject uuid,country_id text,office_id text,team_id text,authorization_revision bigint);
 create table world_v2.current_commit_authorization(world_id text,auth_subject uuid,country_id text,office_id text,team_id text,authorization_version int,active bool);
 create function world_v2.canonical_json(value jsonb) returns text language sql immutable as 'select value::text';
 create function world_v2.production_decimal(value jsonb,signed_value boolean default false) returns numeric language sql immutable as 'select 0::numeric';
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'IMMUTABLE';end$$;
`;
try {
  await db.exec(
    'CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;SET SESSION AUTHORIZATION supabase_admin;',
  );
  await db.exec(dbSetup);
  console.log('ACTUAL_SHAPED_BOOTSTRAP_OID10_AND_EMPTY_IND_ROLE_SET');
  // Existing real migration function and deferred trigger; synthetic table only.
  const oldMigration = readFileSync(
    new URL(
      '../../database/migrations/artifacts/0023_world_v2_production_consumption_posting.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const oldFunding = oldMigration.match(
    /create function world_v2\.validate_production_final_receipt_and_funding\(\)[\s\S]*?\n\$\$;/,
  );
  assert.ok(oldFunding);
  const oldTrigger = oldMigration.match(
    /create constraint trigger inventory_production_final_receipt_and_funding[\s\S]*?execute function world_v2\.validate_production_final_receipt_and_funding\(\);/,
  );
  assert.ok(oldTrigger);
  await db.exec(
    'CREATE TABLE world_v2.inventory_posting(operation text);' +
      oldFunding[0] +
      '\n' +
      oldTrigger[0],
  );
  const existingFunding = () =>
    db
      .query(
        "SELECT p.oid::text oid,pg_get_userbyid(p.proowner) owner,p.prosrc,p.prosecdef,p.proacl,p.proconfig,t.tgfoid::text trigger_function,t.tgdeferrable,t.tginitdeferred FROM pg_proc p JOIN pg_trigger t ON t.tgfoid=p.oid WHERE p.oid='world_v2.validate_production_final_receipt_and_funding()'::regprocedure AND t.tgname='inventory_production_final_receipt_and_funding'",
      )
      .then((r) => r.rows[0]);
  const prior = await existingFunding();
  assert.equal(prior.owner, 'postgres');
  assert.equal(prior.prosecdef, false);
  assert.equal(prior.proacl, null);
  assert.equal(prior.proconfig, null);
  assert.equal(
    createHash('sha256').update(prior.prosrc).digest('hex'),
    '81ec73e14398d5727848bca696c803413f71f548062b6c87c3eff7c24088fb53',
  );
  assert.ok(
    prior.tgdeferrable &&
      prior.tginitdeferred &&
      prior.oid === prior.trigger_function,
  );

  // Fixture-only exact PUBLIC policy text from the reviewed World source.
  const policySource = readFileSync(
    new URL(
      '../../database/proposals/runtime-read-binding-storage.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const policies = [
    'runtime_read_seat_current_subject_select',
    'runtime_opening_admission_current_subject_select',
  ]
    .map((n) => {
      const match = policySource.match(
        new RegExp('create policy ' + n + ' on [\\s\\S]*?\\n\\);', 'i'),
      );
      assert.ok(match, n);
      return match[0];
    })
    .join('\n');
  await db.exec(
    'ALTER TABLE world_v2.runtime_read_seat ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.runtime_read_seat FORCE ROW LEVEL SECURITY;ALTER TABLE world_v2.runtime_opening_admission ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.runtime_opening_admission FORCE ROW LEVEL SECURITY;' +
      policies,
  );
  await db.exec(
    "INSERT INTO world_v2.runtime_opening_admission VALUES ('ADMISSION_A','TEST_A','seedA','fpA','model','replay','2026-01-01T00:01Z'),('ADMISSION_B','TEST_B','seedB','fpB','model','replay','2026-01-01T00:01Z');SET SESSION AUTHORIZATION supabase_admin;INSERT INTO world_v2.runtime_admission_publication_permit VALUES ('permitA','a','TEST_A','seedA','fpA','model','replay','2026-01-01T00:00Z','2026-01-01T00:05Z'),('permitB','b','TEST_B','seedB','fpB','model','replay','2026-01-01T00:00Z','2026-01-01T00:05Z');SET SESSION AUTHORIZATION postgres;",
  );
  console.log('PRODUCTION_SHAPED_TWO_PUBLIC_RLS_POLICIES_INSTALLED_TEST_ONLY');
  const pred = await db.query(
    "SELECT p.polname,encode(sha256(convert_to(pg_get_expr(p.polqual,p.polrelid),'UTF8')),'hex') AS qsha FROM pg_policy p JOIN pg_class c ON c.oid=p.polrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='world_v2' AND c.relname IN('runtime_opening_admission','runtime_read_seat') AND p.polcmd='r' AND 0=ANY(p.polroles) ORDER BY p.polname",
  );
  assert.deepEqual(pred.rows, [
    {
      polname: 'runtime_opening_admission_current_subject_select',
      qsha: '12be645b8b03ea9034ae838cb95c29c9cffa07c238de11a3a5a89b9ffbf2df7d',
    },
    {
      polname: 'runtime_read_seat_current_subject_select',
      qsha: 'ee39cc2745df898726a59260bdfc028f16d8c51232d9bf81de33bbf5535994ee',
    },
  ]);

  const graph = () =>
    db
      .query(
        "select g.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles g on g.oid=m.grantor where m.roleid='world_v2_admission_owner'::regrole and m.member='postgres'::regrole order by 1",
      )
      .then((r) => r.rows);
  const baseline = await graph();
  // Synthetic-only initialization; original source functions stay exact.
  const roles = [
    'world_v2_industry_source_owner',
    'world_v2_industry_source_publisher',
    'world_v2_industry_source_reader',
  ];
  const roleNames = roles.map((n) => "'" + n + "'").join(',');
  const fxGraph = () =>
    db
      .query(
        "select r.rolname,g.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles r on r.oid=m.roleid join pg_roles g on g.oid=m.grantor where m.member='postgres'::regrole and r.rolname in(" +
          roleNames +
          ') order by 1',
      )
      .then((r) => r.rows);
  assert.deepEqual(await fxGraph(), []);
  const boot =
    reviewed.fragments.before +
    reviewed.fragments.restored +
    reviewed.fragments.temporary;

  assert.ok(source.includes(reviewOnlySentinel));
  await assert.rejects(db.exec(source), /INDUSTRY_REVIEW_ONLY_UNBOUND/);
  await db.exec('ROLLBACK;');
  source = source.replace(reviewOnlySentinel, '');
  source = source
    .replace('begin;\n', () => 'begin;\n' + boot)
    .replace(
      scope + grant1 + '\n' + grant2,
      () =>
        'grant world_v2_admission_owner to postgres with set true,inherit false,admin false;set local role world_v2_admission_owner;\n' +
        grant1 +
        '\n' +
        grant2 +
        '\nreset role;revoke world_v2_admission_owner from postgres granted by postgres;',
    );
  console.log(
    'SCOPE_MATCH',
    source.includes('set local role world_v2_admission_owner'),
  );
  source = source.replace(
    /commit;\s*$/,
    () => reviewed.fragments.cleanup + reviewed.fragments.restored,
  );
  compact = compact.replace('BEGIN;\n', '').replace(/COMMIT;\s*$/, '');
  // Actual PostgreSQL execution on isolated test only. No target/source data/release authority.
  console.log(
    'FRESH_SCOPE_BOUNDARY_PRESENT',
    source.includes('INDUSTRY_FRESH_FIXED_ROLES_REQUIRED'),
  );
  await db.exec('CREATE ROLE world_v2_industry_source_reader NOLOGIN');
  await assert.rejects(
    db.exec(source + compact + '\nCOMMIT;'),
    (e) => e.code === '42501',
  );
  await db.exec('ROLLBACK;DROP ROLE world_v2_industry_source_reader;');
  assert.deepEqual(await fxGraph(), []);
  await db.exec(source + compact + '\nCOMMIT;');
  const installed = await fxGraph();
  assert.equal(installed.length, 3);
  assert.ok(
    installed.every(
      (r) =>
        r.grantor === 'supabase_admin' &&
        r.admin_option &&
        !r.inherit_option &&
        !r.set_option,
    ),
  );
  console.log(
    'INDUSTRY_FRESH_3_ROLE_ADMIN_ONLY_GRAPH_RESTORED_AND_PARTIAL_REJECTED',
  );
  assert.deepEqual(await graph(), baseline);
  const a = await db.query(
    "select table_name,owner,rls,force,no_raw from (select c.relname table_name,pg_get_userbyid(c.relowner) owner,c.relrowsecurity rls,c.relforcerowsecurity force,not has_table_privilege('world_v2_industry_source_publisher',c.oid,'SELECT') no_raw from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relname in ('postwar_industry_original','postwar_industry_deposit_original','postwar_industry_original_revocation','industry_compact_opening_manifest','industry_compact_opening_country'))x order by table_name",
  );
  assert.equal(a.rows.length, 5);
  assert.ok(a.rows.every((r) => r.rls && r.force && r.no_raw));
  assert.ok(
    a.rows
      .filter((r) => r.table_name.startsWith('postwar'))
      .every((r) => r.owner === 'world_v2_industry_source_owner'),
  );
  assert.ok(
    a.rows
      .filter((r) => r.table_name.startsWith('industry_compact'))
      .every((r) => r.owner === 'postgres'),
  );
  const owner = await db.query(
    "select p.prosrc,pg_get_userbyid(p.proowner) owner,p.prosecdef from pg_proc p where p.oid='world_v2.register_postwar_industry_originals(text,text,text,jsonb)'::regprocedure",
  );
  assert.equal(
    createHash('sha256').update(owner.rows[0].prosrc).digest('hex'),
    '428dc0156b77a17e707deedad5ca436a036819aba1c1496adfe54c040d1547d0',
  );
  assert.equal(owner.rows[0].owner, 'world_v2_industry_source_owner');
  assert.equal(owner.rows[0].prosecdef, true);
  const p = await db.query(
    "select not pg_has_role('postgres','world_v2_industry_source_owner','SET') no_owner_set,not pg_has_role('postgres','world_v2_admission_owner','SET') no_admission_set,not has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE') no_create,to_regrole('fixture_industry_bootstrap') is null no_bootstrap,not has_function_privilege('world_v2_industry_source_owner','world_v2.read_industry_compact_opening_country(text,text,text,text,text)','EXECUTE') no_reader_exec,has_function_privilege('world_v2_industry_source_publisher','world_v2.register_postwar_industry_originals(text,text,text,jsonb)','EXECUTE') publisher_exec",
  );
  assert.ok(Object.values(p.rows[0]).every(Boolean));
  console.log(
    'FULL_EXACT_SOURCE_CATALOG_SYNTHETIC_NON_SUPERUSER_RESTORED',
    JSON.stringify(p.rows[0]),
  );

  // Existing original grant covers both PUBLIC policy dependencies; no new ACL.
  await db.exec(
    'BEGIN;GRANT world_v2_industry_source_owner TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;SET LOCAL ROLE world_v2_industry_source_owner;',
  );
  const sample = await db.query(
    "SELECT (world_v2.industry_source_admission('TEST_A')).world_id world_id",
  );
  assert.equal(sample.rows[0].world_id, 'TEST_A');
  const fenced = await db.query(
    'SELECT world_id FROM world_v2.runtime_opening_admission ORDER BY world_id',
  );
  assert.deepEqual(fenced.rows, [{ world_id: 'TEST_A' }]);
  await db.exec(
    'RESET ROLE;REVOKE world_v2_industry_source_owner FROM postgres GRANTED BY postgres;COMMIT;',
  );
  assert.deepEqual(await fxGraph(), installed);
  console.log(
    'EXACT_ORIGINAL_OWNER_PUBLIC_RLS_DEPENDENCIES_AND_CROSS_WORLD_FENCE_PASS',
  );
  const review = readFileSync(
    new URL(
      '../../database/proposals/industry-chunked-opening/industry-fresh-catalog-readback-review.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(review);
  console.log(
    'ORIGINAL_CATALOG_READBACK_PASSED_FIXTURE_OWNER_ONLY_SUBSTITUTION',
  );
  const afterFunding = await existingFunding();
  assert.equal(afterFunding.oid, prior.oid);
  assert.equal(afterFunding.trigger_function, prior.trigger_function);
  assert.equal(afterFunding.owner, 'world_v2_industry_source_owner');
  assert.ok(
    afterFunding.prosecdef &&
      afterFunding.tgdeferrable &&
      afterFunding.tginitdeferred,
  );
  assert.ok(
    afterFunding.prosrc.includes(
      "perform set_config('econmind.industry_source_world'",
    ),
  );
  assert.ok(!afterFunding.proacl.includes('=X/world_v2_industry_source_owner'));
  console.log(
    'EXACT_OLD_FUNDING_REPLACEMENT_PRESERVES_DEFERRED_TRIGGER_OID_AND_SCOPE',
  );
} catch (e) {
  console.error('FIXTURE_FAIL', e.message, e.code ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
}
