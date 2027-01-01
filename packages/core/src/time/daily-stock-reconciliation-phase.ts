import {
  COMMODITY_UNITS,
  reconcileCommodityInventory,
  type E08CommodityId,
} from '../resource-inventory/foundation.js';
import {
  foundationFactBinding,
  type FoundationFact,
  type FoundationTraceRequest,
} from '../engine-kernels/foundation-provenance.js';
import {
  physicalQuantity,
  renderQuantity,
  type ExactQuantity,
} from '../engine-kernels/common.js';
import { countryId } from '../ids.js';
import {
  deriveDailySettlementFrontier,
  type DailySettlementFrontierInput,
} from './daily-settlement-frontier.js';
import { SIMULATION_TICKS_PER_DAY } from './simulation-clock.js';

type Scope = Readonly<{
  worldId: string;
  startReceiptId: string;
  countryId: string;
  boundaryIndex: string;
  priorBoundarySimTime: string;
  boundarySimTime: string;
  scheduledPhaseFactSha256: string;
}>;

export interface DailyStockFlow {
  readonly commodityId: E08CommodityId;
  readonly opening: ExactQuantity;
  /** All physical domestic production, including extraction, exactly once. */
  readonly production: ExactQuantity;
  readonly deliveredImports: ExactQuantity;
  /** Excludes projectUse (separately supplied). */
  readonly domesticUse: ExactQuantity;
  readonly projectUse: ExactQuantity;
  readonly deliveredExports: ExactQuantity;
  readonly losses: ExactQuantity;
}

export interface DailyStockClosing {
  readonly commodityId: E08CommodityId;
  readonly closing: ExactQuantity;
}

function requireScope(actual: Scope, expected: Scope): void {
  for (const key of Object.keys(expected) as (keyof Scope)[]) {
    if (actual[key] !== expected[key])
      throw Error('DAILY_STOCK_EXACT_SCOPE_REQUIRED');
  }
}

function allCommodities<T extends { readonly commodityId: E08CommodityId }>(
  rows: readonly T[],
): ReadonlyMap<E08CommodityId, T> {
  const index = new Map<E08CommodityId, T>();
  if (!Array.isArray(rows)) throw Error('DAILY_STOCK_COMPLETE_SCOPE_REQUIRED');
  const ids = Object.keys(COMMODITY_UNITS);
  for (const row of rows) {
    if (
      !row ||
      typeof row.commodityId !== 'string' ||
      !ids.includes(row.commodityId) ||
      index.has(row.commodityId)
    )
      throw Error('DAILY_STOCK_DUPLICATE_OR_UNKNOWN_COMMODITY');
    index.set(row.commodityId, row);
  }
  if (index.size !== ids.length)
    throw Error('DAILY_STOCK_COMPLETE_SCOPE_REQUIRED');
  return index;
}

/**
 * Phase 2 preparation for one country (Constitution U0191, MASTER U0736–
 * U0793). Reuses E08 conservation, verifies all 12 explicit commodity rows
 * and reconciles against a separately supplied closing-stock snapshot.
 * The persistence owner must supply actual E08 originals for the approved
 * period basis, country and snapshot after scheduled events. This helper
 * neither reads the ledger nor authorizes it, registers a mapping, creates
 * a phase receipt, posts a stock correction, or closes the day.
 */
export function prepareDailyStockReconciliationPhase(input: {
  readonly frontier: DailySettlementFrontierInput;
  readonly country: string;
  readonly trace: FoundationTraceRequest;
  readonly flows: FoundationFact<
    Scope & { readonly rows: readonly DailyStockFlow[] }
  >;
  readonly observedClosing: FoundationFact<
    Scope & { readonly rows: readonly DailyStockClosing[] }
  >;
}) {
  const frontier = deriveDailySettlementFrontier(input.frontier);
  if (
    frontier.state !== 'NEXT_PHASE_REQUIRED' ||
    frontier.nextPhase.stageId !== 'UPDATE_STOCKS' ||
    frontier.nextPhase.phase !== 2
  )
    throw Error('DAILY_STOCK_FRONTIER_REQUIRED');
  if (typeof input.country !== 'string')
    throw Error('DAILY_STOCK_EXACT_SCOPE_REQUIRED');
  const scope: Scope = Object.freeze({
    worldId: frontier.worldId,
    startReceiptId: frontier.startReceiptId,
    countryId: countryId(input.country),
    boundaryIndex: frontier.boundaryIndex,
    priorBoundarySimTime: (
      BigInt(frontier.boundarySimTime) - BigInt(SIMULATION_TICKS_PER_DAY)
    ).toString(),
    boundarySimTime: frontier.boundarySimTime,
    scheduledPhaseFactSha256: frontier.predecessorFactSha256,
  });
  if (
    input.trace.snapshotAt.unit !== 'sim_millisecond' ||
    input.trace.snapshotAt.amount !== scope.boundarySimTime
  )
    throw Error('DAILY_STOCK_SNAPSHOT_BOUNDARY_REQUIRED');
  const flowBinding = foundationFactBinding(
    input.trace,
    input.flows,
    'daily stock flow',
  );
  const closingBinding = foundationFactBinding(
    input.trace,
    input.observedClosing,
    'daily observed closing',
  );
  if (flowBinding.factRef === closingBinding.factRef)
    throw Error('DAILY_STOCK_DISTINCT_FACTS_REQUIRED');
  requireScope(input.flows.payload, scope);
  requireScope(input.observedClosing.payload, scope);
  const flows = allCommodities(input.flows.payload.rows);
  const observed = allCommodities(input.observedClosing.payload.rows);
  const rows = (Object.keys(COMMODITY_UNITS) as E08CommodityId[])
    .sort()
    .map((id) => {
      const flow = flows.get(id)!;
      // E08's legacy extractionOutput field is the positive physical output
      // term of the conservation identity. Use the caller's actual production
      // aggregate once; never additionally credit resource extraction.
      const expected = reconcileCommodityInventory({
        commodityId: id,
        opening: flow.opening,
        extractionOutput: flow.production,
        deliveredImports: flow.deliveredImports,
        domesticUse: flow.domesticUse,
        projectUse: flow.projectUse,
        deliveredExports: flow.deliveredExports,
        losses: flow.losses,
      });
      const actual = physicalQuantity(
        observed.get(id)!.closing,
        'observed closing',
      );
      const calculated = physicalQuantity(expected, 'calculated closing');
      if (
        actual.unit !== calculated.unit ||
        !actual.amount.equals(calculated.amount)
      )
        throw Error('DAILY_STOCK_CLOSING_MISMATCH:' + id);
      return Object.freeze({
        commodityId: id,
        closing: renderQuantity(actual.amount, actual.unit),
      });
    });
  return Object.freeze({
    status: 'PREPARATION_ONLY' as const,
    frontier,
    scope,
    flowBinding,
    closingBinding,
    rows: Object.freeze(rows),
  });
}
