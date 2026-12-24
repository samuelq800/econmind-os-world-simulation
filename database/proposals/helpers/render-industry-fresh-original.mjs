/** Pure source renderer for a separately approved fresh Industry install.
 * No credentials, DB connection, role grants or execution. Exact original and
 * independently reviewed #270 bytes required. Keep compact custody separate. */
import { createHash } from 'node:crypto';
const sha = (s) => createHash('sha256').update(s).digest('hex');
export const pins = Object.freeze({
  original: '894931c58fdb239cdc7ff3bc5da2cae8f5b9ee1db29e576b80eef656849e9972',
  adapter: '5f511eca7a40bd9b08fb5dd042220fc97738e94ebf7479b57084baa02642bfd9',
  compact: '8b692226fdb7c2e288fe8d28b3eec4f3dc8a68acead5691c8e3dcb5f0db448e4',
});
const name = 'world_v2.register_postwar_industry_originals';
const begin = 'create function ' + name + '(';
const replacement = 'create or replace function ' + name + '(';
const owner =
  'alter function ' +
  name +
  '(text,text,text,jsonb)owner to world_v2_industry_source_owner;';
function unique(s, t) {
  const i = s.indexOf(t);
  if (i < 0 || s.indexOf(t, i + t.length) !== -1)
    throw Error('INDUSTRY_FRESH_UNIQUE_ANCHOR_REQUIRED');
  return i;
}
export function renderFreshOriginal({ original, adapter, compact }) {
  for (const [key, value] of Object.entries({ original, adapter, compact })) {
    if (typeof value !== 'string' || sha(value) !== pins[key])
      throw Error('INDUSTRY_FRESH_EXACT_' + key.toUpperCase());
  }
  const start = unique(original, begin),
    end = unique(original, owner),
    a = unique(adapter, replacement);
  if (
    start >= end ||
    !original.slice(start, end).endsWith('end;$$;\n') ||
    !adapter.endsWith('end;$$;\n')
  )
    throw Error('INDUSTRY_FRESH_BODY_BOUNDARY');
  // The reviewed adapter's body is unchanged, but fresh DDL retains CREATE
  // (not CREATE OR REPLACE) so it refuses an already-installed owner function.
  const body = begin + adapter.slice(a + replacement.length);
  const originalSql = original.slice(0, start) + body + original.slice(end);
  return {
    originalSql,
    originalSha256: sha(originalSql),
    compactSha256: sha(compact),
    replacedOldBodySha256: sha(original.slice(start, end)),
    replacementBodySha256: sha(body),
  };
}
