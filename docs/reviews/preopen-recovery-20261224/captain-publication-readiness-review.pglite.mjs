/** Explicit disposable integration test; requires installed PGlite. No production connection. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import {
  READ_ONLY_CATALOG,
  classifyReadOnlyCatalog,
} from './captain-publication-readiness-review.source.test.mjs';
test('read-only catalogue distinguishes missing, eligible, privileged and owner-member synthetic states', async () => {
  const db = new PGlite();
  const read = async () => {
    const r = await db.exec(READ_ONLY_CATALOG);
    const result = r.find((x) => x.rows.length);
    // PostgreSQL wire types, not just PGlite's decoded JavaScript values.
    assert.deepEqual(
      result.fields.map((field) => [field.name, field.dataTypeID]),
      [
        ['read_only', 16],
        ['exact_routines_present', 23],
        ['login_members', 23],
        ['eligible_login_count', 23],
      ],
    );
    return result.rows[0];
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
