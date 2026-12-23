import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  renderFreshOriginal,
  pins,
} from '../../database/proposals/helpers/render-industry-fresh-original.mjs';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const files = {
  original: '../../database/proposals/postwar-industry-production-source.sql',
  adapter:
    '../../database/proposals/industry-chunked-opening/industry-chunked-register-adapter.sql',
  compact:
    '../../database/proposals/industry-chunked-opening/industry-compact-opening-custody.sql',
};
const input = Object.fromEntries(
  await Promise.all(
    Object.entries(files).map(async ([k, v]) => [
      k,
      await readFile(new URL(v, import.meta.url), 'utf8'),
    ]),
  ),
);

const name = 'world_v2.register_postwar_industry_originals';
const start = 'create function ' + name + '(',
  end =
    'alter function ' +
    name +
    '(text,text,text,jsonb)owner to world_v2_industry_source_owner;';
test('replaces only exact registrar before original owner transfer and ACL sequence', () => {
  const p = renderFreshOriginal(input);
  const s = input.original.indexOf(start),
    e = input.original.indexOf(end),
    s2 = p.originalSql.indexOf(start),
    e2 = p.originalSql.indexOf(end);
  assert.equal(p.originalSql.slice(0, s2), input.original.slice(0, s));
  assert.equal(p.originalSql.slice(e2), input.original.slice(e));
  assert.equal(
    p.originalSql.slice(s2 + start.length, e2),
    input.adapter.split('create or replace function ' + name + '(')[1],
  );
  assert.ok(
    !p.originalSql.includes('create or replace function ' + name + '('),
  );
  assert.equal(p.originalSha256, sha(p.originalSql));
  assert.equal(p.compactSha256, pins.compact);
  console.log(
    JSON.stringify({
      originalSha256: p.originalSha256,
      replacedOldBodySha256: p.replacedOldBodySha256,
      replacementBodySha256: p.replacementBodySha256,
      originalBytes: Buffer.byteLength(p.originalSql),
    }),
  );
});
for (const k of Object.keys(pins))
  test('rejects drift in ' + k, () =>
    assert.throws(
      () => renderFreshOriginal({ ...input, [k]: input[k] + '\n' }),
      new RegExp('EXACT_' + k.toUpperCase()),
    ),
  );
test('no missing compact source accepted', () =>
  assert.throws(
    () => renderFreshOriginal({ ...input, compact: undefined }),
    /EXACT_COMPACT/,
  ));

import {
  classifyDeltaTransaction,
  createUnapprovedSchemaDeltaPlan,
} from '../../tools/office-connection/postwar-schema-delta.mjs';
const readback = await readFile(
  new URL(
    '../../database/proposals/industry-chunked-opening/industry-fresh-catalog-readback-review.sql',
    import.meta.url,
  ),
  'utf8',
);
for (const [n, sql] of [
  ['compact', input.compact],
  ['adapter', input.adapter],
  ['fresh composed', renderFreshOriginal(input).originalSql],
  ['fresh catalog readback', readback],
])
  test('ordinary classifier refuses exact ' + n, () =>
    assert.throws(
      () => classifyDeltaTransaction(Buffer.from(sql)),
      /CHUNKED_OPENING_REQUIRES_PROTECTED_SOURCE_INSTALLER/,
    ),
  );
for (const name of [
  'industry-compact-opening-custody.sql',
  'industry-chunked-register-adapter.sql',
  'industry-fresh-catalog-readback-review.sql',
])
  test(
    'ordinary planner refuses protected Industry path even for changed bytes ' +
      name,
    () =>
      assert.throws(
        () =>
          createUnapprovedSchemaDeltaPlan(
            {
              manifest: {
                production_publisher: 'main-site-release-chain',
                migrations: [],
              },
              pins: {
                sourceCommit: 'a'.repeat(40),
                installationAllowed: false,
                proposals: [
                  {
                    id: 'industry-review',
                    disposition: 'INCLUDED',
                    path: 'database/proposals/industry-chunked-opening/' + name,
                  },
                ],
              },
            },
            new Map(),
          ),
        /CHUNKED_OPENING_REQUIRES_PROTECTED_SOURCE_INSTALLER/,
      ),
  );
test('ordinary harmless additive SQL unchanged', () =>
  assert.equal(
    classifyDeltaTransaction(Buffer.from('create table fixture (id int);'))
      .sourceEnvelope,
    'WRAPPED_SINGLE_TRANSACTION',
  ));
