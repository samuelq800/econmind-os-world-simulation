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

/** Explicit one-shot wake for a registered TEST_ONLY rental period. The timer
 * chooses when to check. Only the registered source and Clock decide if rent is due. */
export function scheduleIsolatedRentDueOnce(input: {
  readonly runtime: Readonly<PostwarBeneficialHousingRentRuntime>;
  readonly selector: RegisteredRentDueSelector;
  readonly environment: NodeJS.ProcessEnv;
  readonly delayMs: number;
}): Readonly<{
  done: Promise<RentWakeResult>;
  stop(): Promise<RentWakeResult>;
}> {
  const { runtime, delayMs, environment } = input;
  const selector = Object.freeze({ ...input.selector });
  if (!Number.isInteger(delayMs) || delayMs < 1 || delayMs > 2_147_483_647)
    throw new RangeError('Rent wake requires a positive supported timer delay');
  if (selector.environment !== environment.ECONMIND_ENV)
    throw new Error('Rent wake must use the same local or CI environment');

  const consumer = createIsolatedBeneficialRentConsumptionPreparation({
    runtime,
    worldId: selector.worldId,
    commandId: selector.commandId,
    environment,
  });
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
    const publication = await publishPostwarBeneficialRentDue({
      runtime,
      ...selector,
    });
    if (publication.status === 'FINALIZED')
      return { status: 'ALREADY_FINALIZED', publication };
    // The consumer checks the selected FIFO command before it writes. Uncertain
    // or blocked outcomes are returned to the caller without another attempt.
    consumer.startPreparation();
    const step = await consumer.consumeOnce();
    return { status: 'ATTEMPTED', publication, step };
  }
  const done = wake().finally(() => consumer.stop());
  return Object.freeze({
    done,
    stop() {
      alarm.abort();
      return done;
    },
  });
}
