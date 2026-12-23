import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { renderFreshOmoReview } from '../../database/proposals/helpers/render-cb-omo-fresh-owner-review.mjs';
import { renderCentralBankOmoChunked } from '../../database/proposals/helpers/render-central-bank-omo-chunked.mjs';
import { renderProtectedCSourceReview } from '../../database/proposals/helpers/wrap-reviewed-c-source.mjs';
import assert from 'node:assert/strict';
// TEST_ONLY: embedded disposable database, no production connection or secrets.
const load = (name) =>
  readFileSync(new URL('../../' + name, import.meta.url), 'utf8');
const src = load('tests/support/central-bank-omo-chunked-header-pg17.mjs');
const schema = src
  .match(/await admin.query\(`\n create schema world_v2;([\s\S]+?)`\);/)[1]
  .replace(
    'grant usage on schema world_v2 to world_v2_cb_omo_source_owner,fixture_untrusted_login;',
    'grant usage on schema world_v2 to fixture_untrusted_login;',
  );
const db = new PGlite();
try {
  await db.exec(
    `CREATE ROLE fixture_super SUPERUSER LOGIN;SET SESSION AUTHORIZATION fixture_super;ALTER ROLE postgres RENAME TO supabase_admin;CREATE ROLE postgres NOLOGIN CREATEROLE CREATEDB BYPASSRLS NOINHERIT;GRANT CREATE ON DATABASE postgres TO postgres;CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE ROLE fixture_untrusted_login NOLOGIN;CREATE ROLE world_v2_admission_owner NOLOGIN NOINHERIT;SET SESSION AUTHORIZATION supabase_admin;GRANT world_v2_admission_owner TO postgres WITH ADMIN TRUE,INHERIT FALSE,SET FALSE;SET SESSION AUTHORIZATION postgres;CREATE SCHEMA world_v2;${schema}`,
  );
  await db.exec(
    'GRANT USAGE ON SCHEMA world_v2 TO world_v2_admission_owner;SET SESSION AUTHORIZATION supabase_admin;ALTER TABLE world_v2.runtime_admission_publication_permit OWNER TO world_v2_admission_owner;ALTER TABLE world_v2.runtime_admission_publication_revocation OWNER TO world_v2_admission_owner;SET SESSION AUTHORIZATION postgres;',
  );
  // The production admission SELECT policy references seat metadata even if
  // a separate source owner policy allows the row. Preserve both real policies.
  await db.exec(`ALTER TABLE world_v2.current_commit_authorization ADD COLUMN auth_subject uuid, ADD COLUMN country_id text, ADD COLUMN office_id text, ADD COLUMN team_id text, ADD COLUMN active boolean;
   CREATE TABLE world_v2.runtime_read_seat (world_id text, auth_subject uuid, country_id text, office_id text,team_id text,authorization_revision text);
   ALTER TABLE world_v2.opening_seed ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.opening_seed FORCE ROW LEVEL SECURITY;
   ALTER TABLE world_v2.runtime_read_seat ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.runtime_read_seat FORCE ROW LEVEL SECURITY;
   ALTER TABLE world_v2.runtime_opening_admission ENABLE ROW LEVEL SECURITY;ALTER TABLE world_v2.runtime_opening_admission FORCE ROW LEVEL SECURITY;`);
  const binding = load('database/proposals/runtime-read-binding-storage.sql');
  for (const name of [
    'runtime_read_seat_current_subject_select',
    'runtime_opening_admission_current_subject_select',
  ]) {
    const start = binding.indexOf('create policy ' + name + ' '),
      end = binding.indexOf('\n);', start);
    assert.ok(start >= 0 && end >= 0);
    await db.exec(binding.slice(start, end + 3));
  }
  const base = renderCentralBankOmoChunked(
    load('database/proposals/central-bank-omo-custody.sql'),
    load('database/proposals/central-bank-omo-chunked-opening-header.sql'),
  );
  const wrapped = renderProtectedCSourceReview('271-omo', base);
  assert.throws(
    () => renderFreshOmoReview(wrapped + ' '),
    /CB_OMO_EXACT_WRAP_REQUIRED/,
  );
  const reviewed = renderFreshOmoReview(wrapped);
  await assert.rejects(db.exec(reviewed), /REVIEW_ONLY_UNBOUND_CB_OMO/);
  await db.exec('ROLLBACK');
  const only = reviewed.replace(
    "DO $review_only$ BEGIN RAISE EXCEPTION 'REVIEW_ONLY_UNBOUND_CB_OMO';END $review_only$;\n",
    '',
  );
  assert.notEqual(only, reviewed);
  await db.exec('CREATE ROLE world_v2_cb_omo_source_reader NOLOGIN');
  await assert.rejects(db.exec(only), /CB_OMO_FRESH_EXACT_BASELINE/);
  await db.exec('ROLLBACK;DROP ROLE world_v2_cb_omo_source_reader;');
  await db.exec(
    'SET SESSION AUTHORIZATION supabase_admin;ALTER TABLE world_v2.world_writer_lease OWNER TO world_v2_admission_owner;SET SESSION AUTHORIZATION postgres;',
  );
  await assert.rejects(db.exec(only), /CB_OMO_FRESH_EXACT_BASELINE/);
  await db.exec(
    'ROLLBACK;SET SESSION AUTHORIZATION supabase_admin;ALTER TABLE world_v2.world_writer_lease OWNER TO postgres;SET SESSION AUTHORIZATION postgres;',
  );
  console.log('SENTINEL_PARTIAL_ROLE_WRONG_DEPENDENCY_OWNER_REJECTION_PASS');
  await db.exec(only);
  const r = await db.query(
    `select r.rolname,g.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles r on r.oid=m.roleid join pg_roles g on g.oid=m.grantor where m.member='postgres'::regrole and (r.rolname like 'world_v2_cb_omo_source_%' or r.rolname='world_v2_admission_owner') order by r.rolname`,
  );
  assert.equal(r.rows.length, 4);
  assert.ok(
    r.rows.every(
      (x) =>
        x.grantor === 'supabase_admin' &&
        x.admin_option &&
        !x.inherit_option &&
        !x.set_option,
    ),
  );
  const a = await db.query(
    `select count(*)::int n from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='world_v2' and c.relname in ('central_bank_omo_adoption','central_bank_omo_quote_adoption','central_bank_omo_original','central_bank_omo_quote','central_bank_omo_revocation') and c.relowner='world_v2_cb_omo_source_owner'::regrole`,
  );
  assert.equal(a.rows[0].n, 5);
  const b = await db.query(
    `select has_function_privilege('world_v2_cb_omo_source_publisher','world_v2.publish_central_bank_omo_originals(text,text,text)','EXECUTE') as pub,not has_function_privilege('world_v2_cb_omo_source_reader','world_v2.publish_central_bank_omo_originals(text,text,text)','EXECUTE') as no_reader_pub,not has_table_privilege('world_v2_cb_omo_source_owner','world_v2.opening_seed_payload_manifest','SELECT') as no_raw,not has_schema_privilege('world_v2_cb_omo_source_owner','world_v2','CREATE') as no_create, has_column_privilege('world_v2_cb_omo_source_owner','world_v2.runtime_read_seat','world_id','SELECT') and has_column_privilege('world_v2_cb_omo_source_owner','world_v2.runtime_read_seat','auth_subject','SELECT') and not has_table_privilege('world_v2_cb_omo_source_owner','world_v2.runtime_read_seat','SELECT') and not has_column_privilege('world_v2_cb_omo_source_owner','world_v2.runtime_read_seat','team_id','SELECT') and not has_column_privilege('world_v2_cb_omo_source_reader','world_v2.runtime_read_seat','auth_subject','SELECT') and not has_column_privilege('world_v2_cb_omo_source_publisher','world_v2.runtime_read_seat','auth_subject','SELECT') as narrow_seat`,
  );
  assert.deepEqual(b.rows[0], {
    pub: true,
    no_reader_pub: true,
    no_raw: true,
    no_create: true,
    narrow_seat: true,
  });
  console.log(
    'FRESH_THREE_FIXED_ROLE_CATALOG_AND_ADMISSION_SCOPE_RESTORE_PASS',
  );
  const hash = (x) => createHash('sha256').update(x).digest('hex'),
    world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
    seed = 'SEED_POSTWAR_GCU_OPENING_20261029_V1',
    fp =
      'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
    digest = 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',
    replay = JSON.stringify({
      domainRegistryVersion: 'world-v2-registry-1',
      engineVersion: 'world-v2-engine-foundation-1',
      eventSchemaVersion: 'event-v1',
      modelVersion: 'world-v2-foundation-1',
      numericPolicyVersion: 'world-decimal-exact-or-reject-1',
      reducerRegistryVersion: 'v07-reducer-registry-1',
      replaySchemaVersion: 'replay-v1',
      worldSchemaVersion: 'world-v2-schema-1',
    }),
    auth = '1'.repeat(64),
    rel = '2'.repeat(64),
    pn = '3'.repeat(64),
    permit = 'ADMISSION_' + pn.toUpperCase();
  await db.exec(
    'SET SESSION AUTHORIZATION supabase_admin;CREATE ROLE fixture_reader NOLOGIN;CREATE ROLE fixture_publisher NOLOGIN;GRANT world_v2_cb_omo_source_reader TO fixture_reader;GRANT world_v2_cb_omo_source_publisher TO fixture_publisher;SET SESSION AUTHORIZATION postgres;',
  );
  await db.query(
    "insert into world_v2.opening_seed values($1,$2,$3,'CHUNKED',null,$4,0)",
    [world, seed, fp, replay],
  );
  await db.query(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2,$3,$4,125315740,60,$5,$6,10)',
    [world, fp, digest, hash(replay), auth, rel],
  );
  await db.query(
    'insert into world_v2.opening_seed_simulation_source values($1,$2,$3,$4,10)',
    [world, fp, auth, rel],
  );
  await db.query(
    "insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,'MODEL_TEST',$5,clock_timestamp())",
    [world, permit, seed, fp, replay],
  );
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  await db.query(
    "insert into world_v2.runtime_admission_publication_permit values('TEST_AUTH',$1,$2,$3,$4,'MODEL_TEST',$5,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour')",
    [pn, world, seed, fp, replay],
  );
  const original = JSON.stringify({
      schemaVersion: 'central-bank-omo-original-v1',
      worldId: world,
      countryId: 'COUNTRY_01',
      seedFingerprint: fp,
      sourceRef: 'TEST_OMO_SOURCE',
      sourceRevision: '1',
      domesticTreasuryRef: 'TEST_TREASURY',
    }),
    quote = JSON.stringify({
      quoteRef: 'TEST_QUOTE',
      sourceRef: 'TEST_OMO_SOURCE',
      issuerRef: 'TEST_TREASURY',
      worldVersion: '0',
      validAtSimTime: '0',
      securityRef: 'TEST_SECURITY',
      batchRef: 'TEST_BATCH',
    }),
    ref = 'TEST_ADOPTION';
  await db.query(
    "insert into world_v2.central_bank_omo_adoption values($1,$2,'COUNTRY_01',$3,$4,$5,'1','TEST_ISSUER','TEST_CUSTODIAN','TEST_OMO_SOURCE','1','TEST_ONLY',$6,$7)",
    [ref, world, seed, fp, permit, auth, hash(original)],
  );
  await db.query(
    "insert into world_v2.central_bank_omo_quote_adoption values($1,'TEST_QUOTE',$2,$3)",
    [ref, hash(quote), auth],
  );
  await db.exec('SET SESSION AUTHORIZATION fixture_publisher');
  await db.query(
    'select world_v2.publish_central_bank_omo_originals($1,$2,$3)',
    [ref, original, quote],
  );
  await db.query(
    'select world_v2.publish_central_bank_omo_originals($1,$2,$3)',
    [ref, original, quote],
  );
  await assert.rejects(
    db.query(
      'select * from world_v2.lock_central_bank_omo_startup_header($1,$2)',
      [world, 'COUNTRY_01'],
    ),
    (e) => e.code === '42501',
  );
  await db.exec('SET SESSION AUTHORIZATION fixture_reader');
  const header = await db.query(
    'select * from world_v2.lock_central_bank_omo_startup_header($1,$2)',
    [world, 'COUNTRY_01'],
  );
  assert.equal(header.rows.length, 1);
  assert.equal(header.rows[0].canonical_seed_sha256, digest);
  await assert.rejects(
    db.query('select world_v2.publish_central_bank_omo_originals($1,$2,$3)', [
      ref,
      original,
      quote,
    ]),
    (e) => e.code === '42501',
  );
  await assert.rejects(
    db.query('select * from world_v2.opening_seed_payload_manifest'),
    (e) => e.code === '42501',
  );
  await db.exec('SET SESSION AUTHORIZATION supabase_admin');
  const bytes = await db.query(
    'select original_text,canonical_seed_sha256 from world_v2.central_bank_omo_original where adoption_ref=$1',
    [ref],
  );
  assert.deepEqual(bytes.rows, [
    { original_text: original, canonical_seed_sha256: digest },
  ]);
  console.log(
    'TEST_ONLY_CHUNKED_EXACT_SOURCE_BYTES_IDEMPOTENT_AND_ROLE_DENIAL_PASS',
  );
} catch (e) {
  console.log('ERROR', e.code, e.message, e.detail ?? '');
  process.exitCode = 1;
} finally {
  await db.close();
}
