/** Two existing fixed additive proposals needed by the registered publisher.
 * TEST_ONLY owned clone; never the production publication path. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { PoolClient } from 'pg';

const pins = [
  [
    'postwar-office-current-bundle',
    '9716d52103a5c63200036ccc5b5da9c912ac2f3ba5bbf6b17d5e33b597e92955',
  ],
  [
    'postwar-current-countries-bundle',
    'e52ae17a39230a9bca26b8f6d90d373e57eb09650b3f5838a295b01d3214a9a1',
  ],
] as const;
export async function installRetainedCurrentBundles(
  client: Pick<PoolClient, 'query'>,
  root: string,
) {
  const sources = await Promise.all(
    pins.map(async ([name, hash]) => {
      const sql = await readFile(
        path.join(root, 'database/proposals', name + '.sql'),
        'utf8',
      );
      assert.equal(createHash('sha256').update(sql).digest('hex'), hash);
      assert.equal((sql.match(/^begin;$/gmu) ?? []).length, 1);
      assert.equal((sql.match(/^commit;$/gmu) ?? []).length, 1);
      return {
        name,
        sha256: hash,
        sql: sql.replace(/^begin;$/mu, '').replace(/^commit;$/mu, ''),
      };
    }),
  );
  const catalog = async () =>
    (
      await client.query(
        "select p.oid::text as oid,to_jsonb(p) as metadata from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='world_v2' order by p.oid",
      )
    ).rows;
  const roles = async () =>
    (
      await client.query(
        'select to_jsonb(r) as metadata from pg_roles r order by rolname',
      )
    ).rows;
  const schema = async () =>
    (
      await client.query(
        "select to_jsonb(n) as metadata from pg_namespace n where n.nspname='world_v2'",
      )
    ).rows;
  const declared = new Set(
    sources.flatMap((s) =>
      [...s.sql.matchAll(/create function world_v2\.([a-z_]+)/gu)].map(
        (m) => m[1],
      ),
    ),
  );
  const dependencies = [
    ...new Set(
      sources.flatMap((s) =>
        [...s.sql.matchAll(/world_v2\.([a-z_]+)\(/gu)].map((m) => m[1]!),
      ),
    ),
  ].filter((name) => !declared.has(name));
  const present = (
    await client.query(
      "select distinct p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='world_v2' and p.proname=any($1::text[])",
      [dependencies],
    )
  ).rows.map((r) => r.proname);
  assert.deepEqual(
    dependencies.filter((name) => !present.includes(name)),
    [],
    'FIXED_BUNDLE_RUNTIME_DEPENDENCIES_REQUIRED',
  );
  const before = await catalog(),
    beforeRoles = await roles(),
    beforeSchema = await schema();
  await client.query('begin');
  try {
    const absent = (
      await client.query(
        "select to_regtype('world_v2.postwar_current_verified_prefix') as prefix,to_regprocedure('world_v2.publish_postwar_current_countries_bundle(text,jsonb)') as countries",
      )
    ).rows;
    assert.deepEqual(
      absent,
      [{ prefix: null, countries: null }],
      'BUNDLE_INSTALL_REQUIRES_ABSENT_FIXED_OBJECTS',
    );
    for (const source of sources) await client.query(source.sql);
    const after = await catalog();
    for (const old of before)
      assert.deepEqual(
        after.find((r) => r.oid === old.oid),
        old,
        'EXISTING_FUNCTION_OID_BODY_OWNER_ACL_UNCHANGED',
      );
    assert.deepEqual(await roles(), beforeRoles, 'ROLE_ATTRIBUTES_UNCHANGED');
    assert.deepEqual(await schema(), beforeSchema, 'SCHEMA_ACL_UNCHANGED');
    const added = after.filter((r) => !before.some((old) => old.oid === r.oid));
    assert.equal(added.length, 8);
    for (const fn of added) {
      const permissions = (
        await client.query(
          "select pg_get_userbyid(p.proowner) as owner,p.prosecdef,p.proconfig, exists(select 1 from aclexplode(p.proacl) a where a.grantee=0) as public_access,has_function_privilege('world_v2_postwar_projection_reader',p.oid,'EXECUTE') as reader_access,has_function_privilege('world_v2_postwar_projection_publisher',p.oid,'EXECUTE') as publisher_access,p.proname from pg_proc p where p.oid=$1::oid",
          [fn.oid],
        )
      ).rows[0]!;
      assert.equal(permissions.owner, 'world_v2_postwar_projection_owner');
      assert.equal(permissions.prosecdef, true);
      assert.deepEqual(permissions.proconfig, ['search_path=pg_catalog']);
      assert.equal(permissions.public_access, false);
      assert.equal(permissions.reader_access, false);
      assert.equal(
        permissions.publisher_access,
        [
          'publish_postwar_office_current_bundle',
          'publish_postwar_current_countries_bundle',
        ].includes(permissions.proname),
      );
    }
    await client.query('commit');
    assert.deepEqual(await catalog(), after, 'COMMITTED_CATALOG_READBACK');
    return {
      status: 'COMMITTED_AND_READ_BACK',
      entries: sources.map(({ name, sha256 }) => ({
        name,
        sha256,
        status: 'DDL_COMMITTED',
      })),
      preservedExistingFunctions: before.length,
      addedFunctions: added,
    };
  } catch (error) {
    await client.query('rollback');
    throw error;
  }
}
