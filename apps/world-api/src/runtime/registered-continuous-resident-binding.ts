/** Explicit composition of the existing single resident/consumer with durable
 * #261 clock, receipt-only due verification and exact live worker pulse.
 * A caller must already own the actual registered control, service, lease
 * supervisor, direct worker session and source/publisher ports. No CLI,
 * environment toggle, test source, or partial family adapter can confer
 * activation. The owner still requires genuine complete domain proof.
 */
import {
  bindRegisteredResidentHost,
  type RegisteredResidentHost,
} from './registered-resident-entry.js';
import {
  createRegisteredContinuousClockPort,
  createRegisteredContinuousDueStage,
  createRegisteredContinuousHostPulse,
  createRegisteredContinuousIndustryDuePublisher,
  createRegisteredContinuousScheduleDrain,
} from './registered-continuous-clock.js';

import { createRegisteredContinuousWageDuePublisher } from './registered-continuous-wage-publisher.js';
import { createRegisteredContinuousSocialMatchDayZeroPublisher } from './registered-continuous-social-match-publisher.js';

type Database = Parameters<
  typeof createRegisteredContinuousClockPort
>[0]['database'];
type Industry = Parameters<
  typeof createRegisteredContinuousIndustryDuePublisher
>[0]['publisher'];

/** Binding only: no listener, pulse, lease mutation or start here.
 * Actual pulse comes from the already opened resident lifecycle before each
 * committed control read. Losing a pulse or uncertain DB result halts; a new
 * process cannot self-enroll. This first-family bridge remains HOLD until
 * the separately installed owner verifies complete real due coverage. */
export async function bindContinuousResidentWithIndustry(input: {
  readonly configurationPath: string;
  readonly control: RegisteredResidentHost['control'];
  readonly open: RegisteredResidentHost['open'];
  readonly database: Database;
  readonly expectedReleaseSha256: string;
  readonly checkInMs: number;
  readonly industry: Industry;
  readonly wageConnection?: Parameters<
    typeof createRegisteredContinuousWageDuePublisher
  >[0]['connection'];
  readonly socialDayZero?: Pick<
    Parameters<typeof createRegisteredContinuousSocialMatchDayZeroPublisher>[0],
    'connection' | 'publisherDatabase'
  >;
}) {
  const c = input.control;
  if (
    !Number.isSafeInteger(c.idleMaxMs) ||
    c.idleMaxMs < 1 ||
    c.idleMaxMs > 5000 ||
    c.idleMinMs < 1 ||
    c.idleMinMs > c.idleMaxMs ||
    !Number.isSafeInteger(input.checkInMs) ||
    input.checkInMs < 1 ||
    input.checkInMs > 5000 ||
    c.worldId !== input.industry.socialConnection.worldId ||
    c.workerId !== input.industry.socialConnection.workerId ||
    (input.wageConnection !== undefined &&
      input.socialDayZero !== undefined &&
      input.wageConnection !== input.socialDayZero.connection)
  )
    throw Error('CONTINUOUS_RESIDENT_EXACT_BOUNDED_SCOPE_REQUIRED');
  const scope = {
    worldId: c.worldId,
    registrationRef: c.registrationRef,
    database: input.database,
  };
  const pulse = createRegisteredContinuousHostPulse({
    ...scope,
    expectedReleaseSha256: input.expectedReleaseSha256,
  });
  const industry = await createRegisteredContinuousIndustryDuePublisher({
    ...scope,
    publisher: input.industry,
  });
  try {
    const wage = input.wageConnection
      ? createRegisteredContinuousWageDuePublisher({
          ...scope,
          workerId: c.workerId,
          connection: input.wageConnection,
        })
      : null;
    const socialDayZero = input.socialDayZero
      ? createRegisteredContinuousSocialMatchDayZeroPublisher({
          ...scope,
          workerId: c.workerId,
          connection: input.socialDayZero.connection,
          publisherDatabase: input.socialDayZero.publisherDatabase,
        })
      : null;
    const stageDue = createRegisteredContinuousDueStage({
      ...scope,
      checkInMs: input.checkInMs,
      async publishDomainDue(head) {
        await industry.publish(head);
        if (wage) await wage.publish(head);
        if (socialDayZero) await socialDayZero.publish(head);
      },
    });
    const registerSchedule = createRegisteredContinuousScheduleDrain(scope);
    const clock = createRegisteredContinuousClockPort({
      ...scope,
      workerId: c.workerId,
      fencingToken: c.fencingToken,
      checkInMs: input.checkInMs,
      stageDue,
      registerSchedule,
    });
    bindRegisteredResidentHost({
      configurationPath: input.configurationPath,
      control: Object.freeze({
        ...c,
        async observe() {
          // This pulse is not readiness itself: missing source/lease/domain
          // proof is denied in the actual database. No catch/retry fallback.
          await pulse();
          return c.observe();
        },
      }),
      checkQueue: clock.advanceAndStage,
      async open(ports) {
        let service: Awaited<ReturnType<RegisteredResidentHost['open']>>;
        try {
          service = await input.open(ports);
        } catch (e) {
          await industry.close();
          throw e;
        }
        return Object.freeze({
          ...service,
          async shutdown() {
            const outcomes = await Promise.allSettled([
              industry.close(),
              service.shutdown(),
            ]);
            const failures = outcomes.filter((x) => x.status === 'rejected');
            if (failures.length)
              throw new AggregateError(
                failures,
                'CONTINUOUS_RESIDENT_DRAIN_FAILED',
              );
          },
        });
      },
    });
  } catch (e) {
    await industry.close();
    throw e;
  }
}
