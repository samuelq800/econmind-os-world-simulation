import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import * as C from '@econmind/core';
import { createBeneficialHousingRentChildCoreFixture } from '../support/beneficial-housing-rent-child-test-only.js';
import {
  prepareBeneficialHousingRentSource,
  consumeBeneficialHousingRentSource,
} from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-source.js';
import { prepareContinuousRentGenesisObligation } from '../../apps/world-worker/src/persistence/continuous-beneficial-rent-obligation.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function fixture(price?: string) {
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
          leases: receipt.leases.map((l) => ({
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
