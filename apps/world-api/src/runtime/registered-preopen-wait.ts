import { setTimeout as pause } from 'node:timers/promises';

/** The provider owns its bounded I/O. Wait for it to settle before draining.
 * A successful read that arrived after cancellation cannot open a listener. */
export async function waitForPreopenObservation(
  bootstrap: AbortSignal,
  observe: () => Promise<unknown>,
): Promise<void> {
  for (;;) {
    bootstrap.throwIfAborted();
    try {
      await observe();
    } catch (error) {
      if (
        !(error instanceof Error) ||
        error.message !== 'PREOPEN_SINGLE_OBSERVATION_REQUIRED'
      )
        throw error;
      await pause(1000, undefined, { signal: bootstrap });
      continue;
    }
    bootstrap.throwIfAborted();
    return;
  }
}
