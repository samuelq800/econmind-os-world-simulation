import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  renderContinuousEpochFoundationReview,
  readFoundationSources,
  reviewEnvelope,
} from './continuous-epoch-foundation-renderer.mjs';
const sources = readFoundationSources(
  fileURLToPath(new URL('../../../', import.meta.url)),
);
test('fresh review foundation pins all five independent original sources, never executes', () => {
  const r = renderContinuousEpochFoundationReview(sources);
  assert.equal(r.canInstall, false);
  assert.equal(r.canStart, false);
  assert.equal(r.permitsHostBinding, false);
  assert.equal(r.permitsDuePublication, false);
  assert.ok(r.sql.includes(reviewEnvelope));
  assert.ok(r.sql.endsWith('\nrollback;\n'));
  for (const k of Object.keys(sources.parts))
    assert.throws(
      () =>
        renderContinuousEpochFoundationReview({
          ...sources,
          parts: { ...sources.parts, [k]: sources.parts[k] + '\n' },
        }),
      /EXACT_FOUNDATION_SOURCE_REQUIRED/,
    );
  for (const n of [
    'private.season1_runtime_clock_binding',
    'private.season1_continuous_ticket',
    'private.season1_continuous_host_release',
    'private.season1_runtime_due_fact',
    'private.season1_continuous_domain_family',
    'private.season1_runtime_schedule_intent',
  ])
    assert.ok(r.tables.includes(n), n);
  for (const n of [
    'public.start_world_season1_runtime',
    'world_v2.assert_continuous_registered_host',
    'world_v2.assert_continuous_due_consumer_ownership',
    'world_v2.register_next_continuous_industry_schedule',
  ])
    assert.ok(r.functions.includes(n), n);
  assert.match(r.sql, /CONTINUOUS_FOUNDATION_FRESH_CATALOG_REQUIRED/);
  assert.ok(
    !r.functions.includes('world_v2.inspect_continuous_preopen_predecessor'),
  );
  assert.ok(!r.functions.includes('world_v2.stage_continuous_due_intent'));
  assert.equal(r.missingPrerequisites.length, 4);
});
