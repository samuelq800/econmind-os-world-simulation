/** Review-only deterministic source partition of the three fixed Industry
 * modules whose existing owner and direct postgres scopes are known.
 * Does not dispatch, connect, grant, or expose executable SQL. */
import { createHash } from 'node:crypto';
import { reviewIndustryFoundation } from './industry-foundation-source-review.mjs';
import { reviewFirstDayExistingOwner } from './industry-first-day-existing-owner-review.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex'),
  owner = 'world_v2_industry_source_owner';
const guard =
  "BEGIN;\nDO $review_only$ BEGIN RAISE EXCEPTION 'INDUSTRY_WORK_SCOPE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
const need = (x, c) => {
  if (!x) throw Error('INDUSTRY_WORK_SCOPE_REVIEW_' + c);
};
const split = (s, starts) => {
  const indices = starts.map((a) => {
    need(s.split(a).length === 2, 'AMBIGUOUS_ANCHOR');
    return s.indexOf(a);
  });
  need(
    indices.every((n, i) => i === 0 || n > indices[i - 1]),
    'ORDER',
  );
  return indices.slice(0, -1).map((n, i) => s.slice(n, indices[i + 1]));
};
const phase = (role, body) =>
  Object.freeze({
    role,
    bodySha256: sha(body),
    sourceReviewSql: guard + body + '\nROLLBACK;\n',
  });
export function reviewIndustryWorkOwnerPartitions(sources) {
  const original = reviewIndustryFoundation(sources),
    firstday = reviewFirstDayExistingOwner(sources);
  const end = 'revoke create on schema world_v2 from ' + owner + ';';
  const [custodyDirect, custodyOwner] = split(sources.custody, [
    'grant select on world_v2.command_queue',
    'create function world_v2.lock_postwar_industry_work_scope(',
    end,
  ]);
  const [pubTable, pubDirect, pubOwner] = split(sources.publication, [
    'create table world_v2.postwar_industry_work_publication(',
    'grant insert on world_v2.command_submission',
    'create function world_v2.read_postwar_industry_work_publication(',
    end,
  ]);
  const transfer =
    'alter table world_v2.postwar_industry_work_publication owner to ' +
    owner +
    ';\n';
  need(pubTable.split(transfer).length === 2, 'TABLE_OWNER_ANCHOR');
  const reordered = pubTable.replace(transfer, '') + transfer;
  const parts = [
    phase('postgres', custodyDirect),
    phase(owner, custodyOwner),
    phase('postgres', reordered),
    phase('postgres', pubDirect),
    phase(owner, pubOwner),
  ];
  return Object.freeze({
    classification: 'REVIEW_ONLY_UNBOUND_NOT_EXECUTABLE',
    sourcePins: original.sourcePins,
    firstday,
    phases: Object.freeze(parts),
    tableCount: 3,
    functionCount: 9,
    queuePolicyCount: 6,
    requiresExactNativeAuthorization: true,
    requiresAtomicRestoration: true,
    requiresSeparateFenceReview: true,
    canInstall: false,
    canChangePermissions: false,
    canPublish: false,
    canStart: false,
  });
}
