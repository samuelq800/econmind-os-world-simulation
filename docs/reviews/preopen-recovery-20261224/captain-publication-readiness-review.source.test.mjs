/** Read-only Captain post-custody publication prerequisite evidence. No production writer or authority. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
export const READ_ONLY_CATALOG =
  "BEGIN READ ONLY;\nWITH role_ref AS (SELECT oid FROM pg_roles WHERE rolname='world_v2_admission_release'),\nowner_ref AS (SELECT oid FROM pg_roles WHERE rolname='world_v2_captain_source_owner'),\nexpected(sig) AS (VALUES ('world_v2.register_captain_source_publication(text,text)'),('world_v2.publish_captain_operating_source(text,text)'),('world_v2.read_captain_new_scenario_opening_scope(text,text,text)'),('world_v2.read_captain_opening_publication_readback(text,text,text,text)')),\ncandidates AS (SELECT r.oid, NOT(r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication) AS non_privileged, pg_has_role(r.oid,role_ref.oid,'MEMBER') AS member, pg_has_role(r.oid,role_ref.oid,'SET') AS can_set, EXISTS(SELECT FROM owner_ref o WHERE pg_has_role(r.oid,o.oid,'MEMBER')) AS owner_member FROM pg_roles r CROSS JOIN role_ref WHERE r.rolcanlogin)\nSELECT current_setting('transaction_read_only')='on' AS read_only,\n(SELECT count(*) FROM expected WHERE to_regprocedure(sig) IS NOT NULL) AS exact_routines_present,\n(SELECT count(*) FROM candidates WHERE member) AS login_members,\n(SELECT count(*) FROM candidates WHERE member AND can_set AND non_privileged AND NOT owner_member) AS eligible_login_count;\nROLLBACK;\n";
export function classifyReadOnlyCatalog(row) {
  const expected = [
    'eligible_login_count',
    'exact_routines_present',
    'login_members',
    'read_only',
  ];
  if (
    !row ||
    Object.keys(row).sort().join('|') !== expected.join('|') ||
    row.read_only !== true
  ) {
    throw new Error('CAPTAIN_READ_ONLY_CATALOG_REQUIRED');
  }
  for (const k of expected.slice(0, 3))
    if (!Number.isSafeInteger(row[k]) || row[k] < 0)
      throw new Error('CAPTAIN_CATALOG_COUNT');
  if (
    row.exact_routines_present > 4 ||
    row.eligible_login_count > row.login_members
  )
    throw new Error('CAPTAIN_CATALOG_COUNT');
  return Object.freeze({
    prerequisitesPresent:
      row.exact_routines_present === 4 && row.eligible_login_count > 0,
    authority: 'NONE',
    canPublish: false,
    canStart: false,
  });
}
test('read-only catalogue distinguishes missing, eligible, privileged and owner-member synthetic states', async () => {
  const db = new PGlite();
  const read = async () => {
    const r = await db.exec(READ_ONLY_CATALOG);
    return r.find((x) => x.rows.length).rows[0];
  };
  try {
    await db.exec(
      'CREATE ROLE world_v2_admission_release NOLOGIN; CREATE ROLE world_v2_captain_source_owner NOLOGIN; CREATE SCHEMA world_v2;',
    );
    assert.equal(
      classifyReadOnlyCatalog(await read()).prerequisitesPresent,
      false,
    );
    await db.exec(
      "CREATE ROLE fixture_captain_eligible LOGIN NOSUPERUSER NOCREATEROLE NOCREATEDB NOREPLICATION NOBYPASSRLS; GRANT world_v2_admission_release TO fixture_captain_eligible WITH SET TRUE; CREATE FUNCTION world_v2.register_captain_source_publication(text,text) RETURNS int LANGUAGE sql AS 'SELECT 1'; CREATE FUNCTION world_v2.publish_captain_operating_source(text,text) RETURNS int LANGUAGE sql AS 'SELECT 1'; CREATE FUNCTION world_v2.read_captain_new_scenario_opening_scope(text,text,text) RETURNS int LANGUAGE sql AS 'SELECT 1'; CREATE FUNCTION world_v2.read_captain_opening_publication_readback(text,text,text,text) RETURNS int LANGUAGE sql AS 'SELECT 1';",
    );
    assert.deepEqual(classifyReadOnlyCatalog(await read()), {
      prerequisitesPresent: true,
      authority: 'NONE',
      canPublish: false,
      canStart: false,
    });
    await db.exec('ALTER ROLE fixture_captain_eligible CREATEROLE;');
    assert.equal(
      classifyReadOnlyCatalog(await read()).prerequisitesPresent,
      false,
    );
    await db.exec(
      'ALTER ROLE fixture_captain_eligible NOCREATEROLE; GRANT world_v2_captain_source_owner TO fixture_captain_eligible;',
    );
    assert.equal(
      classifyReadOnlyCatalog(await read()).prerequisitesPresent,
      false,
    );
  } finally {
    await db.close();
  }
});
test('malformed or non-read-only evidence cannot be accepted', () => {
  assert.throws(
    () =>
      classifyReadOnlyCatalog({
        read_only: false,
        eligible_login_count: 1,
        exact_routines_present: 4,
        login_members: 1,
      }),
    /READ_ONLY/,
  );
  assert.throws(
    () =>
      classifyReadOnlyCatalog({
        read_only: true,
        eligible_login_count: 2,
        exact_routines_present: 4,
        login_members: 1,
      }),
    /COUNT/,
  );
  assert.throws(
    () =>
      classifyReadOnlyCatalog({
        read_only: true,
        eligible_login_count: 1,
        exact_routines_present: 4,
        login_members: 1,
        canPublish: true,
      }),
    /READ_ONLY/,
  );
});
