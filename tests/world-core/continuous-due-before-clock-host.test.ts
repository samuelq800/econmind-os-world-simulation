import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import {
  SimTime,
  advanceClockInput,
  advanceRunningSimulationScheduler,
  completeDueSimulationEvent,
  createSimulationScheduler,
  pendingDueSimulationEventsInOrder,
  startSimulationSeason,
  scheduleEventInput,
  scheduleSimulationEvent,
  scheduledEventId,
  schedulerPriorityId,
  serializeSimulationSchedulerState,
} from '@econmind/core';
import { createRegisteredContinuousClockPort } from '../../apps/world-api/src/runtime/registered-continuous-clock.js';
import { createRegisteredContinuousResidentDueStage } from '../../apps/world-api/src/runtime/registered-continuous-resident-binding.js';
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
  it('holds the original checkpoint if manual work cannot obtain the independent empty-plan verdict', async () => {
    const h = head(startSimulationSeason(createSimulationScheduler()));
    for (const verdict of ['HOLD', 'BACKLOG'] as const) {
      const port = createRegisteredContinuousClockPort({
        ...scope,
        database: {
          async query<Row extends object>(sql: string) {
            expect(sql).toContain('read_season1_runtime_clock_checkpoint');
            return { rows: [{ s: h } as unknown as Row] };
          },
        },
        checkManualQueue: async () => 'DRAIN',
        stageDue: async ({ due, head: original }) => {
          expect(due).toHaveLength(0);
          expect(original).toEqual(h);
          return { state: verdict, checkInMs: 1000 };
        },
      });
      const attempt = port.advanceAndStage(observation, lease);
      if (verdict === 'HOLD') {
        expect(await attempt).toEqual({ state: 'HOLD', checkInMs: 1000 });
      } else {
        await expect(attempt).rejects.toThrow(
          'CONTINUOUS_CLOCK_MANUAL_CUTOFF_REQUIRED',
        );
        await expect(port.advanceAndStage(observation, lease)).rejects.toThrow(
          'CONTINUOUS_CLOCK_RECOVERY_REQUIRED',
        );
      }
    }
  });
  it('does not move the manual command ahead of a due Wage event or bind a second command', async () => {
    const h = head(
      scheduleSimulationEvent(
        startSimulationSeason(createSimulationScheduler()),
        scheduleEventInput(
          scheduledEventId('WAGE_EVENT'),
          'INDUSTRY_OPERATING_WAGE_DUE_V1',
          SimTime.fromTicks('0'),
          'WAGE_FIXTURE',
          schedulerPriorityId('ORDER_PRIORITY_000'),
        ),
      ),
    );
    const calls: string[] = [];
    const port = createRegisteredContinuousClockPort({
      ...scope,
      database: {
        async query<Row extends object>(sql: string) {
          expect(sql).toContain('read_season1_runtime_clock_checkpoint');
          return { rows: [{ s: h } as unknown as Row] };
        },
      },
      registerSchedule: async () => {
        calls.push('schedule');
        return 'CURRENT';
      },
      checkManualQueue: async () => {
        calls.push('queue');
        return 'DRAIN';
      },
      stageDue: async () => {
        throw Error('unexpected new publication');
      },
    });
    expect(await port.advanceAndStage(observation, lease)).toEqual({
      state: 'HOLD',
      checkInMs: 1000,
    });
    expect(calls).toEqual(['schedule', 'queue']);
  });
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

describe('registered continuous queue head publication', () => {
  const work = 'INDUSTRY_FIRST_DAY_WORK_DUE_V1';
  const wage = 'INDUSTRY_OPERATING_WAGE_DUE_V1';
  const social = 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1';

  function fixture(
    types: string[],
    options: {
      onlyIndustry?: boolean;
      failPublish?: boolean;
      result?: object;
      readback?: ReturnType<typeof head>;
    } = {},
  ) {
    let state = startSimulationSeason(createSimulationScheduler());
    // Reverse insertion at equal time and priority. The canonical ID, not
    // insertion order or publisher order, determines which one goes first.
    for (let i = types.length - 1; i >= 0; i--) {
      state = scheduleSimulationEvent(
        state,
        scheduleEventInput(
          scheduledEventId('ITEM_' + i),
          types[i]!,
          SimTime.fromTicks('0'),
          'DUE_ITEM_' + i,
          schedulerPriorityId('ORDER_PRIORITY_000'),
        ),
      );
    }
    const current = head(state);
    const due = pendingDueSimulationEventsInOrder(state);
    const calls: string[] = [];
    const publisher = (name: string) => ({
      async publish(given: ReturnType<typeof head>) {
        expect(given).toEqual(current);
        calls.push(name);
        if (options.failPublish) throw Error('source unavailable');
      },
    });
    const database = {
      async query<Row extends object>(sql: string, values: readonly unknown[]) {
        if (sql.includes('process_continuous_due_head')) {
          expect(values).toEqual([
            scope.worldId,
            scope.registrationRef,
            current.revision,
            current.factSha256,
          ]);
          calls.push('stage');
          return {
            rows: [
              { d: options.result ?? { state: 'HOLD' } } as unknown as Row,
            ],
          };
        }
        expect(sql).toContain('read_season1_runtime_clock_checkpoint');
        calls.push('read');
        return { rows: [{ s: options.readback ?? current } as unknown as Row] };
      },
    };
    const stageDue = createRegisteredContinuousResidentDueStage({
      ...scope,
      database,
      industry: publisher('work'),
      wage: options.onlyIndustry ? null : publisher('wage'),
      socialDayZero: options.onlyIndustry ? null : publisher('social'),
    });
    return {
      state,
      calls,
      stage: () => stageDue({ head: current, due }),
      clock: createRegisteredContinuousClockPort({
        ...scope,
        database,
        stageDue,
      }),
    };
  }

  it.each([
    [work, 'work'],
    [wage, 'wage'],
    [social, 'social'],
  ])('selects only the first ordered source for %s', async (type, source) => {
    const f = fixture([type, work, social]);
    expect(await f.clock.advanceAndStage(observation, lease)).toEqual({
      state: 'HOLD',
      checkInMs: scope.checkInMs,
    });
    expect(f.calls).toEqual(['read', source, 'stage']);
  });

  it('does not skip a legacy, unknown or unconfigured head to publish later work', async () => {
    for (const type of [
      'LEGACY_DUE',
      'INDUSTRY_OPERATING_WAGE_DUE_V2',
      wage,
      social,
    ]) {
      const f = fixture([type, work], { onlyIndustry: true });
      expect((await f.stage()).state).toBe('HOLD');
      expect(f.calls).toEqual(['stage']);
    }
    const invalid = fixture(['OTHER_DUE', work], {
      result: { state: 'CURRENT' },
    });
    await expect(invalid.stage()).rejects.toThrow(
      'CONTINUOUS_DUE_PENDING_NOT_CURRENT',
    );
    expect(invalid.calls).toEqual(['stage']);
  });

  it('asks the database even on an empty scheduler and respects backlog', async () => {
    const empty = fixture([], { result: { state: 'CURRENT' } });
    expect((await empty.stage()).state).toBe('CURRENT');
    expect(empty.calls).toEqual(['stage']);
    const queue = fixture([social, work], {
      result: {
        state: 'BACKLOG',
        dueKey: H('social'),
        commandId: 'CMD_SOCIAL',
      },
    });
    expect((await queue.stage()).state).toBe('BACKLOG');
    expect(queue.calls).toEqual(['social', 'stage']);
  });

  it('stops on a failed source and does not stage, advance, or retry', async () => {
    const f = fixture([wage, social], { failPublish: true });
    await expect(f.clock.advanceAndStage(observation, lease)).rejects.toThrow(
      'source unavailable',
    );
    await expect(f.clock.advanceAndStage(observation, lease)).rejects.toThrow(
      'CONTINUOUS_CLOCK_RECOVERY_REQUIRED',
    );
    expect(f.calls).toEqual(['read', 'wage']);
  });

  it('requires an independent readback after completing only the canonical first item', async () => {
    const types = [social, wage, work];
    const after = completeDueSimulationEvent(
      fixture(types).state,
      scheduledEventId('ITEM_0'),
    );
    const checkpoint = head(after.state, '1');
    const result = { state: 'HOLD', completedDueKey: H('social'), checkpoint };
    const good = fixture(types, { result, readback: checkpoint });
    expect((await good.stage()).state).toBe('HOLD');
    expect(good.calls).toEqual(['social', 'stage', 'read']);
    const stale = fixture(types, { result });
    await expect(stale.stage()).rejects.toThrow(
      'CONTINUOUS_DUE_COMPLETION_READBACK_MISMATCH',
    );
    expect(stale.calls).toEqual(['social', 'stage', 'read']);
  });
});
