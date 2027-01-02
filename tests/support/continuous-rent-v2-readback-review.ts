/** TEST_ONLY. All records belong to an isolated in-memory World. No SQL,
 * database, admission, publication or approved receipt fixture. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as C from '@econmind/core';
import {
  appendFinanceSocialReplayPage,
  prepareFinanceSocialReplayContinuation,
  readFinanceSocialReplayContinuation,
  retireFinanceSocialReplayContinuation,
} from '@econmind/core/finance-social-replay-continuation';
import { createBeneficialHousingRentChildCoreFixture } from './beneficial-housing-rent-child-test-only.js';
import {
  prepareBeneficialHousingRentSource,
  consumeBeneficialHousingRentSource,
  retireBeneficialHousingRentSource,
} from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-source.js';
import {
  preparePagedContinuousRentReadback,
  reviewContinuousRentReadback as review,
  type RentReadbackFrame,
} from '../../apps/world-worker/src/persistence/continuous-rent-v2-readback-review.js';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const id = (v: unknown) =>
  C.canonicalSha256(C.canonicalHashInput(v), sha).slice(7, 55).toUpperCase();
const at = '2026-12-30T00:00:00.000Z';
const collection = 'POSTWAR_BENEFICIAL_HOUSING_RENT_COLLECTION_V2';
const day = BigInt(C.SIMULATION_TICKS_PER_DAY);
function fixture(year = false) {
  const { parent, receipts } = createBeneficialHousingRentChildCoreFixture(1),
    original = receipts[0]!;
  const lease = { ...original.leases[0]!, rentPerHouseholdPerPeriod: '10' };
  const finalStart = String(1n + 359n * day),
    expiry = String(1n + 360n * day);
  const terms = year
    ? [
        {
          ...lease,
          leaseId: 'LEASE_DAYS_1_359',
          endTick: finalStart,
          periodTicks: String(day),
        },
        {
          ...lease,
          leaseId: 'LEASE_DAY_360',
          startTick: finalStart,
          endTick: expiry,
          periodTicks: String(day),
          rentPerHouseholdPerPeriod: '10.000003',
        },
      ]
    : [lease];
  const { seed, receipt } = C.reclassifyBeneficialHousingSeed(
    {
      seed: parent,
      allocationId: original.allocationId,
      policyRef: original.policyRef,
      sourcePopulationRef: original.sourcePopulationRef,
      countryId: original.countryId,
      householdEntityId: original.householdEntityId,
      parentAccountId: original.originalAccount.accountId,
      regions: original.regions,
      pools: original.pools,
      groups: original.groups,
      leases: terms,
    },
    sha,
  );
  const preparation = prepareBeneficialHousingRentSource({
    parentSeed: parent,
    seed,
    receipts: [receipt],
  });
  const source = consumeBeneficialHousingRentSource(preparation),
    rights = source.receipts[0]!;
  const { worldId, countryId, fingerprint: genesisReceiptFingerprint } = rights;
  const tenant = rights.subaccounts.find(
    (s) => s.groupId === lease.tenantGroupId,
  )!.account;
  const landlord = rights.subaccounts.find(
    (s) => s.groupId === lease.landlordGroupId,
  )!.account;
  const frames: RentReadbackFrame[] = [];
  const financial = () =>
    C.rebuildV08LedgersFromLineage({
      seed,
      transitions: frames,
      sha256Hex: sha,
    }).financial;
  function frame(
    commandType: string,
    eventType: string,
    simTime: string,
    idempotencyKey: string,
    payload: unknown,
    body: unknown,
  ) {
    const before = String(frames.length),
      after = String(frames.length + 1);
    const command = C.parseCanonicalCommand(
      {
        schemaVersion: C.COMMAND_SCHEMA_VERSION,
        worldId,
        countryId,
        officeId: null,
        commandType,
        commandId: 'COMMAND_TEST_ONLY_' + after,
        idempotencyKey,
        actorId: 'ACTOR_TEST_ONLY_AUTOMATIC',
        authSubject: '11111111-1111-4111-8111-111111111111',
        correlationId: 'TEST_ONLY_' + after,
        expectedWorldVersion: before,
        simTime,
        submittedAtReal: at,
        payload,
      },
      sha,
    );
    const event = C.parseAuthoritativeEvent(
      {
        schemaVersion: C.EVENT_SCHEMA_VERSION,
        eventId: 'EVENT_TEST_ONLY_' + after,
        eventType,
        worldId,
        causationCommandId: command.commandId,
        correlationId: command.correlationId,
        worldVersion: after,
        sequence: after,
        simTime,
        recordedAtReal: at,
        correctsEventId: null,
        payload: body,
      },
      sha,
    );
    const events = [event],
      transition = C.createAuthoritativeTransition({
        command,
        events,
        worldVersionBefore: before,
        worldVersionAfter: after,
      });
    const final = C.createFinalCommandReceipt({
      command,
      transition,
      simTime: command.simTime,
      recordedAtReal: at,
      outcome: 'COMMITTED',
      reasonCode: null,
    });
    return {
      command,
      events,
      transition,
      receipt: final,
      inventoryPostings: [],
    };
  }
  function transfer(
    f: ReturnType<typeof frame>,
    batchId: string,
    value: string,
    reverse = false,
  ) {
    const { command, transition } = f,
      amount = C.Money.from(value, 'AAA');
    const [a, b] = reverse
      ? ([landlord, tenant] as const)
      : ([tenant, landlord] as const);
    return C.createFinancialPostingBatch(
      {
        schemaVersion: C.FINANCIAL_POSTING_SCHEMA_VERSION,
        batchId: C.financialPostingBatchId(batchId),
        worldId: command.worldId,
        causationCommandId: command.commandId,
        causationEventIds: transition.eventIds,
        worldVersionBefore: transition.worldVersionBefore,
        worldVersionAfter: transition.worldVersionAfter,
        simTime: command.simTime,
        command,
        transition,
        settlementCurrency: 'AAA',
        legs: [
          {
            legId: C.financialPostingLegId(batchId + '_CREDIT'),
            account: a,
            direction: 'CREDIT',
            amount,
            counterpartyAccountId: b.accountId,
          },
          {
            legId: C.financialPostingLegId(batchId + '_DEBIT'),
            account: b,
            direction: 'DEBIT',
            amount,
            counterpartyAccountId: a.accountId,
          },
        ],
      },
      sha,
    );
  }
  function v1() {
    const first = {
      state: C.createBeneficialHousingRentState(rights),
      financialBefore: source.openingFinancial,
      receipt: rights,
      leaseId: lease.leaseId,
      periodIndex: '0',
      simTime: C.SimTime.fromTicks('11'),
    };
    const quote = C.prepareBeneficialHousingRent(first, sha);
    const f = frame(
      C.BENEFICIAL_HOUSING_RENT_COMMAND,
      C.BENEFICIAL_HOUSING_RENT_EVENT,
      '11',
      quote.idempotencyKey,
      quote.commandPayload,
      quote.eventPayload,
    );
    const posted = C.settleBeneficialHousingRent(
      { ...first, ...f, receipt: rights },
      sha,
    );
    frames.push({ ...f, financialPostingBatches: [posted.posting!] });
  }
  function incoming(amount: string) {
    const f = frame(
      'TEST_ONLY_TRANSFER',
      'TEST_ONLY_TRANSFER_POSTED',
      '40',
      'TEST_ONLY_INCOMING_' + frames.length,
      { amount },
      { amount },
    );
    frames.push({
      ...f,
      financialPostingBatches: [
        transfer(f, 'BATCH_TEST_ONLY_INCOMING_' + frames.length, amount, true),
      ],
    });
  }
  let paymentNo = 0;
  // Explicit known examples of the proposed V2 wire format. No production consumer.
  function v2(
    periodIndex: string,
    simTime: string,
    amount: string,
    outstanding: string,
    priorPaid: string | null,
    options: {
      lease?: C.BeneficialHousingLease;
      posting?: 'omit' | 'reverse';
      eventAmount?: string;
      keyOverride?: string;
    } = {},
  ) {
    const l = options.lease ?? lease,
      { leaseId, tenantGroupId, landlordGroupId, genesisRightsRef, currency } =
        l;
    const obligationId =
      'RENT_DUE_' +
      id({ receipt: genesisReceiptFingerprint, leaseId, periodIndex });
    const newCharge = priorPaid === null,
      key = { obligationId, newCharge, priorPaid: priorPaid ?? '0' };
    const batchId =
      amount === '0'
        ? null
        : 'BATCH_BENEFICIAL_RENT_COLLECTION_' +
          id({
            receipt: genesisReceiptFingerprint,
            payment: String(paymentNo++),
            family: collection,
          });
    const parties = {
      currency,
      tenantAccountId: tenant.accountId,
      landlordAccountId: landlord.accountId,
    };
    const dueSimTime = String(
      BigInt(l.startTick) + (BigInt(periodIndex) + 1n) * BigInt(l.periodTicks),
    );
    const f = frame(
      collection,
      'POSTWAR_BENEFICIAL_HOUSING_RENT_RECORDED_V2',
      simTime,
      options.keyOverride ?? 'RENT_COLLECT_' + id(key),
      {
        schemaVersion: 'beneficial-rent-collection-command.v2',
        genesisReceiptFingerprint,
        leaseId,
        periodIndex,
        ...key,
        amount,
      },
      {
        schemaVersion: 'beneficial-rent-collection-event.v2',
        obligationId,
        outstanding,
        charge: newCharge
          ? {
              obligationId,
              leaseId,
              periodIndex,
              dueSimTime,
              genesisRightsRef,
              tenantGroupId,
              landlordGroupId,
              ...parties,
              principal:
                l.rentPerHouseholdPerPeriod === '10' ? '20' : '20.000006',
            }
          : null,
        payment: batchId
          ? {
              obligationId,
              batchId,
              amount: options.eventAmount ?? amount,
              ...parties,
            }
          : null,
      },
    );
    frames.push({
      ...f,
      financialPostingBatches:
        !batchId || options.posting === 'omit'
          ? []
          : [transfer(f, batchId, amount, options.posting === 'reverse')],
    });
  }
  function input(
    observedSimTime = '40',
    override: Record<string, unknown> = {},
  ) {
    const worldVersion = String(frames.length);
    const leases = terms.map((l, i) => ({
      leaseId: l.leaseId,
      tenantGroupId: l.tenantGroupId,
      landlordGroupId: l.landlordGroupId,
      genesisRightsRef: l.genesisRightsRef,
      currency: 'AAA',
      contractState: 'EXPIRED',
      principal: i === 0 ? '20' : '20.000006',
      maturedPeriods: year ? (i === 0 ? '359' : '1') : '3',
      closedPeriods: '0',
      recordedPeriods: '0',
      totalDue: year ? (i === 0 ? '7180' : '20.000006') : '60',
      totalPaid: '0',
      outstanding: year ? (i === 0 ? '7180' : '20.000006') : '60',
      paidOnOldest: '0',
      oldestDueSimTime: year ? (i === 0 ? String(1n + day) : expiry) : '11',
      nextUnrecordedSimTime: year
        ? i === 0
          ? String(1n + day)
          : expiry
        : '11',
      ...override,
    }));
    return {
      seed,
      preparation,
      frames,
      countryId,
      observedSimTime,
      financial: financial(),
      head: { worldId, worldVersion, eventSequence: worldVersion },
      coreStatement: {
        genesisReceiptFingerprint,
        worldId,
        countryId,
        worldVersion,
        observedSimTime,
        leases,
      },
    };
  }
  return {
    v1,
    v2,
    incoming,
    input,
    frames,
    terms,
    seed,
    rights,
    preparation,
    frame,
  };
}

// Real Core-issued cash and cashless postings from one finite, two-part year.
// Dates can differ on the same no-cash command, producing distinct histories
// even when every public account balance is identical.
export function rentPages(count: number, late = false) {
  const f = fixture(true);
  const { seed, rights, preparation, frames } = f;
  const opening = C.rebuildV08LedgersFromLineage({ seed, sha256Hex: sha });
  const expectedHead = {
    worldVersion: String(count),
    eventSequence: String(count),
  };
  const observedSimTime = String(1n + 600n * day);
  let state = C.createBeneficialHousingRentState(rights);
  let financial = opening.financial;
  for (let i = 1; i <= count; i++) {
    const tick = String(1n + BigInt(i) * day + (late && i === 3 ? 1n : 0n));
    const scope = { receipt: rights, state, financialBefore: financial };
    const draft = C.prepareBeneficialRentCollection(
      {
        ...scope,
        simTime: C.SimTime.fromTicks(tick),
        tenantGroupId: f.terms[0]!.tenantGroupId,
      },
      sha,
    )!;
    const frame = f.frame(
      C.BENEFICIAL_RENT_COLLECTION_COMMAND,
      C.BENEFICIAL_RENT_COLLECTION_EVENT,
      tick,
      draft.idempotencyKey,
      draft.commandPayload,
      draft.eventPayload,
    );
    const result = C.settleBeneficialRentCollection(
      {
        ...scope,
        command: frame.command,
        transition: frame.transition,
      },
      sha,
    );
    state = result.state;
    financial = result.financial;
    frames.push({
      ...frame,
      financialPostingBatches: result.posting ? [result.posting] : [],
    });
  }
  const coreStatement = C.readBeneficialRentStatement(
    {
      receipt: rights,
      state,
      financialBefore: financial,
      simTime: C.SimTime.fromTicks(observedSimTime),
    },
    sha,
  );
  const original = {
    preparation,
    seed,
    countryId: rights.countryId,
    observedSimTime,
    head: { worldId: rights.worldId, ...expectedHead },
  };
  let cursor = prepareFinanceSocialReplayContinuation(
    {
      opening,
      expectedHead,
      beneficialHousingRentReceipts: [rights],
      socialCountries: [],
      openingEncumbrances: [],
      fxOriginals: [],
    },
    sha,
  );
  const check = preparePagedContinuousRentReadback({
    ...original,
    opening: cursor,
  });
  function advance(end: number) {
    const prior = readFinanceSocialReplayContinuation(cursor);
    const next = frames.slice(Number(prior.frameCount), end);
    cursor = appendFinanceSocialReplayPage({
      continuation: cursor,
      sha256Hex: sha,
      page: {
        schemaVersion: 'finance-social-replay-page-v1',
        worldId: seed.worldId,
        seedFingerprint: seed.fingerprint,
        fromHead: prior.head,
        expectedHead,
        throughHead: { worldVersion: String(end), eventSequence: String(end) },
        frames: next,
        framesSha256: C.canonicalSha256(C.canonicalHashInput(next), sha),
      },
    });
    return cursor;
  }
  return {
    check,
    advance,
    original,
    frames,
    financial,
    coreStatement,
    opening,
    close: () => retireFinanceSocialReplayContinuation(cursor),
  };
}
describe('paged private rent review', () => {
  it('holds a genuine oversized anchor before consuming or reporting any partial history', () => {
    const f = rentPages(0);
    const { seed, preparation } = f.original;
    const { receipts } = consumeBeneficialHousingRentSource(preparation);
    for (const worldVersion of ['1', '1025']) {
      const expectedHead = { worldVersion, eventSequence: '1025' };
      const opening = prepareFinanceSocialReplayContinuation(
        {
          opening: f.opening,
          expectedHead,
          beneficialHousingRentReceipts: receipts,
          socialCountries: [],
          openingEncumbrances: [],
          fxOriginals: [],
        },
        sha,
      );
      expect(() =>
        preparePagedContinuousRentReadback({
          ...f.original,
          opening,
          head: { worldId: seed.worldId, ...expectedHead },
        }),
      ).toThrow('PAGED_REVIEW_BUDGET_EXCEEDED_HOLD');
      expect(readFinanceSocialReplayContinuation(opening).pageCount).toBe('0');
      retireFinanceSocialReplayContinuation(opening);
    }
    f.close();
  });
  it('requires a genuine fully paired H0, the held head and a complete empty page even at H0', () => {
    const f = rentPages(0);
    const missing = prepareFinanceSocialReplayContinuation(
      {
        opening: f.opening,
        expectedHead: { worldVersion: '0', eventSequence: '0' },
        socialCountries: [],
        openingEncumbrances: [],
        fxOriginals: [],
      },
      sha,
    );
    expect(() =>
      preparePagedContinuousRentReadback({ ...f.original, opening: missing }),
    ).toThrow('EXACT_RENT_ORIGINS_REQUIRED');
    expect(() =>
      preparePagedContinuousRentReadback({
        ...f.original,
        opening: missing,
        head: {
          ...f.original.head,
          worldVersion: '1',
          eventSequence: '1',
        },
      }),
    ).toThrow('EXACT_PAGED_OPENING_REQUIRED');
    retireFinanceSocialReplayContinuation(missing);
    const end = f.advance(0);
    const result = f.check.append(end)!;
    expect(result.frameCount).toBe('0');
    expect(result.statement).toEqual(f.coreStatement);
    expect(result.nextUnrecorded).toMatchObject({ periodIndex: '0' });
    f.close();
  });
  it('checks the actual private V08 journal across cashless pages with identical positions', () => {
    const a = rentPages(4),
      b = rentPages(4, true);
    const check = C.prepareV08FinancialLineageCheck({
      seed: a.original.seed,
      sha256Hex: sha,
    });
    const first = a.advance(2);
    for (const frame of a.frames.slice(0, 2)) check.append(frame);
    check.check(
      readFinanceSocialReplayContinuation(first).result.financialState!,
    );
    for (const frame of a.frames.slice(2)) check.append(frame);
    expect(() => check.check(b.financial)).toThrow('private rent journal');
    expect(() => check.check(a.financial)).toThrow('new opening');
    a.close();
    b.close();
  });
  it.each([256, 257, 360])(
    'reconciles %i real transitions without increasing the single-packet limit',
    (count) => {
      const f = rentPages(count);
      const single = () =>
        review({
          ...f.original,
          frames: f.frames,
          financial: f.financial,
          coreStatement: f.coreStatement,
        });
      if (count === 256) expect(single().journal).toHaveLength(256);
      else expect(single).toThrow('PAGED_REPLAY_REQUIRED');
      const boundaries = [1, 2, 100, 200, 256, 257, 360].filter(
        (i) => i <= count,
      );
      for (const end of boundaries.slice(0, -1))
        expect(f.check.append(f.advance(end))).toBeNull();
      const final = f.advance(count);
      const result = f.check.append(final)!;
      expect(result.statement).toEqual(f.coreStatement);
      expect(result.frameCount).toEqual(String(count));
      expect(result.pageCount).toEqual(String(boundaries.length));
      expect(result.prefixFingerprint).toBe(
        readFinanceSocialReplayContinuation(final).chainFingerprint,
      );
      expect(result).not.toHaveProperty('journal');
      expect(result.oldestUnpaid).toMatchObject({ periodIndex: '1' });
      expect(result.statement.leases[0]).toMatchObject({
        totalPaid: '33.333334',
        outstanding: '7146.666666',
        paidOnOldest: '13.333334',
      });
      if (count === 360) {
        expect(result.nextUnrecorded).toBeNull();
        expect(result.statement.leases[1]).toMatchObject({
          recordedPeriods: '1',
          outstanding: '20.000006',
        });
      } else
        expect(result.nextUnrecorded).toMatchObject({
          periodIndex: String(count),
        });
      expect(() => f.check.append(final)).toThrow(
        'FRESH_PAGED_REVIEW_REQUIRED',
      );
      f.close();
    },
  );
  it('rejects missing, repeated and cross-paired genuine pages and retired preparations', () => {
    const missing = rentPages(4);
    missing.advance(2);
    expect(() => missing.check.append(missing.advance(4))).toThrow(
      'SAME_GENUINE_NEXT_CORE_PAGE_REQUIRED',
    );
    missing.close();
    const repeated = rentPages(4);
    const first = repeated.advance(2);
    expect(repeated.check.append(first)).toBeNull();
    expect(() => repeated.check.append(first)).toThrow(
      'SAME_GENUINE_NEXT_CORE_PAGE_REQUIRED',
    );
    expect(() => repeated.check.append(repeated.advance(4))).toThrow(
      'FRESH_PAGED_REVIEW_REQUIRED',
    );
    repeated.close();
    const a = rentPages(4),
      b = rentPages(4, true);
    expect(a.financial).toEqual(b.financial);
    expect(a.check.append(a.advance(3))).toBeNull();
    b.advance(3);
    expect(() => a.check.append(b.advance(4))).toThrow(
      'EXACT_CORE_PAGE_CHAIN_REQUIRED',
    );
    a.close();
    b.close();
    const retired = rentPages(1);
    retireBeneficialHousingRentSource(retired.original.preparation);
    expect(() => retired.check.append(retired.advance(1))).toThrow(
      'GENUINE_LIVE_PREPARED_SOURCE_REQUIRED',
    );
    retired.close();
  });
});
const afterPartial = {
  totalPaid: '33.333334',
  outstanding: '26.666666',
  closedPeriods: '1',
  recordedPeriods: '2',
  paidOnOldest: '13.333334',
  oldestDueSimTime: '21',
  nextUnrecordedSimTime: '31',
};
function partial() {
  const f = fixture();
  f.v1();
  f.v2('1', '21', '13.333334', '6.666666', null);
  return f;
}
describe('review-only private rent readback against complete Test-only originals', () => {
  it('separates V1 cash, partial V2, zero charge and later installments even after expiry', () => {
    const f = partial();
    const a = review(f.input('31', afterPartial));
    expect(a.oldestUnpaid).toMatchObject({
      periodIndex: '1',
      dueSimTime: '21',
    });
    expect(a.nextUnrecorded).toMatchObject({
      periodIndex: '2',
      dueSimTime: '31',
    });
    expect(a.journal.map((x) => x.paid)).toEqual(['20', '13.333334']);
    f.v2('2', '31', '0', '20', null);
    const b = review(
      f.input('40', {
        ...afterPartial,
        recordedPeriods: '3',
        nextUnrecordedSimTime: null,
      }),
    );
    expect(b.nextUnrecorded).toBeNull();
    expect(b.oldestUnpaid).toEqual(a.oldestUnpaid);
    expect(b.journal[2]).toMatchObject({
      principalAdded: '20',
      batchId: null,
      paid: '0',
      outstanding: '20',
    });
    f.incoming('26.666666');
    f.v2('1', '40', '6.666666', '0', '13.333334');
    f.v2('2', '40', '20', '0', '0');
    const i = f.input('50', {
      totalPaid: '60',
      outstanding: '0',
      closedPeriods: '3',
      recordedPeriods: '3',
      oldestDueSimTime: null,
      nextUnrecordedSimTime: null,
    });
    const before = C.canonicalSerialize(i.financial);
    const r = review(i);
    expect(r.journal.map((x) => x.principalAdded)).toEqual([
      '20',
      '20',
      '20',
      '0',
      '0',
    ]);
    expect(r.journal.map((x) => x.paid)).toEqual([
      '20',
      '13.333334',
      '0',
      '6.666666',
      '20',
    ]);
    expect(r.classification).toBe('RENT_READBACK_REVIEW_ONLY');
    expect(r.oldestUnpaid).toBeNull();
    expect(r.nextUnrecorded).toBeNull();
    expect(Object.isFrozen(r.journal[0])).toBe(true);
    expect(review(i)).toEqual(r);
    expect(C.canonicalSerialize(i.financial)).toBe(before);
  });
  it('checks independent total, exact held head, live origin, event set, ledger and final receipt', () => {
    const f = partial(),
      i = f.input('31', afterPartial),
      frame = f.frames[1]!;
    expect(() =>
      review(f.input('31', { ...afterPartial, totalPaid: '60' })),
    ).toThrow('CORE_STATEMENT');
    expect(() =>
      review({ ...i, head: { ...i.head, eventSequence: '1' } }),
    ).toThrow('HEAD');
    expect(() => review({ ...i, financial: { ...i.financial } })).toThrow(
      'authoritative ledger',
    );
    expect(() =>
      review({
        ...i,
        frames: [
          f.frames[0]!,
          {
            ...frame,
            events: [{ ...frame.events[0]!, eventType: C.eventType('OTHER') }],
          },
        ],
      }),
    ).toThrow('EVENT_SET');
    expect(() =>
      review({
        ...i,
        frames: [
          f.frames[0]!,
          {
            ...frame,
            receipt: {
              ...frame.receipt,
              commandFingerprint: f.frames[0]!.command.fingerprint,
            },
          },
        ],
      }),
    ).toThrow();
    retireBeneficialHousingRentSource(i.preparation);
    expect(() => review(i)).toThrow('GENUINE_LIVE');
  });
  it('rejects duplicate zero charges and out-of-order repayment without treating a zero charge as paid', () => {
    const f = partial();
    f.v2('2', '31', '0', '20', null);
    f.v2('2', '40', '0', '20', null);
    expect(() => review(f.input())).toThrow('Idempotency');
    const g = partial();
    g.v2('2', '31', '0', '20', null);
    g.incoming('20');
    g.v2('2', '40', '20', '0', '0');
    expect(() => review(g.input())).toThrow('RENT_ORIGINAL');
  });
  it('does not create another charge when a cashless period is submitted with a new key', () => {
    const f = partial();
    f.v2('2', '31', '0', '20', null);
    f.v2('2', '40', '0', '20', null, { keyOverride: 'TEST_ONLY_OTHER_KEY' });
    const repeated = f.input();
    expect(() => review(repeated)).toThrow('OUTSIDE_DUE_PERIOD');
  });
  it('rejects unsupported cash, missing or reversed debit and unequal payment evidence', () => {
    for (const options of [
      { posting: 'omit' as const },
      { posting: 'reverse' as const },
      { eventAmount: '13.333335' },
    ]) {
      const f = fixture();
      f.v1();
      f.v2('1', '21', '13.333334', '6.666666', null, options);
      expect(() => review(f.input())).toThrow(/POSTING|TRANSFER|ORIGINAL/);
    }
    const f = fixture();
    f.v2('0', '11', '0', '20', null);
    expect(() => review(f.input())).toThrow('RENT_ORIGINAL');
  });
  it('truncates the actual split schedule on the last tick and keeps the full balance on day 600', () => {
    const f = fixture(true);
    const atEnd = review(f.input(String(1n + 360n * day)));
    const late = review(f.input(String(600n * day)));
    expect(late.statement.leases).toEqual(atEnd.statement.leases);
    expect(late.statement.leases.map((l) => l.outstanding)).toEqual([
      '7180',
      '20.000006',
    ]);
    f.v2('0', String(600n * day), '20.000006', '0', null, {
      lease: f.terms[1]!,
    });
    expect(() => review(f.input(String(600n * day)))).toThrow(
      'OLDEST_ACTIONABLE',
    );
  });
  it('has no t0 debt and recognizes the first principal at the exact due tick', () => {
    const f = fixture();
    const none = {
      maturedPeriods: '0',
      totalDue: '0',
      outstanding: '0',
      oldestDueSimTime: null,
      nextUnrecordedSimTime: null,
    };
    expect(
      review(f.input('0', { ...none, contractState: 'NOT_STARTED' })).journal,
    ).toEqual([]);
    expect(
      review(f.input('10', { ...none, contractState: 'ACTIVE' })).statement
        .leases[0]?.outstanding,
    ).toBe('0');
    expect(
      review(
        f.input('11', {
          contractState: 'ACTIVE',
          maturedPeriods: '1',
          totalDue: '20',
          outstanding: '20',
        }),
      ).statement.leases[0]?.oldestDueSimTime,
    ).toBe('11');
  });
  it('refuses a charge outside the genuine finite period or before the first due tick', () => {
    const f = fixture();
    f.v2('0', '10', '20', '0', null);
    expect(() => review(f.input())).toThrow('OUTSIDE_DUE_PERIOD');
    const g = fixture();
    g.v1();
    g.v2('3', '40', '13.333334', '6.666666', null);
    expect(() => review(g.input())).toThrow('RENT_ORIGINAL');
  });
});
