/** Fixed SQL DATA contract. Roles/publication/admission locks are implemented
 * by the candidate definer; this parser creates no issuer or authorization. */
import { DomainError, DOMAIN_ERROR_CODES } from '@econmind/core';
import type { SqlExecutor } from './sql-database.js';
export const BENEFICIAL_RENT_SOURCE_READER =
  'world_v2_beneficial_rent_source_reader';
export const BENEFICIAL_RENT_SOURCE_PUBLISHER =
  'world_v2_beneficial_rent_source_publisher';
export const BENEFICIAL_RENT_SOURCE_QUERY =
  'select * from world_v2.lock_postwar_beneficial_rent_original($1,$2,$3,$4,$5::timestamptz)';
export const BENEFICIAL_RENT_HEADER_QUERY =
  'select * from world_v2.lock_postwar_beneficial_rent_header($1,$2)';
export function invalidBeneficialRentSource(reason: string): never {
  throw new DomainError(
    DOMAIN_ERROR_CODES.TRANSITION_EVIDENCE_INVALID,
    'BENEFICIAL_RENT_SOURCE:' + reason,
  );
}
export function exactRentText(v: unknown): string {
  if (typeof v !== 'string' || !v || v.trim() !== v)
    invalidBeneficialRentSource('EXACT_ORIGINAL_FIELD_REQUIRED');
  return v;
}
export interface BeneficialRentLockedSource {
  readonly registrationRef: string;
  readonly worldId: string;
  readonly seedId: string;
  readonly seedFingerprint: string;
  readonly parentSeedFingerprint: string;
  readonly canonicalSeedSha256: string;
  readonly bundleSha256: string;
  readonly admissionRef: string;
  readonly receiptFingerprint: string;
  readonly publicationRef: string;
  readonly publicationCommandFingerprint: string;
  readonly clockBindingRef: string;
  readonly workerId: string;
  readonly clockSimTime: string;
  readonly head: Readonly<{ worldVersion: string; eventSequence: string }>;
  readonly prefixRow: unknown;
  readonly journal: unknown;
}
async function fixedQuery(
  tx: SqlExecutor,
  sql: string,
  args: readonly unknown[],
) {
  try {
    return await tx.query<Record<string, unknown>>(sql, args);
  } catch (error: unknown) {
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      'message' in error &&
      String(error.code) === '55000' &&
      /^BENEFICIAL_RENT_[A-Z_]+$/u.test(String(error.message))
    ) {
      const failure = new DomainError(
        DOMAIN_ERROR_CODES.TRANSITION_EVIDENCE_INVALID,
        'BENEFICIAL_RENT_SOURCE:' + String(error.message),
      );
      Object.defineProperty(failure, 'cause', { value: error });
      throw failure;
    }
    throw error;
  }
}
export async function lockBeneficialRentHeaderFrom(
  tx: SqlExecutor,
  worldId: string,
  countryId: string,
): Promise<Readonly<Record<string, unknown>>> {
  const r = await fixedQuery(tx, BENEFICIAL_RENT_HEADER_QUERY, [
    worldId,
    countryId,
  ]);
  if (r.rows.length !== 1)
    invalidBeneficialRentSource('REGISTERED_ADMITTED_SOURCE_MISSING');
  return Object.freeze(r.rows[0]!);
}
export async function lockBeneficialRentOriginalFrom(
  tx: SqlExecutor,
  input: {
    readonly worldId: string;
    readonly countryId: string;
    readonly commandId: string;
    readonly commandFingerprint: string;
    readonly observedAtReal: string;
  },
): Promise<Readonly<BeneficialRentLockedSource>> {
  const r = await fixedQuery(tx, BENEFICIAL_RENT_SOURCE_QUERY, [
    input.worldId,
    input.countryId,
    input.commandId,
    input.commandFingerprint,
    input.observedAtReal,
  ]);
  if (r.rows.length !== 1)
    invalidBeneficialRentSource('REGISTERED_ADMITTED_SOURCE_MISSING');
  return decodeLockedOriginal(r.rows[0]!, input);
}
function decodeLockedOriginal(
  row: Record<string, unknown>,
  input: { worldId: string; commandFingerprint: string },
): Readonly<BeneficialRentLockedSource> {
  const uint = (v: unknown) => {
    const s = exactRentText(v);
    if (!/^(?:0|[1-9]\d*)$/u.test(s))
      invalidBeneficialRentSource('CANONICAL_CURRENT_HEAD_REQUIRED');
    return s;
  };
  const data: Readonly<BeneficialRentLockedSource> = Object.freeze({
    registrationRef: exactRentText(row.registration_ref),
    worldId: exactRentText(row.world_id),
    seedId: exactRentText(row.seed_id),
    seedFingerprint: exactRentText(row.seed_fingerprint),
    parentSeedFingerprint: exactRentText(row.parent_seed_fingerprint),
    canonicalSeedSha256: exactRentText(row.canonical_seed_sha256),
    bundleSha256: exactRentText(row.bundle_sha256),
    admissionRef: exactRentText(row.admission_ref),
    receiptFingerprint: exactRentText(row.receipt_fingerprint),
    publicationRef: exactRentText(row.publication_ref),
    publicationCommandFingerprint: exactRentText(row.command_fingerprint),
    clockBindingRef: exactRentText(row.clock_binding_ref),
    workerId: exactRentText(row.worker_id),
    clockSimTime: uint(row.clock_sim_time),
    head: Object.freeze({
      worldVersion: uint(row.world_version),
      eventSequence: uint(row.event_sequence),
    }),
    prefixRow: row.prefix,
    journal: row.journal,
  });
  if (
    data.worldId !== input.worldId ||
    data.publicationCommandFingerprint !== input.commandFingerprint
  )
    invalidBeneficialRentSource('EXACT_PUBLICATION_SCOPE_REQUIRED');
  return data;
}

export async function lockBeneficialRentPagedOriginalFrom(
  tx: SqlExecutor,
  input: Parameters<typeof lockBeneficialRentOriginalFrom>[1],
): Promise<
  Readonly<Omit<BeneficialRentLockedSource, 'prefixRow' | 'journal'>>
> {
  const r = await fixedQuery(
    tx,
    'select * from world_v2.lock_postwar_beneficial_rent_paged_original($1,$2,$3,$4,$5::timestamptz)',
    [
      input.worldId,
      input.countryId,
      input.commandId,
      input.commandFingerprint,
      input.observedAtReal,
    ],
  );
  if (
    r.rows.length !== 1 ||
    r.rows[0]!.history_mode !== 'GENUINE_SHARED_PAGED_CORE_REPLAY_REQUIRED'
  )
    invalidBeneficialRentSource('REGISTERED_PAGED_SOURCE_MISSING');
  const { prefixRow, journal, ...original } = decodeLockedOriginal(
    r.rows[0]!,
    input,
  );
  void prefixRow;
  void journal;
  return Object.freeze(original);
}

const WORKER_ROLE_QUERY = `select current_user as role_name,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication,pg_has_role(current_user,'world_v2_beneficial_rent_source_reader','MEMBER')as source_member,pg_has_role(current_user,'world_v2_beneficial_rent_source_owner','MEMBER')as owner_member,pg_has_role(current_user,'world_v2_beneficial_rent_source_publisher','MEMBER')as publisher_member from pg_roles r where r.rolname=current_user`;
export function rentReaderRoleScope(workerRole: string) {
  if (
    !/^[a-z][a-z0-9_]{0,62}$/u.test(workerRole) ||
    workerRole.startsWith('pg_') ||
    [
      'postgres',
      'anon',
      'authenticated',
      'service_role',
      BENEFICIAL_RENT_SOURCE_READER,
      'world_v2_beneficial_rent_source_owner',
      'world_v2_beneficial_rent_source_publisher',
    ].includes(workerRole)
  )
    invalidBeneficialRentSource('SEPARATED_WORKER_ROLE_REQUIRED');
  async function check(tx: SqlExecutor) {
    const r = await tx.query<Record<string, unknown>>(WORKER_ROLE_QUERY),
      v = r.rows[0];
    if (
      r.rows.length !== 1 ||
      !v ||
      v.role_name !== workerRole ||
      v.rolsuper !== false ||
      v.rolbypassrls !== false ||
      v.rolcreaterole !== false ||
      v.rolcreatedb !== false ||
      v.rolreplication !== false ||
      v.source_member !== true ||
      v.owner_member !== false ||
      v.publisher_member !== false
    )
      invalidBeneficialRentSource('ACTUAL_SEPARATED_WORKER_ROLE_REQUIRED');
  }
  return async <T>(tx: SqlExecutor, read: () => Promise<T>): Promise<T> => {
    await check(tx);
    await tx.query('set local role ' + BENEFICIAL_RENT_SOURCE_READER);
    let result: { ok: true; value: T } | { ok: false; error: unknown };
    try {
      result = { ok: true, value: await read() };
    } catch (error) {
      result = { ok: false, error };
    }
    try {
      await tx.query('set local role ' + workerRole);
      await check(tx);
    } catch (error) {
      if (!result.ok)
        throw new AggregateError(
          [result.error, error],
          'rent role restoration failed; transaction must rollback',
          { cause: error },
        );
      throw error;
    }
    if (!result.ok) throw result.error;
    return result.value;
  };
}
export async function assertDirectRentWorker(
  tx: SqlExecutor,
  workerRole: string,
): Promise<void> {
  const connection = await tx.query<{
    direct_login: boolean;
    isolation: string;
  }>(
    `select current_user = session_user and current_user::text = $1 and r.rolcanlogin as direct_login,
                    current_setting('transaction_isolation') as isolation
               from pg_roles r where r.rolname = current_user`,
    [workerRole],
  );
  if (connection.rows[0]?.direct_login !== true)
    invalidBeneficialRentSource('DIRECT_RENT_WORKER_LOGIN_REQUIRED');
  // The locked source is followed by a revocation lookup. A transaction
  // snapshot taken before that lock was granted must not hide revocation.
  if (connection.rows[0].isolation !== 'read committed')
    invalidBeneficialRentSource('CURRENT_RENT_SOURCE_SNAPSHOT_REQUIRED');
}
