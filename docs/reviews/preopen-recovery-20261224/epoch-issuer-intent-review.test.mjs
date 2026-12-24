import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reviewEpochIntent,
  reviewEpochPrior,
  reviewExpiredAttempt,
} from './epoch-issuer-intent-review.mjs';
const now = Date.parse('2026-12-24T15:00:00.000Z'),
  h = 'a'.repeat(64),
  c = 'b'.repeat(40);
const a = {
  purpose: 'ISSUE_ONE_PREOPEN_EPOCH_NO_START',
  worldId: 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  registrationRef: 'TEST_REG_1',
  holderId: 'TEST_HOLDER_1',
  osCommit: c,
  worldCommit: c,
  imageSha256: h,
  nodeConfigSha256: h,
  hostAttestationSha256: h,
  capacityBindingSha256: h,
  instanceSha256: h,
  priorLoginRunId: '1',
  priorLoginManifestSha256: h,
  expiresAt: '2026-12-24T15:05:00.000Z',
  authorityEpoch: '1',
  authorityUntil: '2026-12-25T01:00:00.000Z',
  priorRegistrationRef: null,
  priorAuthoritySha256: null,
  priorNativeRunId: null,
  priorFence: null,
  expectedCandidateSqlSha256: h,
  priorUnregisteredAttemptRef: null,
  priorUnregisteredAttemptSha256: null,
  priorUnregisteredAttemptRunId: null,
};
const b = {
  ...a,
  registrationRef: 'TEST_REG_2',
  holderId: 'TEST_HOLDER_2',
  authorityEpoch: '2',
  priorRegistrationRef: 'TEST_REG_1',
  priorAuthoritySha256: h,
  priorNativeRunId: '7',
  priorFence: '1',
};
const prior = {
  authorityEpoch: '1',
  authoritySha256: h,
  fencingToken: '1',
  nativeRunId: '7',
  registrationRef: 'TEST_REG_1',
};
test('first no prior, no authorization and deterministic digest', () => {
  const o = reviewEpochPrior(a, null, now);
  assert.equal(o.canIssue, false);
  assert.equal(o.canRegister, false);
  assert.equal(o.canStart, false);
  assert.equal(
    o.intentSha256,
    reviewEpochIntent(Object.fromEntries(Object.entries(a).reverse()), now)
      .intentSha256,
  );
  assert.throws(() => reviewEpochPrior(a, prior, now));
});
test('exact recovery chain binds old native run, ref, digest and fence', () => {
  const o = reviewEpochPrior(b, prior, now);
  assert.notEqual(o.intentSha256, reviewEpochIntent(a, now).intentSha256);
  for (const k of Object.keys(prior)) {
    assert.throws(() => reviewEpochPrior(b, { ...prior, [k]: 'WRONG' }, now));
  }
  assert.throws(() => reviewEpochPrior(b, null, now));
});
test('deny schema extras, invalid epochs, unbounded authority and reused ref', () => {
  for (const p of [
    { authorityEpoch: '0' },
    { authorityEpoch: '02' },
    { authorityEpoch: '9223372036854775808' },
    { priorFence: '2' },
    { priorRegistrationRef: 'TEST_REG_2' },
    { authorityUntil: '2026-12-26T00:00:00.000Z' },
    { expiresAt: '2026-12-24T15:00:00.000Z' },
    { expectedCandidateSqlSha256: '0'.repeat(64) },
    { extra: true },
  ])
    assert.throws(() => reviewEpochIntent({ ...b, ...p }, now));
});
test('every intended approval binding changes digest', () => {
  for (const k of [
    'expectedCandidateSqlSha256',
    'hostAttestationSha256',
    'imageSha256',
    'nodeConfigSha256',
    'priorAuthoritySha256',
  ])
    assert.notEqual(
      reviewEpochIntent({ ...b, [k]: 'c'.repeat(64) }, now).intentSha256,
      reviewEpochIntent(b, now).intentSha256,
    );
});

test('expired unregistered predecessor does not burn next fence, still requires a new exact intent', () => {
  const retry = {
    ...a,
    registrationRef: 'TEST_RETRY_1',
    priorUnregisteredAttemptRef: 'TEST_REG_1',
    priorUnregisteredAttemptSha256: h,
    priorUnregisteredAttemptRunId: '8',
  };
  const attempt = {
    authorityEpoch: '1',
    authoritySha256: h,
    nativeRunId: '8',
    registered: false,
    registrationRef: 'TEST_REG_1',
    validUntil: '2026-12-24T14:59:59.000Z',
  };
  assert.equal(reviewExpiredAttempt(retry, attempt, now).epoch, '1');
  assert.notEqual(
    reviewEpochIntent(retry, now).intentSha256,
    reviewEpochIntent(a, now).intentSha256,
  );
  assert.throws(() =>
    reviewExpiredAttempt(retry, { ...attempt, registered: true }, now),
  );
  assert.throws(() =>
    reviewExpiredAttempt(
      retry,
      { ...attempt, validUntil: '2026-12-24T15:00:01.000Z' },
      now,
    ),
  );
  assert.throws(() =>
    reviewExpiredAttempt(retry, { ...attempt, nativeRunId: '9' }, now),
  );
  assert.throws(() => reviewExpiredAttempt(a, attempt, now));
});
