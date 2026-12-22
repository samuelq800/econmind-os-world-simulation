/** Verifies review scope for offline inspection and isolated server registration. */
import { createHash } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
import {
  type OpeningChildReviewLineage,
  isOpeningChildReviewLineage,
} from '../preparation/postwar-child-review-lineage.js';
import {
  type OpeningPublicationAuthorization,
  type PrivateOpeningAdmissionAuthority,
  resolvePrivateOpeningPublicationAuthorization,
} from './private-opening-admission-authority.js';

const sha256 = (bytes: string) =>
  createHash('sha256').update(bytes).digest('hex');

function requireParentScope(
  review: OpeningChildReviewLineage,
  parent: Readonly<OpeningPublicationAuthorization>,
): void {
  if (
    !isOpeningChildReviewLineage(review) ||
    parent.worldId !== review.worldId ||
    parent.seedId !== review.seedId ||
    parent.modelVersion !== review.modelVersion ||
    parent.replayBinding !== review.replayBinding ||
    parent.seedFingerprint !== review.parentSeedFingerprint ||
    parent.sourceBundleSha256 !== review.parentSourceBundleSha256
  )
    throw Error('CHILD_REVIEW_PARENT_SCOPE_MISMATCH');
}

/** Digest of an unsigned review manifest, never a V3 publication bundle digest. */
export function childReviewScopeSha256(
  review: OpeningChildReviewLineage,
  parent: Readonly<OpeningPublicationAuthorization>,
): string {
  requireParentScope(review, parent);
  return sha256(
    canonicalSerialize({
      schemaVersion: 'postwar-opening-child-authorization-review-v1',
      lineageSha256: review.lineageSha256,
      parentAuthorizationSha256: sha256(canonicalSerialize(parent)),
    }),
  );
}

export async function verifyOpeningChildReviewAuthorization({
  enabled,
  authority,
  parentReference,
  childReference,
  nowReal,
  review,
}: {
  readonly enabled?: boolean;
  readonly authority: PrivateOpeningAdmissionAuthority;
  readonly parentReference: string;
  readonly childReference: string;
  readonly nowReal: string;
  readonly review: OpeningChildReviewLineage;
}) {
  if (enabled !== true) throw Error('CHILD_REVIEW_DISABLED');
  if (
    !isOpeningChildReviewLineage(review) ||
    parentReference === childReference
  )
    throw Error('CHILD_REVIEW_DISTINCT_APPROVALS_REQUIRED');
  const [parent, child] = await Promise.all([
    resolvePrivateOpeningPublicationAuthorization(
      authority,
      parentReference,
      nowReal,
    ),
    resolvePrivateOpeningPublicationAuthorization(
      authority,
      childReference,
      nowReal,
    ),
  ]);
  const scopeSha256 = childReviewScopeSha256(review, parent);
  if (
    child.ownerIdentity !== parent.ownerIdentity ||
    child.keyId !== parent.keyId ||
    child.worldId !== parent.worldId ||
    child.seedId !== parent.seedId ||
    child.modelVersion !== parent.modelVersion ||
    child.replayBinding !== parent.replayBinding ||
    child.seedFingerprint !== review.childSeedFingerprint ||
    child.sourceBundleSha256 !== scopeSha256 ||
    child.issuedAtReal < parent.issuedAtReal ||
    child.expiresAtReal > parent.expiresAtReal
  )
    throw Error('CHILD_REVIEW_AUTHORIZATION_SCOPE_MISMATCH');

  // Informational result only. Never return a permit or a live approval token.
  return Object.freeze({
    status: 'MATCHED_FOR_REVIEW_ONLY',
    scopeSha256,
    childAuthorizationSha256: sha256(canonicalSerialize(child)),
    issuedAtReal: child.issuedAtReal,
    expiresAtReal: child.expiresAtReal,
    admissionAllowed: false,
    executionAllowed: false,
  } as const);
}
