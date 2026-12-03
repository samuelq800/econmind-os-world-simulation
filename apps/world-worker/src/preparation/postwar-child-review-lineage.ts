/** Offline inspection of one preserved opening candidate. No authority is issued. */
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';
import path from 'node:path';
import {
  canonicalSerialize,
  parseOpeningSeed,
  type BeneficialHousingReclassificationReceipt,
} from '@econmind/core';
import {
  OfficialOpeningBundleLoader,
  isOfficialOpeningBundleV2,
  type ServerOpeningIncomingManifestV3,
} from './official-opening-bundle-loader.js';
import { prepareOfficialOpeningBundleCandidate } from './official-opening-candidate-composition.js';
import {
  preparePostwarBeneficialHousingRentCandidate,
  verifyPostwarBeneficialHousingRentCandidate,
} from './postwar-beneficial-housing-rent-candidate.js';
import { decodePostwarSeedDocument } from './postwar-seed-document.js';

const parentSourceBundleSha256 =
  'cd98576b90b32b66d0b6a0c85707f2873eeee9da860b026ea47446e15742160b';
const parentIncomingManifestSha256 =
  '6f0cc4fe3dfb8a2484a3e01a55b26db91c2bdf6097d1684900222fbaf97a4213';
const registrationSha256 =
  '56efda907062a5b30d1742b1e52245af46c3e9fa2a8b3e547e006643cfb89f97';
const childManifestSha256 =
  '00db528db5086e6ffe2c4cd16faff52f31f4fbb1d70b14346e0d106f3c0f2185';
const sha = (value: string | Uint8Array) =>
  createHash('sha256').update(value).digest('hex');
const reports = new WeakSet<object>();

type FileIdentity = Readonly<{ sha256: string; bytes: number }>;
interface HistoricalManifest {
  files: Record<'receipts.json' | 'candidate-seed.json', FileIdentity>;
  worldId: string;
  seedId: string;
  parentSeedFingerprint: string;
  seedFingerprint: string;
}

// These are exact, locally reviewed bytes. Only parse their contents after
// hashing. Read through one descriptor with a fixed upper bound, even if a file grows.
async function readPinnedJson(
  directory: string,
  name: string,
  identity: FileIdentity,
): Promise<unknown> {
  const file = await open(
    path.join(directory, name),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const st = await file.stat();
    if (!st.isFile() || st.size !== identity.bytes)
      throw Error('CHILD_REVIEW_FILE_SIZE:' + name);
    const bytes = Buffer.allocUnsafe(identity.bytes);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      if (!bytesRead) throw Error('CHILD_REVIEW_FILE_SIZE:' + name);
      offset += bytesRead;
    }
    if (
      (await file.stat()).size !== identity.bytes ||
      sha(bytes) !== identity.sha256
    )
      throw Error('CHILD_REVIEW_FILE_IDENTITY:' + name);
    return JSON.parse(bytes.toString('utf8'));
  } finally {
    await file.close();
  }
}

async function readParent(parentPackageRoot: string) {
  const incoming = (await readPinnedJson(
    parentPackageRoot,
    'incoming-manifest.json',
    { sha256: parentIncomingManifestSha256, bytes: 15928 },
  )) as ServerOpeningIncomingManifestV3;
  const financialAdoptionRegistration = (await readPinnedJson(
    parentPackageRoot,
    'financial-registration.json',
    { sha256: registrationSha256, bytes: 539 },
  )) as NonNullable<
    ConstructorParameters<
      typeof OfficialOpeningBundleLoader
    >[0]['financialAdoptionRegistration']
  >;
  const loaded = await new OfficialOpeningBundleLoader({
    repositoryRoot: parentPackageRoot,
    incoming,
    financialAdoptionRegistration,
  }).load();
  if (
    loaded.sourceBundleSha256 !== parentSourceBundleSha256 ||
    !loaded.bundle ||
    !isOfficialOpeningBundleV2(loaded.bundle) ||
    loaded.bundle.schemaVersion !== 'official-opening-publication-source-v3'
  )
    throw Error('CHILD_REVIEW_PARENT_BUNDLE_MISMATCH');
  const result = prepareOfficialOpeningBundleCandidate(loaded);
  if (
    result.bridgeStatus !==
    'COMPLETE_POSTWAR_SEED_PARSED_AND_REBUILT_NOT_ADMITTED'
  )
    throw Error('CHILD_REVIEW_PARENT_BRIDGE_REJECTED');
  return {
    seed: parseOpeningSeed(
      decodePostwarSeedDocument(loaded.bundle.operating.finalSeedBytes),
      sha,
    ),
    blockerCount: result.blockers.length,
    encodedSeedSha256: incoming.operating.finalSeed.sha256,
  };
}

export async function reviewPostwarChildLineage(input: {
  readonly parentPackageRoot: string;
  readonly childDirectory: string;
}) {
  const manifest = (await readPinnedJson(
    input.childDirectory,
    'manifest.json',
    { sha256: childManifestSha256, bytes: 2012 },
  )) as HistoricalManifest;
  const receiptFile = manifest.files['receipts.json'];
  const seedFile = manifest.files['candidate-seed.json'];
  const receipts = (await readPinnedJson(
    input.childDirectory,
    'receipts.json',
    receiptFile,
  )) as BeneficialHousingReclassificationReceipt[];
  const parent = await readParent(input.parentPackageRoot);
  const child = parseOpeningSeed(
    await readPinnedJson(input.childDirectory, 'candidate-seed.json', seedFile),
    sha,
  );
  if (
    parent.seed.fingerprint !== manifest.parentSeedFingerprint ||
    child.fingerprint !== manifest.seedFingerprint ||
    parent.seed.worldId !== child.worldId ||
    child.worldId !== manifest.worldId ||
    parent.seed.seedId !== child.seedId ||
    child.seedId !== manifest.seedId ||
    canonicalSerialize(parent.seed.replayBinding) !==
      canonicalSerialize(child.replayBinding)
  )
    throw Error('CHILD_REVIEW_SCOPE_MISMATCH');

  // This single existing verifier reconstructs the parent from the seventy
  // receipts, re-derives the full child and checks household, bank and inventory invariants.
  // Re-reading JSON cannot confer Core's private receipt identity. Compare
  // every field, in order, with receipts freshly produced from the verified
  // parent. The existing verifier reuses this preparation for the same seed.
  const generated = preparePostwarBeneficialHousingRentCandidate({
    parentSeed: parent.seed,
  });
  if (canonicalSerialize(receipts) !== canonicalSerialize(generated.receipts))
    throw Error('CHILD_REVIEW_RECEIPT_CONTENT_MISMATCH');
  const verification = verifyPostwarBeneficialHousingRentCandidate({
    parentSeed: parent.seed,
    seed: child,
    receipts: generated.receipts,
  });
  const scope = Object.freeze({
    schemaVersion: 'postwar-opening-child-review-v1' as const,
    classification: 'OFFLINE_LINEAGE_REVIEW_ONLY' as const,
    worldId: child.worldId,
    seedId: child.seedId,
    modelVersion: child.replayBinding.modelVersion,
    replayBinding: canonicalSerialize(child.replayBinding),
    parentSeedFingerprint: parent.seed.fingerprint,
    childSeedFingerprint: child.fingerprint,
    parentSourceBundleSha256,
    parentIncomingManifestSha256,
    childManifestSha256,
    parentEncodedSeedSha256: parent.encodedSeedSha256,
    childSeedFileSha256: seedFile.sha256,
    receiptsSha256: receiptFile.sha256,
  });
  const report = Object.freeze({
    ...scope,
    countryReceipts: Object.freeze(
      generated.receipts.map((receipt) =>
        Object.freeze({
          countryId: receipt.countryId,
          sha256: sha(canonicalSerialize(receipt)),
        }),
      ),
    ),
    lineageSha256: sha(
      'EconMindWorld/postwar-opening-child-review/v1\n' +
        canonicalSerialize(scope),
    ),
    countryCount: verification.countries,
    parentPreflightBlockerCount: parent.blockerCount,
    admissionAllowed: false as const,
    executionAllowed: false as const,
    clockStarted: false as const,
    verification,
  });
  reports.add(report);
  return report;
}

export type OpeningChildReviewLineage = Awaited<
  ReturnType<typeof reviewPostwarChildLineage>
>;

export function isOpeningChildReviewLineage(
  value: unknown,
): value is OpeningChildReviewLineage {
  return typeof value === 'object' && value !== null && reports.has(value);
}
