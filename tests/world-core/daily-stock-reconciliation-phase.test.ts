import { describe, expect, it } from 'vitest';
import { SimTime } from '../../packages/core/src/numeric/sim-time.js';
import {
  COMMODITY_UNITS,
  type E08CommodityId,
} from '../../packages/core/src/resource-inventory/foundation.js';
import {
  createFoundationFact,
  type FoundationTraceRequest,
} from '../../packages/core/src/engine-kernels/foundation-provenance.js';
import {
  prepareDailyStockReconciliationPhase,
  type DailyStockFlow,
  type DailyStockClosing,
} from '../../packages/core/src/time/daily-stock-reconciliation-phase.js';
import {
  ENGINE_STAGE_MAPPING_VERSION,
  SETTLEMENT_STAGE_REGISTRY_VERSION,
} from '../../packages/core/src/time/deterministic-order.js';

const anchor = 'a'.repeat(64);
const scheduled = 'b'.repeat(64);
const scope = {
  worldId: 'WORLD_TEST',
  startReceiptId: 'START_TEST',
  countryId: 'COUNTRY_01',
  boundaryIndex: '1',
  priorBoundarySimTime: '0',
  boundarySimTime: '86400000',
  scheduledPhaseFactSha256: scheduled,
};
const trace: FoundationTraceRequest = {
  traceRef: 'TRACE.STOCK.DAY.ONE',
  calculationVersion: 'STOCK_PREPARATION.1',
  snapshot: {
    lineageRef: 'LINEAGE.WORLD.1',
    sourceVersion: 'WORLD_VERSION.42',
    snapshotRef: 'SNAPSHOT.WORLD.42',
    snapshotHash: 'c'.repeat(64),
    predecessorSnapshotHash: 'd'.repeat(64),
  },
  snapshotAt: { amount: '86400000', unit: 'sim_millisecond' },
};
const frontier = {
  worldId: scope.worldId,
  startReceiptId: scope.startReceiptId,
  closedThroughBoundaryIndex: '0',
  closedHeadFactSha256: anchor,
  simTime: SimTime.fromTicks('172800000'),
  currentBoundaryPhaseReceipts: [
    {
      worldId: scope.worldId,
      startReceiptId: scope.startReceiptId,
      boundaryIndex: '1',
      stageId: 'EXECUTE_SCHEDULED_EVENTS',
      stageRegistryVersion: SETTLEMENT_STAGE_REGISTRY_VERSION,
      engineMappingVersion: ENGINE_STAGE_MAPPING_VERSION,
      predecessorFactSha256: anchor,
      factSha256: scheduled,
    },
  ],
};

const ids = Object.keys(COMMODITY_UNITS) as E08CommodityId[];
const flows = (): DailyStockFlow[] =>
  ids.map((commodityId) => {
    const Q = (amount: string) => ({
      amount,
      unit: COMMODITY_UNITS[commodityId],
    });
    return {
      commodityId,
      opening: Q('20'),
      production: Q('5'),
      deliveredImports: Q('3'),
      domesticUse: Q('4'),
      projectUse: Q('2'),
      deliveredExports: Q('1'),
      losses: Q('1'),
    };
  });
const closing = (): DailyStockClosing[] =>
  ids.map((commodityId) => ({
    commodityId,
    closing: { amount: '20', unit: COMMODITY_UNITS[commodityId] },
  }));
function fact<T>(ref: string, payload: T, t = trace) {
  return createFoundationFact({
    trace: t,
    factRef: ref,
    sourceRef: 'SOURCE.' + ref,
    predecessorFactRefs: ['E08.PREVIOUS.DAY'],
    payload,
  });
}
function input(f = flows(), c = closing()) {
  return {
    frontier,
    country: scope.countryId,
    trace,
    flows: fact('FLOW.STOCK', { ...scope, rows: f }),
    observedClosing: fact('OBSERVED.STOCK', { ...scope, rows: c }),
  };
}
describe('daily Phase 2 exact E08 country stock reconciliation', () => {
  it('calculates actual E08 flow once, accounts for project use, and emits deterministic preparation only', () => {
    const a = prepareDailyStockReconciliationPhase(input());
    const b = prepareDailyStockReconciliationPhase(
      input(flows().reverse(), closing().reverse()),
    );
    expect(a.status).toBe('PREPARATION_ONLY');
    expect(a.scope.boundaryIndex).toBe('1'); // earliest, despite downtime
    expect(a.rows).toEqual(b.rows);
    expect(a.rows).toHaveLength(12);
    expect(a.rows.every((row) => row.closing.amount === '20')).toBe(true);
    expect(Object.isFrozen(a.rows)).toBe(true);
  });
  it('does not infer omitted or duplicate commodity source rows as zeros', () => {
    expect(() =>
      prepareDailyStockReconciliationPhase(input(flows().slice(1))),
    ).toThrow('COMPLETE_SCOPE');
    expect(() =>
      prepareDailyStockReconciliationPhase(
        input(flows(), [...closing(), closing()[0]!]),
      ),
    ).toThrow('DUPLICATE_OR_UNKNOWN');
    const wrong = flows();
    wrong[0] = { ...wrong[0]!, commodityId: 'BOGUS' as never };
    expect(() => prepareDailyStockReconciliationPhase(input(wrong))).toThrow(
      'DUPLICATE_OR_UNKNOWN',
    );
  });
  it('rejects unit mismatch, negative stock, and observed closing disagreement', () => {
    const wrong = closing();
    wrong[0] = {
      ...wrong[0]!,
      closing: { ...wrong[0]!.closing, amount: '21' },
    };
    expect(() =>
      prepareDailyStockReconciliationPhase(input(flows(), wrong)),
    ).toThrow('CLOSING_MISMATCH');
    const wrongUnit = closing();
    wrongUnit[0] = {
      ...wrongUnit[0]!,
      closing: { amount: '20', unit: 'tonne' },
    };
    expect(() =>
      prepareDailyStockReconciliationPhase(input(flows(), wrongUnit)),
    ).toThrow();
    const insolvent = flows();
    insolvent[0] = {
      ...insolvent[0]!,
      projectUse: { ...insolvent[0]!.projectUse, amount: '100' },
    };
    expect(() =>
      prepareDailyStockReconciliationPhase(input(insolvent)),
    ).toThrow();
  });
  it('rejects another day, country, world, start or scheduled-phase predecessor even with canonical facts', () => {
    const base = input();
    for (const overrides of [
      { boundaryIndex: '2' },
      { priorBoundarySimTime: '1' },
      { boundarySimTime: '172800000' },
      { countryId: 'COUNTRY_02' },
      { worldId: 'WORLD_OTHER' },
      { startReceiptId: 'START_OTHER' },
      { scheduledPhaseFactSha256: anchor },
    ])
      expect(() =>
        prepareDailyStockReconciliationPhase({
          ...base,
          observedClosing: fact('OBSERVED.STOCK', {
            ...scope,
            ...overrides,
            rows: closing(),
          }),
        }),
      ).toThrow('EXACT_SCOPE');
  });
  it('rejects wrong stage, wrong snapshot, duplicate fact or modified payload', () => {
    const base = input();
    expect(() =>
      prepareDailyStockReconciliationPhase({
        ...base,
        frontier: { ...frontier, currentBoundaryPhaseReceipts: [] },
      }),
    ).toThrow('FRONTIER_REQUIRED');
    expect(() =>
      prepareDailyStockReconciliationPhase({
        ...base,
        trace: {
          ...trace,
          snapshotAt: { amount: '172800000', unit: 'sim_millisecond' },
        },
      }),
    ).toThrow('SNAPSHOT_BOUNDARY');
    expect(() =>
      prepareDailyStockReconciliationPhase({
        ...base,
        observedClosing: fact(
          'OBSERVED.STOCK',
          { ...scope, rows: closing() },
          {
            ...trace,
            snapshot: { ...trace.snapshot, snapshotHash: 'e'.repeat(64) },
          },
        ),
      }),
    ).toThrow('mixed lineage/version/snapshot');
    expect(() =>
      prepareDailyStockReconciliationPhase({
        ...base,
        observedClosing: fact('FLOW.STOCK', { ...scope, rows: closing() }),
      }),
    ).toThrow('DISTINCT_FACTS');
    expect(() =>
      prepareDailyStockReconciliationPhase({
        ...base,
        observedClosing: {
          ...base.observedClosing,
          payload: { ...scope, rows: closing().slice(1) },
        },
      }),
    ).toThrow('canonical payload');
  });
});
