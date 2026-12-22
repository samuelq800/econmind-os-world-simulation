// Disposable native PG17 only. No environment credentials or production access.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { renderLegacyInventoryReplacement } from '../../database/proposals/helpers/render-legacy-inventory-replacement.mjs';
import { renderLegacyOwnerReplacement } from '../../database/proposals/helpers/render-legacy-owner-replacement.mjs';
const port = Number(process.env.FIXTURE_PORT);
assert.equal(port, 55494);
const make = (user) =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database: 'postgres',
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
const boot = make('supabase_admin'),
  db = make('postgres');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const specs = [
  [
    'finance-policy',
    'database/proposals/finance-budget-custody.sql',
    'publish_finance_budget_policy',
    'world_v2_finance_budget_source_owner',
    'text,text,text,text,text,text',
  ],
  [
    'social-single',
    'database/proposals/social-operating-custody.sql',
    'register_social_operating_source',
    'world_v2_social_source_owner',
    'text,text',
  ],
  [
    'social-world',
    'database/proposals/social-operating-custody.sql',
    'register_social_operating_source_world',
    'world_v2_social_source_owner',
    'text',
  ],
];
const stripBody = (row) =>
  Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'prosrc'));
const inputs = {};
await boot.connect();
try {
  const status = (
    await boot.query(
      "select current_setting('cluster_name') n,version() v,current_user u",
    )
  ).rows[0];
  assert.equal(status.n, 'econmind_legacy_owner_disposable');
  assert.match(status.v, /PostgreSQL 17\./);
  assert.equal(status.u, 'supabase_admin');
  await boot.query(`create role postgres login superuser createrole bypassrls password 'fixture-only-password';
 create role anon;create role authenticated;create role service_role;
 create role world_v2_finance_budget_source_owner nologin;
 create role world_v2_social_source_owner nologin;
 create role fixture_existing_publisher nologin;
 grant world_v2_finance_budget_source_owner,world_v2_social_source_owner to postgres with admin true,inherit false,set false;
 create schema world_v2 authorization postgres;`);
  await db.connect();
  await db.query(`create table world_v2.opening_seed(world_id text,seed_fingerprint text,seed_id text,payload_storage text,canonical_payload text);
 create table world_v2.runtime_opening_admission(admission_ref text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.finance_budget_policy_original(policy_ref text,world_id text,country_id text,envelope_ref text,period_ref text,seed_fingerprint text,admission_ref text,issuer_ref text,policy_text text,policy_sha256 text,normative_sha256 text);
 create table world_v2.social_operating_source_registration(world_id text,country_id text,registration_ref text,seed_fingerprint text,source_id text,source_payload_hash text,admission_ref text,issuer_role text);
 grant usage on schema world_v2 to world_v2_finance_budget_source_owner,world_v2_social_source_owner,fixture_existing_publisher;`);
  for (const [kind, path, name, owner, args] of specs) {
    const src = await readFile(
      new URL('../../' + path, import.meta.url),
      'utf8',
    );
    const a = src.indexOf('create function world_v2.' + name + '('),
      b = src.indexOf('$$', a),
      e = src.indexOf('$$;', b + 2);
    assert.ok(a >= 0 && b > a && e > b);
    const body = src.slice(b + 2, e);
    inputs[kind] = { body, reviewedOriginalBodySha256: sha(body) };
    await db.query(src.slice(a, e + 3));
    await db.query(`alter function world_v2.${name}(${args}) owner to ${owner};
    revoke all on function world_v2.${name}(${args}) from public;
    grant execute on function world_v2.${name}(${args}) to fixture_existing_publisher;`);
  }
  await boot.query('alter role postgres nosuperuser');
  const cat = async () =>
    (
      await db.query(
        "select proname,proowner::text,proacl::text,proconfig::text,prosecdef,oid::text,prosrc from pg_proc where pronamespace='world_v2'::regnamespace order by proname",
      )
    ).rows;
  const graph = async () =>
    (
      await db.query(
        "select roleid::text,member::text,grantor::text,admin_option,inherit_option,set_option from pg_auth_members where member='postgres'::regrole and roleid in ('world_v2_finance_budget_source_owner'::regrole,'world_v2_social_source_owner'::regrole) order by roleid,grantor",
      )
    ).rows;
  const before = await cat(),
    beforeGraph = await graph();
  assert.equal(beforeGraph.length, 2);
  assert.ok(
    beforeGraph.every(
      (x) => x.admin_option && !x.inherit_option && !x.set_option,
    ),
  );
  const sql = renderLegacyOwnerReplacement(inputs);
  await db.query('begin');
  await assert.rejects(
    db.query(
      sql.replace(
        inputs['social-world'].reviewedOriginalBodySha256,
        'f'.repeat(64),
      ),
    ),
    /EXACT_BODY_REQUIRED/,
  );
  await db.query('rollback');
  assert.deepEqual(await cat(), before);
  assert.deepEqual(await graph(), beforeGraph);
  await db.query('begin');
  await db.query(sql);
  await db.query('commit');
  const after = await cat();
  assert.equal(after.length, 3);
  assert.deepEqual(after.map(stripBody), before.map(stripBody));
  assert.ok(after.every((x) => x.prosrc.includes("payload_storage='CHUNKED'")));
  assert.deepEqual(await graph(), beforeGraph);
  const perms = (
    await db.query(
      "select r.rolsuper,r.rolbypassrls,r.rolcreaterole,has_schema_privilege('world_v2_finance_budget_source_owner','world_v2','CREATE') finance_create,has_schema_privilege('world_v2_social_source_owner','world_v2','CREATE') social_create from pg_roles r where rolname='postgres'",
    )
  ).rows[0];
  assert.deepEqual(perms, {
    rolsuper: false,
    rolbypassrls: true,
    rolcreaterole: true,
    finance_create: false,
    social_create: false,
  });
  await db.query('create table world_v2.inventory_posting(world_id text);');
  const invSpecs = [
    [
      'database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      'validate_authoritative_posting_payload',
    ],
    [
      'database/migrations/artifacts/0023_world_v2_production_consumption_posting.sql',
      'validate_inventory_posting_payload',
    ],
    [
      'database/migrations/artifacts/0023_world_v2_production_consumption_posting.sql',
      'validate_inventory_production_payload',
    ],
  ];
  const invBodies = [];
  for (const [path, name] of invSpecs) {
    const src = await readFile(
      new URL('../../' + path, import.meta.url),
      'utf8',
    );
    const marker = 'function world_v2.' + name + '(';
    const starts = ['create ' + marker, 'create or replace ' + marker]
      .map((x) => src.indexOf(x))
      .filter((x) => x >= 0);
    assert.equal(starts.length, 1);
    const a = src.indexOf(marker, starts[0]),
      b = src.indexOf('$$', a),
      e = src.indexOf('$$;', b + 2);
    assert.ok(a >= 0 && b > a && e > b);
    invBodies.push(src.slice(b + 2, e));
    await db.query('create ' + src.slice(a, e + 3));
  }
  const invSql = renderLegacyInventoryReplacement({
    body: invBodies[2],
    reviewedOriginalBodySha256: sha(invBodies[2]),
    postingBodySha256: sha(invBodies[1]),
    triggerBodySha256: sha(invBodies[0]),
  });
  const beforeInv = await cat();
  await db.query(
    'begin;grant insert on world_v2.inventory_posting to fixture_existing_publisher',
  );
  await assert.rejects(db.query(invSql), /UNREVIEWED_WRITER/);
  await db.query('rollback');
  assert.deepEqual(await cat(), beforeInv);
  await db.query('begin');
  await db.query(invSql);
  await db.query('commit');
  const afterInv = await cat();
  assert.deepEqual(afterInv.map(stripBody), beforeInv.map(stripBody));
  assert.equal(
    afterInv.filter((x, i) => x.prosrc !== beforeInv[i].prosrc).length,
    1,
  );
  assert.match(
    afterInv.find((x) => x.proname === 'validate_inventory_production_payload')
      .prosrc,
    /opening_inventory_batch_exists_v2/,
  );
  console.log(
    'TEST_ONLY_PG17_LEGACY_INVENTORY_INVOKER_CHAIN_NO_NEW_GRANT_PASS',
  );
  console.log(
    'TEST_ONLY_PG17_LEGACY_ORIGINAL_OWNER_EXACT_BODY_ACL_ROLLBACK_COMMIT_PASS',
  );
} finally {
  await db.end().catch(() => {});
  await boot.end();
}
