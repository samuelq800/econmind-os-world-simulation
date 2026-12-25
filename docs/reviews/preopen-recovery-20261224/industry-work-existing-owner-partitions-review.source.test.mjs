import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewIndustryWorkOwnerPartitions } from './industry-work-existing-owner-partitions-review.mjs';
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
test('fixed direct/owner phases only, original body retained, transfer last, review sentinel on every phase', () => {
  const r = reviewIndustryWorkOwnerPartitions(src),
    owner = 'world_v2_industry_source_owner';
  assert.deepEqual(
    r.phases.map((x) => x.role),
    ['postgres', owner, 'postgres', 'postgres', owner],
  );
  for (const p of r.phases) {
    assert.match(
      p.sourceReviewSql,
      /^BEGIN;\nDO \$review_only\$ BEGIN RAISE EXCEPTION/,
    );
    assert.equal(Object.isFrozen(p), true);
  }
  const body = (p) => {
    assert(p.sourceReviewSql.endsWith('\nROLLBACK;\n'));
    return p.sourceReviewSql.split('\n').slice(2, -3).join('\n') + '\n';
  };
  assert.equal(
    body(r.phases[0]) + body(r.phases[1]),
    src.custody.slice(
      src.custody.indexOf('grant select on world_v2.command_queue'),
      src.custody.indexOf('revoke create on schema'),
    ),
  );
  const transfer =
    'alter table world_v2.postwar_industry_work_publication owner to ' +
    owner +
    ';\n';
  const prefix = src.publication.slice(
    src.publication.indexOf(
      'create table world_v2.postwar_industry_work_publication(',
    ),
    src.publication.indexOf('grant insert on world_v2.command_submission'),
  );
  assert.equal(body(r.phases[2]), prefix.replace(transfer, '') + transfer);
  assert.equal(
    body(r.phases[3]) + body(r.phases[4]),
    src.publication.slice(
      src.publication.indexOf('grant insert on world_v2.command_submission'),
      src.publication.indexOf('revoke create on schema'),
    ),
  );
  assert.deepEqual(
    [r.tableCount, r.functionCount, r.queuePolicyCount],
    [3, 9, 6],
  );
  for (const k of [
    'canInstall',
    'canChangePermissions',
    'canPublish',
    'canStart',
  ])
    assert.equal(r[k], false);
});
test('reject any drift before partitioning', () => {
  for (const k of Object.keys(src))
    assert.throws(
      () =>
        reviewIndustryWorkOwnerPartitions({
          ...src,
          [k]: src[k] + '\n-- altered',
        }),
      /EXACT_SOURCE_DIGEST_REQUIRED/,
    );
});
