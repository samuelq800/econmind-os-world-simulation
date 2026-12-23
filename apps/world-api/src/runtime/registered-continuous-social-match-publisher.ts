/** Production binding review only. The existing fixed paged/mixed publisher
 * derives its command from actual originals and the exact committed plan.
 * The returned command alone is not a durable scheduler receipt. */
import { createHash } from "node:crypto";
import {
  isPostwarFinanceSocialRuntimeConnection,
  readPostwarFinanceSocialRuntimeBinding,
  type PostwarFinanceSocialRuntimeConnection,
} from "@econmind/world-worker/finance-social-runtime-connection";
import { readPostwarSocialRuntimeConnectionResources } from "@econmind/world-worker/social-runtime-connection";
import { publishPostwarMixedSocialMatchDue } from "@econmind/world-worker/social-match-publisher";
import {
  parseContinuousSocialMatchDayZeroSource,
  assertContinuousSocialMatchDayZeroPublication,
} from "./registered-continuous-social-match-source.js";
type Database = {
  query<Row extends object>(
    sql: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
};
type PublisherDatabase = Parameters<
  typeof publishPostwarMixedSocialMatchDue
>[0]["publisherDatabase"];
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u,
  hash = /^[a-f0-9]{64}$/u,
  rev = /^(0|[1-9][0-9]{0,18})$/u,
  tick = /^(0|[1-9][0-9]{0,18})$/u;
export function createRegisteredContinuousSocialMatchDayZeroPublisher(input: {
  readonly worldId: string;
  readonly workerId: string;
  readonly registrationRef: string;
  readonly database: Database;
  readonly connection: Readonly<PostwarFinanceSocialRuntimeConnection>;
  readonly publisherDatabase: PublisherDatabase;
}) {
  if (
    ![input.worldId, input.workerId, input.registrationRef].every((x) =>
      ref.test(x),
    ) ||
    !isPostwarFinanceSocialRuntimeConnection(input.connection, input.worldId) ||
    input.connection.workerId !== input.workerId
  )
    throw Error("CONTINUOUS_SOCIAL_GENUINE_RUNTIME_REQUIRED");
  const ports = readPostwarFinanceSocialRuntimeBinding(input.connection);
  const resources = readPostwarSocialRuntimeConnectionResources(
    ports.socialConnection,
  );
  if (
    ports.environment !== "production" ||
    ports.workerId !== input.workerId ||
    ports.worldId !== input.worldId ||
    input.publisherDatabase === ports.database ||
    input.publisherDatabase === ports.socialConnection.database ||
    (input.publisherDatabase as unknown) === input.database
  )
    throw Error("CONTINUOUS_SOCIAL_SEPARATE_PRODUCTION_PUBLISHER_REQUIRED");
  return Object.freeze({
    async publish(
      head: Readonly<{
        revision: string;
        factSha256: string;
        startReceiptId: string;
        observedAt: string;
        simTime: string;
      }>,
    ) {
      if (
        !rev.test(head.revision) ||
        !hash.test(head.factSha256) ||
        !ref.test(head.startReceiptId) ||
        !tick.test(head.simTime) ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(
          head.observedAt,
        ) ||
        new Date(head.observedAt).toISOString() !== head.observedAt
      )
        throw Error("CONTINUOUS_SOCIAL_CHECKPOINT_INVALID");
      const r = await input.database.query<{ s: unknown }>(
        "select world_v2.read_continuous_social_match_day_zero_due_source($1,$2,$3,$4) s",
        [input.worldId, input.registrationRef, head.revision, head.factSha256],
      );
      if (r.rows.length !== 1)
        throw Error("CONTINUOUS_SOCIAL_SOURCE_CARDINALITY");
      if (r.rows[0]!.s === null) return;
      const source = parseContinuousSocialMatchDayZeroSource(r.rows[0]!.s);
      const expected =
        "SOCIAL_MATCH_DUE_" +
        createHash("sha256")
          .update(
            JSON.stringify([
              input.worldId,
              source.planFingerprint,
              source.planEventFingerprint,
              source.ruleVersion,
            ]),
          )
          .digest("hex")
          .toUpperCase();
      if (
        source.startReceiptId !== head.startReceiptId ||
        BigInt(source.dueSimTime) > BigInt(head.simTime) ||
        BigInt(head.simTime) >= 86400000n ||
        source.schedulerKey !== expected ||
        !resources.countryIds.includes(source.countryId)
      )
        throw Error("CONTINUOUS_SOCIAL_DUE_SCOPE_CHANGED");
      const cmd = await publishPostwarMixedSocialMatchDue({
        socialConnection: ports.socialConnection,
        publisherDatabase: input.publisherDatabase,
        worldId: input.worldId,
        countryId: source.countryId,
        planCommandId: source.planCommandId,
        workerRole: resources.workerRole,
        observedAtReal: head.observedAt,
      });
      assertContinuousSocialMatchDayZeroPublication(input.worldId, source, cmd);
    },
  });
}
