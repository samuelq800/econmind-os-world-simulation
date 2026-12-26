import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Source binding only: this file cannot install, publish or start anything.
const pinned = Object.freeze({
  'postwar-complete-inventory-chunked-capsule-v2.sql':
    '35fc0e69ddebf86b25196157a446f2a87a456471',
  'postwar-complete-inventory-chunked-reader-v2.sql':
    '03f8b47559bcf314f329cd312da935edb3dd1e1b',
  'postwar-complete-inventory-historical-reader-v2.sql':
    'ef47ae6a95807d6d07b08f9f46646b80ccac5529',
  'postwar-physical-historical-noninventory-v2.sql':
    '40062367d0eb8c6070da9b7f57d7a17a9be88081',
});
const bodies = Object.freeze({
  fence: [
    'world_v2.lock_postwar_source_revocation_fences(text)',
    '7f2bbc3f64171012d39c1401fa708d24199924fa942725413482efaae0a13d5b',
  ],
  h0: [
    'world_v2.read_postwar_office_projection_v1_page(text,text,text,integer,integer,text)',
    '85ffa7d644035c5767f4903d287ce912fe22c3d4408f301c1cf1baeb95f19d7e',
  ],
  historical: [
    'world_v2.read_postwar_inventory_provenance_v2_page(text,text,text,integer,integer,text)',
    'fe387b89086f48a139cb9817e9ec386381478d2c43234910d31101caa8fac661',
  ],
  physical: [
    'world_v2.read_postwar_physical_opening_facts_page(text,text,text,integer,integer,text)',
    'aeb47793d15e073373a31949b52d04a3ca7fbe96215321ac503bc5dca8bec547',
  ],
});
const capsule = [
  'world_v2.complete_inventory_v2_pin(text)',
  'world_v2.complete_inventory_v2_parent(text,text,text,text,text,text,text,integer)',
  'world_v2.publish_complete_inventory_v2(text,text,jsonb)',
  'world_v2.read_complete_inventory_v2(text,text,text)',
];
const blob = (b) =>
  createHash('sha1')
    .update('blob ' + b.length + '\0')
    .update(b)
    .digest('hex');
const check = (sig, sha) =>
  `exists(select from pg_catalog.pg_proc p where p.oid=to_regprocedure('${sig}') and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='${sha}')`;
export const inventoryStageReadOnlySql = `BEGIN READ ONLY;
SELECT current_setting('transaction_read_only')='on' AS read_only,
  exists(select from world_v2.world_head where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' and world_version=0 and event_sequence=0) AS h0,
  EXISTS (
    SELECT FROM pg_catalog.pg_proc p
    JOIN pg_catalog.pg_roles r ON r.rolname='world_v2_postwar_projection_owner'
    WHERE p.oid=to_regprocedure('${bodies.fence[0]}')
      AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='${bodies.fence[1]}'
      AND pg_get_userbyid(p.proowner)='world_v2_revocation_fence_owner'
      AND p.prosecdef
      AND p.proconfig=ARRAY['search_path=pg_catalog']::text[]
      AND has_function_privilege(r.oid,p.oid,'EXECUTE')
  ) AS fence_exact,
  to_regclass('world_v2.postwar_complete_inventory_capsule_v2') IS NOT NULL AS capsule_present,
  (select count(*)::integer from (values ${capsule.map((s) => `('${s}')`).join(',')}) as f(signature) where to_regprocedure(f.signature) is not null) AS capsule_routine_count,
  ${check(...bodies.h0)} AS h0_reader_exact,
  ${check(...bodies.historical)} AS historical_reader_exact,
  ${check(...bodies.physical)} AS physical_reader_exact;
ROLLBACK;`;

// Catalog presence is not publication proof. Never emit execution authority.
export function classifyInventoryStage(r) {
  const fields = [
    'read_only',
    'h0',
    'fence_exact',
    'capsule_present',
    'h0_reader_exact',
    'historical_reader_exact',
    'physical_reader_exact',
  ];
  if (
    !r ||
    !fields.every((k) => typeof r[k] === 'boolean') ||
    !Number.isInteger(r.capsule_routine_count) ||
    r.capsule_routine_count < 0 ||
    r.capsule_routine_count > 4
  )
    throw Error('CATALOG_SHAPE');
  if (!r.read_only) throw Error('READ_ONLY_REQUIRED');
  let next = 'INDEPENDENT_PUBLICATION_AND_RUNTIME_READBACK_REQUIRED';
  if (!r.h0) next = 'H0_NOT_CONFIRMED';
  else if (!r.fence_exact) next = 'FENCE_PROTECTED_REVIEW_REQUIRED';
  else if (!r.capsule_present || r.capsule_routine_count !== 4)
    next = 'CAPSULE_PROTECTED_REVIEW_REQUIRED';
  else if (
    !r.h0_reader_exact ||
    !r.historical_reader_exact ||
    !r.physical_reader_exact
  )
    next = 'CAPSULE_70_COUNTRY_READBACK_AND_ORDERED_READER_REVIEW_REQUIRED';
  return Object.freeze({
    next,
    catalogOnly: true,
    canInstall: false,
    canPublish: false,
    canStart: false,
  });
}
test('four exact reviewed source blobs retain their direct-execution sentinels', () => {
  for (const [name, sha] of Object.entries(pinned)) {
    const b = readFileSync(
      new URL('../../../database/proposals/' + name, import.meta.url),
    );
    assert.equal(blob(b), sha, name);
    assert.match(
      b.toString(),
      /begin;\s*DO \$review_only\$ BEGIN RAISE EXCEPTION '[A-Z0-9_]+_REVIEW_ONLY_UNBOUND';/i,
    );
  }
  for (const sha of Object.values(bodies).map((x) => x[1]))
    assert.match(sha, /^[a-f0-9]{64}$/);
  assert.match(inventoryStageReadOnlySql, /^BEGIN READ ONLY;\nSELECT /);
  assert.match(inventoryStageReadOnlySql, /;\nROLLBACK;$/);
  assert.doesNotMatch(
    inventoryStageReadOnlySql,
    /\b(insert|update|delete|grant|revoke|commit|alter|create|drop|truncate)\b/i,
  );
});
test('ordered catalog classification never grants production authority', () => {
  const r = {
    read_only: true,
    h0: true,
    fence_exact: false,
    capsule_present: false,
    capsule_routine_count: 0,
    h0_reader_exact: false,
    historical_reader_exact: false,
    physical_reader_exact: false,
  };
  assert.equal(
    classifyInventoryStage(r).next,
    'FENCE_PROTECTED_REVIEW_REQUIRED',
  );
  assert.equal(
    classifyInventoryStage({ ...r, fence_exact: true }).next,
    'CAPSULE_PROTECTED_REVIEW_REQUIRED',
  );
  const all = {
    ...r,
    fence_exact: true,
    capsule_present: true,
    capsule_routine_count: 4,
    h0_reader_exact: true,
    historical_reader_exact: true,
    physical_reader_exact: true,
  };
  assert.equal(
    classifyInventoryStage({ ...all, historical_reader_exact: false }).next,
    'CAPSULE_70_COUNTRY_READBACK_AND_ORDERED_READER_REVIEW_REQUIRED',
  );
  assert.deepEqual(classifyInventoryStage(all), {
    next: 'INDEPENDENT_PUBLICATION_AND_RUNTIME_READBACK_REQUIRED',
    catalogOnly: true,
    canInstall: false,
    canPublish: false,
    canStart: false,
  });
  assert.throws(
    () => classifyInventoryStage({ ...all, read_only: false }),
    /READ_ONLY_REQUIRED/,
  );
  assert.throws(
    () => classifyInventoryStage({ ...all, capsule_routine_count: 5 }),
    /CATALOG_SHAPE/,
  );
  assert.equal(
    classifyInventoryStage({ ...all, h0: false }).next,
    'H0_NOT_CONFIRMED',
  );
});

test('catalog looks up every exact routine declared by the pinned capsule', () => {
  const sql = readFileSync(
    new URL(
      '../../../database/proposals/postwar-complete-inventory-chunked-capsule-v2.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const declared = Array.from(
    sql.matchAll(
      /^ALTER FUNCTION (world_v2\.\w+\([^)]+\)) OWNER TO world_v2_postwar_projection_owner;/gm,
    ),
    ([, signature]) => signature,
  );
  assert.equal(declared.length, 4);
  assert.deepEqual(capsule, declared);
  for (const signature of declared)
    assert.ok(inventoryStageReadOnlySql.includes("('" + signature + "')"));
});

test("inventory fence review includes the pinned capsule's execution prerequisites", () => {
  const capsuleSql = readFileSync(
    new URL(
      '../../../database/proposals/postwar-complete-inventory-chunked-capsule-v2.sql',
      import.meta.url,
    ),
    'utf8',
  );
  const preflight = capsuleSql.split('END $preflight$;')[0];
  const fence = inventoryStageReadOnlySql.split(' AS fence_exact,')[0];
  for (const fragment of [
    bodies.fence[0],
    bodies.fence[1],
    "pg_get_userbyid(p.proowner)='world_v2_revocation_fence_owner'",
    'AND p.prosecdef',
    "AND p.proconfig=ARRAY['search_path=pg_catalog']::text[]",
  ]) {
    assert.ok(preflight.includes(fragment), fragment);
    assert.ok(fence.includes(fragment), fragment);
  }
  assert.ok(
    preflight.includes(
      `has_function_privilege('world_v2_postwar_projection_owner','${bodies.fence[0]}','EXECUTE')`,
    ),
  );
  // A missing projection owner must yield false, not an unresolved role error.
  assert.ok(fence.includes("r.rolname='world_v2_postwar_projection_owner'"));
  assert.ok(
    fence.includes("AND has_function_privilege(r.oid,p.oid,'EXECUTE')"),
  );
});
