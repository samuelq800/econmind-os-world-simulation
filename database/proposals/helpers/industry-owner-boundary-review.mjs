/** Review-only split of exact source statements for actual 8+2 owner graph.
 * This emits source fragments, not executable release SQL. The eventual
 * protected native installer must independently verify target, owner graph,
 * temporary SET edges and original source role transfers/revocation. */
import { createHash } from "node:crypto";
import { renderFreshOriginal } from "./render-industry-fresh-original.mjs";
const sha = (x) => createHash("sha256").update(x).digest("hex");
const combined =
  "grant select on world_v2.world_head,world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation,world_v2.financial_posting_batch,world_v2.command_receipt,world_v2.command_submission,world_v2.runtime_read_seat to world_v2_industry_source_owner;";
const permitUpdate =
  "grant update(authorization_id)on world_v2.runtime_admission_publication_permit to world_v2_industry_source_owner;";
const ownerNames = [
  "runtime_admission_publication_permit",
  "runtime_admission_publication_revocation",
];
const actualOwner = "world_v2_admission_owner";
function need(v, e) {
  if (!v) throw Error("INDUSTRY_OWNER_BOUNDARY_" + e);
}
function splitGrant(s) {
  const m = /^grant select on (.+) to (world_v2_industry_source_owner);$/.exec(
    s,
  );
  need(m, "GRANT_FORMAT");
  const objects = m[1].split(",");
  return {
    other: objects.filter((o) => !ownerNames.includes(o.split(".")[1])),
    owner: objects.filter((o) => ownerNames.includes(o.split(".")[1])),
    grantee: m[2],
  };
}
export function reviewOwnerBoundary(sources, catalog) {
  const f = renderFreshOriginal(sources);
  const sql = f.originalSql;
  for (const marker of [combined, permitUpdate])
    need(
      sql.indexOf(marker) >= 0 && sql.split(marker).length === 2,
      "EXACT_MARKER",
    );
  const { other, owner, grantee } = splitGrant(combined);
  need(other.length === 7 && owner.length === 2, "SPLIT_COUNT");
  const expected = Object.fromEntries([
    ...other.map((x) => [x.split(".")[1], "postgres"]),
    ...owner.map((x) => [x.split(".")[1], actualOwner]),
    ["current_commit_authorization", "postgres"],
  ]);
  need(
    catalog &&
      Object.keys(catalog).length === 10 &&
      Object.entries(expected).every(([k, v]) => catalog[k] === v),
    "EXACT_OWNER_CATALOG",
  );
  const fragments = [
    {
      actor: "postgres",
      sql: "grant select on " + other.join(",") + " to " + grantee + ";",
    },
    {
      actor: actualOwner,
      sql: "grant select on " + owner.join(",") + " to " + grantee + ";",
    },
    { actor: actualOwner, sql: permitUpdate },
  ];
  return {
    classification: "REVIEW_ONLY_FRAGMENTS_NOT_INSTALLER",
    originalSourceSha: f.originalSha256,
    sourceCombinedSha: sha(combined),
    sourcePermitUpdateSha: sha(permitUpdate),
    fragments,
    requiredActor: "postgres",
    existingAdmissionOwnerTemporaryEdge:
      "separately reviewed native transaction only",
    noRoleProvisioning: true,
    noExecution: true,
    readbackRequired:
      "actual original owner graph restored; exact original table ACL and scope restrictions; no additional privilege",
  };
}
