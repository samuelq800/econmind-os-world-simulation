import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewExactIndustryFenceCoverage } from './industry-fence-exact-coverage-review.mjs';
const source = readFileSync(
  new URL(
    '../../../database/proposals/postwar-source-revocation-fence.sql',
    import.meta.url,
  ),
  'utf8',
);
test('exact source, fixed original map, exact trigger bits and args, fail-closed framed review', () => {
  const r = reviewExactIndustryFenceCoverage(source);
  assert.equal(r.domains, 22);
  assert.equal(r.includesInitialization, true);
  assert.match(
    r.sourceReviewSql,
    /BEGIN;\nDO \$review_only\$ BEGIN RAISE EXCEPTION/,
  );
  assert.match(r.sourceReviewSql, /ROLLBACK;\n$/);
  assert.match(r.sourceReviewSql, /tgtype=s.expected_type/);
  assert.match(r.sourceReviewSql, /tgnargs=3 and t.tgargs=/);
  assert.match(r.sourceReviewSql, /tgqual is null and t.tgattr=''::int2vector/);
  assert.match(r.sourceReviewSql, /t.tgtype=5 and t.tgnargs=0/);
  assert.match(r.sourceReviewSql, /7 as expected_type/);
  assert.match(r.sourceReviewSql, /,'DIRECT','','',31/);
  assert.equal(r.canInstall, false);
  assert.equal(r.canPublish, false);
  assert.equal(r.canStart, false);
  assert.throws(
    () => reviewExactIndustryFenceCoverage(source + '\n-- drift'),
    /EXACT_SOURCE_DIGEST/,
  );
});
