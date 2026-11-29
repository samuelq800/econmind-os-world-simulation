import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { prepareRegistrationBatch } from '../../scripts/prepare-season1-registration-batch.mjs';

const plan = {
  schema: 'SEASON1_COUNTRY_ALLOCATION_PLAN_V1',
  first: [{ teamId: 'synthetic-a', countryCode: '01' }],
  second: [
    { teamId: 'synthetic-b', countryCode: '02' },
    { teamId: 'synthetic-c', countryCode: '03' },
  ],
  protectedCountryCodes: ['09'],
  batchId: 'synthetic',
};
const source = Buffer.from(JSON.stringify(plan, null, 2));
const digest = createHash('sha256').update(source).digest('hex');

test('full release preserves the approved bytes and a canary selects only exact approved rows', () => {
  assert.deepEqual(prepareRegistrationBatch(source, digest, []), source);
  const canary = JSON.parse(prepareRegistrationBatch(source, digest, [3, 1]));
  assert.deepEqual(canary, { ...plan, second: [plan.second[1]] });
});

test('refuses an altered mapping even with the old batch ID and refuses invalid positions', () => {
  const changed = Buffer.from(
    JSON.stringify({
      ...plan,
      first: [{ ...plan.first[0], countryCode: '07' }],
    }),
  );
  assert.throws(
    () => prepareRegistrationBatch(changed, digest, [1]),
    /DIGEST_MISMATCH/,
  );
  for (const positions of [[0], [4], [1, 1], [1.5]]) {
    assert.throws(
      () => prepareRegistrationBatch(source, digest, positions),
      /INVALID_CANARY/,
    );
  }
});
