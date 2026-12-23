import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  SimTime,
  advanceClockInput,
  advanceRunningSimulationScheduler,
  createSimulationScheduler,
  startSimulationSeason,
  scheduleEventInput,
  scheduleSimulationEvent,
  scheduledEventId,
  schedulerPriorityId,
  serializeSimulationSchedulerState,
} from '@econmind/core';
import { createRegisteredContinuousClockPort } from '../../apps/world-api/src/runtime/registered-continuous-clock.js';
const H = (s: string) => createHash('sha256').update(s).digest('hex');
const scope = {
  worldId: 'WORLD_FIXTURE',
  workerId: 'WORKER_FIXTURE',
  registrationRef: 'REG_FIXTURE',
  fencingToken: '1',
  checkInMs: 1000,
};
const observation = {
  worldId: scope.worldId,
  workerId: scope.workerId,
  registrationRef: scope.registrationRef,
  executionMode: 'CONTINUOUS',
  mode: 'RUNNING',
  recovery: 'CLEAR',
} as never;
const lease = {
  worldId: scope.worldId,
  holderId: scope.workerId,
  fencingToken: '1',
} as never;
function head(
  state: ReturnType<typeof createSimulationScheduler>,
  revision = '0',
  observedAt = '2026-01-01T00:00:00.000Z',
) {
  const schedulerBytes = serializeSimulationSchedulerState(state);
  return {
    startReceiptId: 'START_FIXTURE',
    revision,
    observedAt,
    simTime: state.clock.simTime.toCanonicalValue(),
    schedulerBytes,
    schedulerSha256: H(schedulerBytes),
    factSha256: H(revision + schedulerBytes),
  };
}
describe('registered continuous clock due-before-advance boundary', () => {
  it('stages real Core same-time due event on the unchanged checkpoint before any SQL clock advance', async () => {
    const current = startSimulationSeason(createSimulationScheduler());
    const due = scheduleSimulationEvent(
      current,
      scheduleEventInput(
        scheduledEventId('PLAN_A'),
        'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1',
        SimTime.fromTicks('0'),
        'SOCIAL_MATCH_DUE_FIXTURE',
        schedulerPriorityId('ORDER_PRIORITY_000'),
      ),
    );
    const h = head(due);
    const calls: string[] = [];
    const port = createRegisteredContinuousClockPort({
      ...scope,
      database: {
        async query<Row extends object>(sql: string) {
          calls.push(sql);
          if (!sql.includes('read_season1_runtime_clock_checkpoint'))
            throw Error('must not advance before due');
          return { rows: [{ s: h } as unknown as Row] };
        },
      },
      registerSchedule: async () => 'CURRENT',
      stageDue: async ({ head: given, due: events }) => {
        expect(given).toEqual(h);
        expect(events).toHaveLength(1);
        expect(events[0]!.eventType).toBe('SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1');
        return { state: 'HOLD', checkInMs: 1000 };
      },
    });
    expect(await port.advanceAndStage(observation, lease)).toEqual({
      state: 'HOLD',
      checkInMs: 1000,
    });
    expect(calls).toHaveLength(1);
  });
  it('still advances exact Core elapsed time and independently reads it back when prior due is empty', async () => {
    const state = startSimulationSeason(createSimulationScheduler()),
      h = head(state);
    const next = head(
      advanceRunningSimulationScheduler(state, advanceClockInput('1')).state,
      '1',
      '2026-01-01T00:00:00.001Z',
    );
    const calls: string[] = [];
    let advanced = false;
    const port = createRegisteredContinuousClockPort({
      ...scope,
      database: {
        async query<Row extends object>(sql: string) {
          calls.push(sql);
          if (sql.includes('advance_season1_runtime_clock')) advanced = true;
          return { rows: [{ s: advanced ? next : h } as unknown as Row] };
        },
      },
      stageDue: async ({ head: given, due }) => {
        expect(given).toEqual(next);
        expect(due).toHaveLength(0);
        return { state: 'CURRENT', checkInMs: 1000 };
      },
    });
    expect(await port.advanceAndStage(observation, lease)).toEqual({
      state: 'CURRENT',
      checkInMs: 1000,
    });
    expect(calls).toHaveLength(3);
  });
});
