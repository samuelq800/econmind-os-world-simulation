import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { reviewFirstDayExistingOwner } from './industry-first-day-existing-owner-review.mjs';
const files = {
  firstday: 'postwar-industry-first-day-source.sql',
  custody: 'postwar-industry-work-custody.sql',
  publication: 'postwar-industry-work-publication.sql',
  fence: 'postwar-source-revocation-fence.sql',
};
const root = new URL('../../../database/proposals/', import.meta.url);
const src = Object.fromEntries(
  Object.entries(files).map(([k, v]) => [
    k,
    readFileSync(new URL(v, root), 'utf8'),
  ]),
);
test('exact first-day source body is retained byte-for-byte; plan cannot execute or authorize', () => {
  const r = reviewFirstDayExistingOwner(src);
  const [begin, sentinel, ...lines] = r.sourceReviewSql.split('\n');
  assert.equal(begin, 'BEGIN;');
  assert.deepEqual(lines.slice(-2), ['ROLLBACK;', '']);
  assert.match(
    sentinel,
    /RAISE EXCEPTION 'INDUSTRY_FIRST_DAY_REVIEW_ONLY_UNBOUND'/,
  );
  const body = lines.slice(0, -3).join('\n') + '\n',
    expected = src.firstday.slice(
      src.firstday.indexOf(
        'create table world_v2.postwar_industry_first_day_source(',
      ),
      src.firstday.indexOf(
        'revoke create on schema world_v2 from world_v2_industry_source_owner;',
      ),
    );
  assert.equal(body, expected);
  assert.equal(
    r.bodySha256,
    createHash('sha256').update(expected).digest('hex'),
  );
  assert.equal(r.expectedTableCount, 2);
  assert.equal(r.expectedFunctionCount, 4);
  for (const k of [
    'canInstall',
    'canChangePermissions',
    'canPublish',
    'canStart',
  ])
    assert.equal(r[k], false);
  assert.equal(Object.isFrozen(r.expectedOriginalMembership), true);
});
test('any altered source is rejected instead of generating new scope', () => {
  for (const k of Object.keys(src))
    assert.throws(
      () =>
        reviewFirstDayExistingOwner({ ...src, [k]: src[k] + '\n-- altered' }),
      /EXACT_SOURCE_DIGEST_REQUIRED/,
    );
});
