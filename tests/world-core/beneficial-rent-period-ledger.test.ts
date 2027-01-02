/** Actual Core-issued lease, transitions and joint ledger. No clock, source
 * registration or real-world command is created by this test. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as C from '@econmind/core';
import { createBeneficialHousingRentChildCoreFixture } from '../support/beneficial-housing-rent-child-test-only.js';
import { readBeneficialRentPeriodLedger as read } from '../../apps/world-worker/src/persistence/beneficial-rent-period-ledger.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const tick = (day: number) =>
  String(1n + BigInt(day) * BigInt(C.SIMULATION_TICKS_PER_DAY));
const at = '2026-12-01T00:00:00.000Z';

function scenario(singlePeriod = false) {
  const base = createBeneficialHousingRentChildCoreFixture(1);
  const r = base.receipts[0]!;
  const lease = {
    ...r.leases[0]!,
    startTick: tick(singlePeriod ? 359 : 357),
    endTick: tick(360),
    periodTicks: String(C.SIMULATION_TICKS_PER_DAY),
    rentPerHouseholdPerPeriod: '10',
  };
  const { seed, receipt } = C.reclassifyBeneficialHousingSeed(
    {
      seed: base.parent,
      allocationId: r.allocationId,
      policyRef: r.policyRef,
      sourcePopulationRef: r.sourcePopulationRef,
      countryId: r.countryId,
      householdEntityId: r.householdEntityId,
      parentAccountId: r.originalAccount.accountId,
      regions: r.regions,
      groups: r.groups,
      pools: r.pools,
      leases: [lease],
    },
    sha,
  );
  const history: C.V08AuthoritativeLedgerTransition[] = [];
  const rebuild = () =>
    C.rebuildV08LedgersFromLineage({
      seed,
      transitions: history,
      sha256Hex: sha,
    }).financial;
  let state = C.createBeneficialHousingRentState(receipt),
    financialBefore = rebuild();
  const observe = (periodIndex: string, day: number) => ({
    receipt,
    state,
    financialBefore,
    leaseId: lease.leaseId,
    periodIndex,
    simTime: C.SimTime.fromTicks(tick(day)),
  });

  function frame(
    day: number,
    commandType: string,
    eventType: string,
    data: {
      idempotencyKey: string;
      commandPayload: unknown;
      eventPayload: unknown;
    },
  ) {
    const next = String(history.length + 1);
    const command = C.parseCanonicalCommand(
      {
        schemaVersion: C.COMMAND_SCHEMA_VERSION,
        worldId: seed.worldId,
        countryId: receipt.countryId,
        officeId: null,
        commandType,
        commandId: 'COMMAND_PERIOD_' + next,
        actorId: 'ACTOR_TEST_ONLY_RENT',
        authSubject: '00000000-0000-4000-8000-000000000001',
        correlationId: 'CORRELATION_PERIOD_' + next,
        expectedWorldVersion: state.worldVersion,
        idempotencyKey: data.idempotencyKey,
        payload: data.commandPayload,
        simTime: tick(day),
        submittedAtReal: at,
      },
      sha,
    );
    const event = C.parseAuthoritativeEvent(
      {
        schemaVersion: C.EVENT_SCHEMA_VERSION,
        eventType,
        eventId: 'EVENT_PERIOD_' + next,
        worldId: seed.worldId,
        sequence: next,
        worldVersion: next,
        causationCommandId: command.commandId,
        correlationId: command.correlationId,
        simTime: tick(day),
        recordedAtReal: at,
        correctsEventId: null,
        payload: data.eventPayload,
      },
      sha,
    );
    const transition = C.createAuthoritativeTransition({
      command,
      events: [event],
      worldVersionBefore: state.worldVersion,
      worldVersionAfter: next,
    });
    return { command, transition };
  }
  function append(
    step: ReturnType<typeof frame>,
    posting: C.FinancialPostingBatch | null,
    next = state,
  ) {
    history.push({
      ...step,
      financialPostingBatches: posting ? [posting] : [],
      inventoryPostings: [],
    });
    financialBefore = rebuild();
    state = C.synchronizeBeneficialHousingRentState(
      { receipt, state: next, financial: financialBefore },
      sha,
    );
    return { ...step, posting };
  }
  function legacy(day = 358) {
    const scope = observe('0', day);
    const terms = C.prepareBeneficialHousingRent(scope, sha);
    const step = frame(
      day,
      C.BENEFICIAL_HOUSING_RENT_COMMAND,
      C.BENEFICIAL_HOUSING_RENT_EVENT,
      terms,
    );
    const applied = C.settleBeneficialHousingRent({ ...scope, ...step }, sha);
    return append(step, applied.posting, applied.state);
  }
  function collect(day: number) {
    const scope = {
      receipt,
      state,
      financialBefore,
      tenantGroupId: lease.tenantGroupId,
      simTime: C.SimTime.fromTicks(tick(day)),
    };
    const terms = C.prepareBeneficialRentCollection(scope, sha)!;
    const step = frame(
      day,
      C.BENEFICIAL_RENT_COLLECTION_COMMAND,
      C.BENEFICIAL_RENT_COLLECTION_EVENT,
      terms,
    );
    const applied = C.settleBeneficialRentCollection(
      { ...scope, ...step },
      sha,
    );
    return append(step, applied.posting, applied.state);
  }

  // Transfer existing funds independently of rent, with a real balanced posting.
  function replenish(day: number, value: string) {
    const { command, transition } = frame(
      day,
      'TEST_ONLY_TRANSFER_V1',
      'TEST_ONLY_TRANSFER_POSTED_V1',
      {
        idempotencyKey: 'TRANSFER_' + state.worldVersion,
        commandPayload: { value },
        eventPayload: { value },
      },
    );
    const from = receipt.subaccounts.find(
      (s) => s.groupId === lease.landlordGroupId,
    )!.account;
    const to = receipt.subaccounts.find(
      (s) => s.groupId === lease.tenantGroupId,
    )!.account;
    const amount = C.Money.from(value, lease.currency);
    const batch = C.createFinancialPostingBatch(
      {
        schemaVersion: C.FINANCIAL_POSTING_SCHEMA_VERSION,
        batchId: C.financialPostingBatchId(
          'BATCH_TRANSFER_' + state.worldVersion,
        ),
        command,
        transition,
        worldId: seed.worldId,
        causationCommandId: command.commandId,
        causationEventIds: transition.eventIds,
        worldVersionBefore: state.worldVersion,
        worldVersionAfter: transition.worldVersionAfter,
        simTime: command.simTime,
        settlementCurrency: lease.currency,
        legs: [
          {
            legId: C.financialPostingLegId(
              'CREDIT_TRANSFER_' + state.worldVersion,
            ),
            account: from,
            direction: 'CREDIT',
            amount,
            counterpartyAccountId: to.accountId,
          },
          {
            legId: C.financialPostingLegId(
              'DEBIT_TRANSFER_' + state.worldVersion,
            ),
            account: to,
            direction: 'DEBIT',
            amount,
            counterpartyAccountId: from.accountId,
          },
        ],
      },
      sha,
    );
    append({ command, transition }, batch);
  }
  return { observe, legacy, collect, replenish };
}

describe('private rent period ledger from one verified replay', () => {
  it('keeps the V1 receipt and each V2 payment once, including two repayments after expiry', () => {
    const f = scenario();
    const legacy = f.legacy(),
      first = f.collect(359),
      chargeOnly = f.collect(360);
    expect(read(f.observe('0', 360))).toMatchObject({
      status: 'PAID',
      totalPaid: '20',
      outstanding: '0',
      charge: null,
      payments: [
        {
          commandFingerprint: legacy.command.fingerprint,
          batchId: legacy.posting!.batchId,
          recordedSimTime: null,
        },
      ],
    });
    const earlier = f.observe('1', 360);
    const partial = read(earlier);
    expect(partial).toMatchObject({
      status: 'PARTIALLY_PAID',
      contractState: 'EXPIRED',
      scheduledPrincipal: '20',
      totalPaid: '13.333334',
      outstanding: '6.666666',
      charge: {
        commandFingerprint: first.command.fingerprint,
        principal: '20',
      },
    });
    expect(read(f.observe('2', 360))).toMatchObject({
      status: 'ACCRUED_UNPAID',
      totalPaid: '0',
      outstanding: '20',
      payments: [],
      charge: { commandFingerprint: chargeOnly.command.fingerprint },
    });
    f.replenish(361, '1');
    const second = f.collect(361);
    expect(read(f.observe('1', 361))).toMatchObject({
      status: 'PARTIALLY_PAID',
      totalPaid: '14.333334',
      outstanding: '5.666666',
    });
    f.replenish(600, '5.666666');
    const last = f.collect(600);
    const final = f.observe('1', 600);
    const before = C.canonicalSerialize(final);
    const closed = read(final);
    expect(closed).toMatchObject({
      status: 'PAID',
      contractState: 'EXPIRED',
      charge: partial.charge,
      totalPaid: '20',
      outstanding: '0',
      payments: [first, second, last].map((step) => ({
        commandFingerprint: step.command.fingerprint,
        batchId: step.posting!.batchId,
        batchFingerprint: step.posting!.fingerprint,
        transitionFingerprint: C.canonicalSha256(
          C.canonicalHashInput(step.posting!.transitionBinding),
          sha,
        ),
      })),
    });
    expect(closed.payments.map((p) => p.amount)).toEqual([
      '13.333334',
      '1',
      '5.666666',
    ]);
    expect(closed.payments.map((p) => p.recordedSimTime)).toEqual(
      [359, 361, 600].map(tick),
    );
    expect(closed.payments.map((p) => p.outstandingAfter)).toEqual([
      '6.666666',
      '5.666666',
      '0',
    ]);
    expect(closed.payments.at(-1)).toMatchObject(final.state.paid.at(-1)!);
    expect(read(f.observe('2', 600)).outstanding).toBe('20');
    f.replenish(600, '20');
    const next = f.collect(600);
    expect(read(f.observe('2', 600))).toMatchObject({
      status: 'PAID',
      charge: { commandFingerprint: chargeOnly.command.fingerprint },
      payments: [
        { commandFingerprint: next.command.fingerprint, amount: '20' },
      ],
      totalPaid: '20',
      outstanding: '0',
    });
    expect(read(earlier)).toEqual(partial);
    expect(C.canonicalSerialize(final)).toBe(before);
    expect(Object.isFrozen(closed.payments)).toBe(true);
  });
  it('separates a future date from a missing charge and rejects invented post-expiry periods', () => {
    const f = scenario(true);
    expect(read(f.observe('0', 359))).toMatchObject({
      status: 'NOT_DUE',
      totalPaid: null,
      outstanding: null,
    });
    const missing = f.observe('0', 600);
    expect(read(missing)).toMatchObject({
      status: 'DUE_UNRECORDED',
      dueSimTime: tick(360),
      charge: null,
      totalPaid: null,
      outstanding: null,
    });
    for (const index of ['1', '240', '00', '-1'])
      expect(() => read(f.observe(index, 600))).toThrow(
        'EXACT_LEASE_PERIOD_REQUIRED',
      );
    expect(() =>
      read({ ...missing, leaseId: 'GROUP_01_PUBLIC_RENTER' }),
    ).toThrow('EXACT_LEASE_PERIOD_REQUIRED');
  });
  it('rejects a real batch with the same period id but a different command and fingerprint', () => {
    const a = scenario(),
      b = scenario();
    const early = a.legacy(358),
      late = b.legacy(359);
    expect(early.posting!.batchId).toBe(late.posting!.batchId);
    expect(early.command.fingerprint).not.toBe(late.command.fingerprint);
    expect(early.posting!.fingerprint).not.toBe(late.posting!.fingerprint);
    expect(() =>
      read({
        ...a.observe('0', 360),
        financialBefore: b.observe('0', 360).financialBefore,
      }),
    ).toThrow('missing from actual ledger');
  });
  it('rejects copied originals and a different genuine no-cash journal at identical balances', () => {
    const at = (day: number) => {
      const f = scenario();
      f.legacy();
      f.collect(359);
      f.collect(day);
      return f.observe('2', 600);
    };
    const a = at(360),
      b = at(361);
    expect(a.financialBefore).toEqual(b.financialBefore);
    expect(() => read({ ...a, state: { ...a.state } })).toThrow('genuine');
    expect(() => read({ ...a, receipt: { ...a.receipt } })).toThrow('genuine');
    expect(() =>
      read({ ...a, financialBefore: { ...a.financialBefore } }),
    ).toThrow('genuine');
    expect(() => read({ ...a, financialBefore: b.financialBefore })).toThrow(
      'domain replay',
    );
    expect(() =>
      read({ ...a, simTime: C.SimTime.fromTicks(tick(359)) }),
    ).toThrow('REGRESSED');
  });
});
