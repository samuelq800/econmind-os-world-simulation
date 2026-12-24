import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import {
  renderContinuousEpochReview,
  readPinnedSources,
} from './continuous-epoch-owner-renderer.mjs';
const sources = readPinnedSources(
  fileURLToPath(new URL('../../../', import.meta.url)),
);
test('exact source pins and fail-closed review envelope', () => {
  const r = renderContinuousEpochReview(sources);
  assert.equal(r.canInstall, false);
  assert.equal(r.canStart, false);
  assert.match(
    r.sql,
    /begin;\ndo \$review\$ begin raise exception 'CONTINUOUS_EPOCH_REVIEW_ONLY'/,
  );
  assert.match(r.sql, /rollback;\n$/);
  for (const k of Object.keys(sources))
    assert.throws(
      () => renderContinuousEpochReview({ ...sources, [k]: sources[k] + '\n' }),
      /EXACT_SOURCE_DIGEST_REQUIRED/,
    );
});
test('epoch and authority binding spans clock, ticket, state and actual handoff', () => {
  const { sql } = renderContinuousEpochReview(sources);
  assert.match(sql, /fence bigint not null check\(fence>0\)/);
  assert.match(sql, /preopen_epoch bigint not null check\(preopen_epoch>0\)/);
  assert.match(sql, /b.fence<>t.preopen_epoch/);
  assert.match(
    sql,
    /inspect_continuous_preopen_epoch_predecessor\(p_world,t.preopen_ref,t.preopen_epoch,p_lock\)/,
  );
  assert.match(
    sql,
    /pred->>'authorityEpoch' is distinct from t.preopen_epoch::text/,
  );
  assert.match(sql, /pred->'ticket'->>'authority_until'/);
  assert.match(sql, /l.fencing_token<>t.preopen_epoch/);
  assert.match(
    sql,
    /consume_continuous_preopen_epoch_predecessor\(p_world,t.preopen_ref,t.preopen_epoch,t.preopen_binding_sha256,p_receipt\)/,
  );
  assert.doesNotMatch(
    sql,
    /inspect_continuous_preopen_predecessor\(|consume_continuous_preopen_predecessor\(|fencing_token<>1|check\(fence=1\)/,
  );
  assert.match(sql, /s.xmin=tx and c.xmin=tx and f.xmin=tx/);
  assert.match(
    sql,
    /grant execute on function world_v2.verify_continuous_epoch_start_receipt\(text,text,bigint,text,text\) to world_v2_preopen_epoch_owner/,
  );
});
