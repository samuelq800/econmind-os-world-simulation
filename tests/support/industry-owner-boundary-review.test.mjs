import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { reviewOwnerBoundary } from "../../database/proposals/helpers/industry-owner-boundary-review.mjs";
const sources = {
  original: readFileSync(
    new URL(
      "../../database/proposals/postwar-industry-production-source.sql",
      import.meta.url,
    ),
    "utf8",
  ),
  adapter: readFileSync(
    new URL(
      "../../database/proposals/industry-chunked-opening/industry-chunked-register-adapter.sql",
      import.meta.url,
    ),
    "utf8",
  ),
  compact: readFileSync(
    new URL(
      "../../database/proposals/industry-chunked-opening/industry-compact-opening-custody.sql",
      import.meta.url,
    ),
    "utf8",
  ),
};
const catalog = Object.fromEntries(
  [
    "world_head",
    "opening_seed",
    "runtime_opening_admission",
    "financial_posting_batch",
    "command_receipt",
    "command_submission",
    "runtime_read_seat",
    "current_commit_authorization",
  ].map((k) => [k, "postgres"]),
);
catalog.runtime_admission_publication_permit = "world_v2_admission_owner";
catalog.runtime_admission_publication_revocation = "world_v2_admission_owner";
test("source grants split by exact observed own relation owner only", () => {
  const r = reviewOwnerBoundary(sources, catalog);
  assert.equal(r.fragments.length, 3);
  assert.equal(
    r.fragments.filter((v) => v.actor === "world_v2_admission_owner").length,
    2,
  );
  assert.equal(r.noExecution, true);
  assert.match(r.fragments[0].sql, /world_head/);
  assert.doesNotMatch(
    r.fragments[0].sql,
    /runtime_admission_publication_permit/,
  );
  assert.match(
    r.fragments[1].sql,
    /permit,world_v2.runtime_admission_publication_revocation/,
  );
  assert.equal(
    r.fragments[2].sql,
    "grant update(authorization_id)on world_v2.runtime_admission_publication_permit to world_v2_industry_source_owner;",
  );
});
for (const key of Object.keys(catalog))
  test("reject altered owner " + key, () =>
    assert.throws(() =>
      reviewOwnerBoundary(sources, { ...catalog, [key]: "wrong" }),
    ),
  );
for (const key of Object.keys(sources))
  test("reject changed bytes " + key, () =>
    assert.throws(() =>
      reviewOwnerBoundary({ ...sources, [key]: sources[key] + "\n" }, catalog),
    ),
  );
test("reject omitted catalog relation", () => {
  const c = { ...catalog };
  delete c.world_head;
  assert.throws(() => reviewOwnerBoundary(sources, c));
});
test("reject extra catalog entry", () =>
  assert.throws(() =>
    reviewOwnerBoundary(sources, { ...catalog, extra: "postgres" }),
  ));
