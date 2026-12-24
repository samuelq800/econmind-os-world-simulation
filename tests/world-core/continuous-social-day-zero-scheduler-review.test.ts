import { describe, expect, it } from 'vitest';
import { SimTime } from '../../packages/core/src/numeric/sim-time.js';
import { advanceClockInput } from '../../packages/core/src/time/simulation-clock.js';
import {
  scheduledEventId,
  schedulerPriorityId,
} from '../../packages/core/src/ids.js';
import {
  advanceRunningSimulationScheduler,
  createSimulationScheduler,
  startSimulationSeason,
  scheduleEventInput,
  scheduleSimulationEvent,
  pendingDueSimulationEventsInOrder,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
} from '../../packages/core/src/time/simulation-scheduler.js';
describe('continuous Social day-zero exact current-time schedule', () => {
  it('keeps the clock unchanged, preserves deterministic priority and idempotence', () => {
    const current = advanceRunningSimulationScheduler(
      startSimulationSeason(createSimulationScheduler()),
      advanceClockInput('60000'),
    ).state;
    const now = current.clock.simTime.toCanonicalValue();
    const social = scheduleEventInput(
      scheduledEventId('SOCIAL_PLAN'),
      'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1',
      SimTime.fromTicks(now),
      'SOCIAL_MATCH_DUE_KEY',
      schedulerPriorityId('ORDER_PRIORITY_000'),
    );
    const other = scheduleEventInput(
      scheduledEventId('INDUSTRY_WORK'),
      'INDUSTRY_OPERATING_WAGE_DUE_V1',
      SimTime.fromTicks(now),
      'WAGE_DUE_KEY',
      schedulerPriorityId('ORDER_PRIORITY_000'),
    );
    const scheduled = scheduleSimulationEvent(
      scheduleSimulationEvent(current, social),
      other,
    );
    expect(scheduled.clock.simTime.toCanonicalValue()).toBe(now);
    expect(
      pendingDueSimulationEventsInOrder(scheduled).map((x) => x.eventType),
    ).toEqual([
      'INDUSTRY_OPERATING_WAGE_DUE_V1',
      'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1',
    ]);
    expect(scheduleSimulationEvent(scheduled, social)).toBe(scheduled);
    expect(
      serializeSimulationSchedulerState(
        restoreSimulationSchedulerState(
          serializeSimulationSchedulerState(scheduled),
        ),
      ),
    ).toBe(serializeSimulationSchedulerState(scheduled));
    expect(() =>
      scheduleSimulationEvent(
        current,
        scheduleEventInput(
          scheduledEventId('LATE_PLAN'),
          'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1',
          SimTime.fromTicks((BigInt(now) - 1n).toString()),
          'LATE_KEY',
          schedulerPriorityId('ORDER_PRIORITY_000'),
        ),
      ),
    ).toThrow();
  });
});
