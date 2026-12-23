/** Bind only the existing genuine production Finance/Social runtime, never
 * a caller-supplied wage callback or synthetic publisher. Domain owner proof,
 * actual lawful source reads and same session remain separate deployment gates. */
import {
  isPostwarFinanceSocialRuntimeConnection,
  readPostwarFinanceSocialRuntimeBinding,
  type PostwarFinanceSocialRuntimeConnection,
} from '@econmind/world-worker/finance-social-runtime-connection';
import {
  parseContinuousWageDueSource,
  assertContinuousWagePublication,
} from './registered-continuous-wage-source.js';
type Database = {
  query<Row extends object>(
    sql: string,
    values: readonly unknown[],
  ): Promise<{ rows: Row[] }>;
};
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u,
  hash = /^[a-f0-9]{64}$/u,
  revision = /^(0|[1-9][0-9]{0,18})$/u;
export function createRegisteredContinuousWageDuePublisher(input: {
  readonly worldId: string;
  readonly workerId: string;
  readonly registrationRef: string;
  readonly database: Database;
  readonly connection: Readonly<PostwarFinanceSocialRuntimeConnection>;
}) {
  if (
    ![input.worldId, input.workerId, input.registrationRef].every((x) =>
      ref.test(x),
    ) ||
    !isPostwarFinanceSocialRuntimeConnection(input.connection, input.worldId) ||
    input.connection.workerId !== input.workerId
  )
    throw Error('CONTINUOUS_WAGE_GENUINE_RUNTIME_REQUIRED');
  const ports = readPostwarFinanceSocialRuntimeBinding(input.connection);
  if (
    ports.environment !== 'production' ||
    ports.workerId !== input.workerId ||
    ports.worldId !== input.worldId
  )
    throw Error('CONTINUOUS_WAGE_PRODUCTION_SCOPE_REQUIRED');
  return Object.freeze({
    async publish(head: Readonly<{ revision: string; factSha256: string }>) {
      if (!revision.test(head.revision) || !hash.test(head.factSha256))
        throw Error('CONTINUOUS_WAGE_CHECKPOINT_REQUIRED');
      const rows = await input.database.query<{ s: unknown }>(
        'select world_v2.read_continuous_industry_wage_due_source($1,$2,$3,$4) s',
        [input.worldId, input.registrationRef, head.revision, head.factSha256],
      );
      if (rows.rows.length !== 1)
        throw Error('CONTINUOUS_WAGE_SOURCE_CARDINALITY');
      const raw = rows.rows[0]!.s;
      if (raw === null) return;
      const s = parseContinuousWageDueSource(raw);
      const result = await input.connection.publishIndustryDueWage({
        countryId: s.countryId,
        facilityId: s.facilityId,
        runId: s.runId,
      });
      assertContinuousWagePublication(input.worldId, s, result);
    },
  });
}
