/** Controlled file-descriptor I/O through the registered startup loader.
 * This is not admitted production seed data or a host-readiness check. */
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { canonicalSerialize } from '@econmind/core';
import { createBeneficialHousingRentChildCoreFixture } from '../support/beneficial-housing-rent-child-test-only.js';
import {
  loadRegisteredNodeStartupArtifacts,
  REGISTERED_NODE_SEED_MAX_BYTES,
} from '../../apps/world-api/src/runtime/registered-node-beneficial-rent-loader.js';

const io = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('node:fs/promises', async (original) => ({
  ...(await original<typeof import('node:fs/promises')>()),
  open: io.open,
}));
afterEach(() => io.open.mockReset());
const path = '/test-only/child.json';
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

function file(
  bytes: Buffer,
  options: {
    size?: number;
    after?: Partial<{
      size: number;
      ino: number;
      dev: number;
      mtimeMs: number;
      ctimeMs: number;
    }>;
    regular?: boolean;
    readLimit?: number;
  } = {},
) {
  const initial = {
    isFile: () => options.regular ?? true,
    size: options.size ?? bytes.length,
    ino: 17,
    dev: 2,
    mtimeMs: 6,
    ctimeMs: 5,
  };
  let cursor = 0;
  const handle = {
    stat: vi
      .fn()
      .mockResolvedValueOnce(initial)
      .mockResolvedValue({ ...initial, ...options.after }),
    read: vi.fn(
      async (
        dest: Buffer,
        offset: number,
        length: number,
        position: number | null,
      ) => {
        expect(position).toBeNull();
        const bytesRead = bytes.copy(
          dest,
          offset,
          cursor,
          cursor + Math.min(length, options.readLimit ?? length),
        );
        cursor += bytesRead;
        return { bytesRead, buffer: dest };
      },
    ),
    close: vi.fn().mockResolvedValue(undefined),
  };
  io.open.mockResolvedValue(handle);
  return handle;
}

const seed = createBeneficialHousingRentChildCoreFixture(1).seed;
const seedBytes = Buffer.from(canonicalSerialize(seed));
const load = (fileSha: string = sha(seedBytes)) =>
  loadRegisteredNodeStartupArtifacts({
    seedPath: path,
    seedFileSha256: fileSha,
    worldId: seed.worldId,
  });

describe('registered artifact stream into one bounded backing buffer', () => {
  it('handles partial reads, hashing exact bytes in order before returning the validated seed', async () => {
    const padded = Buffer.from(canonicalSerialize(seed) + ' '.repeat(65_536));
    const handle = file(padded, { readLimit: 2047 });
    const result = await load(sha(padded));
    expect(result.seed.fingerprint).toBe(seed.fingerprint);
    expect(result.files).toEqual([
      { path, sha256: sha(padded), bytes: padded.length },
    ]);
    expect(io.open).toHaveBeenCalledExactlyOnceWith(path, 'r');
    expect(handle.stat).toHaveBeenCalledTimes(2);
    expect(handle.read.mock.calls.length).toBeGreaterThan(3);
    const dest = handle.read.mock.calls[0]![0];
    expect(dest.length).toBe(padded.length);
    expect(handle.read.mock.calls.every(([destRef]) => destRef === dest)).toBe(
      true,
    );
    expect(handle.read.mock.calls.at(-1)).toEqual([dest, 0, 1, null]);
    expect(handle.close).toHaveBeenCalledTimes(1);
  });

  it('rejects EOF before the size originally reported by the open file', async () => {
    const handle = file(seedBytes, { size: seedBytes.length + 1 });
    await expect(load()).rejects.toThrow('NODE_ARTIFACT_CHANGED_DURING_READ');
    expect(handle.close).toHaveBeenCalledTimes(1);
  });

  it('rejects extra bytes even if both stats claim the exact pinned prefix size', async () => {
    const handle = file(Buffer.concat([seedBytes, Buffer.from('  ')]), {
      size: seedBytes.length,
    });
    await expect(load()).rejects.toThrow('NODE_ARTIFACT_CHANGED_DURING_READ');
    expect(handle.read.mock.calls.at(-1)?.slice(1)).toEqual([0, 1, null]);
    expect(handle.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    { ino: 19 },
    { dev: 3 },
    { mtimeMs: 7 },
    { ctimeMs: 7 },
    { size: seedBytes.length - 1 },
  ])('rejects a changed descriptor identity or metadata: %o', async (after) => {
    const handle = file(seedBytes, { after });
    await expect(load()).rejects.toThrow('NODE_ARTIFACT_CHANGED_DURING_READ');
    expect(handle.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    { size: 0 },
    { size: REGISTERED_NODE_SEED_MAX_BYTES + 1 },
    { regular: false },
  ])('rejects an invalid stat before any read: %o', async (options) => {
    const handle = file(seedBytes, options);
    await expect(load()).rejects.toThrow(
      'NODE_ARTIFACT_BYTE_LIMIT_OR_REGULAR_FILE_REQUIRED',
    );
    expect(handle.read).not.toHaveBeenCalled();
    expect(handle.close).toHaveBeenCalledTimes(1);
  });

  it('does not decode bytes that fail exact SHA verification', async () => {
    const handle = file(Buffer.from('{'));
    await expect(load()).rejects.toThrow('NODE_ARTIFACT_FILE_HASH_MISMATCH');
    expect(handle.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    [Buffer.from([0xed, 0xa0, 0x80]), TypeError],
    [Buffer.from('{'), SyntaxError],
  ] as const)(
    'rejects malformed UTF-8 or JSON despite the correct file SHA',
    async (bytes, error) => {
      const handle = file(bytes);
      await expect(load(sha(bytes))).rejects.toBeInstanceOf(error);
      expect(handle.close).toHaveBeenCalledTimes(1);
    },
  );
});
