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

import { readPostwarFinanceSocialRuntimeBinding } from '@econmind/world-worker/finance-social-runtime-connection';
import { createRegisteredManualQueueCheck } from './registered-continuous-manual-queue.js';
import { createRegisteredOfficeWriteWindow } from './registered-continuous-office-window.js';
import { createRegisteredContinuousWageDuePublisher } from './registered-continuous-wage-publisher.js';
import { createRegisteredContinuousSocialMatchDayZeroPublisher } from './registered-continuous-social-match-publisher.js';

type Database = Parameters<
  typeof createRegisteredContinuousClockPort
>[0]['database'];
type Industry = Parameters<
  typeof createRegisteredContinuousIndustryDuePublisher
>[0]['publisher'];

type Stage = ReturnType<typeof createRegisteredContinuousDueStage>;
type DuePublisher = {
  publish(head: Parameters<Stage>[0]['head']): Promise<void>;
};

/** Route only the first event in Core order. A missing publisher or an
 * unhandled head still goes through the database decision for that same head.
 * A publisher error stops this turn before the decision, as before. */
export function createRegisteredContinuousResidentDueStage(input: {
  readonly worldId: string;
  readonly registrationRef: string;
  readonly database: Database;
  readonly checkInMs: number;
  readonly industry: DuePublisher;
  readonly wage: DuePublisher | null;
  readonly socialDayZero: DuePublisher | null;
}): Stage {
  const {
    worldId,
    registrationRef,
    database,
    checkInMs,
    industry,
    wage,
    socialDayZero,
  } = input;
  const stage = createRegisteredContinuousDueStage({
    worldId,
    registrationRef,
    database,
    checkInMs,
  });
  return async (event) => {
    switch (event.due[0]?.eventType) {
      case 'INDUSTRY_FIRST_DAY_WORK_DUE_V1':
        await industry.publish(event.head);
        break;
      case 'INDUSTRY_OPERATING_WAGE_DUE_V1':
        await wage?.publish(event.head);
        break;
      case 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1':
        await socialDayZero?.publish(event.head);
        break;
    }
    return stage(event);
  };
}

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
    const stageDue = createRegisteredContinuousResidentDueStage({
      ...scope,
      checkInMs: input.checkInMs,
      industry,
      wage,
      socialDayZero,
    });
    const registerSchedule = createRegisteredContinuousScheduleDrain(scope);
    // Only the genuine Finance/Social worker may inspect this queue. The
    // clock database is a different principal. A partial host gets no new
    // database access and cannot acquire admission from a local observation.
    const checkManualQueue = input.wageConnection
      ? createRegisteredManualQueueCheck({
          worldId: c.worldId,
          database: readPostwarFinanceSocialRuntimeBinding(input.wageConnection)
            .database,
        })
      : undefined;
    const clock = createRegisteredContinuousClockPort({
      ...scope,
      workerId: c.workerId,
      fencingToken: c.fencingToken,
      checkInMs: input.checkInMs,
      stageDue,
      registerSchedule,
      ...(checkManualQueue ? { checkManualQueue } : {}),
    });
    const window = checkManualQueue
      ? createRegisteredOfficeWriteWindow(
          clock.advanceAndStage,
          input.checkInMs,
        )
      : undefined;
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
      checkQueue: window?.checkQueue ?? clock.advanceAndStage,
      async open(ports) {
        let service: Awaited<ReturnType<RegisteredResidentHost['open']>>;
        try {
          service = await input.open(
            window
              ? {
                  ...ports,
                  commandRecoveryRequired: window.bind(
                    ports.commandRecoveryRequired,
                  ),
                }
              : ports,
          );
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
