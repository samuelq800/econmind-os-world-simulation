import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { parseCanonicalCommand } from "../../packages/core/src/commands/command.js";
import {
  parseContinuousSocialMatchDayZeroSource,
  assertContinuousSocialMatchDayZeroPublication,
} from "../../apps/world-api/src/runtime/registered-continuous-social-match-source.js";
const fp = "sha256:" + "a".repeat(64),
  eventFp = "sha256:" + "b".repeat(64),
  commandId = "COMMAND_SOCIAL_MATCH_" + "A".repeat(64);
const src = {
  countryId: "COUNTRY_01",
  planCommandId: "PLAN_A",
  planFingerprint: fp,
  planEventFingerprint: eventFp,
  planSimTime: "60000",
  dueDayIndex: "0",
  ruleVersion: "SOCIAL_JOB_MATCH_RULE_V1",
  schedulerKey: "SOCIAL_MATCH_DUE_" + "B".repeat(64),
  dueSimTime: "60000",
  startReceiptId: "START_1",
};
const payload = {
  schemaVersion: "social-job-match-settlement-v1",
  planCommandId: "PLAN_A",
  planFingerprint: fp,
  dueDayIndex: "0",
  ruleVersion: "SOCIAL_JOB_MATCH_RULE_V1",
};
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
function command(overrides: Record<string, unknown> = {}) {
  return parseCanonicalCommand(
    {
      schemaVersion: "command-v1",
      actorId: "ACTOR_SOCIAL_MATCH_A",
      authSubject: "11111111-1111-4111-8111-111111111111",
      commandId,
      commandType: "CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1",
      correlationId: "CORR_1",
      countryId: "COUNTRY_01",
      expectedWorldVersion: "1",
      idempotencyKey: commandId,
      officeId: null,
      simTime: "60000",
      submittedAtReal: "2026-12-24T00:00:00.000Z",
      worldId: "WORLD_TEST",
      payload,
      ...overrides,
    },
    digest,
  );
}
describe("continuous Social source handoff", () => {
  it("accepts only genuine Core command shape for the exact committed plan", () => {
    const s = parseContinuousSocialMatchDayZeroSource(src);
    expect(() =>
      assertContinuousSocialMatchDayZeroPublication("WORLD_TEST", s, command()),
    ).not.toThrow();
    expect(() =>
      assertContinuousSocialMatchDayZeroPublication(
        "WORLD_TEST",
        s,
        command({ countryId: "COUNTRY_02" }),
      ),
    ).toThrow();
    expect(() =>
      assertContinuousSocialMatchDayZeroPublication(
        "WORLD_TEST",
        s,
        command({ simTime: "60001" }),
      ),
    ).toThrow();
    expect(() =>
      assertContinuousSocialMatchDayZeroPublication(
        "WORLD_TEST",
        s,
        command({ payload: { ...payload, planFingerprint: eventFp } }),
      ),
    ).toThrow();
    expect(() =>
      assertContinuousSocialMatchDayZeroPublication(
        "WORLD_TEST",
        s,
        command({ idempotencyKey: "OTHER" }),
      ),
    ).toThrow();
    expect(() =>
      parseContinuousSocialMatchDayZeroSource({ ...src, extra: true }),
    ).toThrow();
    expect(() =>
      parseContinuousSocialMatchDayZeroSource({
        ...src,
        dueSimTime: "86400000",
      }),
    ).toThrow();
    expect(() =>
      parseContinuousSocialMatchDayZeroSource({ ...src, dueDayIndex: "1" }),
    ).toThrow();
  });
});
