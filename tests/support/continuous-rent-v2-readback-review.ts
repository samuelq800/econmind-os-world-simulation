/** TEST_ONLY. All records belong to an isolated in-memory World. No SQL,
 * database, admission, publication or approved receipt fixture. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as C from '@econmind/core';
import { createBeneficialHousingRentChildCoreFixture } from './beneficial-housing-rent-child-test-only.js';
import {
  prepareBeneficialHousingRentSource,
  consumeBeneficialHousingRentSource,
  retireBeneficialHousingRentSource,
} from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-source.js';
import {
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
  return { v1, v2, incoming, input, frames, terms };
}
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
