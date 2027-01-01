import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as rent from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-runtime.js';
import * as sources from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-source.js';
import { planContinuousRentQueueHead } from '../../apps/world-worker/src/runtime-preparation/beneficial-housing-rent-source-exports.js';
import {
  createRegisteredContinuousWorldExecutionClock,
  createRegisteredWorldExecutionClock,
} from '../../apps/world-worker/src/time/registered-world-execution-state.js';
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

describe('continuous rent queue planning stays read-only', () => {
  const worldId = 'WORLD_TEST_ONLY_RENT_PLAN';
  const workerId = 'WORKER_TEST_ONLY';
  const registrationRef = 'REGISTRATION_TEST_ONLY';
  const seedFingerprint = 'sha256:' + 'a'.repeat(64);
  const bundleSha256 = 'b'.repeat(64);
  const country = (i: number) => 'COUNTRY_' + String(i).padStart(2, '0');
  const countries = Array.from({ length: 70 }, (_, i) => country(i + 1));
  const originalRef = (id: string) =>
    'BENEFICIAL_RENT_' +
    createHash('sha256')
      .update(
        '["' +
          worldId +
          '", "' +
          id +
          '", "' +
          seedFingerprint +
          '", "' +
          bundleSha256 +
          '"]',
      )
      .digest('hex')
      .toUpperCase();
  const fingerprint = (id: string) =>
    'sha256:' + createHash('sha256').update(id).digest('hex');

  function due(
    id: string,
    leaseId = 'LEASE_B',
    dueSimTime = '20',
    periodIndex = '1',
  ) {
    return {
      countryId: id,
      leaseId,
      periodIndex,
      dueSimTime,
      genesisReceiptFingerprint: fingerprint(id),
    };
  }
  function row(id: string) {
    return {
      classification: 'CORE_REPLAYED_RENT_DUE_DATA_NOT_EXECUTION_AUTHORITY',
      head: { worldId, worldVersion: '9', eventSequence: '11' },
      seedFingerprint,
      registrationRef: originalRef(id),
      startReceiptId: 'START_' + 'A'.repeat(64),
      clockRevision: '8',
      clockFactSha256: 'c'.repeat(64),
      simTime: '100',
      periods: [] as ReturnType<typeof due>[],
    };
  }

  // Synthetic DTOs exercise the aggregation boundary only. No real admission,
  // SQL original, payment or execution authority is created by these tests.
  function fixture() {
    const forbidden = vi.fn((): never => {
      throw Error('UNEXPECTED_IO_OR_PUBLICATION');
    });
    const database = { query: forbidden, transaction: forbidden };
    const binding = { database, worldId, workerId, registrationRef };
    const clock = createRegisteredContinuousWorldExecutionClock(binding);
    const resources = {
      ...binding,
      clock,
      workerRole: 'test_worker',
      clockBindingRef: 'TEST_CLOCK',
      isolated: false,
    };
    const receipts = countries.map((countryId) => ({
      countryId,
      fingerprint: fingerprint(countryId),
      leases: ['LEASE_B', 'LEASE_A'].map((leaseId) => ({
        leaseId,
        startTick: '0',
        endTick: '100',
        periodTicks: '10',
      })),
    }));
    const rows = new Map(countries.map((id) => [id, row(id)]));
    const get = (i: number) => rows.get(country(i))!;
    let active = 0;
    const read = vi.fn(async (id: string) => {
      if (++active !== 1) throw Error('CONCURRENT_COUNTRY_READ');
      await Promise.resolve();
      active--;
      return rows.get(id)!;
    });
    const runtime = {
      discoverContinuousDueData: read,
      publishRegisteredDue: forbidden,
      readCurrentReceipt: forbidden,
    } as unknown as rent.PostwarBeneficialHousingRentRuntime;
    const selection = { runtime, worldId, registrationRef };
    const prepared = Object.freeze(
      {},
    ) as sources.PreparedBeneficialHousingRentSource;
    vi.spyOn(
      rent,
      'readPostwarBeneficialHousingRentRuntimeResources',
    ).mockReturnValue(resources);
    const preparation = vi
      .spyOn(rent, 'readPostwarBeneficialHousingRentSourcePreparation')
      .mockReturnValue(prepared);
    const source = { worldId, seedFingerprint, bundleSha256, receipts };
    const consume = vi
      .spyOn(sources, 'consumeBeneficialHousingRentSource')
      .mockReturnValue(
        source as unknown as sources.BeneficialHousingRentSourceData,
      );
    return {
      read,
      get,
      resources,
      binding,
      selection,
      receipts,
      source,
      preparation,
      consume,
      forbidden,
      run: () => planContinuousRentQueueHead(selection),
    };
  }

  afterEach(() => vi.restoreAllMocks());

  it('rejects an unissued runtime without invoking a supplied discovery callback', async () => {
    const read = vi.fn();
    await expect(
      planContinuousRentQueueHead({
        runtime: {
          discoverContinuousDueData: read,
        } as unknown as rent.PostwarBeneficialHousingRentRuntime,
        worldId,
        registrationRef,
      }),
    ).rejects.toThrow('GENUINE_LIVE_RENT_RUNTIME_REQUIRED');
    expect(read).not.toHaveBeenCalled();
  });
  it('checks 70 countries once in sequence and keeps only the earliest rent candidate', async () => {
    const f = fixture();
    f.get(1).periods = [due(country(1), 'LEASE_B', '100', '9')];
    f.get(2).periods = [due(country(2))];
    f.get(69).periods = [due(country(69), 'LEASE_A')];
    f.get(70).periods = [due(country(70), 'LEASE_A')];
    const plan = await f.run();
    expect(f.read.mock.calls).toEqual(countries.map((id) => [id]));
    expect(f.consume).toHaveBeenCalledTimes(1);
    expect(f.forbidden).not.toHaveBeenCalled();
    expect(plan).toMatchObject({
      classification: 'CONTINUOUS_RENT_PLAN_DATA_ONLY',
      state: 'HOLD',
      reason: 'CONTINUOUS_RENT_PUBLISHER_NOT_BOUND',
      canEnqueue: false,
      registrationRef,
      head: f.get(1).head,
      clockRevision: '8',
      simTime: '100',
      countriesChecked: 70,
      dueLeaseCount: 4,
      firstDue: {
        ...due(country(69), 'LEASE_A'),
        sourceRegistrationRef: originalRef(country(69)),
      },
    });
    expect(
      Object.isFrozen(plan) &&
        Object.isFrozen(plan.head) &&
        Object.isFrozen(plan.firstDue),
    ).toBe(true);
    expect(plan).not.toHaveProperty('receipts');
    expect(plan).not.toHaveProperty('commandId');
  });
  it('refreshes even an empty scan and never treats it as authority to advance', async () => {
    const f = fixture();
    expect(await f.run()).toMatchObject({
      firstDue: null,
      dueLeaseCount: 0,
      canEnqueue: false,
      state: 'HOLD',
    });
    f.get(70).periods.push(due(country(70)));
    expect((await f.run()).firstDue?.countryId).toBe(country(70));
    expect(f.read).toHaveBeenCalledTimes(140);
    expect(f.forbidden).not.toHaveBeenCalled();
  });
  it('uses exact integers beyond Number precision', async () => {
    const f = fixture();
    const a = '9007199254740993',
      b = '9007199254740992';
    for (const [index, tick] of [
      [1, a],
      [2, b],
    ] as const) {
      const item = f.receipts[index - 1]!.leases[0]!;
      item.periodTicks = tick;
      item.endTick = tick;
      f.get(index).periods.push(due(country(index), item.leaseId, tick, '0'));
    }
    countries.forEach((_, i) => {
      f.get(i + 1).simTime = a;
    });
    expect((await f.run()).firstDue?.countryId).toBe(country(2));
  });
  it('rejects a concurrent scan, discards failed reads and retries only when called again', async () => {
    const f = fixture();
    const pending = Promise.withResolvers<ReturnType<typeof row>>();
    f.read.mockReturnValueOnce(pending.promise);
    const first = f.run();
    await expect(f.run()).rejects.toThrow('PLAN_BUSY');
    expect(f.read).toHaveBeenCalledTimes(1);
    pending.reject(Error('REGISTERED_CHECKPOINT_REVOKED'));
    await expect(first).rejects.toThrow('REGISTERED_CHECKPOINT_REVOKED');
    expect(f.read).toHaveBeenCalledTimes(1);
    expect((await f.run()).countriesChecked).toBe(70);
    expect(f.read).toHaveBeenCalledTimes(71);
  });
  it('rejects a different execution registration, worker, isolated clock and incomplete family before scanning', async () => {
    const f = fixture();
    await expect(
      planContinuousRentQueueHead({ ...f.selection, registrationRef: 'OTHER' }),
    ).rejects.toThrow('REGISTERED_RUNTIME_REQUIRED');
    await expect(
      planContinuousRentQueueHead({ ...f.selection, worldId: 'OTHER' }),
    ).rejects.toThrow('REGISTERED_RUNTIME_REQUIRED');
    f.resources.workerId = 'OTHER';
    await expect(f.run()).rejects.toThrow('REGISTERED_RUNTIME_REQUIRED');
    f.resources.workerId = workerId;
    f.resources.isolated = true;
    await expect(f.run()).rejects.toThrow('REGISTERED_RUNTIME_REQUIRED');
    f.resources.isolated = false;
    f.resources.clock = createRegisteredWorldExecutionClock(f.binding);
    await expect(f.run()).rejects.toThrow('REGISTERED_RUNTIME_REQUIRED');
    f.resources.clock = createRegisteredContinuousWorldExecutionClock(
      f.binding,
    );
    f.receipts[69]!.countryId = country(1);
    await expect(f.run()).rejects.toThrow('COUNTRY_COVERAGE_REQUIRED');
    f.receipts.pop();
    await expect(f.run()).rejects.toThrow('COUNTRY_COVERAGE_REQUIRED');
    expect(f.read).not.toHaveBeenCalled();
  });
  it.each([
    { head: { ...row('X').head, worldId: 'OTHER' } },
    { head: { ...row('X').head, worldVersion: '10' } },
    { head: { ...row('X').head, eventSequence: '12' } },
    { registrationRef: originalRef(country(1)) },
    { classification: 'UNVERIFIED' },
    { seedFingerprint: 'sha256:' + 'd'.repeat(64) },
    { startReceiptId: 'START_' + 'D'.repeat(64) },
    { clockRevision: '9' },
    { clockFactSha256: 'f'.repeat(64) },
    { simTime: '101' },
  ])('rejects drift even on the last empty country %j', async (change) => {
    const f = fixture();
    f.get(1).periods.push(due(country(1)));
    Object.assign(f.get(70), change);
    await expect(f.run()).rejects.toThrow(
      /COUNTRY_ORIGINAL_MISMATCH|CHECKPOINT_CHANGED/u,
    );
    expect(f.read).toHaveBeenCalledTimes(70);
    expect(f.forbidden).not.toHaveBeenCalled();
  });
  it.each([
    { clockRevision: '00' },
    { simTime: '-1' },
    { startReceiptId: '' },
    { clockFactSha256: 'abc' },
  ])('refuses malformed first checkpoint %j', async (change) => {
    const f = fixture();
    Object.assign(f.get(1), change);
    await expect(f.run()).rejects.toThrow('INVALID_CHECKPOINT');
    expect(f.read).toHaveBeenCalledTimes(1);
  });
  it.each([
    { countryId: country(2) },
    { leaseId: 'MISSING' },
    { genesisReceiptFingerprint: fingerprint(country(2)) },
    { periodIndex: '01' },
    { periodIndex: '2' },
    { dueSimTime: '21' },
    { dueSimTime: '110', periodIndex: '10' },
  ])('rejects wrong rights or period %j', async (change) => {
    const f = fixture();
    f.get(1).periods.push({ ...due(country(1)), ...change });
    await expect(f.run()).rejects.toThrow('PERIOD_MISMATCH');
    expect(f.read).toHaveBeenCalledTimes(1);
  });
  it('refuses a second period for the same lease and a replaced preparation', async () => {
    const f = fixture();
    f.get(1).periods.push(
      due(country(1)),
      due(country(1), 'LEASE_B', '30', '2'),
    );
    await expect(f.run()).rejects.toThrow('PERIOD_MISMATCH');
    f.get(1).periods.pop();
    f.preparation.mockReturnValueOnce(
      Object.freeze({}) as sources.PreparedBeneficialHousingRentSource,
    );
    await expect(f.run()).rejects.toThrow('SOURCE_CHANGED');
    expect(f.forbidden).not.toHaveBeenCalled();
  });
});
