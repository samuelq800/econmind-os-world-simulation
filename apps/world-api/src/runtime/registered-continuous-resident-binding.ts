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
import {
  isConfiguredRegisteredNodeService,
  type ConfiguredRegisteredNodeService,
} from './registered-node-service.js';
import { restoreSimulationSchedulerState } from '@econmind/core';
import { createRegisteredContinuousScheduleCompaction } from './registered-continuous-schedule-compaction.js';
import { createRegisteredContinuousControlRead } from './registered-continuous-control-read.js';
import { createRegisteredConsumerRecovery } from './registered-consumer-recovery.js';
import { createRegisteredAdditionalDuePublisher } from './registered-continuous-additional-due-publisher.js';

type Database = Parameters<
  typeof createRegisteredContinuousClockPort
>[0]['database'];
type Industry = Parameters<
  typeof createRegisteredContinuousIndustryDuePublisher
>[0]['publisher'];
type Additional = Pick<
  Parameters<typeof createRegisteredAdditionalDuePublisher>[0],
  'publishSocialMatch' | 'publishIndustryWage'
>;

/** Binding only: no listener, pulse, lease mutation or start here.
 * Actual pulse comes from the already opened resident lifecycle before each
 * committed control read. Losing a pulse or uncertain DB result halts; a new
 * process cannot self-enroll. This partial-domain bridge remains HOLD until
 * the separately installed owner verifies complete real due coverage. */
export async function bindContinuousResidentWithIndustry(input: {
  readonly configurationPath: string;
  readonly preopenRegistrationRef: string;
  readonly control: RegisteredResidentHost['control'];
  /** The genuine PREOPEN writer/readers remain bound until atomic start transfer. */
  readonly preopenLease: NonNullable<RegisteredResidentHost['preopenLease']>;
  readonly open: RegisteredResidentHost['open'];
  readonly database: Database;
  readonly expectedReleaseSha256: string;
  readonly checkInMs: number;
  readonly industry?: NonNullable<Industry>;
  readonly additional?: Additional;
  readonly getConfiguredService?: () =>
    ConfiguredRegisteredNodeService | undefined;
  /** From the genuine #268 registered cohort and source publisher on the same worker scope. */
  readonly rent: Readonly<{
    registerCohort(): Promise<'CURRENT' | 'REGISTERED'>;
    close?(): Promise<void>;
    publishDue(
      head: Parameters<
        NonNullable<
          Parameters<
            typeof createRegisteredContinuousDueStage
          >[0]['publishDomainDue']
        >
      >[0],
    ): Promise<void>;
  }>;
}) {
  const c = input.control;
  if (
    !Number.isSafeInteger(c.idleMaxMs) ||
    c.idleMaxMs < 1 ||
    c.idleMaxMs > 5000 ||
    c.idleMinMs < 1 ||
    c.idleMinMs > c.idleMaxMs ||
    !input.preopenLease ||
    typeof input.preopenLease.readLatestFact !== 'function' ||
    typeof input.preopenLease.readCurrent !== 'function' ||
    typeof input.preopenLease.extendHeld !== 'function' ||
    !input.rent ||
    typeof input.rent.registerCohort !== 'function' ||
    typeof input.rent.publishDue !== 'function' ||
    !Number.isSafeInteger(input.checkInMs) ||
    input.checkInMs < 1 ||
    input.checkInMs > 5000 ||
    (input.getConfiguredService
      ? Boolean(input.industry || input.additional)
      : !input.industry || !input.additional) ||
    (input.industry &&
      (c.worldId !== input.industry.socialConnection.worldId ||
        c.workerId !== input.industry.socialConnection.workerId))
  )
    throw Error('CONTINUOUS_RESIDENT_EXACT_BOUNDED_SCOPE_REQUIRED');
  const scope = {
    worldId: c.worldId,
    registrationRef: c.registrationRef,
    database: input.database,
  };
  const actualControl = createRegisteredContinuousControlRead({
    ...scope,
    workerId: c.workerId,
    preopenRegistrationRef: input.preopenRegistrationRef,
  });
  const recovery = createRegisteredConsumerRecovery(scope);
  const pulse = createRegisteredContinuousHostPulse({
    ...scope,
    expectedReleaseSha256: input.expectedReleaseSha256,
  });
  const industry = await createRegisteredContinuousIndustryDuePublisher({
    ...scope,
    ...(input.getConfiguredService
      ? {
          getConfiguredService: input.getConfiguredService,
          workerId: c.workerId,
        }
      : { publisher: input.industry! }),
  });
  try {
    const configured = () => {
      const s = input.getConfiguredService?.();
      if (
        !isConfiguredRegisteredNodeService(s) ||
        s.worldId !== c.worldId ||
        s.workerId !== c.workerId ||
        s.registrationRef !== c.registrationRef ||
        !s.ready()
      )
        throw Error('CONTINUOUS_ADDITIONAL_ACTUAL_CONFIGURED_SERVICE_REQUIRED');
      return s;
    };
    const additional = createRegisteredAdditionalDuePublisher({
      ...scope,
      ...(input.getConfiguredService
        ? {
            publishSocialMatch: (
              scope: Parameters<Additional['publishSocialMatch']>[0],
            ) => configured().publishContinuousSocialMatch(scope),
            publishIndustryWage: (
              scope: Parameters<Additional['publishIndustryWage']>[0],
            ) => configured().publishIndustryDueWage(scope),
          }
        : input.additional!),
    });
    const stageDue = createRegisteredContinuousDueStage({
      ...scope,
      checkInMs: input.checkInMs,
      async publishDomainDue(head) {
        // Both registered readers inspect the same earliest immutable event.
        // Never parallelize authoritative publication or create a second consumer.
        await industry.publish(head);
        await additional(head);
        await input.rent.publishDue(head);
      },
    });
    const drainSchedule = createRegisteredContinuousScheduleDrain(scope);
    const compactSchedule = createRegisteredContinuousScheduleCompaction(scope);
    // Only a full batch of verified completed work needs an extra protected
    // archive turn. A revision change returns HOLD before any clock advance.
    const registerSchedule = async (
      head: Parameters<typeof drainSchedule>[0],
    ): Promise<'CURRENT' | 'REGISTERED'> => {
      const completed = restoreSimulationSchedulerState(
        head.schedulerBytes,
      ).scheduledEvents.filter((x) => x.status === 'COMPLETED').length;
      if (completed >= 64) {
        if ((await compactSchedule()) !== 'COMPACTED')
          throw Error('CONTINUOUS_COMPACTION_HEAD_CHANGED');
        return 'REGISTERED';
      }
      const existing = await drainSchedule(head);
      if (existing !== 'CURRENT') return existing;
      // At most one fact mutation per turn. Rent cohort verifies its own fresh
      // checkpoint and returns REGISTERED so clock advancement waits for reread.
      return input.rent.registerCohort();
    };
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
      preopenLease: input.preopenLease,
      control: Object.freeze({
        ...c,
        async observe() {
          // This pulse is not readiness itself: missing source/lease/domain
          // proof is denied in the actual database. No catch/retry fallback.
          await pulse();
          const leased = await c.observe();
          const observation = await actualControl();
          if (
            leased.worldId !== observation.worldId ||
            leased.workerId !== observation.workerId ||
            leased.registrationRef !== observation.registrationRef ||
            leased.mode !== observation.mode ||
            leased.revision !== observation.revision ||
            leased.intake !== observation.intake
          )
            throw Error('CONTINUOUS_RESIDENT_CONTROL_LEASE_EPOCH_MISMATCH');
          const checked = await recovery.read();
          return Object.freeze({
            ...observation,
            checkInMs: Math.min(leased.checkInMs, observation.checkInMs),
            recovery:
              observation.recovery === 'CLEAR' && leased.recovery === 'CLEAR'
                ? checked
                : 'REQUIRED',
          });
        },
      }),
      checkQueue: clock.advanceAndStage,
      async open(ports) {
        let service: Awaited<ReturnType<RegisteredResidentHost['open']>>;
        try {
          service = await input.open(ports);
        } catch (e) {
          const cleanup = await Promise.allSettled([
            industry.close(),
            input.rent.close?.(),
          ]);
          const failures = cleanup.filter(
            (x): x is PromiseRejectedResult => x.status === 'rejected',
          );
          if (failures.length)
            throw new AggregateError(
              [e, ...failures.map((x) => x.reason)],
              'CONTINUOUS_RESIDENT_OPEN_DRAIN_FAILED',
              { cause: e },
            );
          throw e;
        }
        return Object.freeze({
          ...service,
          consumer: recovery.wrap(service.consumer),
          async shutdown() {
            const outcomes = await Promise.allSettled([
              industry.close(),
              input.rent.close?.(),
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
    const cleanup = await Promise.allSettled([
      industry.close(),
      input.rent.close?.(),
    ]);
    const failures = cleanup.filter(
      (x): x is PromiseRejectedResult => x.status === 'rejected',
    );
    if (failures.length)
      throw new AggregateError(
        [e, ...failures.map((x) => x.reason)],
        'CONTINUOUS_RESIDENT_BIND_DRAIN_FAILED',
        { cause: e },
      );
    throw e;
  }
}
