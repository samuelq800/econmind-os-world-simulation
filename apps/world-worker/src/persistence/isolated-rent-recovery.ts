import { simulationTicksForActiveRealMilliseconds } from '@econmind/core';
import type { DurableConsumptionClock } from '../preparation/durable-command-consumption.js';
import {
  assertDirectRentWorker,
  exactRentText,
  invalidBeneficialRentSource as invalid,
  rentReaderRoleScope,
} from './postgres-postwar-beneficial-housing-rent-originals.js';
import type { SqlDatabase, SqlExecutor } from './sql-database.js';

/** A read-only preflight can reject an unqueued original on business grounds.
 * It says nothing about a write attempt or an ambiguous transaction. */
export class IsolatedRentRecoveryCandidateIneligible extends Error {
  constructor(
    readonly commandId: string,
    reason: string,
  ) {
    super(reason);
    this.name = 'IsolatedRentRecoveryCandidateIneligible';
  }
}

export const ISOLATED_RENT_RECOVERY_CLOCK = 'TEST_ONLY_RENT_RECOVERY_V1';

interface RecoveryClockScope {
  readonly database: SqlDatabase;
  readonly worldId: string;
  readonly workerRole: string;
  readonly clockBindingRef: string;
  readonly environment: 'local' | 'ci';
}
interface RecoveryReader extends RecoveryClockScope {
  readonly observe: (transaction: SqlExecutor) => Promise<string>;
}

const clocks = new WeakMap<DurableConsumptionClock, RecoveryReader>();

export function createIsolatedRentRecoveryClock(
  config: RecoveryClockScope,
): DurableConsumptionClock {
  const { database, worldId, workerRole, clockBindingRef, environment } =
    config;
  if (
    !worldId.startsWith('WORLD_TEST_ONLY_') ||
    clockBindingRef !== ISOLATED_RENT_RECOVERY_CLOCK ||
    (environment !== 'local' && environment !== 'ci')
  )
    invalid('ISOLATED_RECOVERY_CLOCK_SCOPE_REQUIRED');

  const withReader = rentReaderRoleScope(workerRole);
  async function observe(tx: SqlExecutor): Promise<string> {
    await assertDirectRentWorker(tx, workerRole);
    return withReader(tx, async () => {
      const result = await tx.query<{ elapsed: string }>(
        'select world_v2.test_only_rent_elapsed_ms($1)::text as elapsed',
        [worldId],
      );
      return simulationTicksForActiveRealMilliseconds(
        exactRentText(result.rows[0]?.elapsed),
      );
    });
  }
  const clock: DurableConsumptionClock = Object.freeze({
    nowReal: () => new Date().toISOString(),
    simTime: async (world: string) => {
      if (world !== worldId) invalid('EXACT_WORLD_REQUIRED');
      return database.transaction(observe);
    },
  });
  clocks.set(clock, { ...config, observe });
  return clock;
}

/** Only an explicitly constructed, same-database and same-world clock supports
 * catch-up. Generic fixture callbacks retain the original exact-tick contract. */
export function isolatedRentRecoveryReader(
  clock: DurableConsumptionClock,
  scope: Omit<RecoveryClockScope, 'environment'>,
  environment: RecoveryClockScope['environment'] | null,
): RecoveryReader | undefined {
  const recovery = clocks.get(clock);
  if (
    recovery &&
    (recovery.database !== scope.database ||
      recovery.worldId !== scope.worldId ||
      recovery.workerRole !== scope.workerRole ||
      recovery.clockBindingRef !== scope.clockBindingRef ||
      recovery.environment !== environment)
  )
    invalid('EXACT_ISOLATED_RECOVERY_TRANSPORT_REQUIRED');
  return recovery;
}
