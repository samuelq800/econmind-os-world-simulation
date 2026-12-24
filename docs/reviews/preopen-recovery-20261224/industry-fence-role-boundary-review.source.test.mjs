import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reviewIndustryFenceRoleBoundary } from './industry-fence-role-boundary-review.mjs';
const source = readFileSync(
  new URL(
    '../../../database/proposals/postwar-source-revocation-fence.sql',
    import.meta.url,
  ),
  'utf8',
);
test('temporary bootstrap role has an exact zero-member-edge cleanup boundary, never executable', () => {
  const p = reviewIndustryFenceRoleBoundary(source);
  for (const sql of [p.setupReviewSql, p.cleanupReviewSql]) {
    assert.match(sql, /^BEGIN;\nDO \$review_only\$ BEGIN RAISE EXCEPTION/);
    assert.match(sql, /ROLLBACK;\n$/);
    assert.doesNotMatch(sql, /^commit;/im);
  }
  assert.match(
    p.setupReviewSql,
    /create role world_v2_fence_bootstrap nologin noinherit createrole;/,
  );
  assert.match(
    p.setupReviewSql,
    /set local role world_v2_fence_bootstrap;[\s\S]*create role world_v2_revocation_fence_owner/,
  );
  assert.match(
    p.setupReviewSql,
    /grant world_v2_revocation_fence_owner to session_user with set true,inherit false,admin false;/,
  );
  assert.match(
    p.cleanupReviewSql,
    /set local role world_v2_fence_bootstrap;\nrevoke world_v2_revocation_fence_owner from session_user;/,
  );
  assert.match(
    p.cleanupReviewSql,
    /revoke world_v2_fence_bootstrap from session_user;\ndrop role world_v2_fence_bootstrap;/,
  );
  assert.match(
    p.cleanupReviewSql,
    /pg_auth_members where roleid=to_regrole\('world_v2_revocation_fence_owner'\) or member=to_regrole\('world_v2_revocation_fence_owner'\)/,
  );
  assert.equal(p.requiresSameTransaction, true);
  assert.equal(p.requiresExactExistingOwnerScope, true);
  assert.equal(p.requiresIndependentFullCatalogReadback, true);
  assert.deepEqual(
    [p.canInstall, p.canPublish, p.canStart],
    [false, false, false],
  );
  assert.throws(
    () => reviewIndustryFenceRoleBoundary(source + '\n-- drift'),
    /EXACT_SOURCE_DIGEST/,
  );
});
