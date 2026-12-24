import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { renderCaptainFreshReview } from '../../database/proposals/helpers/render-captain-fresh-owner-review.mjs';
import assert from 'node:assert/strict';
// TEST_ONLY: embedded disposable non-superuser PostgreSQL, no external connection.
const load = (name) =>
  readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
const src = load('tests/world-core/postwar-captain-source-publication.test.ts');
const schema = src.match(
  /await db.exec\(`create schema world_v2;([\s\S]+?)`\);/,
)[1];
const db = new PGlite();
try {
  await db.exec(
    `CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;CREATE ROLE postgres NOLOGIN CREATEROLE CREATEDB BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE ROLE world_v2_admission_owner NOLOGIN NOINHERIT;SET SESSION AUTHORIZATION supabase_admin;GRANT world_v2_admission_owner TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;SET SESSION AUTHORIZATION postgres;CREATE SCHEMA world_v2;${schema}`,
  );
  await db.exec(
    'GRANT USAGE ON SCHEMA world_v2 TO world_v2_admission_owner,world_v2_admission_release;SET SESSION AUTHORIZATION supabase_admin;ALTER TABLE world_v2.runtime_admission_publication_permit OWNER TO world_v2_admission_owner;ALTER TABLE world_v2.runtime_admission_publication_revocation OWNER TO world_v2_admission_owner;SET SESSION AUTHORIZATION postgres;',
  );
  await db.exec(
    'alter table world_v2.opening_seed enable row level security;alter table world_v2.opening_seed force row level security;alter table world_v2.runtime_opening_admission enable row level security;alter table world_v2.runtime_opening_admission force row level security;alter table world_v2.runtime_read_seat enable row level security;alter table world_v2.runtime_read_seat force row level security',
  );
  const binding = load('database/proposals/runtime-read-binding-storage.sql');
  for (const name of [
    'runtime_read_seat_current_subject_select',
    'runtime_opening_admission_current_subject_select',
  ]) {
    let a = binding.indexOf('create policy ' + name + ' '),
      b = binding.indexOf('\n);', a);
    assert(a >= 0 && b >= 0);
    await db.exec(binding.slice(a, b + 3));
  }
  const base = load('database/proposals/captain-operating-custody.sql'),
    publication = load(
      'database/proposals/postwar-captain-source-publication.sql',
    );
  assert.throws(
    () => renderCaptainFreshReview(base + ' ', publication),
    /CAPTAIN_EXACT_SOURCE/,
  );
  const sql = renderCaptainFreshReview(base, publication);
  await assert.rejects(db.exec(sql), /REVIEW_ONLY_UNBOUND_CAPTAIN/);
  await db.exec('ROLLBACK');
  const only = sql.replace(
    "DO $review_only$ BEGIN RAISE EXCEPTION 'REVIEW_ONLY_UNBOUND_CAPTAIN';END $review_only$;\n",
    '',
  );
  await db.exec('CREATE ROLE world_v2_captain_source_reader NOLOGIN');
  await assert.rejects(db.exec(only), /CAPTAIN_FRESH_EXACT_BASELINE/);
  await db.exec('ROLLBACK;DROP ROLE world_v2_captain_source_reader;');
  await db.exec(only);
  const r = await db.query(
    "select r.rolname,g.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles r on r.oid=m.roleid join pg_roles g on g.oid=m.grantor where m.member='postgres'::regrole and r.rolname in ('world_v2_captain_source_owner','world_v2_captain_source_reader','world_v2_admission_owner')",
  );
  assert.equal(r.rows.length, 3);
  assert(
    r.rows.every(
      (x) =>
        x.grantor === 'supabase_admin' &&
        x.admin_option &&
        !x.inherit_option &&
        !x.set_option,
    ),
  );
  const a = await db.query(
    "select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and relname in ('captain_operating_source_adoption','captain_operating_original','captain_operating_source_revocation','captain_source_publication_registry') and relowner='world_v2_captain_source_owner'::regrole",
  );
  assert.equal(a.rows[0].n, 4);
  const b = await db.query(
    "select has_function_privilege('world_v2_admission_release','world_v2.register_captain_source_publication(text,text)','EXECUTE') as rel,not has_function_privilege('world_v2_captain_source_reader','world_v2.register_captain_source_publication(text,text)','EXECUTE') as reader_denied,not has_schema_privilege('world_v2_captain_source_owner','world_v2','CREATE') as no_create,not exists(select from pg_roles where rolname='world_v2_captain_source_publisher') as no_fake_role",
  );
  assert.deepEqual(b.rows[0], {
    rel: true,
    reader_denied: true,
    no_create: true,
    no_fake_role: true,
  });
  console.log(
    'CAPTAIN_FRESH_TWO_NOLOGIN_REAL_ADMISSION_OWNER_GRAPH_CATALOG_AND_ACL_PASS',
  );
} catch (e) {
  console.log('ERROR', e.code, e.message, e.detail ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
}
