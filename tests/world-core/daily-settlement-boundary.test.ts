import { describe, expect, it } from 'vitest';
import { planEarliestDailySettlementBoundary } from '../../packages/core/src/time/daily-settlement-boundary.js';
import {
  SimTime,
  SIMULATION_TICKS_PER_DAY,
  advanceClockInput,
  advanceRunningSimulationScheduler,
  createSimulationScheduler,
  startSimulationSeason,
  pauseSimulationSeason,
  resumeSimulationSeason,
  scheduleEventInput,
  scheduleSimulationEvent,
  scheduledEventId,
  registeredSchedulerPriorityId,
  serializeSimulationSchedulerState,
  restoreSimulationSchedulerState,
  SETTLEMENT_STAGE_ENTRIES,
} from '../../packages/core/src/index.js';
const day = BigInt(SIMULATION_TICKS_PER_DAY);
function event(id: string, tick: bigint, priority = 'ORDER_PRIORITY_100') {
  return scheduleEventInput(
    scheduledEventId(id),
    'TEST_OBLIGATION',
    SimTime.fromTicks(tick.toString()),
    'KEY_' + id,
    registeredSchedulerPriorityId(priority),
  );
}
describe('ADR-01 daily boundary E01 orchestration', () => {
  it('never starts or settles at PREOPEN, day zero or while paused', () => {
    const pre = createSimulationScheduler();
    expect(planEarliestDailySettlementBoundary(pre, '0')).toBeNull();
    const running = startSimulationSeason(pre);
    expect(planEarliestDailySettlementBoundary(running, '0')).toBeNull();
    const day1 = advanceRunningSimulationScheduler(
      running,
      advanceClockInput((day / 10n).toString()),
    ).state;
    expect(
      planEarliestDailySettlementBoundary(pauseSimulationSeason(day1), '0'),
    ).toBeNull();
    expect(
      planEarliestDailySettlementBoundary(
        resumeSimulationSeason(pauseSimulationSeason(day1)),
        '0',
      )?.dayIndex,
    ).toBe('1');
  });
  it('earliest missed boundary exact order; later due excluded and no synthetic stage claim', () => {
    let s = startSimulationSeason(createSimulationScheduler());
    for (const e of [
      event('AFTER', day + 1n),
      event('B', day),
      event('A', day),
      event('BEFORE', day - 1n),
      event('PRIORITY', day, 'ORDER_PRIORITY_000'),
    ])
      s = scheduleSimulationEvent(s, e);
    s = advanceRunningSimulationScheduler(
      s,
      advanceClockInput(((3n * day) / 10n).toString()),
    ).state;
    const plan = planEarliestDailySettlementBoundary(s, '0')!;
    expect(plan.dayIndex).toBe('1');
    expect(plan.pendingBoundaries).toBe('3');
    expect(plan.boundaryTick.ticks).toBe(day);
    expect(plan.drainDue.map((x) => x.scheduledEventId)).toEqual([
      'BEFORE',
      'PRIORITY',
      'A',
      'B',
    ]);
    expect(plan.stages.map((x) => x.stageId)).toEqual(
      SETTLEMENT_STAGE_ENTRIES.map((x) => x.id),
    );
    expect(plan.stages[0]?.operationMappingIds).toEqual([
      'E01_DRAIN_DUE_SCHEDULED_EVENTS',
    ]);
    expect(plan.unmappedStageIds).toHaveLength(14);
    expect(
      planEarliestDailySettlementBoundary(
        restoreSimulationSchedulerState(serializeSimulationSchedulerState(s)),
        '0',
      ),
    ).toEqual(plan);
    const next = planEarliestDailySettlementBoundary(s, '1')!;
    expect(next.dayIndex).toBe('2');
    expect(next.pendingBoundaries).toBe('2');
    expect(next.drainDue.map((x) => x.scheduledEventId)).toContain('AFTER');
  });
  it('does not equate empty E01 drain to full day completion and rejects impossible cursor', () => {
    const s = startSimulationSeason(
      createSimulationScheduler(SimTime.fromTicks(day.toString())),
    );
    const p = planEarliestDailySettlementBoundary(s, '0')!;
    expect(p.drainDue).toHaveLength(0);
    expect(p.unmappedStageIds).toHaveLength(14);
    expect(planEarliestDailySettlementBoundary(s, '1')).toBeNull();
    for (const invalid of ['-1', '01', 'x', '2'])
      expect(() => planEarliestDailySettlementBoundary(s, invalid)).toThrow();
  });
});
