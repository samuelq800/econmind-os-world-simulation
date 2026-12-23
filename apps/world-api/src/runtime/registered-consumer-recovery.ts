/** Durable custody over the actual resident consumer. The wrapper never
 * enqueues, claims, fabricates a receipt, republishes, or retries an economic
 * transition. A lost acknowledgement leaves the persisted BEGIN unresolved. */
import type { RegisteredResidentHost } from './registered-resident-entry.js';
import type { createRegisteredContinuousClockPort } from './registered-continuous-clock.js';
type Database = Parameters<
  typeof createRegisteredContinuousClockPort
>[0]['database'];
type Consumer = Awaited<ReturnType<RegisteredResidentHost['open']>>['consumer'];
export function createRegisteredConsumerRecovery(input: {
  readonly database: Database;
  readonly worldId: string;
  readonly registrationRef: string;
}) {
  if (
    ![input.worldId, input.registrationRef].every((x) =>
      /^[A-Z][A-Z0-9_-]{0,255}$/u.test(x),
    )
  )
    throw Error('CONTINUOUS_RECOVERY_SCOPE_REQUIRED');
  const scope = [input.worldId, input.registrationRef] as const;
  let active = false,
    halted = false;
  async function one(sql: string, values: readonly unknown[]) {
    const r = await input.database.query<{ s: unknown }>(sql, values);
    if (r.rows.length !== 1)
      throw Error('CONTINUOUS_RECOVERY_SINGLE_RESULT_REQUIRED');
    return r.rows[0]!.s;
  }
  async function read(): Promise<'CLEAR' | 'REQUIRED'> {
    if (halted || active) return 'REQUIRED';
    try {
      const s = await one(
        'select world_v2.read_continuous_consumer_recovery($1,$2) s',
        scope,
      );
      if (s !== 'CLEAR' && s !== 'REQUIRED')
        throw Error('CONTINUOUS_RECOVERY_RESULT_REQUIRED');
      return s;
    } catch (e) {
      halted = true;
      throw e;
    }
  }
  function wrap(consumer: Consumer): Consumer {
    return Object.freeze({
      async consumeOnce() {
        if (halted || active)
          throw Error('CONTINUOUS_CONSUMER_REQUIRES_RECOVERY');
        active = true;
        try {
          const result = await one(
            'select world_v2.begin_continuous_consumer_turn($1,$2) s',
            scope,
          );
          if (!result || typeof result !== 'object' || Array.isArray(result))
            throw Error('CONTINUOUS_RECOVERY_BEGIN_REQUIRED');
          const begun = result as {
            status?: unknown;
            ordinal?: unknown;
            commandId?: unknown;
          };
          if (begun.status === 'IDLE')
            return Object.freeze({ status: 'IDLE' as const });
          if (
            begun.status !== 'BEGUN' ||
            typeof begun.ordinal !== 'string' ||
            !/^[1-9][0-9]{0,18}$/u.test(begun.ordinal) ||
            BigInt(begun.ordinal) > 9223372036854775807n ||
            typeof begun.commandId !== 'string' ||
            begun.commandId.length < 1 ||
            begun.commandId.length > 500
          )
            throw Error('CONTINUOUS_RECOVERY_BEGIN_REQUIRED');
          const step = await consumer.consumeOnce();
          if (
            step.status !== 'PROCESSED' ||
            step.commandId !== begun.commandId ||
            step.derivedPublication?.status === 'UNAVAILABLE'
          )
            throw Error('CONTINUOUS_CONSUMER_UNCONFIRMED');
          // Only the genuine returned derived publication is acknowledged. The
          // DB separately verifies the actual FINAL, original head and a
          // non-revoked persisted document, not the caller's claimed counts.
          const submitted = {
            status: step.status,
            commandId: step.commandId,
            ...(step.derivedPublication
              ? { derivedPublication: step.derivedPublication }
              : {}),
          };
          const done = await one(
            'select world_v2.finish_continuous_consumer_turn($1,$2,$3,$4,$5::jsonb) s',
            [
              ...scope,
              begun.ordinal,
              begun.commandId,
              JSON.stringify(submitted),
            ],
          );
          if (done !== 'COMPLETED')
            throw Error('CONTINUOUS_RECOVERY_COMPLETION_REQUIRED');
          return step;
        } catch (e) {
          halted = true;
          throw e;
        } finally {
          active = false;
        }
      },
    });
  }
  return Object.freeze({ read, wrap });
}
