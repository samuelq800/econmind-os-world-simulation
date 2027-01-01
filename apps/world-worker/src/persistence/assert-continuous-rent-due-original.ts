/** Exact independent SQL-vs-Core data agreement, not a credential or
 * publisher grant. Never infer a paid period or a new clock from SQL alone. */
import type { BeneficialHousingRentDuePeriod } from '@econmind/core';
import type { RegisteredWorldExecutionState } from '../time/registered-world-execution-state.js';
import type { SqlExecutor } from './sql-database.js';

/** Called on the same transaction as the locked execution registration, after
 * restoring the worker from the Rent reader role. READ_CLOCK verifies the live
 * SCRAM backend, ticket, host, lease and start lineage again. Never take a
 * checkpoint or a simulated time from the caller of discoverContinuousDueData.
 */
export async function assertContinuousRentCheckpoint(
  tx: SqlExecutor,
  registration: Extract<
    RegisteredWorldExecutionState,
    { controlMode: 'CONTINUOUS' }
  >,
): Promise<void> {
  const result = await tx.query<{ matches: boolean }>(
    `with checkpoint as materialized (
       select world_v2.read_season1_runtime_clock_checkpoint($1,$2) as h
     )
     select current_user = session_user and session_user::text = $3
       and current_setting('transaction_isolation') = 'read committed'
       and h @> jsonb_build_object('startReceiptId',$4::text,'revision',$5::text,
                                  'factSha256',$6::text,'simTime',$7::text)
       and encode(sha256(convert_to(h->>'schedulerBytes','UTF8')),'hex') = h->>'schedulerSha256'
       and (h->>'schedulerBytes')::jsonb @> jsonb_build_object(
         'seasonStatus','RUNNING','clock',jsonb_build_object('clockVersion','SIMULATION_CLOCK_V1','simTime',$7::text))
       as matches from checkpoint`,
    [
      registration.worldId,
      registration.registrationRef,
      registration.consumerRole,
      registration.startReceiptId,
      registration.clockRevision,
      registration.clockFactSha256,
      registration.simTime,
    ],
  );
  if (result.rows.length !== 1 || result.rows[0]?.matches !== true)
    throw Error('BENEFICIAL_RENT_SOURCE:CONTINUOUS_WORKER_CHECKPOINT_MISMATCH');
}

/** One round trip per country, still invoking the same original RPC once
 * per genuine lease in the caller's existing reader transaction. */
export const CONTINUOUS_RENT_DUE_ORIGINAL_BATCH_SQL =
  'select requested.lease_id, world_v2.read_continuous_beneficial_rent_due_original($1,$2,requested.lease_id,$4::bigint,$5::bigint,$6::bigint) scope from jsonb_array_elements_text($3::jsonb) with ordinality as requested(lease_id,ordinal) order by requested.ordinal';
const integer = /^(0|[1-9][0-9]*)$/u;
function invalid(): never {
  throw Error(
    'BENEFICIAL_RENT_SOURCE:CONTINUOUS_SQL_CORE_DUE_ORIGINAL_MISMATCH',
  );
}
/** Per-discovery lookup only. Never reuse it across head or clock changes. */
export function indexContinuousRentPeriods(
  leases: readonly { readonly leaseId: string }[],
  paid: readonly { readonly leaseId: string }[],
  periods: readonly BeneficialHousingRentDuePeriod[],
) {
  const counts = new Map<string, number>();
  for (const { leaseId } of leases) {
    if (counts.has(leaseId)) invalid();
    counts.set(leaseId, 0);
  }
  for (const { leaseId } of paid) {
    const n = counts.get(leaseId);
    if (n === undefined) invalid();
    counts.set(leaseId, n + 1);
  }
  const due = new Map<string, BeneficialHousingRentDuePeriod>();
  for (const period of periods) {
    const n = counts.get(period.leaseId);
    if (
      n === undefined ||
      period.periodIndex !== String(n) ||
      due.has(period.leaseId)
    )
      invalid();
    due.set(period.leaseId, period);
  }
  return (leaseId: string) => {
    const n = counts.get(leaseId);
    if (n === undefined) invalid();
    return { due: due.get(leaseId), nextPeriodIndex: String(n) };
  };
}
export function assertContinuousRentDueOriginal(
  input: Readonly<{
    worldId: string;
    countryId: string;
    leaseId: string;
    seedFingerprint: string;
    registrationRef: string;
    genesisReceiptFingerprint: string;
    worldVersion: string;
    eventSequence: string;
    simTime: string;
    nextPeriodIndex: string;
    startTick: string;
    endTick: string;
    periodTicks: string;
    coreDue: BeneficialHousingRentDuePeriod | undefined;
    /** Explicit null proves a completed finite lease; omitted keeps the legacy caller. */
    coreNextUnpaid?: BeneficialHousingRentDuePeriod | null;
    sql: unknown;
  }>,
): void {
  if (
    ![
      input.simTime,
      input.nextPeriodIndex,
      input.startTick,
      input.endTick,
      input.periodTicks,
    ].every((x) => integer.test(x)) ||
    BigInt(input.periodTicks) < 1n ||
    BigInt(input.endTick) <= BigInt(input.startTick)
  )
    invalid();
  const due =
    BigInt(input.startTick) +
    (BigInt(input.nextPeriodIndex) + 1n) * BigInt(input.periodTicks);
  const status =
    due > BigInt(input.endTick)
      ? 'COMPLETE'
      : due > BigInt(input.simTime)
        ? 'NOT_DUE'
        : 'DUE';
  const matches = (d: BeneficialHousingRentDuePeriod) =>
    d.countryId === input.countryId &&
    d.leaseId === input.leaseId &&
    d.periodIndex === input.nextPeriodIndex &&
    d.dueSimTime === due.toString() &&
    d.genesisReceiptFingerprint === input.genesisReceiptFingerprint;
  const d = input.coreDue;
  if ((status === 'DUE') !== Boolean(d) || (d && !matches(d))) invalid();
  // The deadline path must agree with the same independently read SQL
  // original even when today has no due period.
  const next = input.coreNextUnpaid;
  if (
    next !== undefined &&
    ((status !== 'COMPLETE') !== Boolean(next) ||
      (next && !matches(next)))
  )
    invalid();
  const expected = {
    classification: 'SQL_RENT_DUE_ORIGINAL_DATA_NOT_EXECUTION_AUTHORITY',
    worldId: input.worldId,
    countryId: input.countryId,
    leaseId: input.leaseId,
    seedFingerprint: input.seedFingerprint,
    registrationRef: input.registrationRef,
    genesisReceiptFingerprint: input.genesisReceiptFingerprint,
    observedSimTime: input.simTime,
    periodIndex: input.nextPeriodIndex,
    dueSimTime: due.toString(),
    state: status,
  };
  if (!input.sql || typeof input.sql !== 'object' || Array.isArray(input.sql))
    invalid();
  const actual = input.sql as Record<string, unknown>;
  if (
    Object.keys(actual).sort().join('|') !==
      [...Object.keys(expected), 'head'].sort().join('|') ||
    Object.entries(expected).some(([k, v]) => actual[k] !== v)
  )
    invalid();
  const h = actual.head;
  if (
    !h ||
    typeof h !== 'object' ||
    Array.isArray(h) ||
    Object.keys(h).sort().join('|') !== 'eventSequence|worldVersion' ||
    (h as Record<string, unknown>).worldVersion !== input.worldVersion ||
    (h as Record<string, unknown>).eventSequence !== input.eventSequence
  )
    invalid();
}
