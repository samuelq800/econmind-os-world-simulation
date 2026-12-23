/** REVIEW-ONLY source transformation. This is deliberately not a production
 * installer. The original approved data, target/H0/protection guards,
 * owner-creation transaction and independent native fixture remain separate.
 * Preserve original functions and table policies byte-for-byte. Return
 * review fragments that a later formally reviewed installer may use. */
import { createHash } from "node:crypto";
import { renderFreshOriginal } from "./render-industry-fresh-original.mjs";
import { reviewOwnerBoundary } from "./industry-owner-boundary-review.mjs";
const sha = (x) => createHash("sha256").update(x).digest("hex");
const need = (v, c) => {
  if (!v) throw Error("INDUSTRY_TRANSFER_REVIEW_" + c);
};
export const reviewOnlySentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'INDUSTRY_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
const transfer =
  " execute format('alter table world_v2.%I owner to world_v2_industry_source_owner',t);\n";
const tableEnd =
  " execute format('create trigger %I before truncate on world_v2.%I for each statement execute function world_v2.reject_authoritative_history_mutation()',t||'_no_truncate',t);\n";
export function renderOwnerTransferReview(sources, catalog) {
  const f = renderFreshOriginal(sources),
    p = reviewOwnerBoundary(sources, catalog);
  let sql = f.originalSql;
  function replaceOnce(old, updated) {
    need(sql.split(old).length === 2, "UNIQUE_ANCHOR");
    sql = sql.replace(old, () => updated);
  }
  replaceOnce(transfer, "");
  replaceOnce(tableEnd, tableEnd + transfer);
  const transfers = sql.match(
    /^alter function world_v2\.[^\n]+\)owner to world_v2_industry_source_owner;$/gm,
  );
  need(transfers?.length === 7, "EXACT_FUNCTION_TRANSFER_COUNT");
  for (const line of transfers) replaceOnce(line + "\n", "");
  const finalRevoke =
    "revoke create on schema world_v2 from world_v2_industry_source_owner;";
  replaceOnce(finalRevoke, transfers.join("\n") + "\n" + finalRevoke);
  replaceOnce("begin;\n", "begin;\n" + reviewOnlySentinel);
  const combined = sql
    .split("\n")
    .find((x) =>
      x.startsWith(
        "grant select on world_v2.world_head,world_v2.opening_seed,world_v2.runtime_opening_admission,",
      ),
    );
  need(sha(combined) === p.sourceCombinedSha, "COMBINED");
  const permitUpdate = p.fragments[2].sql;
  need(sha(permitUpdate) === p.sourcePermitUpdateSha, "PERMIT");
  replaceOnce(combined, p.fragments[0].sql);
  replaceOnce(
    permitUpdate,
    "-- REVIEW FRAGMENT ADMISSION OWNER SCOPE REQUIRED HERE\n" +
      p.fragments[1].sql +
      "\n" +
      p.fragments[2].sql,
  );
  // Never grant a new role, change an environment, bind a production manifest,
  // or expose an executable workflow from this review helper.
  return {
    classification: "REVIEW_ONLY_UNBOUND_NOT_EXECUTABLE",
    sourceSha: f.originalSha256,
    transformedSha: sha(sql),
    sourceSqlReview: sql,
    compactSqlReview: sources.compact,
    functionTransferCount: transfers.length,
    requiredInstaller:
      "separately reviewed native target + old owner guard + temporary SET edges + exact source role ACL catalog + rollback + genuine independent approval",
  };
}
