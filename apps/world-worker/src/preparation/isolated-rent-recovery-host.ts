import { createHash } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import {
  readPostwarBeneficialHousingRentRuntimeResources,
  type PostwarBeneficialHousingRentRuntime,
} from '../persistence/postwar-beneficial-housing-rent-runtime.js';
import { readFinalReceiptFrom } from '../persistence/atomic-transition-repository.js';
import { DurableV08LedgerLineageReader } from '../persistence/durable-v08-ledger-lineage-reader.js';
import { IsolatedRentRecoveryCandidateIneligible } from '../persistence/isolated-rent-recovery.js';
import { prepareIsolatedRentAttempt } from './isolated-rent-due-runner.js';
import { assertLocalPreparationEnvironment } from './durable-command-consumption.js';

export function isolatedRentRecoveryEnvironment(
  environment: NodeJS.ProcessEnv,
): 'local' | 'ci' {
  const name = environment.ECONMIND_ENV;
  if (
    (name !== 'local' && name !== 'ci') ||
    environment.ECONMIND_ISOLATED_RENT_RECOVERY !== '1'
  )
    throw Error('EXPLICIT_ISOLATED_RENT_RECOVERY_REQUIRED');
  assertLocalPreparationEnvironment(environment);
  return name;
}

type ScanStatus =
  'IDLE' | 'ALREADY_FINALIZED' | 'PROCESSED' | 'BLOCKED' | 'INELIGIBLE';

interface HostInput {
  readonly runtime: Readonly<PostwarBeneficialHousingRentRuntime>;
  readonly environment: NodeJS.ProcessEnv;
  readonly signal: AbortSignal;
  readonly reportScan: (
    status: ScanStatus,
    candidate?: { commandId: string; reason: string },
  ) => void;
}

async function scan({ runtime, signal, environment, reportScan }: HostInput) {
  let candidates;
  try {
    candidates = await runtime.discoverRegisteredDue();
  } catch (error) {
    // Only a read-only preflight rejecting an unqueued original may skip it.
    if (!(error instanceof IsolatedRentRecoveryCandidateIneligible))
      throw error;
    reportScan('INELIGIBLE', {
      commandId: error.commandId,
      reason: error.message,
    });
    return;
  }
  if (signal.aborted) return;
  const [selector] = candidates;
  if (!selector) return reportScan('IDLE');
  const attempt = prepareIsolatedRentAttempt({
    runtime,
    environment,
    selector,
  });
  try {
    const result = await attempt.consume();
    const step = result.status === 'ATTEMPTED' ? result.step : undefined;
    if (step?.status === 'PROCESSED' && step.source === 'NEW_FINAL')
      return reportScan(step.status);
    if (
      step?.status === 'BLOCKED' &&
      step.reason === 'ISOLATED_RENT_DIFFERENT_FIFO_HEAD'
    )
      return reportScan('BLOCKED', {
        commandId: selector.commandId,
        reason: step.reason,
      });
    // Reconcile a competing commit without retrying a blocked write. Only a
    // verified FINAL for this exact original can resolve an otherwise blocked step.
    const { database } = readPostwarBeneficialHousingRentRuntimeResources(
      runtime,
      selector.worldId,
    );
    const lineage = new DurableV08LedgerLineageReader({
      database,
      sha256Hex: (s) => createHash('sha256').update(s).digest('hex'),
    });
    const final = await database.transaction(async (tx) => {
      const original = await lineage.readCommandFrom(
        tx,
        selector.worldId,
        selector.commandId,
      );
      const receipt = await readFinalReceiptFrom(tx, original);
      if (receipt) {
        if (!runtime.assertRecoveryPublicationFrom)
          throw Error('RENT_RECOVERY_PUBLICATION_READER_REQUIRED');
        await runtime.assertRecoveryPublicationFrom(tx, original);
      }
      return receipt;
    });
    if (final?.outcome === 'COMMITTED') return reportScan('ALREADY_FINALIZED');
    if (step?.status === 'IDLE') return reportScan('IDLE');
    if (step?.status === 'FAILED') throw Error(step.reason);
    if (step?.status === 'BLOCKED')
      throw Error('RENT_RECOVERY_BLOCKED:' + step.reason);
    throw Error('RENT_RECOVERY_DURABLE_FINAL_REQUIRED');
  } finally {
    await attempt.stop();
  }
}

/** The process owns only wakeups. Abort drains the current attempt before
 * the caller closes the runtime or database connection. */
export async function runIsolatedRentRecoveryHost(
  input: HostInput,
): Promise<void> {
  const { signal } = input;
  isolatedRentRecoveryEnvironment(input.environment);
  while (!signal.aborted) {
    await scan(input);
    try {
      await delay(1000, undefined, { signal });
    } catch (error) {
      if (
        !signal.aborted ||
        !(error instanceof Error) ||
        error.name !== 'AbortError'
      )
        throw error;
    }
  }
}
