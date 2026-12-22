import test from "node:test";
import assert from "node:assert/strict";
import { summarizeOfficialCheckLines as summarize } from "../scripts/summarize-official-check-log.mjs";
test("only allowlisted stages and public tracked code paths are retained", async () => {
  const data = [
    "$ eslint .",
    "$ prettier --check .",
    "[warn] packages/core/src/example.ts",
    "$ vitest run",
    "FAIL tests/world-core/example.test.ts > message PRIVATE_VALUE",
    "FAIL private/secret.test.ts",
    "secret=DO_NOT_PRINT",
    "packages/core/src/example.ts(2,3): error TS2322: secret",
    "another/path.ts(1,2): error TS1234: secret",
    "FAIL tests/nonexistent.test.ts",
    "> app@1.0 migration:rehearse",
  ];
  const r = await summarize(data, [
    "packages/core/src/example.ts",
    "tests/world-core/example.test.ts",
    "private/secret.test.ts",
  ]);
  assert.deepEqual(r, {
    lastStage: "migration:rehearse",
    visited: ["lint", "format:check", "test", "migration:rehearse"],
    failedPublicCodePaths: [
      "packages/core/src/example.ts",
      "tests/world-core/example.test.ts",
    ],
    compilerCodes: ["TS2322"],
  });
  assert.equal(JSON.stringify(r).includes("secret"), false);
});
