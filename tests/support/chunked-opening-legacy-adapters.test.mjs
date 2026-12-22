import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { renderLegacyChunkedAdapter as adapt } from '../../database/proposals/helpers/render-legacy-chunked-adapters.mjs';
const sha = (b) => createHash('sha256').update(b).digest('hex'),
  go = (kind, body) =>
    adapt({ kind, body, reviewedOriginalBodySha256: sha(body) });
test('finance and social preserve exact inline body and following business checks', () => {
  const pairs = [
    [
      'finance-policy',
      " select (x->>'canonicalPayload')::jsonb into strict financial",
      " if p->>'governmentEntityId'",
    ],
    [
      'social-single',
      ' select count(*),jsonb_agg(x)->0 into c,o',
      ' insert into world_v2.social_operating_source_registration',
    ],
    [
      'social-world',
      ' select count(*),jsonb_agg(x)->0 into c,o',
      ' if jsonb_typeof(countries)',
    ],
  ];
  for (const [kind, start, end] of pairs) {
    const body =
      'BEGIN; original role check;\n' +
      start +
      ' legacy extraction;\n' +
      end +
      ' business check; END;';
    const out = go(kind, body);
    assert.ok(out.startsWith('BEGIN; original role check;'));
    assert.ok(out.includes("IF s.payload_storage='CHUNKED'"));
    assert.ok(
      out.includes('ELSE\n' + start + ' legacy extraction;\n END IF;\n' + end),
    );
    assert.ok(out.endsWith(' business check; END;'));
  }
});
test('inventory only replaces original batch predicate and keeps other validation', () => {
  const old =
    "or exists (select 1 from world_v2.opening_seed s, lateral jsonb_array_elements(s.canonical_payload::jsonb->'inventoryEntries') e\n      where s.world_id = row_value.world_id and e->'account'->>'batchId' = output_account->>'batchId')";
  assert.equal(
    go('inventory', 'original condition ' + old + ' then reject'),
    "original condition or world_v2.opening_inventory_batch_exists_v2(row_value.world_id,output_account->>'batchId') then reject",
  );
});
test('wrong original digest, missing/duplicate anchors and unsupported kind reject', () => {
  assert.throws(
    () =>
      adapt({
        kind: 'inventory',
        body: 'x',
        reviewedOriginalBodySha256: '0'.repeat(64),
      }),
    /SOURCE_DIGEST/,
  );
  assert.throws(() => go('inventory', 'some other body'), /SOURCE_ANCHOR/);
  assert.throws(
    () =>
      go(
        'social-world',
        ' select count(*),jsonb_agg(x)->0 into c,o\n select count(*),jsonb_agg(x)->0 into c,o\n if jsonb_typeof(countries)',
      ),
    /SOURCE_ANCHOR/,
  );
  assert.throws(() => go('bad', 'x'), /KIND_UNSUPPORTED/);
});
