import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewIndustryFoundationPostflight } from './industry-foundation-postflight-review.mjs';
const paths = {
  firstday: 'postwar-industry-first-day-source.sql',
  custody: 'postwar-industry-work-custody.sql',
  publication: 'postwar-industry-work-publication.sql',
  fence: 'postwar-source-revocation-fence.sql',
};
const root = new URL('../../../database/proposals/', import.meta.url);
const src = Object.fromEntries(
  Object.entries(paths).map(([k, v]) => [
    k,
    readFileSync(new URL(v, root), 'utf8'),
  ]),
);
test('exact 12 post-install function bodies, source pins and fresh fence readback only', () => {
  const p = reviewIndustryFoundationPostflight(src);
  assert.equal(p.functions.length, 12);
  assert.equal(p.canInstall, false);
  assert.equal(p.canStart, false);
  for (const k of Object.keys(src))
    assert.throws(
      () => reviewIndustryFoundationPostflight({ ...src, [k]: src[k] + ' ' }),
      /EXACT_SOURCE_DIGEST/,
    );
  assert.match(p.postflight, /READ ONLY/);
  assert.doesNotMatch(p.postflight, /CREATE TABLE|CREATE ROLE|INSERT INTO/i);
  assert.match(p.postflight, /fence_trigger_coverage/);
  assert.match(p.postflight, /owner_create_revoked/);
});
