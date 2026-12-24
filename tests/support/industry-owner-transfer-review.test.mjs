import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderOwnerTransferReview } from '../../database/proposals/helpers/industry-owner-transfer-review.mjs';
const source = {
  original: readFileSync(
    new URL(
      '../../database/proposals/postwar-industry-production-source.sql',
      import.meta.url,
    ),
    'utf8',
  ),
  adapter: readFileSync(
    new URL(
      '../../database/proposals/industry-chunked-opening/industry-chunked-register-adapter.sql',
      import.meta.url,
    ),
    'utf8',
  ),
  compact: readFileSync(
    new URL(
      '../../database/proposals/industry-chunked-opening/industry-compact-opening-custody.sql',
      import.meta.url,
    ),
    'utf8',
  ),
};
const cat = Object.fromEntries(
  [
    'world_head',
    'opening_seed',
    'runtime_opening_admission',
    'financial_posting_batch',
    'command_receipt',
    'command_submission',
    'runtime_read_seat',
    'current_commit_authorization',
  ].map((k) => [k, 'postgres']),
);
cat.runtime_admission_publication_permit = 'world_v2_admission_owner';
cat.runtime_admission_publication_revocation = 'world_v2_admission_owner';
test('all original functions transfer after original ACL while all original tables receive RLS before transfer', () => {
  const r = renderOwnerTransferReview(source, cat),
    s = r.sourceSqlReview;
  assert.equal(r.functionTransferCount, 7);
  const lastAcl = s.lastIndexOf('grant execute on function');
  const firstTransfer = s.indexOf(
    'alter function world_v2.industry_source_admission(text)owner to',
  );
  assert.ok(firstTransfer > lastAcl);
  assert.ok(
    s.indexOf('alter table world_v2.%I owner to') >
      s.indexOf('create trigger %I before truncate'),
  );
  assert.ok(s.includes('REVIEW FRAGMENT ADMISSION OWNER SCOPE REQUIRED HERE'));
  assert.equal(r.classification, 'REVIEW_ONLY_UNBOUND_NOT_EXECUTABLE');
  assert.match(s, /RAISE EXCEPTION 'INDUSTRY_REVIEW_ONLY_UNBOUND'/);
});
test('no new direct role access or owner grants are generated', () => {
  let r = renderOwnerTransferReview(source, cat);
  assert.doesNotMatch(
    r.sourceSqlReview,
    /GRANT world_v2_admission_owner TO postgres/i,
  );
  assert.equal(r.compactSqlReview, source.compact);
});
for (const k of Object.keys(source))
  test('tampered ' + k + ' rejected', () =>
    assert.throws(() =>
      renderOwnerTransferReview({ ...source, [k]: source[k] + '\n' }, cat),
    ),
  );
test('owner drift rejected', () =>
  assert.throws(() =>
    renderOwnerTransferReview(source, {
      ...cat,
      runtime_admission_publication_permit: 'postgres',
    }),
  ));
