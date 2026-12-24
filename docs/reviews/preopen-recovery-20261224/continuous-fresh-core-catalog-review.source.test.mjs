import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  reviewFreshContinuousCore,
  reviewFreshContinuousFoundationCatalog,
} from './continuous-fresh-core-catalog-review.mjs';
const root = new URL('../../../', import.meta.url);
const filenames = {
  clock: 'database/proposals/season1-runtime-clock-start.sql',
  owner: 'database/proposals/continuous-owner/registered-continuous-owner.sql',
  callback:
    'docs/reviews/preopen-recovery-20261224/continuous-epoch-start-receipt-review.sql',
  clockHead: 'database/proposals/season1-runtime-clock-continuous.sql',
  host: 'database/proposals/continuous-owner/registered-host-attestation.sql',
  due: 'database/proposals/continuous-owner/registered-due-receipt.sql',
  domain: 'database/proposals/continuous-owner/registered-domain-coverage.sql',
};
const sources = Object.fromEntries(
  Object.entries(filenames).map(([k, v]) => [
    k,
    readFileSync(new URL(v, root), 'utf8'),
  ]),
);
test('catalog exact source, read only and never installation/START authority', () => {
  const p = reviewFreshContinuousCore(sources);
  assert.equal(p.tables.length, 15);
  assert.equal(Object.keys(p.functions).length, 24);
  assert.equal(p.canInstall, false);
  assert.equal(p.canStart, false);
  for (const k of Object.keys(sources))
    assert.throws(
      () => reviewFreshContinuousCore({ ...sources, [k]: sources[k] + ' ' }),
      /EXACT_SOURCE_DIGEST/,
    );
  assert.throws(
    () => reviewFreshContinuousCore({ ...sources, extra: 'x' }),
    /EXACT_SOURCE_SET/,
  );
  for (const q of [p.preflight, p.postflight]) {
    assert.match(q, /READ ONLY/);
    assert.match(q, /ROLLBACK;/);
    assert.doesNotMatch(q, /CREATE TABLE|INSERT INTO/i);
  }
  assert.match(p.preflight, /epoch_bridge_present/);
  assert.match(p.postflight, /all_empty/);
});

test('fresh foundation adds the pinned original schedule custody and final replacement clock function', () => {
  const schedule = readFileSync(
    new URL(
      'database/proposals/continuous-owner/industry-schedule-registration.sql',
      root,
    ),
    'utf8',
  );
  const core = reviewFreshContinuousCore(sources);
  const p = reviewFreshContinuousFoundationCatalog({ ...sources, schedule });
  assert.equal(p.tables.length, 17);
  assert.equal(Object.keys(p.functions).length, 27);
  assert.notEqual(
    core.functions['private.season1_runtime_clock_current(text)'],
    p.functions['private.season1_runtime_clock_current(text)'],
  );
  assert.equal(p.canInstall, false);
  assert.equal(p.canStart, false);
  assert.throws(
    () =>
      reviewFreshContinuousFoundationCatalog({
        ...sources,
        schedule: schedule + ' ',
      }),
    /EXACT_SOURCE_DIGEST/,
  );
});
