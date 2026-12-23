import { describe, expect, it } from "vitest";
import { createRegisteredContinuousSocialMatchDayZeroPublisher } from "../../apps/world-api/src/runtime/registered-continuous-social-match-publisher.js";
describe("continuous Social publisher binding", () => {
  it("rejects a copied connection, arbitrary callbacks and a worker-alias mock before any query", () => {
    let calls = 0;
    const db = {
      async query() {
        calls++;
        throw Error("must not query");
      },
      async transaction() {
        calls++;
        throw Error("must not transact");
      },
    };
    expect(() =>
      createRegisteredContinuousSocialMatchDayZeroPublisher({
        worldId: "WORLD_TEST",
        workerId: "WORKER_TEST",
        registrationRef: "REG_TEST",
        database: db,
        connection: {
          worldId: "WORLD_TEST",
          workerId: "WORKER_TEST",
          async publish() {
            calls++;
          },
        } as never,
        publisherDatabase: db,
      }),
    ).toThrow("CONTINUOUS_SOCIAL_GENUINE_RUNTIME_REQUIRED");
    expect(calls).toBe(0);
  });
});
