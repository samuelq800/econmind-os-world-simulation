/** Existing protected Industry/Social publisher logins, pinned to one direct
 * physical backend each. No role creation, grant, source registration or
 * launch. The database still independently attests both actual backends. */
import { Pool } from 'pg';
import { continuousDomainPublisherDirectConfigs } from './registered-continuous-host-config.js';
import {
  createPinnedRegisteredWorker,
  type PinnedRegisteredWorker,
} from './registered-pinned-worker.js';
import {
  isConfiguredContinuousHostTransport,
  type ConfiguredContinuousHostTransport,
} from './registered-continuous-host-transport.js';
const issued = new WeakSet<object>();
export async function openConfiguredContinuousDomainPublishers(input: {
  readonly transport: ConfiguredContinuousHostTransport;
  readonly environment: NodeJS.ProcessEnv;
  readonly industryRole: string;
  readonly socialRole: string;
  readonly signal: AbortSignal;
}) {
  const t = input.transport;
  if (!isConfiguredContinuousHostTransport(t))
    throw Error('CONTINUOUS_DOMAIN_ACTUAL_HOST_REQUIRED');
  input.signal.throwIfAborted();
  await t.verifyConfiguration();
  const roles = [input.industryRole, input.socialRole] as const;
  const configs = continuousDomainPublisherDirectConfigs({
    environment: input.environment,
    projectRef: t.projectRef,
    workerRole: t.worker.proof.role,
    industryRole: input.industryRole,
    socialRole: input.socialRole,
  });
  const pools: Pool[] = [],
    pinned: PinnedRegisteredWorker[] = [];
  let closing: Promise<void> | undefined;
  const close = () =>
    (closing ??= (async () => {
      const outcomes = await Promise.allSettled(
        pools.map(
          (pool, i) =>
            pinned[i]?.close() ??
            (!pool.ending && !pool.ended ? pool.end() : Promise.resolve()),
        ),
      );
      const failures = outcomes.filter(
        (x): x is PromiseRejectedResult => x.status === 'rejected',
      );
      if (failures.length)
        throw new AggregateError(
          failures.map((x) => x.reason),
          'CONTINUOUS_DOMAIN_PUBLISHER_DRAIN_FAILED',
        );
    })());
  try {
    for (let i = 0; i < configs.length; i++) {
      input.signal.throwIfAborted();
      const pool = new Pool({
        ...configs[i]!,
        max: 1,
        connectionTimeoutMillis: 10000,
      });
      pools.push(pool);
      pinned.push(await createPinnedRegisteredWorker(pool, roles[i]!));
    }
    const [industry, social] = pinned;
    if (
      !industry ||
      !social ||
      new Set([
        t.worker.proof.pid,
        t.writerSession.session_pid,
        industry.proof.pid,
        social.proof.pid,
      ]).size !== 4 ||
      industry.proof.serverStart !== t.worker.proof.serverStart ||
      social.proof.serverStart !== t.worker.proof.serverStart
    )
      throw Error('CONTINUOUS_DOMAIN_DISTINCT_SAME_HOST_REQUIRED');
    input.signal.throwIfAborted();
    await t.verifyConfiguration();
    const result = Object.freeze({
      worldId: t.worldId,
      workerId: t.workerId,
      registrationRef: t.registrationRef,
      industry,
      social,
      close,
    });
    issued.add(result);
    return result;
  } catch (e) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError(
        [e, cleanup],
        'CONTINUOUS_DOMAIN_PUBLISHER_CLEANUP_FAILED',
        { cause: cleanup },
      );
    }
    throw e;
  }
}
export type ConfiguredContinuousDomainPublishers = Awaited<
  ReturnType<typeof openConfiguredContinuousDomainPublishers>
>;
export function isConfiguredContinuousDomainPublishers(
  value: unknown,
): value is ConfiguredContinuousDomainPublishers {
  return typeof value === 'object' && value !== null && issued.has(value);
}
