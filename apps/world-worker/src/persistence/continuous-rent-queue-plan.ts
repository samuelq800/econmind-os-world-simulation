/** Read-only plan for the rent family. This module is not a scheduler, an
 * authorization source or a substitute for the global FIFO head. */
import { createHash } from 'node:crypto';
import type { BeneficialHousingRentDuePeriod } from '@econmind/core';
import { registeredWorldExecutionClockScope } from '../time/registered-world-execution-state.js';
import {
  readPostwarBeneficialHousingRentRuntimeResources,
  readPostwarBeneficialHousingRentSourcePreparation,
  type ContinuousBeneficialRentDueData,
  type PostwarBeneficialHousingRentRuntime,
} from './postwar-beneficial-housing-rent-runtime.js';
import { consumeBeneficialHousingRentSource } from './postwar-beneficial-housing-rent-source.js';

type Period = Readonly<BeneficialHousingRentDuePeriod>;
type Checkpoint = Omit<
  ContinuousBeneficialRentDueData,
  'classification' | 'periods' | 'registrationRef'
>;
const scans = new WeakSet<object>();
const counter = (s: string) =>
  typeof s === 'string' &&
  /^(0|[1-9][0-9]{0,18})$/u.test(s) &&
  BigInt(s) <= 9223372036854775807n;

function checkCheckpoint(
  row: ContinuousBeneficialRentDueData,
  prior: Checkpoint | undefined,
): Checkpoint {
  const {
    head,
    seedFingerprint,
    startReceiptId,
    clockRevision,
    clockFactSha256,
    simTime,
  } = row;
  if (prior) {
    if (
      prior.head.worldVersion !== head.worldVersion ||
      prior.head.eventSequence !== head.eventSequence ||
      prior.startReceiptId !== startReceiptId ||
      prior.clockRevision !== clockRevision ||
      prior.clockFactSha256 !== clockFactSha256 ||
      prior.simTime !== simTime
    )
      throw Error('CONTINUOUS_RENT_PLAN_CHECKPOINT_CHANGED');
    return prior;
  }
  if (
    !counter(head.worldVersion) ||
    !counter(head.eventSequence) ||
    !counter(clockRevision) ||
    !counter(simTime) ||
    !/^START_[A-F0-9]{64}$/u.test(startReceiptId) ||
    !/^[a-f0-9]{64}$/u.test(clockFactSha256)
  )
    throw Error('CONTINUOUS_RENT_PLAN_INVALID_CHECKPOINT');
  return {
    head: Object.freeze({ ...head }),
    seedFingerprint,
    startReceiptId,
    clockRevision,
    clockFactSha256,
    simTime,
  };
}

// Both original registrars hash jsonb_build_array(...)::text. The four
// validated string fields have no nested JSON. A source registration differs
// by country even for a country without an unpaid period.
function matchesCountry(ref: string, fields: readonly string[]) {
  const encoded = '[' + fields.map((s) => JSON.stringify(s)).join(', ') + ']';
  return (
    ref ===
    'BENEFICIAL_RENT_' +
      createHash('sha256').update(encoded).digest('hex').toUpperCase()
  );
}

// Keep Core's numeric tick then lease order. Country disambiguates equal
// lease IDs across receipts. Only the current rent candidate is retained.
function precedes(a: Period, b: Period) {
  if (a.dueSimTime !== b.dueSimTime)
    return BigInt(a.dueSimTime) < BigInt(b.dueSimTime);
  return a.leaseId !== b.leaseId
    ? a.leaseId < b.leaseId
    : a.countryId < b.countryId;
}

/** Each real discovery replays the paid prefix, compares every lease's next
 * unpaid period to its SQL original and rechecks the registered RUNNING clock,
 * including for empty results. Do not re-read receipts or accept caller data.
 * A complete scan is advisory. No publisher or enqueue capability is exposed. */
export async function planContinuousRentQueueHead({
  runtime,
  worldId,
  registrationRef,
}: Readonly<{
  runtime: Readonly<PostwarBeneficialHousingRentRuntime>;
  worldId: string;
  registrationRef: string;
}>) {
  const resources = readPostwarBeneficialHousingRentRuntimeResources(
    runtime,
    worldId,
  );
  const scope = registeredWorldExecutionClockScope(resources.clock);
  if (
    resources.isolated ||
    !scope ||
    scope.mode !== 'CONTINUOUS' ||
    scope.worldId !== worldId ||
    scope.workerId !== resources.workerId ||
    scope.registrationRef !== registrationRef
  )
    throw Error('CONTINUOUS_RENT_PLAN_REGISTERED_RUNTIME_REQUIRED');
  if (scans.has(scope.database)) throw Error('CONTINUOUS_RENT_PLAN_BUSY');
  scans.add(scope.database);
  try {
    const prepared = readPostwarBeneficialHousingRentSourcePreparation(
      runtime,
      worldId,
    );
    const source = consumeBeneficialHousingRentSource(prepared);
    // Preparation has sorted the genuine children into canonical country order.
    if (
      source.worldId !== worldId ||
      source.receipts.length !== 70 ||
      source.receipts.some(
        (r, i) => r.countryId !== 'COUNTRY_' + String(i + 1).padStart(2, '0'),
      )
    )
      throw Error('CONTINUOUS_RENT_PLAN_COUNTRY_COVERAGE_REQUIRED');
    let checkpoint: Checkpoint | undefined;
    let firstDue: (Period & { readonly sourceRegistrationRef: string }) | null =
      null;
    let dueLeaseCount = 0;
    for (const receipt of source.receipts) {
      const { countryId } = receipt;
      const row = await runtime.discoverContinuousDueData(countryId);
      if (
        row.classification !==
          'CORE_REPLAYED_RENT_DUE_DATA_NOT_EXECUTION_AUTHORITY' ||
        row.head.worldId !== worldId ||
        row.seedFingerprint !== source.seedFingerprint ||
        !matchesCountry(row.registrationRef, [
          worldId,
          countryId,
          source.seedFingerprint,
          source.bundleSha256,
        ])
      )
        throw Error('CONTINUOUS_RENT_PLAN_COUNTRY_ORIGINAL_MISMATCH');
      checkpoint = checkCheckpoint(row, checkpoint);
      const leases = new Map(receipt.leases.map((l) => [l.leaseId, l]));
      if (
        leases.size !== receipt.leases.length ||
        !Array.isArray(row.periods as unknown)
      )
        throw Error('CONTINUOUS_RENT_PLAN_INVALID_LEASES');
      for (const due of row.periods) {
        const lease = leases.get(due.leaseId);
        if (
          !lease ||
          due.countryId !== countryId ||
          due.genesisReceiptFingerprint !== receipt.fingerprint ||
          !counter(due.periodIndex) ||
          !counter(due.dueSimTime) ||
          BigInt(due.dueSimTime) > BigInt(row.simTime) ||
          BigInt(due.dueSimTime) > BigInt(lease.endTick) ||
          BigInt(due.dueSimTime) !==
            BigInt(lease.startTick) +
              (BigInt(due.periodIndex) + 1n) * BigInt(lease.periodTicks)
        )
          throw Error('CONTINUOUS_RENT_PLAN_PERIOD_MISMATCH');
        leases.delete(due.leaseId);
        dueLeaseCount++;
        if (!firstDue || precedes(due, firstDue))
          firstDue = Object.freeze({
            ...due,
            sourceRegistrationRef: row.registrationRef,
          });
      }
    }
    if (
      !checkpoint ||
      readPostwarBeneficialHousingRentSourcePreparation(runtime, worldId) !==
        prepared
    )
      throw Error('CONTINUOUS_RENT_PLAN_SOURCE_CHANGED');
    return Object.freeze({
      classification: 'CONTINUOUS_RENT_PLAN_DATA_ONLY' as const,
      state: 'HOLD' as const,
      reason: 'CONTINUOUS_RENT_PUBLISHER_NOT_BOUND' as const,
      canEnqueue: false as const,
      registrationRef,
      ...checkpoint,
      countriesChecked: source.receipts.length,
      dueLeaseCount,
      firstDue,
    });
  } finally {
    scans.delete(scope.database);
  }
}
