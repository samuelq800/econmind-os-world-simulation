import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  readChunkedOpeningSeed,
  resolveOpeningSeedCanonicalPayload,
} from '../../apps/world-worker/src/persistence/read-chunked-opening-seed.ts';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const text = '{"emoji":"🐉","unicode":"世界"}';
const raw = Buffer.from(text);
const replay = '{"modelVersion":"fixture"}';
const seedFingerprint =
  'sha256:' + sha(Buffer.concat([Buffer.from('SHA-256\n'), raw]));
const identity = { worldId: 'FIXTURE', seedFingerprint, replayBinding: replay };
const parts = [raw.subarray(0, 11), raw.subarray(11, 14), raw.subarray(14)];
const specs = parts.map((b, i) => [i, b.length, sha(b)]);
function db({
  bad = false,
  extra = false,
  wrongMode = false,
  wrongReplay = false,
  expectedSpec = false,
} = {}) {
  const queries = [];
  return {
    queries,
    async query(sql, params) {
      queries.push(sql);
      if (sql.includes('opening_seed_payload_manifest')) {
        if (wrongMode) return { rows: [], rowCount: 0 };
        return {
          rows: [
            {
              world_id: 'FIXTURE',
              seed_fingerprint: seedFingerprint,
              canonical_sha256: sha(raw),
              canonical_bytes: String(raw.length),
              chunk_count: parts.length,
              replay_sha256: wrongReplay ? '0'.repeat(64) : sha(replay),
              expected_chunks: expectedSpec
                ? [[0, 1, '0'.repeat(64)], ...specs.slice(1)]
                : specs,
              actual_count: extra ? parts.length + 1 : parts.length,
            },
          ],
          rowCount: 1,
        };
      }
      const i = params[1],
        content = Buffer.from(parts[i]);
      if (bad && i === 1) content[0] ^= 1;
      return {
        rows: [{ ordinal: i, content, chunk_sha256: sha(content) }],
        rowCount: 1,
      };
    },
  };
}
test('split UTF8 bytes are reassembled exactly, bounded ordinal queries', async () => {
  const d = db();
  assert.equal(await readChunkedOpeningSeed(d, identity), text);
  assert.equal(d.queries.length, parts.length + 1);
  assert.ok(d.queries.every((q) => !q.includes('string_agg')));
});
test('tampered chunk rejected even with recalculated local digest', async () =>
  assert.rejects(
    readChunkedOpeningSeed(db({ bad: true }), identity),
    /CHUNKED_OPENING_SEED_INVALID/,
  ));
test('missing/extra set, absent chunk mode, replay, pin mismatch all rejected', async () => {
  for (const opts of [
    { extra: true },
    { wrongMode: true },
    { wrongReplay: true },
    { expectedSpec: true },
  ])
    await assert.rejects(
      readChunkedOpeningSeed(db(opts), identity),
      /CHUNKED_OPENING_SEED_INVALID/,
    );
});

test('legacy inline needs no additional SQL; only explicit null may load CHUNKED', async () => {
  const noQuery = {
    async query() {
      throw Error('inline must not query chunk schema');
    },
  };
  assert.equal(
    await resolveOpeningSeedCanonicalPayload(noQuery, identity, text),
    text,
  );
  await assert.rejects(
    resolveOpeningSeedCanonicalPayload(noQuery, identity, undefined),
    /CHUNKED_OPENING_SEED_INVALID/,
  );
  assert.equal(
    await resolveOpeningSeedCanonicalPayload(db(), identity, null),
    text,
  );
  await assert.rejects(
    resolveOpeningSeedCanonicalPayload(db({ wrongMode: true }), identity, null),
    /CHUNKED_OPENING_SEED_INVALID/,
  );
  await assert.rejects(
    resolveOpeningSeedCanonicalPayload(db({ bad: true }), identity, null),
    /CHUNKED_OPENING_SEED_INVALID/,
  );
});
