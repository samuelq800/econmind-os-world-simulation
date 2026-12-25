import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewIndustryFoundation } from './industry-foundation-source-review.mjs';
const names = {
  firstday: 'postwar-industry-first-day-source.sql',
  custody: 'postwar-industry-work-custody.sql',
  publication: 'postwar-industry-work-publication.sql',
  fence: 'postwar-source-revocation-fence.sql',
};
const root = new URL('../../../database/proposals/', import.meta.url);
const src = Object.fromEntries(
  Object.entries(names).map(([k, v]) => [
    k,
    readFileSync(new URL(v, root), 'utf8'),
  ]),
);
test('exact original source, revocation fence last and no install/start authority', () => {
  const p = reviewIndustryFoundation(src);
  assert.deepEqual(p.sequence, ['firstday', 'custody', 'publication', 'fence']);
  assert.equal(p.tables.length, 4);
  assert.equal(p.functions.length, 12);
  for (const k of ['canInstall', 'canPublish', 'canCreateRole', 'canStart'])
    assert.equal(p[k], false);
  for (const k of Object.keys(src))
    assert.throws(
      () => reviewIndustryFoundation({ ...src, [k]: src[k] + ' ' }),
      /EXACT_SOURCE_DIGEST/,
    );
  assert.match(p.preflight, /READ ONLY/);
  assert.doesNotMatch(p.preflight, /CREATE ROLE|CREATE TABLE|INSERT INTO/i);
});

test('industry admission is an exact routine, never a fictitious missing table', () => {
  const p = reviewIndustryFoundation(src);
  assert.equal(
    p.prerequisites.includes('world_v2.industry_source_admission'),
    false,
  );
  assert.deepEqual(p.prerequisiteFunctions, [
    'world_v2.industry_source_admission(text)',
  ]);
  assert.match(p.preflight, /to_regprocedure\(t\) IS NOT NULL/);
  assert.match(
    p.preflight,
    /to_regprocedure\('world_v2\.industry_source_admission\(text\)'\)/,
  );
  assert.match(
    p.preflight,
    /p\.prorettype=to_regtype\('world_v2\.runtime_opening_admission'\)/,
  );
  assert.match(
    p.preflight,
    /p\.prosecdef AND r\.rolname='world_v2_industry_source_owner'/,
  );
  assert.match(
    p.preflight,
    /a\.grantee<>p\.proowner AND a\.privilege_type='EXECUTE'/,
  );
  assert.match(p.preflight, /p\.proconfig=ARRAY\['search_path=pg_catalog'\]/);
  assert.match(
    p.preflight,
    /d25097c18f137eee6a11454b9a1ea12350b113ff88ae66aa8bd0c7d6d8eb2381/,
  );
});
