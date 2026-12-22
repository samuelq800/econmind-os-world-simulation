/** Server-only immutable opening-seed reader. Never exposes raw seed to HTTP.
 * Uses bounded DB queries and streams both source digests before rehydrating. */
import { createHash } from 'node:crypto';
import type { SqlExecutor } from './sql-database.js';

const SHA = /^[a-f0-9]{64}$/u;
type SeedIdentity = Readonly<{
  worldId: string;
  seedFingerprint: string;
  replayBinding: string;
}>;
type ChunkSpec = readonly [number, number, string];
interface ManifestRow {
  world_id: string;
  seed_fingerprint: string;
  canonical_sha256: string;
  canonical_bytes: string | number;
  chunk_count: string | number;
  replay_sha256: string;
  expected_chunks: unknown;
  actual_count: string | number;
}
interface ChunkRow {
  ordinal: number;
  content: Buffer;
  chunk_sha256: string;
}

/** Existing caller must already have authorized seed identity. Manifest and
 * chunk ACL remain separate, no SECURITY DEFINER escalation here. */
function fail(): never {
  throw new Error('CHUNKED_OPENING_SEED_INVALID');
}
export async function readChunkedOpeningSeed(
  executor: SqlExecutor,
  expected: SeedIdentity,
): Promise<string> {
  const result = await executor.query<ManifestRow>(
    `select m.world_id,m.seed_fingerprint,m.canonical_sha256,m.canonical_bytes::text,
      m.chunk_count,m.replay_sha256,m.expected_chunks,
      (select count(*)::text from world_v2.opening_seed_payload_chunk c where c.world_id=m.world_id) actual_count
      from world_v2.opening_seed_payload_manifest m join world_v2.opening_seed s
      using(world_id,seed_fingerprint)
      where m.world_id=$1 and m.seed_fingerprint=$2
        and s.payload_storage='CHUNKED' and s.canonical_payload is null`,
    [expected.worldId, expected.seedFingerprint],
  );
  const m = result.rows[0];
  if (
    result.rows.length !== 1 ||
    !m ||
    m.world_id !== expected.worldId ||
    m.seed_fingerprint !== expected.seedFingerprint ||
    !SHA.test(m.canonical_sha256) ||
    !SHA.test(m.replay_sha256) ||
    createHash('sha256').update(expected.replayBinding).digest('hex') !==
      m.replay_sha256
  )
    fail();
  const length = Number(m.canonical_bytes),
    count = Number(m.chunk_count);
  if (
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > 256 * 1024 * 1024 ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    count > 128 ||
    Number(m.actual_count) !== count ||
    !Array.isArray(m.expected_chunks) ||
    m.expected_chunks.length !== count
  )
    fail();
  const specs: ChunkSpec[] = [];
  for (const [i, spec] of m.expected_chunks.entries()) {
    if (
      !Array.isArray(spec) ||
      spec.length !== 3 ||
      spec[0] !== i ||
      !Number.isSafeInteger(spec[1]) ||
      spec[1] < 1 ||
      spec[1] > 2 * 1024 * 1024 ||
      typeof spec[2] !== 'string' ||
      !SHA.test(spec[2])
    )
      fail();
    specs.push(spec as unknown as ChunkSpec);
  }
  // Query one bounded piece per round trip. No whole-seed SQL aggregate.
  const canonical = createHash('sha256'),
    fingerprint = createHash('sha256').update('SHA-256\n');
  const parts: Buffer[] = [];
  let bytes = 0;
  for (const [ordinal, size, digest] of specs) {
    const raw = await executor.query<ChunkRow>(
      'select ordinal,content,chunk_sha256 from world_v2.opening_seed_payload_chunk where world_id=$1 and ordinal=$2',
      [expected.worldId, ordinal],
    );
    const c = raw.rows[0];
    if (
      raw.rows.length !== 1 ||
      !c ||
      c.ordinal !== ordinal ||
      !Buffer.isBuffer(c.content) ||
      c.content.length !== size ||
      c.chunk_sha256 !== digest ||
      createHash('sha256').update(c.content).digest('hex') !== digest
    )
      fail();
    canonical.update(c.content);
    fingerprint.update(c.content);
    parts.push(c.content);
    bytes += c.content.length;
  }
  if (
    bytes !== length ||
    canonical.digest('hex') !== m.canonical_sha256 ||
    'sha256:' + fingerprint.digest('hex') !== expected.seedFingerprint
  )
    fail();
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      Buffer.concat(parts, bytes),
    );
  } catch {
    return fail();
  }
}

/** Preserve the exact inline route. Only an explicit NULL can request CHUNKED
 * lookup, and absent/invalid manifests fail closed. */
export async function resolveOpeningSeedCanonicalPayload(
  executor: SqlExecutor,
  expected: SeedIdentity,
  inline: unknown,
): Promise<string> {
  if (typeof inline === 'string' && inline.length > 0) return inline;
  if (inline === null) return readChunkedOpeningSeed(executor, expected);
  return fail();
}
