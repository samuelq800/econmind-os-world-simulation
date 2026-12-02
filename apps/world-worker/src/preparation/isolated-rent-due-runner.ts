import { setTimeout as delay } from 'node:timers/promises';
import {
  publishPostwarBeneficialRentDue,
  type RegisteredRentDueSelector,
  type RegisteredRentQueueResult,
} from '../persistence/postwar-beneficial-rent-due-publisher.js';
import type { PostwarBeneficialHousingRentRuntime } from '../persistence/postwar-beneficial-housing-rent-runtime.js';
import {
  createIsolatedBeneficialRentConsumptionPreparation,
  type DurableConsumptionStep,
} from './durable-command-consumption.js';

type RentWakeResult =
  | Readonly<{ status: 'CANCELLED' }>
  | Readonly<{
      status: 'ALREADY_FINALIZED';
      publication: Readonly<RegisteredRentQueueResult>;
    }>
  | Readonly<{
      status: 'ATTEMPTED';
      publication: Readonly<RegisteredRentQueueResult>;
      step: DurableConsumptionStep;
    }>;

interface IsolatedRentAttempt {
  readonly runtime: Readonly<PostwarBeneficialHousingRentRuntime>;
  readonly selector: RegisteredRentDueSelector;
  readonly environment: NodeJS.ProcessEnv;
}

/** A selected period always uses the same finite consumer and fresh source
 * checks, whether found by the recovery host or a single scheduled wake. */
export function prepareIsolatedRentAttempt(input: IsolatedRentAttempt) {
  const { runtime, environment } = input;
  const selector = Object.freeze({ ...input.selector });
  if (selector.environment !== environment.ECONMIND_ENV)
    throw new Error('Rent wake must use the same local or CI environment');
  const consumer = createIsolatedBeneficialRentConsumptionPreparation({
    runtime,
    worldId: selector.worldId,
    commandId: selector.commandId,
    environment,
  });
  return {
    async consume(): Promise<Exclude<RentWakeResult, { status: 'CANCELLED' }>> {
      const publication = await publishPostwarBeneficialRentDue({
        runtime,
        ...selector,
      });
      if (publication.status === 'FINALIZED')
        return { status: 'ALREADY_FINALIZED', publication };
      consumer.startPreparation();
      const step = await consumer.consumeOnce();
      return { status: 'ATTEMPTED', publication, step };
    },
    stop: () => consumer.stop(),
  };
}

/** Explicit one-shot wake for a registered TEST_ONLY rental period. The timer
 * chooses when to check. Only the registered source and Clock decide if rent is due. */
export function scheduleIsolatedRentDueOnce(
  input: IsolatedRentAttempt & {
    readonly delayMs: number;
  },
): Readonly<{
  done: Promise<RentWakeResult>;
  stop(): Promise<RentWakeResult>;
}> {
  const { delayMs } = input;
  if (!Number.isInteger(delayMs) || delayMs < 1 || delayMs > 2_147_483_647)
    throw new RangeError('Rent wake requires a positive supported timer delay');
  const attempt = prepareIsolatedRentAttempt(input);
  const alarm = new AbortController();
  async function wake(): Promise<RentWakeResult> {
    try {
      await delay(delayMs, undefined, { signal: alarm.signal });
    } catch (error) {
      if (
        alarm.signal.aborted &&
        error instanceof Error &&
        error.name === 'AbortError'
      )
        return { status: 'CANCELLED' };
      throw error;
    }
    return attempt.consume();
  }
  const done = wake().finally(() => attempt.stop());
  return Object.freeze({
    done,
    stop() {
      alarm.abort();
      return done;
    },
  });
}
