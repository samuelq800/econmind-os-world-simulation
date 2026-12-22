// ADR-01: E01 schedules the one authoritative 15-stage order. The registry
// alone does not authorize E02-E18 economic operations or completion receipts.
import { DOMAIN_ERROR_CODES, DomainError } from '../errors.js';
import { SimTime } from '../numeric/sim-time.js';
import { SIMULATION_TICKS_PER_DAY } from './simulation-clock.js';
import {
  ENGINE_STAGE_MAPPING_ENTRIES,
  ENGINE_STAGE_MAPPING_VERSION,
  orderEngineStageMappings,
  SETTLEMENT_STAGE_ENTRIES,
  SETTLEMENT_STAGE_REGISTRY_VERSION,
} from './deterministic-order.js';
import {
  pendingDueSimulationEventsInOrder,
  type SimulationSchedulerState,
  type ScheduledEventRecord,
} from './simulation-scheduler.js';
import type { SettlementStageId } from '../ids.js';

export const DAILY_SETTLEMENT_BOUNDARY_VERSION =
  'DAILY_SETTLEMENT_BOUNDARY_V1' as const;
export interface DailySettlementStagePlan {
  readonly phase: number;
  readonly stageId: SettlementStageId;
  readonly operationMappingIds: readonly string[];
}
export interface DailySettlementBoundaryPlan {
  readonly version: typeof DAILY_SETTLEMENT_BOUNDARY_VERSION;
  readonly stageRegistryVersion: typeof SETTLEMENT_STAGE_REGISTRY_VERSION;
  readonly mappingVersion: typeof ENGINE_STAGE_MAPPING_VERSION;
  readonly dayIndex: string;
  readonly boundaryTick: SimTime;
  readonly pendingBoundaries: string;
  readonly stages: readonly DailySettlementStagePlan[];
  /** Only work due at or before the earliest boundary, never later-day work. */
  readonly drainDue: readonly ScheduledEventRecord[];
  /** Missing real operation mappings cannot become implicit no-op settlements. */
  readonly unmappedStageIds: readonly SettlementStageId[];
}
const day = BigInt(SIMULATION_TICKS_PER_DAY);

/**
 * Derive exactly one earliest missed daily boundary from the accepted clock
 * and durable caller-owned completion cursor. Does not advance that cursor,
 * create a receipt, use wall time, or assert any economic engine completed.
 * Bounded catch-up: repeated application must obtain an actual completion
 * receipt before moving to the next boundary.
 */
export function planEarliestDailySettlementBoundary(
  state: SimulationSchedulerState,
  lastCompletedDay: string,
): DailySettlementBoundaryPlan | null {
  const pending = pendingDueSimulationEventsInOrder(state);
  if (
    typeof lastCompletedDay !== 'string' ||
    !/^(?:0|[1-9]\d*)$/u.test(lastCompletedDay) ||
    lastCompletedDay.length > 30
  ) {
    throw new DomainError(
      DOMAIN_ERROR_CODES.SCHEDULER_INPUT_INVALID,
      'Daily settlement cursor must be a canonical nonnegative day',
    );
  }
  const completed = BigInt(lastCompletedDay);
  const current = state.clock.simTime.ticks / day;
  if (completed > current) {
    throw new DomainError(
      DOMAIN_ERROR_CODES.SCHEDULER_INPUT_INVALID,
      'Daily settlement cursor cannot exceed the accepted SimTime',
    );
  }
  if (state.seasonStatus !== 'RUNNING' || completed === current) return null;
  const next = completed + 1n;
  const boundary = SimTime.fromTicks((next * day).toString());
  const mappings = orderEngineStageMappings(ENGINE_STAGE_MAPPING_ENTRIES);
  const stages = Object.freeze(
    SETTLEMENT_STAGE_ENTRIES.map((entry) =>
      Object.freeze({
        phase: entry.phase,
        stageId: entry.id,
        operationMappingIds: Object.freeze(
          mappings.filter((x) => x.stageId === entry.id).map((x) => x.id),
        ),
      }),
    ),
  );
  return Object.freeze({
    version: DAILY_SETTLEMENT_BOUNDARY_VERSION,
    stageRegistryVersion: SETTLEMENT_STAGE_REGISTRY_VERSION,
    mappingVersion: ENGINE_STAGE_MAPPING_VERSION,
    dayIndex: next.toString(),
    boundaryTick: boundary,
    pendingBoundaries: (current - completed).toString(),
    stages,
    drainDue: Object.freeze(
      pending.filter((x) => x.dueSimTime.ticks <= boundary.ticks),
    ),
    unmappedStageIds: Object.freeze(
      stages
        .filter((s) => s.operationMappingIds.length === 0)
        .map((s) => s.stageId),
    ),
  });
}
