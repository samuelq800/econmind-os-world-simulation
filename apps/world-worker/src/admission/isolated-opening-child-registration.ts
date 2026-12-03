/** Private test-database review receipts. No official admission or economic writes. */
import type { KeyObject } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
import { PostgresTransactionError } from '../persistence/postgres-sql-database.js';
import type { SqlDatabase, SqlExecutor } from '../persistence/sql-database.js';
import {
  reviewPostwarChildLineage,
  type OpeningChildReviewLineage,
} from '../preparation/postwar-child-review-lineage.js';
import { verifyOpeningChildReviewAuthorization } from './opening-child-review-authorization.js';
import {
  PrivateOpeningAdmissionAuthority,
  resolvePrivateOpeningPublicationAuthorization,
} from './private-opening-admission-authority.js';

type TrustedKeys = ReadonlyMap<
  string,
  Readonly<{ publicKey: KeyObject; ownerIdentity: string }>
>;

export interface IsolatedChildReviewConfiguration {
  readonly trustedKeys: TrustedKeys;
  readonly databaseName: string;
  readonly markerNonce: string;
  readonly parentPackageRoot: string;
  readonly childDirectory: string;
}

type ReferenceRequest = Readonly<{
  worldId: string;
  parentReference: string;
  childReference: string;
}>;

export function createIsolatedOpeningChildRegistration(input: {
  readonly configuration: IsolatedChildReviewConfiguration;
  readonly database: SqlDatabase;
  readonly publisherRole: string;
  readonly officialKeys: TrustedKeys;
  readonly nowReal: () => string;
}) {
  const { database, publisherRole, nowReal } = input;
  const { databaseName, markerNonce, parentPackageRoot, childDirectory } =
    input.configuration;
  if (
    !/^world_v2_opening_admission_[a-z0-9_]+$/u.test(publisherRole) ||
    publisherRole.length > 63 ||
    !/^season1_child_review_test_[a-z0-9_]+$/u.test(databaseName) ||
    databaseName.length > 63 ||
    !/^[0-9a-f]{32,128}$/u.test(markerNonce) ||
    !parentPackageRoot ||
    !childDirectory
  )
    throw Error('ISOLATED_CHILD_REVIEW_CONFIGURATION_INVALID');
  // Even a byte-identical synthetic envelope must fail in the official
  // authority. Compare actual public keys, including aliases under other IDs.
  const officialPublicKeys = [...input.officialKeys.values()].map(
    (key) => key.publicKey,
  );
  const isolatedKeys = new Map(input.configuration.trustedKeys);
  if (!isolatedKeys.size) throw Error('ISOLATED_CHILD_REVIEW_KEYS_REQUIRED');
  for (const [id, key] of isolatedKeys) {
    if (officialPublicKeys.some((publicKey) => publicKey.equals(key.publicKey)))
      throw Error('ISOLATED_CHILD_REVIEW_KEYS_OVERLAP');
    isolatedKeys.set(id, Object.freeze({ ...key }));
  }
  function authorityFor(tx: SqlExecutor) {
    return new PrivateOpeningAdmissionAuthority({
      trustedKeys: isolatedKeys,
      registry: {
        async load(reference) {
          // The isolated function holds the signed record FOR SHARE through
          // commit. Revocation updates that very row. Never consult production.
          const { rows } = await tx.query<{
            canonical_authorization: string;
            signature_base64url: string;
          }>(
            'select canonical_authorization, signature_base64url from season1_child_review.read_authorization($1)',
            [reference],
          );
          if (rows.length !== 1) return null;
          return {
            canonicalAuthorization: rows[0]!.canonical_authorization,
            signatureBase64Url: rows[0]!.signature_base64url,
          };
        },
      },
    });
  }

  async function checkTarget(tx: SqlExecutor) {
    const target = await tx.query<{ ok: boolean }>(
      `select
      current_database() = $1 and current_user = $2 and session_user = current_user
      and not pg_is_in_recovery() and not (r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication)
      as ok from pg_catalog.pg_roles r where r.rolname = current_user`,
      [databaseName, publisherRole],
    );
    if (target.rows.length !== 1 || target.rows[0]!.ok !== true)
      throw Error('ISOLATED_CHILD_REVIEW_TARGET_DENIED');
    const marker = await tx.query<{ marker_nonce: string }>(
      'select marker_nonce from season1_child_review.environment_marker',
    );
    if (
      marker.rows.length !== 1 ||
      marker.rows[0]!.marker_nonce !== markerNonce
    )
      throw Error('ISOLATED_CHILD_REVIEW_MARKER_DENIED');
  }

  // This proof is a frozen, Core-verified snapshot of the pinned original
  // bytes. Request input can neither select nor replace it. Signatures and
  // isolation markers are intentionally never cached.
  let pending: Promise<OpeningChildReviewLineage> | undefined;
  function lineage() {
    pending ??= reviewPostwarChildLineage({
      parentPackageRoot,
      childDirectory,
    }).catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
    return pending;
  }

  return async function registerIsolatedOpeningChild(
    request: ReferenceRequest,
  ) {
    if (
      !request ||
      typeof request !== 'object' ||
      Object.keys(request).length !== 3 ||
      !['worldId', 'parentReference', 'childReference'].every((key) =>
        Object.hasOwn(request, key),
      ) ||
      typeof request.worldId !== 'string' ||
      typeof request.parentReference !== 'string' ||
      typeof request.childReference !== 'string' ||
      !/^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u.test(request.parentReference) ||
      !/^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u.test(request.childReference) ||
      request.parentReference === request.childReference
    )
      throw Error('ISOLATED_CHILD_REVIEW_REQUEST_INVALID');
    const { worldId, parentReference, childReference } = request;
    // Avoid retaining a connection or permit row locks during the one-time
    // offline rebuild. The write transaction checks the actual target again.
    await database.transaction(async (tx) => {
      await checkTarget(tx);
      const authority = authorityFor(tx);
      const now = nowReal();
      for (const reference of [parentReference, childReference]) {
        const claims = await resolvePrivateOpeningPublicationAuthorization(
          authority,
          reference,
          now,
        );
        if (claims.worldId !== worldId)
          throw Error('ISOLATED_CHILD_REVIEW_WORLD_MISMATCH');
      }
    });
    const review = await lineage();
    if (review.worldId !== worldId)
      throw Error('ISOLATED_CHILD_REVIEW_WORLD_MISMATCH');
    const { lineageSha256 } = review;
    const sourceBinding = Object.freeze({
      parentSeedFingerprint: review.parentSeedFingerprint,
      childSeedFingerprint: review.childSeedFingerprint,
      receiptsSha256: review.receiptsSha256,
      parentSourceBundleSha256: review.parentSourceBundleSha256,
    });
    const verify = (tx: SqlExecutor) =>
      verifyOpeningChildReviewAuthorization({
        enabled: true,
        authority: authorityFor(tx),
        parentReference,
        childReference,
        nowReal: nowReal(),
        review,
      });

    async function readReceipt(
      tx: SqlExecutor,
      verified: Awaited<ReturnType<typeof verify>>,
    ) {
      const { scopeSha256, childAuthorizationSha256 } = verified;
      const { rows } = await tx.query<{
        parent_reference: string;
        lineage_sha256: string;
        scope_sha256: string;
        country_receipts: unknown;
        source_binding: unknown;
        child_authorization_sha256: string;
      }>(
        'select parent_reference, lineage_sha256, scope_sha256, country_receipts, source_binding, child_authorization_sha256 from season1_child_review.registration where world_id=$1 and child_reference=$2',
        [worldId, childReference],
      );
      if (
        rows.length !== 1 ||
        rows[0]!.parent_reference !== parentReference ||
        rows[0]!.lineage_sha256 !== lineageSha256 ||
        rows[0]!.scope_sha256 !== scopeSha256 ||
        rows[0]!.child_authorization_sha256 !== childAuthorizationSha256 ||
        canonicalSerialize(rows[0]!.source_binding) !==
          canonicalSerialize(sourceBinding) ||
        canonicalSerialize(rows[0]!.country_receipts) !==
          canonicalSerialize(review.countryReceipts)
      )
        throw Error('ISOLATED_CHILD_REVIEW_RECEIPT_MISMATCH');
      return Object.freeze({
        status: 'REGISTERED_FOR_REVIEW_ONLY' as const,
        worldId,
        parentReference,
        childReference,
        scopeSha256,
        lineageSha256,
        countryReceipts: review.countryReceipts,
        sourceBinding,
        childAuthorizationSha256,
        admissionAllowed: false as const,
        executionAllowed: false as const,
        clockStarted: false as const,
      });
    }

    const confirm = () =>
      database.transaction(async (tx) => {
        await tx.query('set transaction isolation level read committed');
        await checkTarget(tx);
        return readReceipt(tx, await verify(tx));
      });
    try {
      await database.transaction(async (tx) => {
        await tx.query('set transaction isolation level read committed');
        await checkTarget(tx);
        const verified = await verify(tx);
        await tx.query(
          `insert into season1_child_review.registration
           (world_id,parent_reference,child_reference,lineage_sha256,scope_sha256,country_receipts,source_binding,child_authorization_sha256)
           values ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8) on conflict (world_id,child_reference) do nothing`,
          [
            worldId,
            parentReference,
            childReference,
            lineageSha256,
            verified.scopeSha256,
            JSON.stringify(review.countryReceipts),
            JSON.stringify(sourceBinding),
            verified.childAuthorizationSha256,
          ],
        );
        // Permit locks may have waited for another transaction. Re-check the
        // current validity window after all waits, before allowing COMMIT.
        await readReceipt(tx, await verify(tx));
      });
    } catch (error) {
      if (
        !(error instanceof PostgresTransactionError) ||
        error.outcome !== 'COMMIT_OUTCOME_UNKNOWN'
      )
        throw error;
      // A matching independently read receipt settles uncertainty. Missing or
      // inaccessible evidence preserves the original unknown outcome.
      try {
        return await confirm();
      } catch {
        throw error;
      }
    }
    return confirm();
  };
}
