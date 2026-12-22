import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createBeneficialRentDueFrontier as create } from '../../database/proposals/helpers/select-beneficial-rent-due-frontier.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const a = 'sha256:' + 'a'.repeat(64),
  b = 'sha256:' + 'b'.repeat(64);
const manifest = JSON.stringify({
  schemaVersion: 'opening-beneficial-rent-compact-index-v1',
  worldId: 'WORLD_FIXTURE',
  seedId: 'SEED_FIXTURE',
  countryRows: [
    ['COUNTRY_A', 'SOURCE_A', a, 'BATCH_A', a, 'a'.repeat(64)],
    ['COUNTRY_B', 'SOURCE_B', b, 'BATCH_B', b, 'b'.repeat(64)],
  ],
  leaseRows: [
    ['COUNTRY_A', 'LEASE_A', '1', '301', '100', a],
    ['COUNTRY_B', 'LEASE_B', '101', '301', '100', b],
  ],
});
const frontier = create(manifest, sha(manifest));
const select = (simTime, committedPeriods = []) =>
  frontier.select({ simTime, committedPeriods });
const A = (i) => ({
  countryId: 'COUNTRY_A',
  leaseId: 'LEASE_A',
  genesisReceiptFingerprint: a,
  periodIndex: String(i),
});
const B = (i) => ({
  countryId: 'COUNTRY_B',
  leaseId: 'LEASE_B',
  genesisReceiptFingerprint: b,
  periodIndex: String(i),
});
test('only earliest cohort; zero-based, exact Core key, no premature or future preload', () => {
  const first = select('100');
  assert.equal(first.state, 'FUTURE');
  assert.equal(first.nextDueSimTime, '101');
  assert.equal(first.candidates.length, 1);
  const due = select('101');
  assert.equal(due.state, 'DUE');
  assert.deepEqual(due.candidates, first.candidates);
  const logical = sha(
    'SHA-256\n' +
      JSON.stringify({ leaseId: 'LEASE_A', periodIndex: '0', receipt: a }),
  )
    .slice(0, 48)
    .toUpperCase();
  assert.equal(due.candidates[0].idempotencyKey, 'BENEFICIAL_RENT_' + logical);
  const same = select('201', [A(0)]);
  assert.equal(same.candidates.length, 2);
  assert.equal(same.nextDueSimTime, '201');
  const pending = select('201', [A(0), A(1)]);
  assert.equal(pending.candidates.length, 1);
  assert.equal(pending.candidates[0].leaseId, 'LEASE_B');
  assert.equal(
    select('301', [A(0), A(1), A(2), B(0), B(1)]).state,
    'EXHAUSTED',
  );
});
test('reject incorrect manifest, duplicate/gap/future/unknown witness', () => {
  assert.throws(() => create(manifest, 'f'.repeat(64)), /MANIFEST_HASH/);
  assert.throws(() => select('101', [A(0), A(0)]), /REPLAY_DUPLICATE/);
  assert.throws(() => select('301', [A(1)]), /REPLAY_PREFIX/);
  assert.throws(() => select('100', [A(0)]), /REPLAY_TIME/);
  assert.throws(
    () => select('201', [{ ...A(0), genesisReceiptFingerprint: b }]),
    /REPLAY_SCOPE/,
  );
});
test('bounded paid-count cursor requires full exact independently replayed counts', () => {
  const counts = [
    { ...A(0), paidPeriodCount: '1' },
    { ...B(0), paidPeriodCount: '0' },
  ];
  const read = (sqlCounts, coreReplayCounts = counts) =>
    frontier.selectFromVerifiedCounts({
      simTime: '201',
      sqlCounts,
      coreReplayCounts,
    });
  assert.deepEqual(read(counts), select('201', [A(0)]));
  assert.throws(() => read(counts.slice(0, 1)), /COUNT_COVERAGE/);
  assert.throws(
    () => read([{ ...counts[0], paidPeriodCount: '2' }, counts[1]]),
    /COUNT_REPLAY_MISMATCH/,
  );
  assert.throws(() => read([counts[0], counts[0]]), /COUNT_SCOPE/);
  assert.throws(
    () =>
      frontier.selectFromVerifiedCounts({
        simTime: '100',
        sqlCounts: counts,
        coreReplayCounts: counts,
      }),
    /REPLAY_TIME/,
  );
});
