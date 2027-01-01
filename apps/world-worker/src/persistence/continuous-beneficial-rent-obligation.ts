/**
 * Rent obligation preparation for a future registered publisher. The caller
 * must retain the existing source/head locks and independent registered-clock
 * checkpoint through publication. This module neither opens a transaction
 * nor grants authority, creates a command, or records a payment.
 */
import { createHash } from 'node:crypto';
import {
  BENEFICIAL_HOUSING_RENT_COMMAND,
  BENEFICIAL_RENT_COLLECTION_COMMAND,
  canonicalSerialize,
  canonicalDecimal,
  deriveBeneficialHousingRentDuePeriods,
  prepareBeneficialHousingRent,
  prepareBeneficialRentCollection,
  SimTime,
  type BeneficialHousingRentState,
  type FinancialLedgerState,
} from '@econmind/core';
import {
  consumeBeneficialHousingRentSource,
  type PreparedBeneficialHousingRentSource,
} from './postwar-beneficial-housing-rent-source.js';
import { assertContinuousRentDueOriginal } from './assert-continuous-rent-due-original.js';
import {
  parseRegisteredWorldExecutionState,
  type RegisteredWorldExecutionState,
} from '../time/registered-world-execution-state.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const counter = (s: unknown): s is string =>
  typeof s === 'string' &&
  /^(0|[1-9][0-9]{0,18})$/u.test(s) &&
  BigInt(s) <= 9223372036854775807n;

function invalid(reason: string): never {
  throw Error('CONTINUOUS_RENT_OBLIGATION:' + reason);
}

type RentOriginalInput = Readonly<{
  preparation: PreparedBeneficialHousingRentSource;
  registered: RegisteredWorldExecutionState;
  /** Exact row from the locked paged-current source read. */
  sourceRow: Readonly<Record<string, unknown>>;
  financial: FinancialLedgerState;
  state: BeneficialHousingRentState;
  countryId: string;
  leaseId: string;
  periodIndex: string;
  /** Exact independent rent original in the same held database scope. */
  sqlOriginal: unknown;
}>;

function readRentOriginal(input: RentOriginalInput, protocol: 'V1' | 'V2') {
  const source = consumeBeneficialHousingRentSource(input.preparation);
  const registered = parseRegisteredWorldExecutionState(
    canonicalSerialize(input.registered),
  );
  const r = input.sourceRow;
  // Both official source registrars hash the PostgreSQL JSONB array text.
  const countryRef =
    'BENEFICIAL_RENT_' +
    sha(
      '[' +
        [
          source.worldId,
          input.countryId,
          source.seedFingerprint,
          source.bundleSha256,
        ]
          .map((v) => JSON.stringify(v))
          .join(', ') +
        ']',
    ).toUpperCase();
  if (
    registered.controlMode !== 'CONTINUOUS' ||
    registered.mode !== 'RUNNING' ||
    registered.worldId !== source.worldId ||
    registered.seedId !== source.seedId ||
    registered.seedFingerprint !== source.seedFingerprint ||
    r.world_id !== source.worldId ||
    r.seed_id !== source.seedId ||
    r.seed_fingerprint !== source.seedFingerprint ||
    r.parent_seed_fingerprint !== source.parentSeedFingerprint ||
    r.canonical_seed_sha256 !== source.canonicalSeedSha256 ||
    r.bundle_sha256 !== source.bundleSha256 ||
    r.admission_ref !== registered.admissionRef ||
    r.registration_ref !== countryRef ||
    r.history_mode !== 'GENUINE_SHARED_PAGED_CORE_REPLAY_REQUIRED' ||
    !counter(r.world_version) ||
    !counter(r.event_sequence) ||
    input.financial.worldId !== source.worldId ||
    input.financial.worldVersion !== r.world_version ||
    input.state.worldVersion !== r.world_version ||
    !counter(input.periodIndex)
  )
    invalid('EXACT_REGISTERED_ORIGINAL_SCOPE_REQUIRED');

  const receipt = source.receipts.find(
    (candidate) => candidate.countryId === input.countryId,
  );
  const lease = receipt?.leases.find((e) => e.leaseId === input.leaseId);
  if (!receipt || !lease) invalid('EXACT_GENESIS_LEASE_REQUIRED');
  const observed = SimTime.fromTicks(registered.simTime);
  if (protocol === 'V1' && observed.ticks > BigInt(lease.endTick))
    invalid('EXPIRED_LEASE_REQUIRES_SEPARATE_RULE');

  // The Core checks genuine receipts, state and live ledger; no object
  // literal or separately computed balance can stand in for them.
  const next = deriveBeneficialHousingRentDuePeriods({
    receipt,
    state: input.state,
    financialBefore: input.financial,
    simTime: observed,
  }).find((period) => period.leaseId === lease.leaseId);
  if (!next || next.periodIndex !== input.periodIndex)
    invalid('EXACT_NEXT_DUE_UNPAID_PERIOD_REQUIRED');

  assertContinuousRentDueOriginal({
    worldId: source.worldId,
    countryId: receipt.countryId,
    leaseId: lease.leaseId,
    seedFingerprint: source.seedFingerprint,
    registrationRef: countryRef,
    genesisReceiptFingerprint: receipt.fingerprint,
    worldVersion: r.world_version,
    eventSequence: r.event_sequence,
    simTime: registered.simTime,
    nextPeriodIndex: next.periodIndex,
    startTick: lease.startTick,
    endTick: lease.endTick,
    periodTicks: lease.periodTicks,
    coreDue: next,
    sql: input.sqlOriginal,
  });

  const scope = Object.freeze({
    originKind: 'GENESIS_LEASE' as const,
    worldId: source.worldId,
    countryId: receipt.countryId,
    registrationRef: registered.registrationRef,
    sourceRegistrationRef: countryRef,
    admissionRef: registered.admissionRef,
    workerId: registered.workerId,
    startReceiptId: registered.startReceiptId,
    clockRevision: registered.clockRevision,
    clockFactSha256: registered.clockFactSha256,
    observedSimTime: registered.simTime,
    head: Object.freeze({
      worldVersion: r.world_version,
      eventSequence: r.event_sequence,
    }),
    seedFingerprint: source.seedFingerprint,
    bundleSha256: source.bundleSha256,
    genesisReceiptFingerprint: receipt.fingerprint,
    genesisRightsRef: lease.genesisRightsRef,
    leaseId: lease.leaseId,
    periodIndex: next.periodIndex,
    dueSimTime: next.dueSimTime,
  });
  return { scope, receipt, lease, next, observed };
}

/**
 * Use the exact genuine composed opening receipt, current Core state/ledger
 * and independently locked SQL original. Later periods remain the same
 * genesis lease's next unpaid obligation, not a new lease or a fake prior
 * committed command. An expired lease or an unfunded payment is not
 * issuable by this narrowly approved payment model.
 */
export function prepareContinuousRentGenesisObligation(
  input: RentOriginalInput,
) {
  const { scope, receipt, lease, next, observed } = readRentOriginal(
    input,
    'V1',
  );
  // Exact canonical existing payment draft also rejects insufficient funds,
  // prior unrecorded payment, skipped periods and invalid rights. There is
  // intentionally no fallback which records the period paid or changes
  // tenancy, cash, clock, or the legal obligation.
  const payment = prepareBeneficialHousingRent(
    {
      receipt,
      state: input.state,
      financialBefore: input.financial,
      leaseId: lease.leaseId,
      periodIndex: next.periodIndex,
      simTime: observed,
    },
    sha,
  );
  return Object.freeze({
    classification:
      'GENESIS_RENT_OBLIGATION_INTENT_NOT_EXECUTION_AUTHORITY' as const,
    ...scope,
    commandType: BENEFICIAL_HOUSING_RENT_COMMAND,
    commandPayload: payment.commandPayload,
    idempotencyKey: payment.idempotencyKey,
    amount: canonicalDecimal(payment.amount.amount),
    currency: payment.amount.currency,
  });
}

/** V2 proposal only. The independent original is for the earliest *unpaid*
 * period. With zero funds it may be older than the next unrecorded charge.
 * In that case keep both references, and never represent the later charge
 * as a payment against the earlier one. No publication authority is issued. */
export function prepareContinuousRentCollection(input: RentOriginalInput) {
  const { scope, receipt, lease, observed, next } = readRentOriginal(
    input,
    'V2',
  );
  const proposal = prepareBeneficialRentCollection(
    {
      receipt,
      state: input.state,
      financialBefore: input.financial,
      simTime: observed,
      tenantGroupId: lease.tenantGroupId,
    },
    sha,
  );
  if (!proposal) return null;
  const { commandPayload, eventPayload } = proposal;
  if (
    commandPayload.leaseId !== lease.leaseId ||
    (eventPayload.payment && next.periodIndex !== commandPayload.periodIndex)
  )
    invalid('EARLIEST_ACTIONABLE_LEASE_REQUIRED');
  return Object.freeze({
    classification:
      'GENESIS_RENT_COLLECTION_INTENT_NOT_EXECUTION_AUTHORITY' as const,
    ...scope,
    oldestUnpaidPeriodIndex: next.periodIndex,
    oldestUnpaidDueSimTime: next.dueSimTime,
    periodIndex: commandPayload.periodIndex,
    dueSimTime: eventPayload.charge?.dueSimTime ?? next.dueSimTime,
    commandType: BENEFICIAL_RENT_COLLECTION_COMMAND,
    commandPayload,
    idempotencyKey: proposal.idempotencyKey,
    amount: commandPayload.amount,
    currency: proposal.amount.currency,
    eventPayload,
  });
}
