import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewIndustryScopedWitness } from './industry-scoped-witness-review.mjs';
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
test('only source-exact guarded fixed-world witness; never privileged raw reader', () => {
  const x = reviewIndustryScopedWitness(src);
  assert.equal(x.witnessFunctions.length, 2);
  assert.equal(x.canInstall, false);
  assert.equal(x.canStart, false);
  assert.equal(x.scopeOnlyNotGlobalEmpty, true);
  assert.equal(x.requiresFreshAtomicInstallReceipt, true);
  assert.equal(x.requiresFreshFenceDomainAndRoleScope, true);
  assert.match(
    x.reviewSql,
    /^BEGIN;\nDO .*REVIEW_ONLY_UNBOUND_INDUSTRY_SCOPED_WITNESS/,
  );
  assert.match(x.reviewSql, /ROLLBACK;\n$/);
  assert.doesNotMatch(
    x.witnessDdl,
    /grant select|grant .* on table|create role|grant .* to authenticated|grant .* to service_role/i,
  );
  assert.equal(
    (x.witnessDdl.match(/grant execute on function/g) || []).length,
    2,
  );
  assert.equal(
    (x.witnessDdl.match(/revoke create on schema/g) || []).length,
    2,
  );
  assert.equal(
    (x.witnessDdl.match(/session_user<>'postgres'/g) || []).length,
    2,
  );
  assert.equal(
    (x.witnessDdl.match(/current_setting\('role'\)<>'none'/g) || []).length,
    2,
  );
  assert.match(x.postflight, /READ ONLY/);
  assert.match(x.postflight, /function_exact_count/);
  assert.match(x.postflight, /function_acl_count/);
  assert.match(x.postflight, /table_exact_count/);
  assert.match(x.postflight, /case when .*|case when\s/);
  assert.match(x.postflight, /only_world_h0/);
  assert.match(x.postflight, /witness_exact_count/);
  assert.doesNotMatch(
    x.postflight,
    /new_business_tables_empty|fence_seed_exact|select from world_v2\.postwar_industry_first_day_source\b|from world_v2\.postwar_source_revocation_fence\b/i,
  );
  for (const k of Object.keys(src))
    assert.throws(
      () => reviewIndustryScopedWitness({ ...src, [k]: src[k] + ' ' }),
      /EXACT_SOURCE_DIGEST/,
    );
});
