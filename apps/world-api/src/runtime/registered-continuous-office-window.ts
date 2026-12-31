/** This counter can only pause the existing resident. A cleared counter is
 * never proof that a prior write committed, or that a queue is empty. */
import type { RegisteredResidentInput } from './registered-resident-consumer.js';
type Gate = () => boolean;
type Check = RegisteredResidentInput['advanceAndStage'];
type Release = () => void;
const starts = new WeakMap<Gate, () => Release>();

/** Called synchronously after the existing gate check and before dispatch.
 * Neither GET / recovery nor unregistered hosts acquire a write slot. */
export function observeRegisteredOfficeWrite(gate: Gate | undefined) {
  return gate ? starts.get(gate)?.() : undefined;
}

export function createRegisteredOfficeWriteWindow(
  check: Check,
  checkInMs: number,
) {
  let active = 0;
  let sealed = true;
  let checking = false;
  return Object.freeze({
    bind(previous: Gate): Gate {
      const gate = () => sealed || previous();
      starts.set(gate, () => {
        if (sealed) throw Error('CONTINUOUS_MANUAL_TURN_CLOSED');
        active++;
        let done = false;
        return () => {
          if (!done) {
            done = true;
            active--;
          }
        };
      });
      return gate;
    },
    async checkQueue(...args: Parameters<Check>): ReturnType<Check> {
      // Do not await I/O while holding up renewal. Close new admission first,
      // then observe the real command promises on a later bounded turn.
      if (checking) throw Error('CONTINUOUS_MANUAL_TURN_IN_PROGRESS');
      sealed = true;
      if (active !== 0) return { state: 'HOLD', checkInMs };
      checking = true;
      try {
        const decision = await check(...args);
        sealed = decision.state !== 'CURRENT' || decision.drainOnly === true;
        return decision;
      } finally {
        checking = false;
      }
    },
  });
}
