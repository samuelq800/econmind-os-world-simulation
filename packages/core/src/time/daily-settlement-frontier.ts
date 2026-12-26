/** ADR-01's approved 15 phases, without asserting an unimplemented E02–E18
 * operation or accepting receipts as authorization. A DB adapter must verify
 * each supplied immutable receipt and own the atomic closure transaction.
 * This pure frontier prevents skipping a crossed day or renumbering Engines.
 */
import { SimTime, isSimTime } from '../numeric/sim-time.js';
import { SIMULATION_TICKS_PER_DAY } from './simulation-clock.js';
import {
  ENGINE_STAGE_MAPPING_REGISTRY,
  ENGINE_STAGE_MAPPING_VERSION,
  SETTLEMENT_STAGE_ENTRIES,
  SETTLEMENT_STAGE_REGISTRY_VERSION,
} from './deterministic-order.js';
import {
  pendingDueSimulationEventsInOrder,
  type SimulationSchedulerState,
} from './simulation-scheduler.js';

const id = /^[A-Z][A-Z0-9_-]{0,255}$/u;
const hash = /^[a-f0-9]{64}$/u;
const integer = /^(0|[1-9][0-9]*)$/u;
// RegExp.test coerces arrays, numbers and objects; reject them at the
// receipt boundary so identifiers and hashes remain canonical strings.
const matches = (pattern: RegExp, value: unknown): value is string =>
  typeof value === 'string' && pattern.test(value);
const ticksPerDay = BigInt(SIMULATION_TICKS_PER_DAY);
export interface DailyPhaseReceiptLineage {
  readonly worldId: string;
  readonly startReceiptId: string;
  readonly boundaryIndex: string;
  readonly stageId: string;
  readonly stageRegistryVersion: typeof SETTLEMENT_STAGE_REGISTRY_VERSION;
  readonly engineMappingVersion: typeof ENGINE_STAGE_MAPPING_VERSION;
  readonly predecessorFactSha256: string;
  readonly factSha256: string;
}
export interface DailySettlementFrontierInput {
  readonly worldId: string;
  readonly startReceiptId: string;
  /** Highest closed boundary index (0 at start); verified by persistence. */
  readonly closedThroughBoundaryIndex: string;
  /** START or previous boundary-closure durable fact hash. */
  readonly closedHeadFactSha256: string;
  readonly simTime: SimTime;
  /** Verified original receipts for the one earliest unclosed boundary only. */
  readonly currentBoundaryPhaseReceipts: readonly DailyPhaseReceiptLineage[];
}
export type DailySettlementFrontier = Readonly<
  {
    worldId: string;
    startReceiptId: string;
    boundaryIndex: string;
    boundarySimTime: string;
    stageRegistryVersion: typeof SETTLEMENT_STAGE_REGISTRY_VERSION;
    engineMappingVersion: typeof ENGINE_STAGE_MAPPING_VERSION;
    predecessorFactSha256: string;
    phaseCount: number;
  } & (
    | { state: 'NO_CROSSED_BOUNDARY'; nextPhase: null }
    | {
        state: 'NEXT_PHASE_REQUIRED';
        nextPhase: Readonly<{
          phase: number;
          stageId: string;
          constitutionSourceId: string;
        }>;
      }
    | { state: 'BOUNDARY_RECEIPT_CHAIN_COMPLETE_NOT_CLOSED'; nextPhase: null }
  )
>;
/** Deterministic next day. No economic simulation action is performed. */
export function deriveDailySettlementFrontier(
  input: DailySettlementFrontierInput,
): DailySettlementFrontier {
  if (
    !matches(id, input.worldId) ||
    !matches(id, input.startReceiptId) ||
    !matches(integer, input.closedThroughBoundaryIndex) ||
    !matches(hash, input.closedHeadFactSha256) ||
    !isSimTime(input.simTime) ||
    !Array.isArray(input.currentBoundaryPhaseReceipts) ||
    input.currentBoundaryPhaseReceipts.length > SETTLEMENT_STAGE_ENTRIES.length
  )
    throw Error('DAILY_SETTLEMENT_FRONTIER_EXACT_SCOPE_REQUIRED');
  const closed = BigInt(input.closedThroughBoundaryIndex);
  const current = input.simTime.ticks / ticksPerDay;
  if (closed > current) throw Error('DAILY_SETTLEMENT_CLOSED_FUTURE_BOUNDARY');
  const boundary = closed + 1n,
    due = (boundary * ticksPerDay).toString();
  let predecessor = input.closedHeadFactSha256;
  const seen = new Set([predecessor]);
  for (const [index, r] of input.currentBoundaryPhaseReceipts.entries()) {
    const expected = SETTLEMENT_STAGE_ENTRIES[index]!;
    if (
      !r ||
      r.worldId !== input.worldId ||
      r.startReceiptId !== input.startReceiptId ||
      r.boundaryIndex !== boundary.toString() ||
      r.stageId !== expected.id ||
      r.stageRegistryVersion !== SETTLEMENT_STAGE_REGISTRY_VERSION ||
      r.engineMappingVersion !== ENGINE_STAGE_MAPPING_VERSION ||
      r.predecessorFactSha256 !== predecessor ||
      !matches(hash, r.factSha256) ||
      seen.has(r.factSha256)
    )
      throw Error('DAILY_SETTLEMENT_PHASE_RECEIPT_LINEAGE_INVALID');
    seen.add(r.factSha256);
    predecessor = r.factSha256;
  }
  const base = {
    worldId: input.worldId,
    startReceiptId: input.startReceiptId,
    boundaryIndex: boundary.toString(),
    boundarySimTime: due,
    stageRegistryVersion: SETTLEMENT_STAGE_REGISTRY_VERSION,
    engineMappingVersion: ENGINE_STAGE_MAPPING_VERSION,
    predecessorFactSha256: predecessor,
    phaseCount: input.currentBoundaryPhaseReceipts.length,
  } as const;
  if (boundary > current) {
    if (input.currentBoundaryPhaseReceipts.length)
      throw Error('DAILY_SETTLEMENT_RECEIPT_BEFORE_DUE');
    return Object.freeze({
      ...base,
      state: 'NO_CROSSED_BOUNDARY',
      nextPhase: null,
    });
  }
  const next =
    SETTLEMENT_STAGE_ENTRIES[input.currentBoundaryPhaseReceipts.length];
  if (!next)
    return Object.freeze({
      ...base,
      state: 'BOUNDARY_RECEIPT_CHAIN_COMPLETE_NOT_CLOSED',
      nextPhase: null,
    });
  return Object.freeze({
    ...base,
    state: 'NEXT_PHASE_REQUIRED',
    nextPhase: Object.freeze({
      phase: next.phase,
      stageId: next.id,
      constitutionSourceId: next.sourceId,
    }),
  });
}
/** Upper bound for an outstanding daily boundary, to be independently checked
 * by SQL CAS. A later time cannot be used to waive the earliest day. */
export function nextDailySettlementBoundarySimTime(
  closedThroughBoundaryIndex: string,
): SimTime {
  if (!matches(integer, closedThroughBoundaryIndex))
    throw Error('DAILY_SETTLEMENT_BOUNDARY_INDEX_INVALID');
  return SimTime.fromTicks(
    ((BigInt(closedThroughBoundaryIndex) + 1n) * ticksPerDay).toString(),
  );
}

/**
 * Read-only E01 plan for the first outstanding day. The scheduler can be
 * several days ahead of the receipt chain. Never borrow pending work from
 * later days or replay a phase already covered by a receipt. Even an empty
 * plan is not a completion receipt or permission to advance the clock.
 */
export function planDailyScheduledDrain(
  scheduler: SimulationSchedulerState,
  input: Omit<DailySettlementFrontierInput, 'simTime'>,
) {
  const frontier = deriveDailySettlementFrontier({
    ...input,
    simTime: scheduler.clock.simTime,
  });
  if (
    scheduler.seasonStatus !== 'RUNNING' ||
    frontier.state !== 'NEXT_PHASE_REQUIRED' ||
    frontier.nextPhase.stageId !==
      ENGINE_STAGE_MAPPING_REGISTRY.get('E01_DRAIN_DUE_SCHEDULED_EVENTS')
        .stageId
  )
    return null;

  const boundary = BigInt(frontier.boundarySimTime);
  const due = pendingDueSimulationEventsInOrder(scheduler);
  return Object.freeze({
    frontier,
    drainDue: Object.freeze(
      due.filter((event) => event.dueSimTime.ticks <= boundary),
    ),
  });
}
