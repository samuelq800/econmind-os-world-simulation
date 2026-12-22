/** Actual owner control read, including the exact PREOPEN predecessor to
 * be held on the same writer backend until the atomic handoff. */
import type { RegisteredResidentInput } from './registered-resident-consumer.js';
import type { createRegisteredContinuousClockPort } from './registered-continuous-clock.js';
type DB = Parameters<typeof createRegisteredContinuousClockPort>[0]['database'];
type Observation = Awaited<ReturnType<RegisteredResidentInput['observe']>>;
export type NativeControlObservation = Observation &
  Readonly<{ preopenRef: string; startReceiptId: string | null }>;
export function createRegisteredContinuousControlRead(input: {
  readonly database: DB;
  readonly worldId: string;
  readonly workerId: string;
  readonly registrationRef: string;
  readonly preopenRegistrationRef: string;
}): () => Promise<NativeControlObservation> {
  const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u;
  if (
    ![
      input.worldId,
      input.workerId,
      input.registrationRef,
      input.preopenRegistrationRef,
    ].every((x) => ref.test(x)) ||
    input.registrationRef === input.preopenRegistrationRef
  )
    throw Error('CONTINUOUS_CONTROL_EXACT_SCOPE_REQUIRED');
  let last = -Infinity,
    revision = -1n,
    halted = false;
  return async () => {
    if (halted) throw Error('CONTINUOUS_CONTROL_RECOVERY_REQUIRED');
    try {
      const r = await input.database.query<{ s: unknown }>(
        'select world_v2.read_continuous_registered_control($1,$2) s',
        [input.worldId, input.registrationRef],
      );
      if (
        r.rows.length !== 1 ||
        !r.rows[0]!.s ||
        typeof r.rows[0]!.s !== 'object'
      )
        throw Error('CONTINUOUS_CONTROL_SINGLE_RESULT_REQUIRED');
      const v = r.rows[0]!.s as Observation & {
        preopenRef: string;
        fencingToken: string;
        startReceiptId: string | null;
      };
      if (
        v.worldId !== input.worldId ||
        v.workerId !== input.workerId ||
        v.registrationRef !== input.registrationRef ||
        v.preopenRef !== input.preopenRegistrationRef ||
        v.fencingToken !== '1' ||
        v.executionMode !== 'CONTINUOUS' ||
        v.intake !== 'CLOSED' ||
        !['CLEAR', 'REQUIRED'].includes(v.recovery) ||
        !['PREOPEN', 'RUNNING'].includes(v.mode) ||
        v.revision !== (v.mode === 'PREOPEN' ? '0' : '1') ||
        (v.mode === 'PREOPEN'
          ? v.startReceiptId !== null
          : !ref.test(v.startReceiptId ?? '')) ||
        !Number.isSafeInteger(v.checkInMs) ||
        v.checkInMs < 1 ||
        v.checkInMs > 5000
      )
        throw Error('CONTINUOUS_CONTROL_ORIGINAL_REQUIRED');
      const observed = Date.parse(v.observedAtReal);
      if (
        !Number.isFinite(observed) ||
        new Date(observed).toISOString() !== v.observedAtReal ||
        observed < last ||
        BigInt(v.revision) < revision
      )
        throw Error('CONTINUOUS_CONTROL_STALE_ORIGINAL');
      last = observed;
      revision = BigInt(v.revision);
      return Object.freeze({
        worldId: v.worldId,
        workerId: v.workerId,
        registrationRef: v.registrationRef,
        revision: v.revision,
        executionMode: v.executionMode,
        mode: v.mode,
        intake: v.intake,
        recovery: v.recovery,
        observedAtReal: v.observedAtReal,
        checkInMs: v.checkInMs,
        preopenRef: v.preopenRef,
        startReceiptId: v.startReceiptId,
      });
    } catch (e) {
      halted = true;
      throw e;
    }
  };
}
