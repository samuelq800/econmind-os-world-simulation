import { reviewCaptainCustodyBytes } from '../support/captain-opening-custody-review.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  canonicalSerialize,
  validatePoliticalCapitalSnapshot,
} from '@econmind/core';
import { describe, expect, it } from 'vitest';
import {
  parseAdoptedCaptainOpeningPolicy,
  createAdoptedCaptainOpeningCandidate,
  publishAdoptedCaptainNewScenarioFrom,
  readbackAdoptedCaptainNewScenarioFrom,
} from '../../apps/world-worker/src/preparation/postwar-captain-opening-source.js';
import type { SqlExecutor } from '../../apps/world-worker/src/persistence/sql-database.js';

// The immutable opening source/admission bindings already pinned by the native
// compact publication reviews. These tests never connect to a database.
const input = {
  worldId: 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  seedId: 'SEED_POSTWAR_GCU_OPENING_20261029_V1',
  seedFingerprint:
    'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
  worldAdmissionRef:
    'ADMISSION_AF850F6576EE68BB0621AB0F40F9C515EA5B88F0B4E28E968E7571EAF3667D7F',
  countryIds: Array.from(
    { length: 70 },
    (_, i) => 'COUNTRY_' + String(i + 1).padStart(2, '0'),
  ),
};
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
async function originalCandidate() {
  const policy = parseAdoptedCaptainOpeningPolicy({
    policyBytes: await readFile(
      new URL(
        '../../config/postwar-genesis/captain-opening.v1.json',
        import.meta.url,
      ),
      'utf8',
    ),
    receiptBytes: await readFile(
      new URL(
        '../../config/postwar-genesis/captain-opening-adoption.v1.json',
        import.meta.url,
      ),
      'utf8',
    ),
  });
  return {
    policy,
    candidate: createAdoptedCaptainOpeningCandidate(policy, input),
  };
}

describe('official adopted Captain opening candidate (source review, no publication authority)', () => {
  it('reconstructs 70 exact official-child packets without defaulting political capital or postings', async () => {
    const { policy, candidate } = await originalCandidate();
    expect(candidate.packets).toHaveLength(70);
    expect(
      new Set(candidate.packets.map((p) => p.adoption.adoptionRef)).size,
    ).toBe(70);
    expect(candidate.fingerprint).toBe(
      'sha256:a4c3cedd544db206a3c40f44455ef8d77be9156a095a5c36c7299fdc2321aef3',
    );
    expect(hash(canonicalSerialize(candidate))).toBe(
      'b719d577a565f0dddd060dbd6c1e515642c652aafff9113359e95fdd4960b39f',
    );
    expect(
      canonicalSerialize(
        createAdoptedCaptainOpeningCandidate(policy, {
          ...input,
          countryIds: [...input.countryIds].reverse(),
        }),
      ),
    ).toBe(canonicalSerialize(candidate));
    let total = 0,
      reasonCount = 0,
      maximum = 0;
    for (const p of candidate.packets) {
      const cap = validatePoliticalCapitalSnapshot(
        JSON.parse(p.genesis.canonicalPayload).capital,
      );
      expect(p.genesis.sourceClass).toBe('ADMITTED_ORIGINAL');
      expect(cap.countryRef).toBe(p.adoption.countryId);
      expect(cap.opening.amount).toBe('70');
      expect(cap.generated.amount).toBe('0');
      expect(cap.spent.amount).toBe('0');
      expect(cap.buckets.map((b) => b.balance.amount)).toEqual(
        Array(7).fill('10'),
      );
      total += Number(cap.opening.amount);
      reasonCount += p.reasons.length;
      maximum = Math.max(maximum, Buffer.byteLength(canonicalSerialize(p)));
    }
    expect({ total, reasonCount, maximum }).toEqual({
      total: 4900,
      reasonCount: 70,
      maximum: 9042,
    });
    expect(candidate.effects).toEqual({
      financialPostings: '0',
      inventoryPostings: '0',
      politicalCapitalGenerationEvents: '0',
    });
  });

  it('binds the comparison to the exact adopted roster without requesting raw documents or release authority', async () => {
    const { policy, candidate } = await originalCandidate();
    const seen: string[] = [];
    const tx: SqlExecutor = {
      async query(sql: string, values: readonly unknown[] = []) {
        seen.push(sql);
        expect(sql).not.toMatch(
          /\b(insert|update|delete|grant|set|execute|call)\b|for share|world_v2\.read_captain/i,
        );
        expect(values).toEqual([
          input.worldId,
          canonicalSerialize(
            candidate.packets.map((p) => ({
              country: p.adoption.countryId,
              ref: p.adoption.adoptionRef,
              digest: hash(canonicalSerialize(p)),
            })),
          ),
          input.seedId,
          input.seedFingerprint,
          input.worldAdmissionRef,
        ]);
        return { rows: [], rowCount: 0 };
      },
    };
    await expect(
      reviewCaptainCustodyBytes(tx, policy, {
        ...candidate,
        packets: candidate.packets.slice(1),
      }),
    ).rejects.toThrow('SEVENTY_COUNTRY_ROSTER');
    await expect(
      reviewCaptainCustodyBytes(tx, policy, { ...candidate, seedId: 'OTHER' }),
    ).rejects.toThrow('EXACT_CANDIDATE');
    expect(seen).toHaveLength(0);
    await expect(
      reviewCaptainCustodyBytes(tx, policy, candidate),
    ).rejects.toThrow('READ_ONLY_SNAPSHOT');
    expect(seen).toHaveLength(1);
  });

  it('rejects the offline candidate as publication authority before any query', async () => {
    const { candidate } = await originalCandidate();
    let calls = 0;
    await expect(
      publishAdoptedCaptainNewScenarioFrom(
        {
          async query() {
            calls++;
            throw Error('NO_DATABASE');
          },
        },
        candidate,
      ),
    ).rejects.toThrow('GENUINE_LIVE_NEW_SCENARIO');
    expect(calls).toBe(0);
  });

  it('binds a readback-only call to the exact 70 manifest and rejects partial or forged confirmation', async () => {
    const { policy, candidate } = await originalCandidate();
    const expectedManifest = canonicalSerialize(
      candidate.packets.map((p) => ({
        countryId: p.adoption.countryId,
        adoptionRef: p.adoption.adoptionRef,
        packetSha256: hash(canonicalSerialize(p)),
      })),
    );
    const calls: { sql: string; params: readonly unknown[] }[] = [];
    const executor = (rows: unknown[]) =>
      ({
        async query(sql: string, params: readonly unknown[]) {
          calls.push({ sql, params });
          return { rows };
        },
      }) as unknown as SqlExecutor;
    for (const [status, publication_count] of [
      ['NOT_PUBLISHED', 0],
      ['ALREADY_PUBLISHED', 70],
    ] as const) {
      await expect(
        readbackAdoptedCaptainNewScenarioFrom(
          executor([{ status, publication_count }]),
          policy,
          candidate,
        ),
      ).resolves.toMatchObject({
        status,
        publicationCount: publication_count,
        fingerprint: candidate.fingerprint,
      });
    }
    await expect(
      readbackAdoptedCaptainNewScenarioFrom(
        executor([{ status: 'ALREADY_PUBLISHED', publication_count: 69 }]),
        policy,
        candidate,
      ),
    ).rejects.toThrow('EXACT_INITIALIZATION_READBACK');
    expect(calls).toHaveLength(3);
    for (const call of calls) {
      expect(call.sql).toBe(
        'select * from world_v2.read_captain_opening_publication_readback($1,$2,$3,$4)',
      );
      expect(call.params).toEqual([
        input.worldId,
        input.seedFingerprint,
        input.worldAdmissionRef,
        expectedManifest,
      ]);
    }
    const forged = { ...candidate, fingerprint: 'sha256:' + '0'.repeat(64) };
    await expect(
      readbackAdoptedCaptainNewScenarioFrom(executor([]), policy, forged),
    ).rejects.toThrow('EXACT_ADOPTED_CANDIDATE');
    expect(calls).toHaveLength(3);
  });
});
