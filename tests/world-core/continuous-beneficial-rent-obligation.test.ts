import { createHash } from 'node:crypto';
import { rentPages } from '../support/continuous-rent-v2-readback-review.js';
import {
  createRentReadbackByteCounter,
  reviewContinuousRentReadback,
} from '../../apps/world-worker/src/persistence/continuous-rent-v2-readback-review.js';
import { describe, expect, it } from 'vitest';
import * as C from '@econmind/core';
import { createBeneficialHousingRentChildCoreFixture } from '../support/beneficial-housing-rent-child-test-only.js';
import {
  prepareBeneficialHousingRentSource,
  consumeBeneficialHousingRentSource,
} from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-source.js';
import {
  prepareContinuousRentGenesisObligation,
  prepareContinuousRentCollection,
} from '../../apps/world-worker/src/persistence/continuous-beneficial-rent-obligation.js';
import { decodePostwarBoundedReplayFrameData } from '../../apps/world-worker/src/persistence/postgres-postwar-bounded-prefix-pages.js';
import {
  appendFinanceSocialReplayPage,
  prepareFinanceSocialReplayContinuation,
  readFinanceSocialReplayContinuation,
  retireFinanceSocialReplayContinuation,
} from '@econmind/core/finance-social-replay-continuation';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function fixture(
  price?: string,
  leasesFor?: (l: C.BeneficialHousingLease) => C.BeneficialHousingLease[],
) {
  const orig = createBeneficialHousingRentChildCoreFixture(1);
  const receipt = orig.receipts[0]!;
  const child = price
    ? C.reclassifyBeneficialHousingSeed(
        {
          seed: orig.parent,
          allocationId: receipt.allocationId,
          policyRef: receipt.policyRef,
          sourcePopulationRef: receipt.sourcePopulationRef,
          countryId: receipt.countryId,
          householdEntityId: receipt.householdEntityId,
          parentAccountId: receipt.originalAccount.accountId,
          regions: receipt.regions,
          pools: receipt.pools,
          groups: receipt.groups,
          leases: leasesFor
            ? receipt.leases.flatMap(leasesFor)
            : receipt.leases.map((l) => ({
                ...l,
                rentPerHouseholdPerPeriod: price,
              })),
        },
        sha,
      )
    : { receipt, seed: orig.seed };
  const preparation = prepareBeneficialHousingRentSource({
    parentSeed: orig.parent,
    seed: child.seed,
    receipts: [child.receipt],
  });
  const source = consumeBeneficialHousingRentSource(preparation),
    rights = source.receipts[0]!,
    lease = rights.leases[0]!,
    state = C.createBeneficialHousingRentState(rights),
    financial = source.openingFinancial,
    due = (BigInt(lease.startTick) + BigInt(lease.periodTicks)).toString();
  const registrationRef =
    'BENEFICIAL_RENT_' +
    sha(
      '[' +
        [
          source.worldId,
          rights.countryId,
          source.seedFingerprint,
          source.bundleSha256,
        ]
          .map((v) => JSON.stringify(v))
          .join(', ') +
        ']',
    ).toUpperCase();
  const registered = {
    schemaVersion: 'world-continuous-execution-registration-v1',
    controlMode: 'CONTINUOUS',
    mode: 'RUNNING',
    startReceiptId: 'START_' + 'A'.repeat(64),
    clockRevision: '1',
    controlRevision: '1',
    fencingToken: '1',
    clockFactSha256: 'a'.repeat(64),
    registrationRef: 'REGISTRATION_FIXTURE',
    worldId: source.worldId,
    workerId: 'WORKER_FIXTURE',
    seedId: source.seedId,
    seedFingerprint: source.seedFingerprint,
    admissionRef: 'ADMISSION_FIXTURE',
    modelVersion: 'TEST_ONLY',
    consumerRole: 'fixture_rent_worker',
    clockSourceRef: 'CLOCK_FIXTURE',
    clockSourceSha256: 'b'.repeat(64),
    controlSourceRef: 'CONTROL_FIXTURE',
    controlSourceSha256: 'c'.repeat(64),
    soleConsumerRef: 'SOLE_CONSUMER_FIXTURE',
    clockVersion: 'SIMULATION_CLOCK_V1',
    simTime: due,
    validFromReal: '2026-12-01T00:00:00.000Z',
    validUntilReal: '2026-12-01T00:01:00.000Z',
  } as const;
  const sourceRow = {
    world_id: source.worldId,
    seed_id: source.seedId,
    seed_fingerprint: source.seedFingerprint,
    parent_seed_fingerprint: source.parentSeedFingerprint,
    canonical_seed_sha256: source.canonicalSeedSha256,
    bundle_sha256: source.bundleSha256,
    admission_ref: registered.admissionRef,
    registration_ref: registrationRef,
    world_version: '0',
    event_sequence: '0',
    history_mode: 'GENUINE_SHARED_PAGED_CORE_REPLAY_REQUIRED',
  };
  const sqlOriginal = {
    classification: 'SQL_RENT_DUE_ORIGINAL_DATA_NOT_EXECUTION_AUTHORITY',
    worldId: source.worldId,
    countryId: rights.countryId,
    leaseId: lease.leaseId,
    seedFingerprint: source.seedFingerprint,
    registrationRef,
    genesisReceiptFingerprint: rights.fingerprint,
    head: { worldVersion: '0', eventSequence: '0' },
    observedSimTime: due,
    periodIndex: '0',
    dueSimTime: due,
    state: 'DUE',
  };
  return {
    input: {
      preparation,
      registered,
      sourceRow,
      financial,
      state,
      countryId: rights.countryId,
      leaseId: lease.leaseId,
      periodIndex: '0',
      sqlOriginal,
    },
    rights,
    childSeed: child.seed,
    lease,
  };
}
describe('typed rent genesis obligation publication input', () => {
  it('returns the actual Core canonical intent and funds quote without changing anything', () => {
    const { input, rights } = fixture();
    const before = C.canonicalSerialize(input.financial);
    const result = prepareContinuousRentGenesisObligation(input);
    const quote = C.prepareBeneficialHousingRent(
      {
        receipt: rights,
        state: input.state,
        financialBefore: input.financial,
        leaseId: input.leaseId,
        periodIndex: '0',
        simTime: C.SimTime.fromTicks(input.registered.simTime),
      },
      sha,
    );
    expect(result.classification).toBe(
      'GENESIS_RENT_OBLIGATION_INTENT_NOT_EXECUTION_AUTHORITY',
    );
    expect(result.commandPayload).toEqual(quote.commandPayload);
    expect(result.idempotencyKey).toBe(quote.idempotencyKey);
    expect(result.amount).toBe('10.000002');
    expect(result.sourceRegistrationRef).toBe(input.sourceRow.registration_ref);
    expect(result.periodIndex).toBe('0');
    expect(result.genesisReceiptFingerprint).toBe(rights.fingerprint);
    expect(result.startReceiptId).toBe(input.registered.startReceiptId);
    expect(result.head).toEqual(input.sqlOriginal.head);
    expect(Object.isFrozen(result.commandPayload)).toBe(true);
    expect(result).not.toHaveProperty('commandId');
    expect(result).not.toHaveProperty('receiptId');
    expect(C.canonicalSerialize(input.financial)).toBe(before);
    expect(input.state.paid).toEqual([]);
    expect(prepareContinuousRentGenesisObligation(input)).toEqual(result);
  });
  it('fails closed for incorrect source registration, admission, clock, head and independent due original', () => {
    const { input } = fixture();
    for (const patch of [
      { registration_ref: 'WRONG' },
      { bundle_sha256: 'f'.repeat(64) },
      { admission_ref: 'WRONG' },
      { world_version: '1' },
      { event_sequence: 'x' },
      { history_mode: 'WRONG' },
      { seed_fingerprint: 'WRONG' },
    ])
      expect(() =>
        prepareContinuousRentGenesisObligation({
          ...input,
          sourceRow: { ...input.sourceRow, ...patch },
        }),
      ).toThrow('EXACT_REGISTERED_ORIGINAL_SCOPE_REQUIRED');
    for (const patch of [
      { admissionRef: 'ADMISSION_CHANGED' },
      { startReceiptId: 'WRONG' },
      { simTime: '9' },
      { seedFingerprint: 'sha256:' + 'b'.repeat(64) },
    ])
      expect(() =>
        prepareContinuousRentGenesisObligation({
          ...input,
          registered: { ...input.registered, ...patch },
        }),
      ).toThrow();
    for (const patch of [
      { head: { worldVersion: '0', eventSequence: '1' } },
      { dueSimTime: '10' },
      { state: 'COMPLETE' },
      { genesisReceiptFingerprint: 'WRONG' },
      { periodIndex: '1' },
      { fakeAuthority: true },
    ])
      expect(() =>
        prepareContinuousRentGenesisObligation({
          ...input,
          sqlOriginal: { ...input.sqlOriginal, ...patch },
        }),
      ).toThrow('MISMATCH');
    expect(() =>
      prepareContinuousRentGenesisObligation({ ...input, leaseId: 'UNKNOWN' }),
    ).toThrow('EXACT_GENESIS_LEASE_REQUIRED');
    expect(() =>
      prepareContinuousRentGenesisObligation({ ...input, periodIndex: '1' }),
    ).toThrow('EXACT_NEXT_DUE_UNPAID_PERIOD_REQUIRED');
  });
  it('binds each later period to an actual settled predecessor, never the old command', () => {
    const { input, rights, lease } = fixture();
    const quote = C.prepareBeneficialHousingRent(
      {
        receipt: rights,
        state: input.state,
        financialBefore: input.financial,
        leaseId: lease.leaseId,
        periodIndex: '0',
        simTime: C.SimTime.fromTicks(input.registered.simTime),
      },
      sha,
    );
    const command = C.parseCanonicalCommand(
      {
        schemaVersion: C.COMMAND_SCHEMA_VERSION,
        worldId: rights.worldId,
        countryId: rights.countryId,
        actorId: 'ACTOR_TEST_ONLY_RENT',
        authSubject: '00000000-0000-4000-8000-000000000001',
        commandId: 'COMMAND_TEST_ONLY_RENT',
        commandType: C.BENEFICIAL_HOUSING_RENT_COMMAND,
        correlationId: 'CORRELATION_TEST_ONLY_RENT',
        expectedWorldVersion: '0',
        officeId: null,
        idempotencyKey: quote.idempotencyKey,
        payload: quote.commandPayload,
        simTime: input.registered.simTime,
        submittedAtReal: '2026-12-01T00:00:00.000Z',
      },
      sha,
    );
    const event = C.parseAuthoritativeEvent(
      {
        schemaVersion: C.EVENT_SCHEMA_VERSION,
        worldId: rights.worldId,
        eventId: 'EVENT_TEST_ONLY_RENT',
        eventType: C.BENEFICIAL_HOUSING_RENT_EVENT,
        sequence: '1',
        worldVersion: '1',
        simTime: input.registered.simTime,
        causationCommandId: command.commandId,
        correlationId: command.correlationId,
        correctsEventId: null,
        payload: quote.eventPayload,
        recordedAtReal: '2026-12-01T00:00:00.000Z',
      },
      sha,
    );
    const settled = C.settleBeneficialHousingRent(
      {
        receipt: rights,
        state: input.state,
        financialBefore: input.financial,
        command,
        transition: C.createAuthoritativeTransition({
          command,
          worldVersionBefore: '0',
          worldVersionAfter: '1',
          events: [event],
        }),
        leaseId: lease.leaseId,
        periodIndex: '0',
      },
      sha,
    );
    expect(settled.state.paid).toHaveLength(1);
    const simTime = (
      BigInt(input.registered.simTime) + BigInt(lease.periodTicks)
    ).toString();
    const next = {
      ...input,
      financial: settled.financial,
      state: settled.state,
      periodIndex: '1',
      registered: { ...input.registered, simTime, clockRevision: '2' },
      sourceRow: {
        ...input.sourceRow,
        world_version: '1',
        event_sequence: '1',
      },
      sqlOriginal: {
        ...input.sqlOriginal,
        observedSimTime: simTime,
        dueSimTime: simTime,
        head: { worldVersion: '1', eventSequence: '1' },
        periodIndex: '1',
      },
    };
    const result = prepareContinuousRentGenesisObligation(next);
    expect(result.periodIndex).toBe('1');
    expect(result.idempotencyKey).not.toBe(quote.idempotencyKey);
    expect(result.genesisReceiptFingerprint).toBe(rights.fingerprint);
    expect(() =>
      prepareContinuousRentGenesisObligation({
        ...next,
        periodIndex: '0',
      }),
    ).toThrow('EXACT_NEXT_DUE_UNPAID_PERIOD_REQUIRED');
    expect(() =>
      prepareContinuousRentGenesisObligation({
        ...next,
        sqlOriginal: input.sqlOriginal,
      }),
    ).toThrow('MISMATCH');
    expect(settled.state.paid).toHaveLength(1);
  });
  it('refuses forged Core state and prepared proof, late expiry and insufficient funds without fabricating receipts', () => {
    const { input, lease } = fixture();
    expect(() =>
      prepareContinuousRentGenesisObligation({
        ...input,
        state: { ...input.state },
      }),
    ).toThrow('genuine current rights/financial state required');
    expect(() =>
      prepareContinuousRentGenesisObligation({
        ...input,
        financial: { ...input.financial },
      }),
    ).toThrow();
    expect(() =>
      prepareContinuousRentGenesisObligation({
        ...input,
        preparation: {} as typeof input.preparation,
      }),
    ).toThrow('GENUINE_LIVE_PREPARED_SOURCE_REQUIRED');
    expect(() =>
      prepareContinuousRentGenesisObligation({
        ...input,
        registered: {
          ...input.registered,
          simTime: (BigInt(lease.endTick) + 1n).toString(),
        },
      }),
    ).toThrow('EXPIRED_LEASE_REQUIRES_SEPARATE_RULE');
    const expensive = fixture('1000').input;
    const before = C.canonicalSerialize(expensive.financial);
    expect(() => prepareContinuousRentGenesisObligation(expensive)).toThrow(
      'insufficient tenant beneficial funds',
    );
    expect(C.canonicalSerialize(expensive.financial)).toBe(before);
    expect(expensive.state.paid).toEqual([]);
  });
});

type RentScope = {
  readonly receipt: C.BeneficialHousingReclassificationReceipt;
  readonly state: C.BeneficialHousingRentState;
  readonly financialBefore: C.FinancialLedgerState;
};
function atStart(f: ReturnType<typeof fixture>): RentScope {
  return {
    receipt: f.rights,
    state: f.input.state,
    financialBefore: f.input.financial,
  };
}
function after(
  s: RentScope,
  r: { state: C.BeneficialHousingRentState; financial: C.FinancialLedgerState },
): RentScope {
  return { receipt: s.receipt, state: r.state, financialBefore: r.financial };
}
const statement = (s: RentScope, tick: string) =>
  C.readBeneficialRentStatement(
    { ...s, simTime: C.SimTime.fromTicks(tick) },
    sha,
  ).leases;
function proposal(s: RentScope, tick: string) {
  return C.prepareBeneficialRentCollection(
    {
      ...s,
      tenantGroupId: s.receipt.leases[0]!.tenantGroupId,
      simTime: C.SimTime.fromTicks(tick),
    },
    sha,
  );
}
function makeStep(
  s: RentScope,
  tick: string,
  body: {
    type: string;
    event: string;
    idempotencyKey: string;
    payload: unknown;
    eventPayload: unknown;
  },
) {
  const before = s.state.worldVersion,
    next = (BigInt(before) + 1n).toString();
  const command = C.parseCanonicalCommand(
    {
      schemaVersion: C.COMMAND_SCHEMA_VERSION,
      worldId: s.receipt.worldId,
      countryId: s.receipt.countryId,
      actorId: 'ACTOR_TEST_ONLY_RENT',
      authSubject: '00000000-0000-4000-8000-000000000001',
      commandId: 'COMMAND_TEST_ONLY_RENT_' + next,
      commandType: body.type,
      correlationId: 'CORRELATION_TEST_ONLY_RENT_' + next,
      expectedWorldVersion: before,
      officeId: null,
      idempotencyKey: body.idempotencyKey,
      payload: body.payload,
      simTime: tick,
      submittedAtReal: '2026-12-01T00:00:00.000Z',
    },
    sha,
  );
  const event = C.parseAuthoritativeEvent(
    {
      schemaVersion: C.EVENT_SCHEMA_VERSION,
      worldId: s.receipt.worldId,
      eventId: 'EVENT_TEST_ONLY_RENT_' + next,
      eventType: body.event,
      sequence: next,
      worldVersion: next,
      simTime: tick,
      causationCommandId: command.commandId,
      correlationId: command.correlationId,
      correctsEventId: null,
      payload: body.eventPayload,
      recordedAtReal: '2026-12-01T00:00:00.000Z',
    },
    sha,
  );
  return {
    command,
    transition: C.createAuthoritativeTransition({
      command,
      worldVersionBefore: before,
      worldVersionAfter: next,
      events: [event],
    }),
  };
}
function collect(s: RentScope, tick: string, draft = proposal(s, tick)!) {
  const frame = makeStep(s, tick, {
    type: C.BENEFICIAL_RENT_COLLECTION_COMMAND,
    event: C.BENEFICIAL_RENT_COLLECTION_EVENT,
    idempotencyKey: draft.idempotencyKey,
    payload: draft.commandPayload,
    eventPayload: draft.eventPayload,
  });
  const result = C.settleBeneficialRentCollection({ ...s, ...frame }, sha);
  return {
    ...frame,
    result,
    scope: after(s, result),
    step: {
      ...frame,
      leaseId: draft.commandPayload.leaseId,
      periodIndex: draft.commandPayload.periodIndex,
      posting: result.posting,
    },
  };
}
function decodeHeldStep(
  {
    command,
    transition,
    posting,
  }: Pick<
    ReturnType<typeof collect>['step'],
    'command' | 'transition' | 'posting'
  >,
  financialPostingBatches = posting ? [posting] : [],
) {
  const events = transition.events;
  const bytes = C.canonicalSerialize({
    command,
    transition,
    events,
    receipt: C.createFinalCommandReceipt({
      command,
      transition,
      outcome: 'COMMITTED',
      reasonCode: null,
      simTime: command.simTime,
      recordedAtReal: events[0]!.recordedAtReal,
    }),
    inventoryPostings: [],
    financialPostingBatches,
  });
  const decoded = decodePostwarBoundedReplayFrameData({
    worldId: command.worldId,
    fromHead: {
      worldVersion: transition.worldVersionBefore,
      eventSequence: String(BigInt(events[0]!.sequence) - 1n),
    },
    frame: JSON.parse(bytes),
  });
  expect(C.canonicalSerialize(decoded)).toBe(bytes);
  return decoded;
}
// A separate posted transfer of existing funds, never an opening balance edit,
// allowance, rent rebate or part of the behavior under test.
function postedTransfer(
  s: RentScope,
  tick: string,
  value: string,
  seed: C.OpeningSeed,
  originals: readonly (ReturnType<typeof makeStep> & {
    posting: C.FinancialPostingBatch | null;
  })[],
) {
  const terms = s.receipt.leases[0]!;
  const landlord = s.receipt.subaccounts.find(
    (a) => a.groupId === terms.landlordGroupId,
  )!.account;
  const tenant = s.receipt.subaccounts.find(
    (a) => a.groupId === terms.tenantGroupId,
  )!.account;
  const amount = C.Money.from(value, tenant.currency);
  const suffix = s.state.worldVersion;
  const { command, transition } = makeStep(s, tick, {
    type: 'TEST_ONLY_SEPARATE_HOUSEHOLD_TRANSFER_V1',
    event: 'TEST_ONLY_SEPARATE_HOUSEHOLD_POSTED_V1',
    idempotencyKey: 'TRANSFER_TEST_ONLY_' + suffix,
    payload: { value },
    eventPayload: { value },
  });
  const posting = C.createFinancialPostingBatch(
    {
      schemaVersion: C.FINANCIAL_POSTING_SCHEMA_VERSION,
      batchId: C.financialPostingBatchId('BATCH_TEST_ONLY_TRANSFER_' + suffix),
      worldId: command.worldId,
      causationCommandId: command.commandId,
      causationEventIds: transition.eventIds,
      worldVersionBefore: transition.worldVersionBefore,
      worldVersionAfter: transition.worldVersionAfter,
      simTime: command.simTime,
      command,
      transition,
      settlementCurrency: tenant.currency,
      legs: [
        {
          legId: C.financialPostingLegId('CREDIT_TEST_ONLY_TRANSFER_' + suffix),
          account: landlord,
          direction: 'CREDIT',
          amount,
          counterpartyAccountId: tenant.accountId,
        },
        {
          legId: C.financialPostingLegId('DEBIT_TEST_ONLY_TRANSFER_' + suffix),
          account: tenant,
          direction: 'DEBIT',
          amount,
          counterpartyAccountId: landlord.accountId,
        },
      ],
    },
    sha,
  );
  const financial = C.rebuildV08LedgersFromLineage({
    seed,
    sha256Hex: sha,
    transitions: [...originals, { command, transition, posting }].map((x) => ({
      command: x.command,
      transition: x.transition,
      inventoryPostings: [],
      financialPostingBatches: x.posting ? [x.posting] : [],
    })),
  }).financial;
  const state = C.synchronizeBeneficialHousingRentState(
    { receipt: s.receipt, state: s.state, financial },
    sha,
  );
  return {
    scope: after(s, { state, financial }),
    command,
    transition,
    posting,
  };
}
describe('V2 contractual rent accrual and actual cash collection', () => {
  it('refuses both cross-pairings of genuine equal-balance journals at ticks 21 and 22', () => {
    const f = fixture('20');
    const first = collect(atStart(f), '11');
    function heldAt(tick: string) {
      const second = collect(first.scope, tick);
      expect(second.result.posting).toBeNull();
      const frames = [first.step, second.step].map(
        ({ command, transition, posting }) => ({
          command,
          transition,
          events: transition.events,
          receipt: C.createFinalCommandReceipt({
            command,
            transition,
            outcome: 'COMMITTED',
            reasonCode: null,
            simTime: command.simTime,
            recordedAtReal: '2026-12-01T00:00:00.000Z',
          }),
          inventoryPostings: [],
          financialPostingBatches: posting ? [posting] : [],
        }),
      );
      return {
        preparation: f.input.preparation,
        seed: f.childSeed,
        frames,
        head: {
          worldId: f.rights.worldId,
          worldVersion: '2',
          eventSequence: '2',
        },
        countryId: f.rights.countryId,
        observedSimTime: '40',
        financial: second.result.financial,
        coreStatement: C.readBeneficialRentStatement(
          { ...second.scope, simTime: C.SimTime.fromTicks('40') },
          sha,
        ),
      };
    }
    const a = heldAt('21'),
      b = heldAt('22');
    expect(a.financial).toEqual(b.financial);
    expect(a.coreStatement).toEqual(b.coreStatement);
    expect(C.sameBeneficialRentJournalHeads(a.financial, a.financial)).toBe(
      true,
    );
    expect(C.sameBeneficialRentJournalHeads(a.financial, b.financial)).toBe(
      false,
    );
    expect(
      C.sameBeneficialRentJournalHeads({ ...a.financial }, a.financial),
    ).toBe(false);
    expect(
      C.sameBeneficialRentJournalHeads(f.input.financial, a.financial),
    ).toBe(false);
    expect(a.frames[1]!.command.fingerprint).not.toBe(
      b.frames[1]!.command.fingerprint,
    );
    for (const [exact, other] of [
      [a, b],
      [b, a],
    ] as const) {
      expect(reviewContinuousRentReadback(exact).statement).toEqual(
        exact.coreStatement,
      );
      expect(() =>
        reviewContinuousRentReadback({ ...exact, financial: other.financial }),
      ).toThrow('RENT_JOURNAL_HEAD_MISMATCH');
    }
  });
  it('cross-checks actual mixed funding, V2 cash and zero-event output from the same Core source', () => {
    const f = fixture('20'),
      s = atStart(f);
    const a = collect(s, '11'),
      b = collect(a.scope, '21'),
      x = postedTransfer(b.scope, '33', '9', f.childSeed, [a.step, b.step]),
      c = collect(x.scope, '33'),
      d = collect(c.scope, '33');
    const frames = [a.step, b.step, x, c.step, d.step].map(
      ({ command, transition, posting }) => ({
        command,
        transition,
        events: transition.events,
        receipt: C.createFinalCommandReceipt({
          command,
          transition,
          outcome: 'COMMITTED',
          reasonCode: null,
          simTime: command.simTime,
          recordedAtReal: '2026-12-01T00:00:00.000Z',
        }),
        inventoryPostings: [],
        financialPostingBatches: posting ? [posting] : [],
      }),
    );
    const time = '600';
    const source = {
      preparation: f.input.preparation,
      seed: f.childSeed,
      frames,
      head: {
        worldId: f.rights.worldId,
        worldVersion: '5',
        eventSequence: '5',
      },
      countryId: f.rights.countryId,
      observedSimTime: time,
      financial: d.scope.financialBefore,
      coreStatement: C.readBeneficialRentStatement(
        { ...d.scope, simTime: C.SimTime.fromTicks(time) },
        sha,
      ),
    };
    const audited = reviewContinuousRentReadback(source);
    expect(audited.statement.leases).toEqual(source.coreStatement.leases);
    expect(audited.oldestUnpaid).toMatchObject({
      periodIndex: '1',
      dueSimTime: '21',
    });
    expect(audited.nextUnrecorded).toMatchObject({
      periodIndex: '2',
      dueSimTime: '31',
    });
    expect(audited.journal).toHaveLength(4);
    expect(() =>
      reviewContinuousRentReadback({
        ...source,
        frames: Array.from({ length: 257 }, () => frames[0]!),
      }),
    ).toThrow('PAGED_REPLAY_REQUIRED');
    expect(() =>
      reviewContinuousRentReadback({ ...source, frames: frames.slice(1) }),
    ).toThrow('EXACT_HELD_HEAD');
  });
  it('posts only real money and keeps the oldest debt after expiry without extending rights', () => {
    const f = fixture('20'),
      s = atStart(f);
    expect(proposal(s, '10')).toBeNull();
    const quote = proposal(s, '11')!;
    const tenant = s.receipt.subaccounts.find(
      (a) => a.groupId === f.lease.tenantGroupId,
    )!;
    const cash = tenant.openingAmount;
    const unpaid = C.Money.from('40', 'AAA')
      .subtract(C.Money.from(cash, 'AAA'))
      .amount.toFixed();
    expect(quote.eventPayload.charge).toMatchObject({
      leaseId: f.lease.leaseId,
      principal: '40',
      periodIndex: '0',
      dueSimTime: '11',
    });
    expect(quote.eventPayload.payment?.amount).toBe(cash);
    expect(quote.eventPayload.outstanding).toBe(unpaid);
    const first = collect(s, '11');
    expect(first.result.state.paid).toHaveLength(0);
    expect(first.result.entry.payment?.amount).toBe(cash);
    expect(first.result.posting!.legs).toHaveLength(2);
    expect(statement(first.scope, '11')[0]).toMatchObject({
      totalDue: '40',
      totalPaid: cash,
      outstanding: unpaid,
      closedPeriods: '0',
      recordedPeriods: '1',
    });
    expect(proposal(first.scope, '11')).toBeNull();
    const future = statement(first.scope, '600')[0]!;
    expect(future).toMatchObject({
      contractState: 'EXPIRED',
      totalDue: '120',
      totalPaid: cash,
      oldestDueSimTime: '11',
    });
    expect(statement(first.scope, '31')).toEqual(statement(first.scope, '600'));
    expect(s.receipt.leases).toHaveLength(1);
    const retry = C.settleBeneficialRentCollection(
      { ...first.scope, command: first.command, transition: first.transition },
      sha,
    );
    expect(retry.outcome).toBe('EXACT_DUPLICATE');
    expect(retry.posting).toBeNull();
    expect(retry.financial).toBe(first.scope.financialBefore);
    expect(() =>
      C.prepareBeneficialHousingRent(
        {
          ...first.scope,
          simTime: C.SimTime.fromTicks('21'),
          leaseId: f.lease.leaseId,
          periodIndex: '0',
        },
        sha,
      ),
    ).toThrow('collection protocol');
    expect(() => proposal(first.scope, '10')).toThrow('REGRESSED');
  });
  it('stores an event without a payment for zero cash, rejects skipped journal history, and rebuilds both projections', () => {
    const f = fixture('20'),
      s = atStart(f);
    const a = collect(s, '11'),
      b = collect(a.scope, '21');
    expect(b.result.posting).toBeNull();
    expect(b.result.entry).toMatchObject({
      periodIndex: '1',
      payment: null,
      charge: { principal: '40', dueSimTime: '21' },
      outstanding: '40',
    });
    expect(b.scope.financialBefore.positions).toBe(
      a.scope.financialBefore.positions,
    );
    expect(b.scope.financialBefore.appliedBatches).toBe(
      a.scope.financialBefore.appliedBatches,
    );
    expect(b.scope.state.paid).toHaveLength(0);
    expect(proposal(b.scope, '21')).toBeNull();
    expect(() =>
      C.synchronizeBeneficialHousingRentState(
        {
          state: a.scope.state,
          receipt: f.rights,
          financial: b.scope.financialBefore,
        },
        sha,
      ),
    ).toThrow('domain replay');
    expect(() =>
      C.synchronizeBeneficialHousingRentState(
        {
          state: s.state,
          receipt: f.rights,
          financial: a.scope.financialBefore,
        },
        sha,
      ),
    ).toThrow('domain replay');
    const rebuilt = C.replayBeneficialHousingRent(
      { seed: f.childSeed, receipt: f.rights, steps: [a.step, b.step] },
      sha,
    );
    expect(rebuilt.state).toEqual(b.scope.state);
    expect(statement(after(s, rebuilt), '21')).toEqual(
      statement(b.scope, '21'),
    );
    expect(() =>
      C.synchronizeBeneficialHousingRentState(
        {
          state: a.scope.state,
          receipt: f.rights,
          financial: rebuilt.financial,
        },
        sha,
      ),
    ).toThrow('domain replay');
    expect(() =>
      C.replayBeneficialHousingRent(
        {
          seed: f.childSeed,
          receipt: f.rights,
          steps: [a.step, { ...b.step, posting: a.result.posting }],
        },
        sha,
      ),
    ).toThrow('historical rent posting differs');
    expect(() =>
      C.replayBeneficialHousingRent(
        {
          seed: f.childSeed,
          receipt: f.rights,
          steps: [{ ...a.step, posting: null }],
        },
        sha,
      ),
    ).toThrow('historical rent posting differs');
    const retry = C.settleBeneficialRentCollection(
      { ...b.scope, command: b.command, transition: b.transition },
      sha,
    );
    expect(retry.outcome).toBe('EXACT_DUPLICATE');
    expect(retry.entry.payment).toBeNull();
  });
  it('round-trips a partial payment and a cashless charge through the held page decoder and Core replay', () => {
    const f = fixture('20'),
      paid = collect(atStart(f), '11'),
      accrued = collect(paid.scope, '21'),
      frames = [decodeHeldStep(paid.step), decodeHeldStep(accrued.step)];
    const expectedHead = { worldVersion: '2', eventSequence: '2' };
    const continuation = prepareFinanceSocialReplayContinuation(
      {
        opening: C.rebuildV08LedgersFromLineage({
          seed: f.childSeed,
          sha256Hex: sha,
        }),
        expectedHead,
        socialCountries: [],
        fxOriginals: [],
        openingEncumbrances: [],
        beneficialHousingRentReceipts: [f.rights],
      },
      sha,
    );
    const append = (frames: ReturnType<typeof decodeHeldStep>[]) =>
      appendFinanceSocialReplayPage({
        continuation,
        sha256Hex: sha,
        page: {
          schemaVersion: 'finance-social-replay-page-v1',
          worldId: f.childSeed.worldId,
          seedFingerprint: f.childSeed.fingerprint,
          fromHead: { worldVersion: '0', eventSequence: '0' },
          throughHead: expectedHead,
          expectedHead,
          frames,
          framesSha256: C.canonicalSha256(C.canonicalHashInput(frames), sha),
        },
      });
    // A balanced, correctly bound batch can still misstate what was paid.
    const batch = paid.result.posting!;
    const altered = C.createFinancialPostingBatch(
      {
        ...batch,
        command: paid.command,
        transition: paid.transition,
        legs: batch.legs.map((leg) => ({
          ...leg,
          amount: C.Money.from('1', leg.amount.currency),
        })),
      },
      sha,
    );
    const other = decodeHeldStep(paid.step, [altered]);
    expect(() => append([other, frames[1]!])).toThrow(
      'EXACT_CORE_RENT_POSTING_REQUIRED',
    );
    const complete = append(frames);
    const { result } = readFinanceSocialReplayContinuation(complete);
    expect(result.financialState).toEqual(accrued.result.financial);
    const { receipt, state } = result.beneficialHousingRentOrigins![0]!;
    expect(state).toEqual(accrued.result.state);
    expect(
      statement(
        { receipt, state, financialBefore: result.financialState! },
        '21',
      ),
    ).toEqual(statement(accrued.scope, '21'));
    retireFinanceSocialReplayContinuation(complete);
    expect(() => decodeHeldStep(paid.step, [])).toThrow('RENT_COLLECTION');
    expect(() => decodeHeldStep(paid.step, [batch, batch])).toThrow(
      'RENT_COLLECTION',
    );
    expect(() => decodeHeldStep(accrued.step, [batch])).toThrow(
      'RENT_COLLECTION',
    );
  });
  it('uses later actual funds against the oldest period first and never posts the charge twice', () => {
    const f = fixture('20'),
      s = atStart(f),
      a = collect(s, '11'),
      b = collect(a.scope, '21');
    const paymentOne = postedTransfer(b.scope, '41', '1', f.childSeed, [
      a.step,
      b.step,
    ]);
    expect(() =>
      C.synchronizeBeneficialHousingRentState(
        {
          state: a.scope.state,
          receipt: f.rights,
          financial: paymentOne.scope.financialBefore,
        },
        sha,
      ),
    ).toThrow('domain replay');
    const c = collect(paymentOne.scope, '41');
    expect(c.result.entry).toMatchObject({
      obligationId: a.result.entry.obligationId,
      periodIndex: '0',
      charge: null,
      payment: { amount: '1' },
    });
    expect(c.scope.state.paid).toHaveLength(0);
    const paymentTwo = postedTransfer(c.scope, '41', '10', f.childSeed, [
      a.step,
      b.step,
      paymentOne,
      c.step,
    ]);
    const d = collect(paymentTwo.scope, '41');
    expect(d.result.entry).toMatchObject({
      obligationId: a.result.entry.obligationId,
      periodIndex: '0',
      charge: null,
      payment: { amount: c.result.entry.outstanding },
      outstanding: '0',
    });
    expect(d.scope.state.paid).toHaveLength(1);
    expect(statement(d.scope, '41')[0]).toMatchObject({
      totalDue: '120',
      totalPaid: '40',
      outstanding: '80',
      oldestDueSimTime: '21',
      recordedPeriods: '2',
    });
    const e = collect(d.scope, '41');
    expect(e.result.entry).toMatchObject({
      obligationId: b.result.entry.obligationId,
      periodIndex: '1',
      charge: null,
    });
    expect(e.result.entry.payment!.amount).toBe(
      C.Money.from('10', 'AAA')
        .subtract(C.Money.from(c.result.entry.outstanding, 'AAA'))
        .amount.toFixed(),
    );
    const periods = collect(e.scope, '41');
    expect(periods.result.entry).toMatchObject({
      periodIndex: '2',
      charge: { dueSimTime: '31' },
      payment: null,
    });
    expect(proposal(periods.scope, '600')).toBeNull();
    const joint = C.rebuildV08LedgersFromLineage({
      seed: f.childSeed,
      sha256Hex: sha,
      transitions: [
        a.step,
        b.step,
        paymentOne,
        c.step,
        paymentTwo,
        d.step,
        e.step,
        periods.step,
      ].map(({ command, transition, posting }) => ({
        command,
        transition,
        inventoryPostings: [],
        financialPostingBatches: posting ? [posting] : [],
      })),
    });
    expect(joint.financial).toEqual(periods.scope.financialBefore);
    expect(
      C.aggregateBeneficialHousingLiquidClaim(joint.financial, f.rights)
        .availableAmount,
    ).toBe('100.000003');
    expect(
      statement({ ...periods.scope, financialBefore: joint.financial }, '600'),
    ).toEqual(statement(periods.scope, '600'));
  });
  it('caps the day-360 true-up and accepts only separately evidenced subsequent lease terms', () => {
    const split = (lease: C.BeneficialHousingLease) => [
      {
        ...lease,
        endTick: '360',
        periodTicks: '1',
        rentPerHouseholdPerPeriod: '0.1',
      },
      {
        ...lease,
        leaseId: 'LEASE_DAY_360',
        startTick: '360',
        endTick: '361',
        periodTicks: '1',
        rentPerHouseholdPerPeriod: '0.100002',
      },
    ];
    const original = fixture('0.1', split),
      s = atStart(original);
    const sum = (t: string) =>
      statement(s, t)
        .reduce(
          (a, l) => a.add(C.Money.from(l.totalDue, 'AAA')),
          C.Money.from('0', 'AAA'),
        )
        .amount.toFixed();
    expect(sum('360')).toBe('71.8');
    expect(sum('361')).toBe('72.000004');
    expect(sum('601')).toBe('72.000004');
    expect(
      statement(s, '601').every((l) => l.contractState === 'EXPIRED'),
    ).toBe(true);
    const renewed = fixture('0.1', (l) => [
      ...split(l),
      {
        ...l,
        leaseId: 'LEASE_SEPARATELY_SIGNED',
        genesisRightsRef: 'SEPARATE_CONTRACT',
        startTick: '361',
        endTick: '601',
        periodTicks: '1',
        rentPerHouseholdPerPeriod: '0.2',
      },
    ]);
    const r = atStart(renewed);
    expect(statement(r, '361')[2]).toMatchObject({
      maturedPeriods: '0',
      contractState: 'ACTIVE',
    });
    expect(statement(r, '362')[2]).toMatchObject({
      maturedPeriods: '1',
      totalDue: '0.4',
    });
    expect(statement(r, '601')[2]).toMatchObject({
      maturedPeriods: '240',
      totalDue: '96',
    });
    expect(proposal(r, '601')!.commandPayload.leaseId).toBe(
      renewed.lease.leaseId,
    );
    expect(() =>
      C.prepareBeneficialRentCollection(
        {
          ...r,
          tenantGroupId: 'GROUP_01_PUBLIC_RENTER',
          simTime: C.SimTime.fromTicks('601'),
        },
        sha,
      ),
    ).toThrow('private tenant');
  });
  it('binds the worker proposal to the exact original and preserves legacy full-payment intent', () => {
    const f = fixture('20'),
      s = atStart(f),
      { input } = f;
    const at = (tick: string) => ({
      ...input,
      registered: { ...input.registered, simTime: tick },
      sqlOriginal: { ...input.sqlOriginal, observedSimTime: tick },
    });
    const late = prepareContinuousRentCollection(at('600'))!;
    expect(late).toMatchObject({
      commandType: C.BENEFICIAL_RENT_COLLECTION_COMMAND,
      periodIndex: '0',
      dueSimTime: '11',
      observedSimTime: '600',
      eventPayload: { charge: { principal: '40' } },
    });
    expect(() =>
      prepareContinuousRentCollection({
        ...at('600'),
        sqlOriginal: input.sqlOriginal,
      }),
    ).toThrow('MISMATCH');
    expect(() =>
      prepareContinuousRentCollection({ ...input, state: { ...input.state } }),
    ).toThrow('genuine');
    expect(() =>
      prepareContinuousRentCollection({
        ...input,
        sourceRow: { ...input.sourceRow, world_version: '2' },
      }),
    ).toThrow('SCOPE');
    expect(() => prepareContinuousRentGenesisObligation(at('600'))).toThrow(
      'EXPIRED',
    );
    const a = collect(s, '11'),
      b = at('21');
    const next = prepareContinuousRentCollection({
      ...b,
      financial: a.result.financial,
      state: a.result.state,
      sourceRow: { ...b.sourceRow, world_version: '1', event_sequence: '1' },
      sqlOriginal: {
        ...b.sqlOriginal,
        head: { worldVersion: '1', eventSequence: '1' },
      },
    });
    expect(next).toMatchObject({
      oldestUnpaidPeriodIndex: '0',
      oldestUnpaidDueSimTime: '11',
      periodIndex: '1',
      dueSimTime: '21',
      amount: '0',
      eventPayload: { payment: null },
    });
  });
  it('never acknowledges a fully paid V2 command as a V1 duplicate', () => {
    const f = fixture(),
      current = collect(atStart(f), '11');
    expect(current.scope.state.paid).toHaveLength(1);
    expect(() =>
      C.settleBeneficialHousingRent(
        {
          ...current.scope,
          command: current.command,
          transition: current.transition,
          leaseId: f.lease.leaseId,
          periodIndex: '0',
        },
        sha,
      ),
    ).toThrow('genuine rent');
  });
  it('checks the V2 journal even on a genuine V1 duplicate with identical ledger batches', () => {
    const f = fixture('16'),
      initial = atStart(f),
      period = { leaseId: f.lease.leaseId, periodIndex: '0' },
      first = C.prepareBeneficialHousingRent(
        { ...initial, ...period, simTime: C.SimTime.fromTicks('11') },
        sha,
      ),
      original = {
        ...period,
        ...makeStep(initial, '11', {
          type: C.BENEFICIAL_HOUSING_RENT_COMMAND,
          event: C.BENEFICIAL_HOUSING_RENT_EVENT,
          idempotencyKey: first.idempotencyKey,
          payload: first.commandPayload,
          eventPayload: first.eventPayload,
        }),
      },
      v1 = C.settleBeneficialHousingRent({ ...initial, ...original }, sha),
      partiallyPaid = collect(after(initial, v1), '21'),
      a = collect(partiallyPaid.scope, '31'),
      b = collect(partiallyPaid.scope, '32');
    const legacy = { ...original, posting: v1.posting };
    expect(decodeHeldStep(legacy).financialPostingBatches).toEqual([
      v1.posting,
    ]);
    expect(() => decodeHeldStep(legacy, [])).toThrow(
      'exact one beneficial rent batch required',
    );
    expect(a.result.posting).toBeNull();
    expect(b.result.posting).toBeNull();
    expect(a.scope.state.worldVersion).toBe(b.scope.state.worldVersion);
    expect(a.result.financial.appliedBatches).toBe(
      b.result.financial.appliedBatches,
    );
    expect(a.scope.state.rentJournal).not.toEqual(b.scope.state.rentJournal);
    expect(
      C.settleBeneficialHousingRent({ ...a.scope, ...original }, sha),
    ).toMatchObject({
      outcome: 'EXACT_DUPLICATE',
      posting: null,
      paidReceipt: v1.paidReceipt,
    });
    expect(() =>
      C.settleBeneficialHousingRent(
        { ...a.scope, ...original, financialBefore: b.result.financial },
        sha,
      ),
    ).toThrow('domain replay');
  });
  it('rejects a changed amount, fabricated cash, foreign rights and a duplicate at a different head', () => {
    const f = fixture('20'),
      s = atStart(f),
      q = proposal(s, '11')!;
    expect(() =>
      collect(s, '11', {
        ...q,
        commandPayload: { ...q.commandPayload, amount: '40' },
      }),
    ).toThrow('collection command differs');
    expect(() =>
      collect(s, '11', {
        ...q,
        eventPayload: { ...q.eventPayload, outstanding: '0' },
      }),
    ).toThrow('collection event differs');
    const a = collect(s, '11'),
      z = proposal(a.scope, '21')!;
    expect(() =>
      collect(a.scope, '21', {
        ...z,
        eventPayload: { ...z.eventPayload, payment: q.eventPayload.payment },
      }),
    ).toThrow('collection event differs');
    expect(() => collect(a.scope, '21', q)).toThrow('oldest actionable');
    expect(() =>
      proposal({ ...s, receipt: fixture('21').rights }, '11'),
    ).toThrow();
    expect(() =>
      statement({ ...a.scope, financialBefore: s.financialBefore }, '21'),
    ).toThrow('current rent head');
  });
});

it('charges the same canonical rent bytes for one or several pages, including the empty H0', () => {
  const a = rentPages(4),
    b = rentPages(4);
  const count = createRentReadbackByteCounter();
  expect(createRentReadbackByteCounter()([])).toBe(2);
  const size = createRentReadbackByteCounter()(a.frames);
  const whole = a.check.append(a.advance(4))!;
  let bytes = 0;
  for (const index of [0, 1, 2, 3]) {
    bytes = count([b.frames[index]!]);
    const page = b.check.append(b.advance(index + 1));
    if (index < 3) expect(page).toBeNull();
    else expect(page?.statement).toEqual(whole.statement);
  }
  expect(bytes).toBe(size);
  expect(size).toBe(Buffer.byteLength(C.canonicalSerialize(a.frames)));
  a.close();
  b.close();
});
