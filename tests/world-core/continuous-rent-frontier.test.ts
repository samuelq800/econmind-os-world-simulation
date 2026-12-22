import { describe, it, expect } from 'vitest';
import type { BeneficialRentPaidCount } from '@econmind/core';
import { selectContinuousRentCoreFrontier } from '../../apps/world-worker/src/persistence/continuous-rent-frontier.js';
// Synthetic identities; the real runtime only accepts prepared Core sources.
const receipts = Array.from({ length: 70 }, (_, i) => ({
  countryId: 'COUNTRY_' + String(i + 1).padStart(2, '0'),
  fingerprint: ('sha256:' +
    i
      .toString(16)
      .padStart(
        64,
        '0',
      )) as BeneficialRentPaidCount['genesisReceiptFingerprint'],
  leases: Array.from({ length: i < 34 ? 4 : 3 }, (_, j) => ({
    leaseId: 'LEASE_' + i + '_' + j,
    startTick: '0',
    endTick: '300',
    periodTicks: '100',
  })),
}));
const core = receipts.flatMap((r) =>
  r.leases.map((l) => ({
    countryId: r.countryId,
    leaseId: l.leaseId,
    genesisReceiptFingerprint: r.fingerprint,
    paidPeriodCount: '0',
  })),
);
const sql = receipts.flatMap((r) =>
  r.leases.map((l) => ({
    countryId: r.countryId,
    leaseId: l.leaseId,
    genesisReceiptFingerprint: r.fingerprint,
    paidPeriodCount: '0',
    startTick: l.startTick,
    endTick: l.endTick,
    periodTicks: l.periodTicks,
  })),
);
describe('formal rent independent Core + SQL complete frontier', () => {
  it('selects exactly the earliest cohort from complete 70/244 rights', () => {
    const res = selectContinuousRentCoreFrontier({
      receipts,
      core,
      sqlRows: sql,
      simTime: '0',
    });
    expect(res).toHaveLength(244);
    expect(new Set(res.map((x) => x.idempotencyKey)).size).toBe(244);
    expect(res.every((x) => x.dueSimTime === '100')).toBe(true);
    expect(res.map((x) => x.idempotencyKey)).toEqual(
      [...res.map((x) => x.idempotencyKey)].sort(),
    );
  });
  it('rejects fabricated counters, altered terms, missing rows or late frontier', () => {
    expect(() =>
      selectContinuousRentCoreFrontier({
        receipts,
        core,
        sqlRows: sql.slice(1),
        simTime: '0',
      }),
    ).toThrow(/EXACT_ROSTER/);
    for (const bad of [
      { ...sql[0]!, paidPeriodCount: '1' },
      { ...sql[0]!, periodTicks: '200' },
      { ...sql[0]!, leaseId: 'OTHER_LEASE' },
    ])
      expect(() =>
        selectContinuousRentCoreFrontier({
          receipts,
          core,
          sqlRows: [bad, ...sql.slice(1)],
          simTime: '0',
        }),
      ).toThrow(/SQL_CORE_MISMATCH/);
    expect(() =>
      selectContinuousRentCoreFrontier({
        receipts,
        core,
        sqlRows: sql,
        simTime: '101',
      }),
    ).toThrow(/LATE_UNREGISTERED_COHORT/);
  });
  it('advances only after independently matching paid prefixes; no future preload', () => {
    const paidCore = core.map((x) => ({ ...x, paidPeriodCount: '1' }));
    const paidSql = sql.map((x) => ({ ...x, paidPeriodCount: '1' }));
    const res = selectContinuousRentCoreFrontier({
      receipts,
      core: paidCore,
      sqlRows: paidSql,
      simTime: '100',
    });
    expect(res).toHaveLength(244);
    expect(res.every((x) => x.dueSimTime === '200')).toBe(true);
    const exhausted = selectContinuousRentCoreFrontier({
      receipts,
      core: core.map((x) => ({ ...x, paidPeriodCount: '3' })),
      sqlRows: sql.map((x) => ({ ...x, paidPeriodCount: '3' })),
      simTime: '300',
    });
    expect(exhausted).toEqual([]);
  });
});
