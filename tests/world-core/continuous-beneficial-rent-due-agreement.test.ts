import { describe, it, expect } from 'vitest';
import {
  assertContinuousRentDueOriginal,
  indexContinuousRentPeriods,
} from '../../apps/world-worker/src/persistence/assert-continuous-rent-due-original.js';
const fp = ('sha256:' + 'a'.repeat(64)) as `sha256:${string}`;
const input = {
  worldId: 'WORLD_FIXTURE',
  countryId: 'COUNTRY_01',
  leaseId: 'LEASE_A',
  seedFingerprint: fp,
  registrationRef: 'REG',
  genesisReceiptFingerprint: fp,
  worldVersion: '1',
  eventSequence: '1',
  simTime: '30',
  nextPeriodIndex: '1',
  startTick: '10',
  endTick: '40',
  periodTicks: '10',
};
const due = {
  countryId: input.countryId,
  leaseId: input.leaseId,
  periodIndex: '1',
  dueSimTime: '30',
  genesisReceiptFingerprint: fp,
};
const original = {
  classification: 'SQL_RENT_DUE_ORIGINAL_DATA_NOT_EXECUTION_AUTHORITY',
  worldId: input.worldId,
  countryId: input.countryId,
  leaseId: input.leaseId,
  seedFingerprint: fp,
  registrationRef: 'REG',
  genesisReceiptFingerprint: fp,
  head: { worldVersion: '1', eventSequence: '1' },
  observedSimTime: '30',
  periodIndex: '1',
  dueSimTime: '30',
  state: 'DUE',
};
describe('exact SQL/Core independently read rent due original', () => {
  it('keeps interleaved payments local to a single discovery', () => {
    const a = { leaseId: 'LEASE_A' };
    const b = { leaseId: 'LEASE_B' };
    const c = { leaseId: 'LEASE_C' };
    const lookup = indexContinuousRentPeriods([b, a, c], [b, a, b], [due]);
    expect(lookup(a.leaseId)).toEqual({ due, nextPeriodIndex: '1' });
    expect(lookup(b.leaseId)).toEqual({ due: undefined, nextPeriodIndex: '2' });
    expect(lookup(c.leaseId)).toEqual({ due: undefined, nextPeriodIndex: '0' });
    expect(indexContinuousRentPeriods([a], [], [])(a.leaseId)).toEqual({
      due: undefined,
      nextPeriodIndex: '0',
    });
    expect(() => lookup('UNKNOWN')).toThrow('MISMATCH');
  });
  it('refuses duplicate or unknown rights and skipped due periods', () => {
    const a = { leaseId: 'LEASE_A' };
    const b = { leaseId: 'LEASE_B' };
    for (const check of [
      () => indexContinuousRentPeriods([a, a], [], []),
      () => indexContinuousRentPeriods([a], [b], []),
      () => indexContinuousRentPeriods([b], [], [due]),
      () => indexContinuousRentPeriods([a], [a], [due, due]),
      () => indexContinuousRentPeriods([a], [], [due]),
    ])
      expect(check).toThrow('MISMATCH');
  });
  it('accepts only the exact same next period, head and scope', () => {
    expect(() =>
      assertContinuousRentDueOriginal({
        ...input,
        coreDue: due,
        sql: original,
      }),
    ).not.toThrow();
    for (const patch of [
      { periodIndex: '2' },
      { state: 'NOT_DUE' },
      { genesisReceiptFingerprint: 'wrong' },
      { head: { worldVersion: '0', eventSequence: '1' } },
      { observedSimTime: '31' },
      { dueSimTime: '29' },
      { fakeAuthority: true },
    ])
      expect(() =>
        assertContinuousRentDueOriginal({
          ...input,
          coreDue: due,
          sql: { ...original, ...patch },
        }),
      ).toThrow('MISMATCH');
    expect(() =>
      assertContinuousRentDueOriginal({
        ...input,
        coreDue: undefined,
        sql: original,
      }),
    ).toThrow('MISMATCH');
  });
  it('distinguishes not due from completed finite lease without a settlement', () => {
    expect(() =>
      assertContinuousRentDueOriginal({
        ...input,
        simTime: '29',
        coreDue: undefined,
        sql: { ...original, observedSimTime: '29', state: 'NOT_DUE' },
      }),
    ).not.toThrow();
    expect(() =>
      assertContinuousRentDueOriginal({
        ...input,
        nextPeriodIndex: '3',
        simTime: '100',
        coreDue: undefined,
        sql: {
          ...original,
          periodIndex: '3',
          dueSimTime: '50',
          observedSimTime: '100',
          state: 'COMPLETE',
        },
      }),
    ).not.toThrow();
  });
});
