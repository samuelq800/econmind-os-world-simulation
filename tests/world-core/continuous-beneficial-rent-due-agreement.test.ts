import { describe, it, expect } from 'vitest';
import { assertContinuousRentDueOriginal } from '../../apps/world-worker/src/persistence/assert-continuous-rent-due-original.js';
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
