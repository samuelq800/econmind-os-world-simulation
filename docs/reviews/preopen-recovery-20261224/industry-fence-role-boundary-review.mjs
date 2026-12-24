/** Exact temporary-role boundary, review-only and unbound. No database calls. */
import { createHash } from 'node:crypto';
import { reviewExactIndustryFenceCoverage } from './industry-fence-exact-coverage-review.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'INDUSTRY_FENCE_ROLE_BOUNDARY_REVIEW_ONLY'; END $review_only$;";
const frame = (s) => 'BEGIN;\n' + sentinel + '\n' + s + '\nROLLBACK;\n';
const need = (x, code) => {
  if (!x) throw Error('INDUSTRY_FENCE_ROLE_BOUNDARY_' + code);
};

// Existing scoped-owner grants and table/function partitions remain separate.
// Both phases need the same approved transaction. Never execute these fragments.
export function reviewIndustryFenceRoleBoundary(source) {
  const coverage = reviewExactIndustryFenceCoverage(source);
  const start = 'do $$begin\n',
    end =
      'grant usage,create on schema world_v2 to world_v2_revocation_fence_owner;';
  need(
    source.split(start).length >= 2 && source.split(end).length === 2,
    'SOURCE_ANCHOR',
  );
  const role = source.slice(source.indexOf(start), source.indexOf(end));
  need(
    role.includes(
      'create role world_v2_revocation_fence_owner nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication',
    ) && role.endsWith('end;$$;\n'),
    'ORIGINAL_ROLE_DDL',
  );
  const setup = frame(`set local search_path=pg_catalog,pg_temp;
do $fence_role_guard$ begin
 if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
 or not exists(select from pg_roles where rolname=session_user and rolcreaterole and not rolsuper)
 or to_regrole('world_v2_fence_bootstrap') is not null
 or to_regrole('world_v2_revocation_fence_owner') is not null
 then raise exception 'FENCE_ROLE_BASELINE';end if;
end $fence_role_guard$;
set local createrole_self_grant='';
create role world_v2_fence_bootstrap nologin noinherit createrole;
grant world_v2_fence_bootstrap to session_user with set true,inherit false,admin false;
set local role world_v2_fence_bootstrap;
${role}grant world_v2_revocation_fence_owner to session_user with set true,inherit false,admin false;
reset role;`);
  const cleanup = frame(`set local role world_v2_fence_bootstrap;
revoke world_v2_revocation_fence_owner from session_user;
reset role;
revoke world_v2_fence_bootstrap from session_user;
drop role world_v2_fence_bootstrap;
do $fence_role_guard$ begin
 if to_regrole('world_v2_fence_bootstrap') is not null
 or to_regrole('world_v2_revocation_fence_owner') is null
 or exists(select from pg_auth_members where roleid=to_regrole('world_v2_revocation_fence_owner') or member=to_regrole('world_v2_revocation_fence_owner'))
 then raise exception 'FENCE_ROLE_CLEANUP';end if;
end $fence_role_guard$;`);
  return Object.freeze({
    classification: 'REVIEW_ONLY_UNBOUND_NOT_EXECUTABLE',
    originalSha256: coverage.originalSha256,
    coverageSqlSha256: coverage.reviewSqlSha256,
    setupReviewSql: setup,
    setupSha256: sha(setup),
    cleanupReviewSql: cleanup,
    cleanupSha256: sha(cleanup),
    requiresSameTransaction: true,
    requiresExactExistingOwnerScope: true,
    requiresIndependentFullCatalogReadback: true,
    canInstall: false,
    canPublish: false,
    canStart: false,
  });
}
