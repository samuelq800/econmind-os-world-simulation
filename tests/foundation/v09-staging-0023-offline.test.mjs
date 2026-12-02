// Dedicated staging stays closed. This audit owns one in-memory database.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { historicalWorldOnlyMigrations } from '../../scripts/migration-policy.mjs';
import { assertV09StagingMigrationAllowlist } from '../../scripts/v09-staging-evidence-policy.mjs';

const root = new URL('../../', import.meta.url);
const manifest = JSON.parse(
  await readFile(new URL('database/migrations/manifest.json', root), 'utf8'),
);
const chain = historicalWorldOnlyMigrations(manifest.migrations);
const prefix = chain.slice(0, -1);
const suffix = chain.at(-1);

async function verifiedSql(migration) {
  const bytes = await readFile(new URL(migration.path, root));
  assert.equal(
    createHash('sha256').update(bytes).digest('hex'),
    migration.sha256,
  );
  return bytes.toString('utf8');
}

async function functions(db) {
  return (
    await db.query(`select p.oid::text as oid, p.proname,
      pg_get_function_identity_arguments(p.oid) as args,
      pg_get_userbyid(p.proowner) as owner, p.proacl::text as acl, p.prosecdef,
      exists(select 1 from aclexplode(coalesce(p.proacl, acldefault('f',p.proowner))) a
        where a.grantee=0 and a.privilege_type='EXECUTE') as public_execute
    from pg_proc p where p.pronamespace='world_v2'::regnamespace
    order by p.oid`)
  ).rows;
}

async function postingObjects(db) {
  const result =
    await db.query(`select 'index' as kind, indexrelid::text as oid,
      pg_get_indexdef(indexrelid) as definition from pg_index
      where indrelid='world_v2.inventory_posting'::regclass
    union all select 'constraint', oid::text, pg_get_constraintdef(oid)
      from pg_constraint where conrelid='world_v2.inventory_posting'::regclass
    union all select 'trigger', oid::text, pg_get_triggerdef(oid)
      from pg_trigger where tgrelid='world_v2.inventory_posting'::regclass
    order by kind, oid`);
  return result.rows;
}

test('offline 0023 scope, validator identity and transactional rollback', async (t) => {
  assert.equal(suffix.release_order, 23);
  assert.equal(
    suffix.sha256,
    '0e1ec372429164acb94f9b9588beac75fbf984f5a41413af13715e28a4e94a36',
  );
  assert.equal(prefix.length, 21);
  assertV09StagingMigrationAllowlist(prefix);
  assert.throws(
    () => assertV09StagingMigrationAllowlist(chain),
    /NOT_REVIEWED/u,
  );
  const db = new PGlite();
  try {
    // 0020's historical role creation is confined to this WASM process.
    for (const migration of prefix) await db.exec(await verifiedSql(migration));
    await db.exec('revoke all on all functions in schema world_v2 from public');
    const before = await functions(db);
    const beforePosting = await postingObjects(db);
    const old = before.find(
      (row) => row.proname === 'validate_inventory_posting_payload',
    );
    assert.ok(old);
    const roles = async () =>
      (
        await db.query(
          'select oid::text, rolname from pg_roles order by rolname',
        )
      ).rows;
    const beforeRoles = await roles();
    await db.exec('begin');
    await db.exec(await verifiedSql(suffix));
    const after = await functions(db);
    const retained = after.find((row) => row.oid === old.oid);
    assert.deepEqual(retained, {
      ...old,
      proname: 'validate_inventory_movement_payload_v1',
    });
    const added = after.filter(
      (row) => !before.some((prior) => prior.oid === row.oid),
    );
    assert.equal(added.length, 10);
    assert.ok(added.every((row) => row.owner === old.owner && !row.prosecdef));
    assert.deepEqual(await roles(), beforeRoles);
    t.diagnostic(
      `new functions with default PUBLIC EXECUTE: ${added.filter((row) => row.public_execute).length}/${added.length}`,
    );
    await db.exec('rollback');
    assert.deepEqual(await functions(db), before);
    assert.deepEqual(await postingObjects(db), beforePosting);
    assert.deepEqual(await roles(), beforeRoles);
  } finally {
    await db.close();
  }
});
