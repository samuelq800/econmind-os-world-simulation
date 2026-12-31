import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewCompactionFoundation } from './continuous-compaction-foundation-review.mjs';
import { resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
const fixture = process.env.COMPACTION_FIXTURE_DIR;
const root = fixture || fileURLToPath(new URL('../../../', import.meta.url));
const read = (o) =>
  Object.fromEntries(
    Object.entries(o).map(([k, v]) => [
      k,
      readFileSync(resolve(root, fixture ? basename(v) : v), 'utf8'),
    ]),
  );
const f = read({
  clock: 'database/proposals/season1-runtime-clock-start.sql',
  owner: 'database/proposals/continuous-owner/registered-continuous-owner.sql',
  callback:
    'docs/reviews/preopen-recovery-20261224/continuous-epoch-start-receipt-review.sql',
  clockHead: 'database/proposals/season1-runtime-clock-continuous.sql',
  host: 'database/proposals/continuous-owner/registered-host-attestation.sql',
  due: 'database/proposals/continuous-owner/registered-due-receipt.sql',
  domain: 'database/proposals/continuous-owner/registered-domain-coverage.sql',
  schedule:
    'database/proposals/continuous-owner/industry-schedule-registration.sql',
});
const c = read({
  sql: 'database/proposals/continuous-owner/completed-schedule-compaction-review.sql',
  consumer:
    'apps/world-api/src/runtime/registered-continuous-schedule-compaction-review.ts',
  clock: 'apps/world-api/src/runtime/registered-continuous-clock.ts',
});
test('exact 17/27 foundation plus separate guarded compaction becomes 19/29, with two explicit replacements', () => {
  const p = reviewCompactionFoundation(f, c);
  assert.equal(p.tables.length, 19);
  assert.equal(Object.keys(p.functions).length, 29);
  assert.deepEqual(p.replaced, [
    'private.season1_runtime_clock_current(text)',
    'world_v2.register_next_continuous_industry_schedule(text,text,bigint,text)',
  ]);
  assert.equal(p.canInstall, false);
  assert.equal(p.canStart, false);
  assert.equal(p.canCompact, false);
  for (const k of Object.keys(c))
    assert.throws(
      () => reviewCompactionFoundation(f, { ...c, [k]: c[k] + ' ' }),
      /EXACT_COMPACTION_SOURCE_REQUIRED/,
    );
  assert.match(p.postflight, /READ ONLY/);
  assert.doesNotMatch(p.postflight, /CREATE TABLE|INSERT INTO/i);
});

test('the manual cutoff preserves the pre-cutoff compaction catalog and readback', () => {
  // Captured from 23e9079c with its own pinned clock. A new clock may
  // change its source identity, never the independently reviewed contract.
  const { pins, ...contract } = reviewCompactionFoundation(f, c);
  assert.equal(
    pins.clock,
    'cc7f6fc5d5a7942b714da7e890eb5a07f26797a84fcfcc2458aaea35a4bfb4b4',
  );
  assert.equal(
    createHash('sha256').update(JSON.stringify(contract)).digest('hex'),
    'be944b05d73067489be78e67cb211a0c254651dfd83903b11fecb5b520d63b22',
  );
  assert.equal(
    createHash('sha256').update(contract.postflight).digest('hex'),
    'd612e74eaead87acff1cf38ff9584f2529e7987838723fb88f1207c49d55128a',
  );
});
