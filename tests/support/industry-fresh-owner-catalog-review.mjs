import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import {
  renderOwnerTransferReview,
  reviewOnlySentinel,
} from '../../database/proposals/helpers/industry-owner-transfer-review.mjs';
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
let { sourceSqlReview: source, compactSqlReview: compact } =
  renderOwnerTransferReview(sources, cat);
const scope = '-- REVIEW FRAGMENT ADMISSION OWNER SCOPE REQUIRED HERE\n';
const grant1 =
  'grant select on world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_industry_source_owner;';
const grant2 =
  'grant update(authorization_id)on world_v2.runtime_admission_publication_permit to world_v2_industry_source_owner;';
const dbSetup = `
 create role fixture_installer nologin createrole bypassrls noinherit;
 create role world_v2_admission_owner nologin noinherit;
 create role anon nologin;create role authenticated nologin;create role service_role nologin;
 create schema world_v2 authorization fixture_installer;
 grant usage on schema world_v2 to world_v2_admission_owner;
 grant world_v2_admission_owner to fixture_installer with admin true,inherit false,set false;
 create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 alter table world_v2.runtime_admission_publication_permit owner to world_v2_admission_owner;
 alter table world_v2.runtime_admission_publication_revocation owner to world_v2_admission_owner;
 set session authorization fixture_installer;
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.opening_seed(world_id text,seed_id text,seed_fingerprint text,canonical_payload text,payload_storage text,primary key(world_id,seed_fingerprint));
 create table world_v2.opening_seed_payload_manifest(world_id text primary key,canonical_sha256 text,seed_fingerprint text,native_run_id bigint,authorization_manifest_sha256 text,release_manifest_sha256 text);
 create table world_v2.runtime_opening_admission(admission_ref text primary key,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.financial_posting_batch(world_id text,batch_id text,batch_fingerprint text,canonical_payload text,world_version_after bigint,world_version_before bigint,causation_command_id text,event_ids jsonb,sim_time text);
 create table world_v2.command_receipt(world_id text,command_id text,outcome text,transition_id text,world_version_before bigint,world_version_after bigint,event_ids jsonb,sim_time text);
 create table world_v2.command_submission(world_id text,command_id text,country_id text);
 create table world_v2.runtime_read_seat(world_id text);
 create table world_v2.current_commit_authorization(world_id text,auth_subject text,country_id text,office_id text,team_id text,authorization_version int,active bool);
 create function world_v2.canonical_json(value jsonb) returns text language sql immutable as 'select value::text';
 create function world_v2.production_decimal(value jsonb,signed_value boolean default false) returns numeric language sql immutable as 'select 0::numeric';
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'IMMUTABLE';end$$;
`;
try {
  await db.exec(dbSetup);
  console.log('SETUP_OK');
  const graph = () =>
    db
      .query(
        "select g.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles g on g.oid=m.grantor where m.roleid='world_v2_admission_owner'::regrole and m.member='fixture_installer'::regrole order by 1",
      )
      .then((r) => r.rows);
  const baseline = await graph();
  // Synthetic-only initialization; original source functions stay exact.
  const boot =
    "set local createrole_self_grant='';create role fixture_industry_bootstrap nologin noinherit createrole;grant fixture_industry_bootstrap to session_user with set true,inherit false,admin false;set local role fixture_industry_bootstrap;create role world_v2_industry_source_owner nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;grant world_v2_industry_source_owner to session_user with set true,inherit false,admin false;reset role;\n";
  assert.ok(source.includes(reviewOnlySentinel));
  source = source.replace(reviewOnlySentinel, '');
  source = source
    .replace('begin;\n', () => 'begin;\n' + boot)
    .replace(
      scope + grant1 + '\n' + grant2,
      () =>
        'grant world_v2_admission_owner to fixture_installer with set true,inherit false,admin false;set local role world_v2_admission_owner;\n' +
        grant1 +
        '\n' +
        grant2 +
        '\nreset role;revoke world_v2_admission_owner from fixture_installer granted by fixture_installer;',
    );
  console.log(
    'SCOPE_MATCH',
    source.includes('set local role world_v2_admission_owner'),
  );
  source = source.replace(
    /commit;\s*$/,
    () =>
      'set local role fixture_industry_bootstrap;revoke world_v2_industry_source_owner from session_user;reset role;revoke fixture_industry_bootstrap from session_user;drop role fixture_industry_bootstrap;\n',
  );
  compact = compact
    .replace('BEGIN;\n', '')
    .replace(/COMMIT;\s*$/, '')
    .replace("session_user<>'postgres'", "session_user<>'fixture_installer'")
    .replace(
      "TO postgres USING(current_user=''postgres'') WITH CHECK(current_user=''postgres'')",
      "TO fixture_installer USING(current_user=''fixture_installer'') WITH CHECK(current_user=''fixture_installer'')",
    );
  // Actual PostgreSQL execution on isolated test only. No target/source data/release authority.
  console.log('BOOT_MATCH', source.includes('fixture_industry_bootstrap'));
  await db.exec(source + compact + '\nCOMMIT;');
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
      .every((r) => r.owner === 'fixture_installer'),
  );
  const owner = await db.query(
    "select p.prosrc,pg_get_userbyid(p.proowner) owner,p.prosecdef from pg_proc p where p.oid='world_v2.register_postwar_industry_originals(text,text,text,jsonb)'::regprocedure",
  );
  const { createHash } = await import('node:crypto');
  assert.equal(
    createHash('sha256').update(owner.rows[0].prosrc).digest('hex'),
    '428dc0156b77a17e707deedad5ca436a036819aba1c1496adfe54c040d1547d0',
  );
  assert.equal(owner.rows[0].owner, 'world_v2_industry_source_owner');
  assert.equal(owner.rows[0].prosecdef, true);
  const p = await db.query(
    "select not pg_has_role('fixture_installer','world_v2_industry_source_owner','SET') no_owner_set,not pg_has_role('fixture_installer','world_v2_admission_owner','SET') no_admission_set,not has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE') no_create,to_regrole('fixture_industry_bootstrap') is null no_bootstrap,not has_function_privilege('world_v2_industry_source_owner','world_v2.read_industry_compact_opening_country(text,text,text,text,text)','EXECUTE') no_reader_exec,has_function_privilege('world_v2_industry_source_publisher','world_v2.register_postwar_industry_originals(text,text,text,jsonb)','EXECUTE') publisher_exec",
  );
  assert.ok(Object.values(p.rows[0]).every(Boolean));
  console.log(
    'FULL_EXACT_SOURCE_CATALOG_SYNTHETIC_NON_SUPERUSER_RESTORED',
    JSON.stringify(p.rows[0]),
  );
  const review = readFileSync(
    new URL(
      '../../database/proposals/industry-chunked-opening/industry-fresh-catalog-readback-review.sql',
      import.meta.url,
    ),
    'utf8',
  ).replaceAll('postgres', 'fixture_installer');
  await db.exec(review);
  console.log(
    'ORIGINAL_CATALOG_READBACK_PASSED_FIXTURE_OWNER_ONLY_SUBSTITUTION',
  );
} catch (e) {
  console.error('FIXTURE_FAIL', e.message, e.code ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
}
