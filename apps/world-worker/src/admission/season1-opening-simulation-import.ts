/** Private release transport for the fixed ADR-21 simulation source. */
import { createHash, type KeyObject, verify } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
import type { SqlDatabase, SqlExecutor } from '../persistence/sql-database.js';
import { openingPublicationTimestamp } from './private-opening-admission-authority.js';

export const SEASON1_SIMULATION_WORLD = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const seedId = 'SEED_POSTWAR_GCU_OPENING_20261029_V1';
const seedFingerprint =
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const conversionSha =
  '06dbb3b13868528689be1a1918b68fd5f51eacb85697c204cfbb9eea522219b4';
const dataSha =
  '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee';
const importPurpose = 'IMPORT_SEASON1_SIMULATION_SOURCE_ONLY';
export const SEASON1_SIMULATION_IMPORT_SIGNATURE_DOMAIN =
  'EconMindWorld/season1-simulation-import/v1\n';
const categories = [
  'countryAllocationAndSeats',
  'facilityOperations',
  'mineralExtraction',
  'waterRights',
  'gridAndPower',
  'employmentAndWages',
  'publicServiceAssets',
];
const keys = Array.from({ length: 70 }, (_, index) =>
  categories.map(
    (category) => `COUNTRY_${String(index + 1).padStart(2, '0')}:${category}`,
  ),
).flat();
const hash = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');
const sha256 = /^[0-9a-f]{64}$/u;
const referencePattern = /^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u;
const safeRole = /^[a-z][a-z0-9_]{0,62}$/u;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('SEASON1_SIMULATION_RECORD_REQUIRED');
  return value as Record<string, unknown>;
}

function pinnedSource(manifest: string, data: string) {
  if (
    Buffer.byteLength(manifest) > 16_384 ||
    hash(manifest) !== conversionSha ||
    Buffer.byteLength(data) !== 2_255_861 ||
    hash(data) !== dataSha
  )
    throw Error('SEASON1_SIMULATION_PACKAGE_DIGEST_MISMATCH');
  const lines = data.slice(0, -1).split('\n');
  if (
    lines.length !== keys.length ||
    lines.some((line, index) => {
      const row = record(JSON.parse(line));
      return (
        row.recordId !== keys[index] ||
        record(row.formalAuthorization).status !== '待补'
      );
    })
  )
    throw Error('SEASON1_SIMULATION_PACKAGE_KEYS_MISMATCH');
  return lines.map((line, index) => [keys[index]!, hash(line)] as const);
}

function releaseBinding(bytes: string) {
  if (Buffer.byteLength(bytes) > 16_384)
    throw Error('SEASON1_SIMULATION_RELEASE_INVALID');
  const r = record(JSON.parse(bytes));
  if (
    canonicalSerialize(r) !== bytes ||
    Object.keys(r).length !== 15 ||
    r.schemaVersion !== 'season1-simulation-release-v1' ||
    r.purpose !== importPurpose ||
    r.worldId !== SEASON1_SIMULATION_WORLD ||
    r.seedId !== seedId ||
    r.seedFingerprint !== seedFingerprint ||
    r.conversionManifestSha256 !== conversionSha ||
    r.dataSha256 !== dataSha ||
    typeof r.targetSha256 !== 'string' ||
    !sha256.test(r.targetSha256) ||
    typeof r.publisherRole !== 'string' ||
    !safeRole.test(r.publisherRole) ||
    typeof r.readerRole !== 'string' ||
    !safeRole.test(r.readerRole) ||
    r.readerRole === r.publisherRole ||
    typeof r.commit !== 'string' ||
    !/^[0-9a-f]{40}$/u.test(r.commit) ||
    ['projectRef', 'registeredNode', 'buildRef', 'rollbackRef'].some(
      (field) => typeof r[field] !== 'string' || !(r[field] as string).trim(),
    )
  )
    throw Error('SEASON1_SIMULATION_RELEASE_INVALID');
  return {
    releaseManifestSha256: hash(bytes),
    targetSha256: r.targetSha256,
    publisherRole: r.publisherRole,
    readerRole: r.readerRole,
  };
}

export async function readSeason1SimulationFrom(
  snapshot: SqlExecutor,
  expectedBatchId?: string,
) {
  const { rows } = await snapshot.query(
    expectedBatchId === undefined
      ? 'select * from world_v2.read_season1_simulation_source($1)'
      : 'select * from world_v2.read_season1_simulation_receipt($1)',
    [SEASON1_SIMULATION_WORLD],
  );
  const row = rows[0];
  if (
    rows.length !== 1 ||
    !row ||
    row.seed_fingerprint !== seedFingerprint ||
    row.conversion_manifest_sha256 !== conversionSha ||
    row.data_sha256 !== dataSha ||
    typeof row.release_manifest_sha256 !== 'string' ||
    !sha256.test(row.release_manifest_sha256) ||
    typeof row.target_sha256 !== 'string' ||
    !sha256.test(row.target_sha256) ||
    typeof row.world_version !== 'string' ||
    !/^\d+$/u.test(row.world_version) ||
    typeof row.event_sequence !== 'string' ||
    !/^\d+$/u.test(row.event_sequence) ||
    typeof row.admitted !== 'boolean' ||
    !Array.isArray(row.records) ||
    row.records.length !== keys.length ||
    row.records.some(
      (pair: unknown, index: number) =>
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        pair[0] !== keys[index] ||
        typeof pair[1] !== 'string' ||
        !sha256.test(pair[1]),
    )
  )
    throw Error('SEASON1_SIMULATION_INDEPENDENT_READBACK_INCOMPLETE');
  const writtenAt = row.written_at;
  if (
    expectedBatchId !== undefined &&
    (!referencePattern.test(expectedBatchId) ||
      row.batch_id !== expectedBatchId ||
      (writtenAt !== null &&
        (typeof writtenAt !== 'string' ||
          !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/u.test(writtenAt) ||
          !Number.isFinite(Date.parse(writtenAt)))))
  )
    throw Error('SEASON1_SIMULATION_INDEPENDENT_BATCH_RECEIPT_MISMATCH');
  return {
    releaseManifestSha256: row.release_manifest_sha256,
    targetSha256: row.target_sha256,
    worldVersion: row.world_version,
    eventSequence: row.event_sequence,
    admitted: row.admitted,
    records: row.records as readonly (readonly [string, string])[],
    ...(expectedBatchId === undefined
      ? {}
      : { batchId: expectedBatchId, writtenAt: writtenAt as string | null }),
  };
}

type TrustedPermitKeys = ReadonlyMap<
  string,
  Readonly<{ ownerIdentity: string; publicKey: KeyObject }>
>;

type SignedPermit = Readonly<{
  canonical_authorization: string;
  signature_base64url: string;
}>;

function verifyBoundPermit(
  row: SignedPermit | undefined,
  reference: string,
  binding: ReturnType<typeof releaseBinding>,
  trustedKeys: TrustedPermitKeys,
) {
  if (
    !row ||
    typeof row.canonical_authorization !== 'string' ||
    typeof row.signature_base64url !== 'string' ||
    Buffer.byteLength(row.canonical_authorization) > 16384
  )
    throw Error('SEASON1_SIMULATION_PERMIT_INVALID');
  const bytes = row.canonical_authorization;
  const claims = record(JSON.parse(bytes));
  const signer =
    typeof claims.keyId === 'string'
      ? trustedKeys.get(claims.keyId)
      : undefined;
  const signature = Buffer.from(row.signature_base64url, 'base64url');
  if (
    canonicalSerialize(claims) !== bytes ||
    Object.keys(claims).length !== 16 ||
    claims.schemaVersion !== 'season1-simulation-import-authorization-v1' ||
    claims.purpose !== importPurpose ||
    claims.reference !== reference ||
    claims.worldId !== SEASON1_SIMULATION_WORLD ||
    claims.seedId !== seedId ||
    claims.seedFingerprint !== seedFingerprint ||
    claims.conversionManifestSha256 !== conversionSha ||
    claims.dataSha256 !== dataSha ||
    Object.entries(binding).some(([field, value]) => claims[field] !== value)
  )
    throw Error('SEASON1_SIMULATION_PERMIT_INVALID');
  const issuedAt = openingPublicationTimestamp(claims.issuedAtReal);
  const expiresAt = openingPublicationTimestamp(claims.expiresAtReal);
  if (
    issuedAt >= expiresAt ||
    !signer ||
    signer.ownerIdentity !== claims.ownerIdentity ||
    signer.publicKey.type !== 'public' ||
    signer.publicKey.asymmetricKeyType !== 'ed25519' ||
    signature.length !== 64 ||
    signature.toString('base64url') !== row.signature_base64url ||
    !verify(
      null,
      Buffer.from(SEASON1_SIMULATION_IMPORT_SIGNATURE_DOMAIN + bytes),
      signer.publicKey,
      signature,
    )
  )
    throw Error('SEASON1_SIMULATION_PERMIT_INVALID');
  return {
    reference,
    releaseManifestSha256: binding.releaseManifestSha256,
    targetSha256: binding.targetSha256,
    canonicalAuthorizationSha256: hash(bytes),
    issuedAt,
    expiresAt,
  };
}

/** Offline enrollment check for a protected host with an already approved
 * release manifest and trusted issuer keys. The database still enforces its
 * own wall-clock window and revocation under the write lock.
 */
export function verifySeason1SimulationPermitForEnrollment(input: {
  readonly reference: string;
  readonly releaseManifest: string;
  readonly permit: SignedPermit;
  readonly trustedKeys: TrustedPermitKeys;
  readonly observedAt: string;
}) {
  if (
    typeof input.reference !== 'string' ||
    !referencePattern.test(input.reference)
  )
    throw Error('SEASON1_SIMULATION_REFERENCE_INVALID');
  const result = verifyBoundPermit(
    input.permit,
    input.reference,
    releaseBinding(input.releaseManifest),
    input.trustedKeys,
  );
  const observedAt = openingPublicationTimestamp(input.observedAt);
  if (observedAt < result.issuedAt || observedAt >= result.expiresAt)
    throw Error('SEASON1_SIMULATION_PERMIT_OUTSIDE_WINDOW');
  return result;
}

/** Constructed by the protected release host, never from HTTP or user input.
 * Database ACLs and the locked permit independently enforce the write boundary.
 * The transport never retries an uncertain commit. Use the independent reader.
 */
export function createSeason1SimulationImport(input: {
  readonly publisher?: SqlDatabase;
  readonly reader: SqlDatabase;
  readonly trustedKeys: TrustedPermitKeys;
  readonly releaseManifest: string;
  readonly conversionManifest: string;
  readonly simulationJsonl: string;
}) {
  const { publisher, reader, simulationJsonl } = input;
  if (publisher === reader)
    throw Error('SEASON1_SIMULATION_SEPARATE_READER_REQUIRED');
  const expected = pinnedSource(input.conversionManifest, simulationJsonl);
  const binding = releaseBinding(input.releaseManifest);
  const trustedKeys = new Map(
    [...input.trustedKeys].map(([id, key]) => [id, Object.freeze({ ...key })]),
  );

  return Object.freeze({
    async importSource(reference: string) {
      if (!publisher) throw Error('SEASON1_SIMULATION_PUBLISHER_UNAVAILABLE');
      if (!referencePattern.test(reference))
        throw Error('SEASON1_SIMULATION_REFERENCE_INVALID');
      return publisher.transaction(async (tx) => {
        const permit = await tx.query<{
          canonical_authorization: string;
          signature_base64url: string;
        }>('select * from world_v2.read_season1_simulation_permit($1)', [
          reference,
        ]);
        if (permit.rows.length !== 1)
          throw Error('SEASON1_SIMULATION_PERMIT_INVALID');
        const { canonicalAuthorizationSha256 } = verifyBoundPermit(
          permit.rows[0],
          reference,
          binding,
          trustedKeys,
        );
        const { rows } = await tx.query<{ disposition: string }>(
          'select world_v2.import_season1_simulation_source($1, $2, $3) as disposition',
          [reference, canonicalAuthorizationSha256, simulationJsonl],
        );
        const result = rows[0]?.disposition;
        if (
          rows.length !== 1 ||
          (result !== 'IMPORTED' && result !== 'ALREADY_IMPORTED')
        )
          throw Error('SEASON1_SIMULATION_IMPORT_RESULT_UNKNOWN');
        return result;
      });
    },

    async readback(expectedBatchId?: string) {
      return reader.transaction(async (tx) => {
        await tx.query(
          'set transaction isolation level repeatable read read only',
        );
        const result = await readSeason1SimulationFrom(tx, expectedBatchId);
        if (
          result.releaseManifestSha256 !== binding.releaseManifestSha256 ||
          result.targetSha256 !== binding.targetSha256 ||
          canonicalSerialize(result.records) !== canonicalSerialize(expected)
        )
          throw Error('SEASON1_SIMULATION_INDEPENDENT_READBACK_MISMATCH');
        return result;
      });
    },
  });
}
