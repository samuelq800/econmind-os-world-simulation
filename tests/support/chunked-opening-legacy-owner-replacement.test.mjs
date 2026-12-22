import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { renderLegacyOwnerReplacement } from "../../database/proposals/helpers/render-legacy-owner-replacement.mjs";

const sha = (v) => createHash("sha256").update(v).digest("hex");
const specs = [
  [
    "finance-policy",
    "database/proposals/finance-budget-custody.sql",
    "publish_finance_budget_policy",
  ],
  [
    "social-single",
    "database/proposals/social-operating-custody.sql",
    "register_social_operating_source",
  ],
  [
    "social-world",
    "database/proposals/social-operating-custody.sql",
    "register_social_operating_source_world",
  ],
];
async function originals() {
  return Object.fromEntries(
    await Promise.all(
      specs.map(async ([kind, path, name]) => {
        const sql = await readFile(
          new URL("../../" + path, import.meta.url),
          "utf8",
        );
        const start = sql.indexOf("create function world_v2." + name + "(");
        assert.ok(start >= 0);
        const m = sql.indexOf("$$", start),
          e = sql.indexOf("$$;", m + 2);
        const body = sql.slice(m + 2, e);
        return [kind, { body, reviewedOriginalBodySha256: sha(body) }];
      }),
    ),
  );
}
test("all three original function definitions receive exactly two guarded owner transitions and ACL verification", async () => {
  const p = await originals(),
    sql = renderLegacyOwnerReplacement(p);
  assert.equal((sql.match(/SET LOCAL ROLE /g) || []).length, 2);
  assert.equal((sql.match(/RESET ROLE;/g) || []).length, 2);
  assert.equal((sql.match(/GRANTED BY postgres;/g) || []).length, 4);
  assert.equal(
    (sql.match(/after_p.proacl IS DISTINCT FROM before_p.proacl/g) || [])
      .length,
    3,
  );
  assert.equal((sql.match(/LEGACY_OWNER_GRAPH_NOT_RESTORED/g) || []).length, 2);
  for (const x of Object.values(p))
    assert.ok(sql.includes(x.reviewedOriginalBodySha256));
  assert.doesNotMatch(
    sql,
    /DROP TRIGGER|ALTER TABLE|GRANT SELECT|GRANT INSERT/i,
  );
  assert.throws(
    () => renderLegacyOwnerReplacement({ ...p, extra: {} }),
    /EXACT_SET/,
  );
  assert.throws(
    () =>
      renderLegacyOwnerReplacement({
        ...p,
        "social-single": {
          ...p["social-single"],
          reviewedOriginalBodySha256: "f".repeat(64),
        },
      }),
    /SOURCE_DIGEST/,
  );
});

test("inventory original invoker chain remains invoker and guards unreviewed writers", async () => {
  const { renderLegacyInventoryReplacement } =
    await import("../../database/proposals/helpers/render-legacy-inventory-replacement.mjs");
  const inv = await readFile(
    new URL(
      "../../database/migrations/artifacts/0023_world_v2_production_consumption_posting.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const at = inv.indexOf(
    "create function world_v2.validate_inventory_production_payload(",
  );
  const m = inv.indexOf("$$", at),
    e = inv.indexOf("$$;", m + 2),
    body = inv.slice(m + 2, e);
  const v = renderLegacyInventoryReplacement({
    body,
    reviewedOriginalBodySha256: sha(body),
    postingBodySha256: "a".repeat(64),
    triggerBodySha256: "b".repeat(64),
  });
  assert.match(v, /LEGACY_INVENTORY_UNREVIEWED_WRITER/);
  assert.match(v, /opening_inventory_batch_exists_v2/);
  assert.match(v, /new_p.proacl IS DISTINCT FROM old_p.proacl/);
  assert.doesNotMatch(v, /GRANT EXECUTE|SECURITY DEFINER|DROP TRIGGER/i);
  assert.throws(
    () =>
      renderLegacyInventoryReplacement({
        body,
        reviewedOriginalBodySha256: sha(body),
        postingBodySha256: "bad",
        triggerBodySha256: "b".repeat(64),
      }),
    /EXACT_SOURCE_REQUIRED/,
  );
});
