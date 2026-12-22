import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
import { describe, expect, it } from 'vitest';
import {
  SEASON1_SIMULATION_IMPORT_SIGNATURE_DOMAIN,
  SEASON1_SIMULATION_WORLD,
  verifySeason1SimulationPermitForEnrollment,
} from '../../apps/world-worker/src/admission/season1-opening-simulation-import.js';

const hash = (bytes: string) =>
  createHash('sha256').update(bytes).digest('hex');

function fixture() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const release = {
    schemaVersion: 'season1-simulation-release-v1',
    purpose: 'IMPORT_SEASON1_SIMULATION_SOURCE_ONLY',
    worldId: SEASON1_SIMULATION_WORLD,
    seedId: 'SEED_POSTWAR_GCU_OPENING_20261029_V1',
    seedFingerprint:
      'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
    conversionManifestSha256:
      '06dbb3b13868528689be1a1918b68fd5f51eacb85697c204cfbb9eea522219b4',
    dataSha256:
      '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
    targetSha256: hash('fixture target'),
    publisherRole: 'fixture_publisher',
    readerRole: 'fixture_reader',
    commit: '1'.repeat(40),
    projectRef: 'isolated',
    registeredNode: 'fixture-node',
    buildRef: 'fixture-build',
    rollbackRef: 'fixture-rollback',
  };
  const releaseManifest = canonicalSerialize(release);
  const expected = {
    ...Object.fromEntries(
      [
        'purpose',
        'worldId',
        'seedId',
        'seedFingerprint',
        'conversionManifestSha256',
        'dataSha256',
        'targetSha256',
        'publisherRole',
        'readerRole',
      ].map((field) => [field, release[field as keyof typeof release]]),
    ),
    schemaVersion: 'season1-simulation-import-authorization-v1',
    keyId: 'fixture-issuer',
    ownerIdentity: 'fixture-owner',
    reference: 'FIXTURE_BATCH',
    releaseManifestSha256: hash(releaseManifest),
    issuedAtReal: '2026-12-09T00:00:00.000Z',
    expiresAtReal: '2026-12-09T00:01:00.000Z',
  };
  const permit = (changes: Record<string, unknown> = {}) => {
    const canonical_authorization = canonicalSerialize({
      ...expected,
      ...changes,
    });
    return {
      canonical_authorization,
      signature_base64url: sign(
        null,
        Buffer.from(
          SEASON1_SIMULATION_IMPORT_SIGNATURE_DOMAIN + canonical_authorization,
        ),
        privateKey,
      ).toString('base64url'),
    };
  };
  return {
    permit,
    expected,
    input: {
      reference: 'FIXTURE_BATCH',
      releaseManifest,
      trustedKeys: new Map([
        ['fixture-issuer', { ownerIdentity: 'fixture-owner', publicKey }],
      ]),
      observedAt: '2026-12-09T00:00:30.000Z',
      permit: permit(),
    },
  };
}

describe('offline Season 1 permit enrollment check', () => {
  it('returns only the exact verified release and permit bindings', () => {
    const { input, expected } = fixture();
    expect(verifySeason1SimulationPermitForEnrollment(input)).toEqual({
      reference: input.reference,
      releaseManifestSha256: expected.releaseManifestSha256,
      targetSha256: expected.targetSha256,
      canonicalAuthorizationSha256: hash(input.permit.canonical_authorization),
      issuedAt: expected.issuedAtReal,
      expiresAt: expected.expiresAtReal,
    });
  });

  it.each([
    ['targetSha256', hash('wrong target')],
    ['reference', 'OTHER_BATCH'],
    ['worldId', 'OTHER_WORLD'],
    ['releaseManifestSha256', hash('unapproved release')],
    ['readerRole', 'different_reader'],
    ['ownerIdentity', 'untrusted_owner'],
  ])('rejects a valid signature over the wrong %s', (key, value) => {
    const { input, permit } = fixture();
    expect(() =>
      verifySeason1SimulationPermitForEnrollment({
        ...input,
        permit: permit({ [key]: value }),
      }),
    ).toThrow('SEASON1_SIMULATION_PERMIT_INVALID');
  });

  it('rejects signature substitution and permits observed outside their validity interval', () => {
    const { input, permit, expected } = fixture();
    expect(() =>
      verifySeason1SimulationPermitForEnrollment({
        ...input,
        permit: {
          ...input.permit,
          signature_base64url: permit({ reference: 'OTHER_BATCH' })
            .signature_base64url,
        },
      }),
    ).toThrow('SEASON1_SIMULATION_PERMIT_INVALID');
    for (const observedAt of [
      '2026-12-08T23:59:59.999Z',
      expected.expiresAtReal,
    ]) {
      expect(() =>
        verifySeason1SimulationPermitForEnrollment({ ...input, observedAt }),
      ).toThrow('SEASON1_SIMULATION_PERMIT_OUTSIDE_WINDOW');
    }
  });
});
