import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { SimTime } from '../../packages/core/src/numeric/sim-time.js';
import {
  deriveDailySettlementFrontier,
  nextDailySettlementBoundarySimTime,
  type DailyPhaseReceiptLineage,
} from '../../packages/core/src/time/daily-settlement-frontier.js';
import {
  SETTLEMENT_STAGE_ENTRIES,
  SETTLEMENT_STAGE_REGISTRY_VERSION,
  ENGINE_STAGE_MAPPING_VERSION,
  ENGINE_STAGE_MAPPING_ENTRIES,
  orderEngineStageMappings,
} from '../../packages/core/src/time/deterministic-order.js';
const H = (v: string) => createHash('sha256').update(v).digest('hex');
const worldId = 'WORLD_TEST',
  startReceiptId = 'START_1',
  anchor = H('start');
function receipts(boundary = '1', n = 15) {
  let prev = anchor;
  return SETTLEMENT_STAGE_ENTRIES.slice(0, n).map((s) => {
    const fact = H(prev + s.id + boundary);
    const r: DailyPhaseReceiptLineage = {
      worldId,
      startReceiptId,
      boundaryIndex: boundary,
      stageId: s.id,
      stageRegistryVersion: SETTLEMENT_STAGE_REGISTRY_VERSION,
      engineMappingVersion: ENGINE_STAGE_MAPPING_VERSION,
      predecessorFactSha256: prev,
      factSha256: fact,
    };
    prev = fact;
    return r;
  });
}
const base = {
  worldId,
  startReceiptId,
  closedThroughBoundaryIndex: '0',
  closedHeadFactSha256: anchor,
  currentBoundaryPhaseReceipts: [] as DailyPhaseReceiptLineage[],
};
describe('ADR-01 deterministic daily settlement frontier (not economic authority)', () => {
  it('does not schedule before the boundary, always chooses earliest crossed day after downtime', () => {
    expect(
      deriveDailySettlementFrontier({
        ...base,
        simTime: SimTime.fromTicks('86399999'),
      }).state,
    ).toBe('NO_CROSSED_BOUNDARY');
    const actual = deriveDailySettlementFrontier({
      ...base,
      simTime: SimTime.fromTicks('259200000'),
    });
    expect(actual.boundaryIndex).toBe('1');
    expect(actual.boundarySimTime).toBe('86400000');
    expect(actual.nextPhase).toEqual({
      phase: 1,
      stageId: 'EXECUTE_SCHEDULED_EVENTS',
      constitutionSourceId: 'CONSTITUTION-U0190',
    });
    expect(nextDailySettlementBoundarySimTime('1').toCanonicalValue()).toBe(
      '172800000',
    );
  });
  it('preserves the daily operation mapping version on replay', () => {
    const frontier = deriveDailySettlementFrontier({
      ...base,
      simTime: SimTime.fromTicks('86400000'),
    });
    const restored = JSON.parse(
      JSON.stringify(ENGINE_STAGE_MAPPING_ENTRIES),
    ) as typeof ENGINE_STAGE_MAPPING_ENTRIES;
    const ordered = orderEngineStageMappings(restored);
    expect(ordered).toEqual(restored);
    expect(ordered.map((mapping) => mapping.mappingVersion)).toEqual([
      frontier.engineMappingVersion,
    ]);
    expect(ordered[0]?.stageId).toBe(frontier.nextPhase?.stageId);
  });
  it.each(['OTHER_MAPPING_VERSION', undefined])(
    'does not relabel a stored daily operation mapping version of %s',
    (mappingVersion) => {
      const stored = JSON.stringify([
        { ...ENGINE_STAGE_MAPPING_ENTRIES[0], mappingVersion },
      ]);
      const restored = JSON.parse(
        stored,
      ) as typeof ENGINE_STAGE_MAPPING_ENTRIES;
      expect(() => orderEngineStageMappings(restored)).toThrowError(
        expect.objectContaining({ code: 'SETTLEMENT_MAPPING_INVALID' }),
      );
    },
  );
  it('requires all 15 ordered phases and returns not closed after exact receipt chain', () => {
    for (let i = 0; i < 15; i++) {
      const r = deriveDailySettlementFrontier({
        ...base,
        simTime: SimTime.fromTicks('86400000'),
        currentBoundaryPhaseReceipts: receipts('1', i),
      });
      expect(r.nextPhase?.stageId).toBe(SETTLEMENT_STAGE_ENTRIES[i]!.id);
    }
    const r = deriveDailySettlementFrontier({
      ...base,
      simTime: SimTime.fromTicks('86400000'),
      currentBoundaryPhaseReceipts: receipts(),
    });
    expect(r.state).toBe('BOUNDARY_RECEIPT_CHAIN_COMPLETE_NOT_CLOSED');
    expect(r.phaseCount).toBe(15);
  });
  it('rejects skipped day/phase, duplicated chain, earlier unclosed or foreign receipt, future closure', () => {
    const r = receipts('1', 3);
    for (const wrong of [
      [r[1]!],
      [r[0]!, r[2]!],
      [r[0]!, r[0]!],
      [{ ...r[0]!, worldId: 'OTHER' }],
      [{ ...r[0]!, boundaryIndex: '2' }],
      [{ ...r[0]!, predecessorFactSha256: H('wrong') }],
      [{ ...r[0]!, engineMappingVersion: 'OTHER' } as never],
    ])
      expect(() =>
        deriveDailySettlementFrontier({
          ...base,
          simTime: SimTime.fromTicks('172800000'),
          currentBoundaryPhaseReceipts: wrong,
        }),
      ).toThrow();
    expect(() =>
      deriveDailySettlementFrontier({
        ...base,
        simTime: SimTime.fromTicks('86399999'),
        currentBoundaryPhaseReceipts: [r[0]!],
      }),
    ).toThrow();
    expect(() =>
      deriveDailySettlementFrontier({
        ...base,
        simTime: SimTime.fromTicks('86400000'),
        closedThroughBoundaryIndex: '2',
      }),
    ).toThrow();
  });
  it('rejects coercible non-string scope and receipt values before their hashes enter the chain', () => {
    const input = { ...base, simTime: SimTime.fromTicks('86400000') };
    const forged = { toString: () => H('forged') };
    const valid = receipts('1', 1)[0]!;
    for (const wrong of [
      { worldId: [worldId] },
      { startReceiptId: [startReceiptId] },
      { closedThroughBoundaryIndex: 0 },
      { closedHeadFactSha256: [anchor] },
      { closedHeadFactSha256: forged },
    ])
      expect(() =>
        deriveDailySettlementFrontier({ ...input, ...wrong } as never),
      ).toThrow('DAILY_SETTLEMENT_FRONTIER_EXACT_SCOPE_REQUIRED');
    for (const factSha256 of [[valid.factSha256], forged])
      expect(() =>
        deriveDailySettlementFrontier({
          ...input,
          currentBoundaryPhaseReceipts: [{ ...valid, factSha256 }] as never,
        }),
      ).toThrow('DAILY_SETTLEMENT_PHASE_RECEIPT_LINEAGE_INVALID');
    expect(() => nextDailySettlementBoundarySimTime(0 as never)).toThrow(
      'DAILY_SETTLEMENT_BOUNDARY_INDEX_INVALID',
    );
    expect(
      deriveDailySettlementFrontier({
        ...input,
        currentBoundaryPhaseReceipts: [valid],
      }).nextPhase?.stageId,
    ).toBe('UPDATE_STOCKS');
  });
});
