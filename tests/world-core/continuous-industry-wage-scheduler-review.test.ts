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
import {
  parseContinuousWageDueSource,
  assertContinuousWagePublication,
} from '../../apps/world-api/src/runtime/registered-continuous-wage-source.js';
const fp = 'sha256:' + 'a'.repeat(64),
  key = 'INDUSTRY_WAGE_' + 'B'.repeat(64);
const scope = {
  countryId: 'COUNTRY_01',
  facilityId: 'FACILITY_1',
  runId: 'RUN_1',
  workCommandId: 'WORK_COMMAND',
  workCommandFingerprint: fp,
  workEventId: 'WORK_EVENT',
  workEventFingerprint: fp,
  sourceRef: 'SOURCE_1',
  seedFingerprint: fp,
  admissionRef: 'ADMISSION_' + 'A'.repeat(64),
  expectedCommandId: 'COMMAND_' + key,
  idempotencyKey: key,
};
describe('continuous wage scheduler source timing and exact publisher handoff', () => {
  it('registers actual wage intent at current sim time, no second clock advance or altered priority', () => {
    const current = advanceRunningSimulationScheduler(
      startSimulationSeason(createSimulationScheduler()),
      advanceClockInput('6000'),
    ).state;
    const now = current.clock.simTime.toCanonicalValue();
    const event = scheduleEventInput(
      scheduledEventId('WORK_COMMAND_1'),
      'INDUSTRY_OPERATING_WAGE_DUE_V1',
      SimTime.fromTicks(now),
      'INDUSTRY_WAGE_FIXTURE_KEY',
      schedulerPriorityId('ORDER_PRIORITY_000'),
    );
    const scheduled = scheduleSimulationEvent(current, event);
    expect(scheduled.clock.simTime.toCanonicalValue()).toBe(now);
    expect(
      pendingDueSimulationEventsInOrder(scheduled).map((x) => x.eventType),
    ).toEqual(['INDUSTRY_OPERATING_WAGE_DUE_V1']);
    expect(scheduleSimulationEvent(scheduled, event)).toBe(scheduled);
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
          scheduledEventId('WORK_COMMAND_2'),
          'INDUSTRY_OPERATING_WAGE_DUE_V1',
          SimTime.fromTicks((BigInt(now) - 1n).toString()),
          'OTHER_KEY',
          schedulerPriorityId('ORDER_PRIORITY_000'),
        ),
      ),
    ).toThrow();
  });
  it('accepts only a matching committed-work wage publication; no arbitrary output', () => {
    const source = parseContinuousWageDueSource(scope);
    const command = {
      worldId: 'WORLD_TEST',
      commandId: scope.expectedCommandId,
      commandType: 'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1',
      countryId: scope.countryId,
      officeId: null,
      idempotencyKey: key,
      fingerprint: fp,
      payload: {
        schemaVersion: 'industry-operating-wage-payment-v1',
        workEventId: scope.workEventId,
        workEventFingerprint: fp,
        policyVersion: 'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2',
      },
    };
    expect(() =>
      assertContinuousWagePublication('WORLD_TEST', source, {
        status: 'QUEUED',
        command,
      }),
    ).not.toThrow();
    expect(() =>
      assertContinuousWagePublication('WORLD_TEST', source, {
        status: 'FINAL',
        command,
      }),
    ).not.toThrow();
    expect(() =>
      parseContinuousWageDueSource({ ...scope, expectedCommandId: 'OTHER' }),
    ).toThrow();
    expect(() =>
      parseContinuousWageDueSource({ ...scope, extra: true }),
    ).toThrow();
    expect(() =>
      parseContinuousWageDueSource({ ...scope, workEventFingerprint: 'wrong' }),
    ).toThrow();
    expect(() =>
      assertContinuousWagePublication('WORLD_TEST', source, {
        status: 'QUEUED',
        command: { ...command, commandType: 'OTHER' },
      }),
    ).toThrow();
    expect(() =>
      assertContinuousWagePublication('WORLD_TEST', source, {
        status: 'QUEUED',
        command: {
          ...command,
          payload: { ...command.payload, workEventId: 'OTHER' },
        },
      }),
    ).toThrow();
    expect(() =>
      assertContinuousWagePublication('WORLD_TEST', source, {
        status: 'UNKNOWN',
        command,
      }),
    ).toThrow();
  });
});
