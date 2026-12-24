/** First-day fixed owner scope, source review ONLY. Never a migration or a
 * permission grant. Actual installation needs separately protected approval,
 * fresh exact catalog and an atomic runner that proves original edges restored. */
import { createHash } from 'node:crypto';
import { reviewIndustryFoundation } from './industry-foundation-source-review.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const owner = 'world_v2_industry_source_owner';
const start = 'create table world_v2.postwar_industry_first_day_source(';
const end = 'revoke create on schema world_v2 from ' + owner + ';';
const need = (v, c) => {
  if (!v) throw Error('INDUSTRY_FIRST_DAY_OWNER_REVIEW_' + c);
};
export function reviewFirstDayExistingOwner(sources) {
  const original = reviewIndustryFoundation(sources),
    src = sources.firstday;
  need(
    src.split(start).length === 2 && src.split(end).length === 2,
    'EXACT_ANCHOR',
  );
  const before = src.slice(0, src.indexOf(start)),
    after = src.slice(src.indexOf(end));
  need(
    before.endsWith(
      'begin;\ngrant create on schema world_v2 to ' + owner + ';\n',
    ) && after.trim() === end + '\ncommit;',
    'EXACT_OUTER_SCOPE',
  );
  const body = src.slice(src.indexOf(start), src.indexOf(end));
  need(
    !/^(?:begin;|commit;|rollback;|grant create on schema|revoke create on schema|set(?: local)? role)/im.test(
      body,
    ),
    'NO_TRANSACTION_OR_ROLE_CONTROL',
  );
  return Object.freeze({
    classification: 'REVIEW_ONLY_UNBOUND_NOT_EXECUTABLE',
    sourceSha256: original.sourcePins.firstday,
    bodySha256: sha(body),
    // Retain original body bytes; the sentinel makes this file fail closed as SQL.
    sourceReviewSql:
      "BEGIN;\nDO $review_only$ BEGIN RAISE EXCEPTION 'INDUSTRY_FIRST_DAY_REVIEW_ONLY_UNBOUND'; END $review_only$;\n" +
      body +
      '\nROLLBACK;\n',
    owner,
    expectedOriginalMembership: Object.freeze({
      grantor: 'supabase_admin',
      admin: true,
      inherit: false,
      set: false,
    }),
    expectedTableCount: 2,
    expectedFunctionCount: 4,
    requiredAtomicPhases: Object.freeze([
      'fresh protected H0, owner/ACL/FK and absent target evidence',
      'existing ADMIN edge only, isolated temporary transaction SET scope and schema CREATE',
      'owner executes exact original first-day body only',
      'reset role, restore original schema CREATE and exact grantor/options, no broad grants',
      'validate exact owner/table/function/trigger/ACL, empty data and original edges; verify peer cannot observe pending changes',
      'rollback for source review; actual commit requires separate native authorization',
    ]),
    requiresExplicitProtectedOwnerAuthorization: true,
    canInstall: false,
    canChangePermissions: false,
    canPublish: false,
    canStart: false,
  });
}
