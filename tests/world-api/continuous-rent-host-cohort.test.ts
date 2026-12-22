import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  createSimulationScheduler,
  startSimulationSeason,
  serializeSimulationSchedulerState,
} from '@econmind/core';
import { createRegisteredContinuousRentCohort } from '../../apps/world-api/src/runtime/registered-continuous-rent-cohort.js';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const schedulerBytes = serializeSimulationSchedulerState(
  startSimulationSeason(createSimulationScheduler()),
);
const head = {
  startReceiptId: 'START_FIXTURE',
  revision: '0',
  observedAt: '2026-12-23T00:00:00.000Z',
  simTime: '0',
  schedulerBytes,
  schedulerSha256: sha(schedulerBytes),
  factSha256: 'a'.repeat(64),
};
describe('actual pending rent cohort fast path', () => {
  it('does not replay, register, or mutate while exact existing cohort is pending', async () => {
    const query = vi.fn(async () => ({ rows: [{ s: head }] }));
    const transaction = vi.fn(async () => {
      throw Error('MUTATION_FORBIDDEN');
    });
    const create = createRegisteredContinuousRentCohort({
      worldId: 'WORLD_FIXTURE',
      registrationRef: 'REG_FIXTURE',
      database: { query, transaction } as never,
      readActualFrontier: async () => ({ state: 'CURRENT' }),
    });
    expect(await create()).toBe('CURRENT');
    expect(query).toHaveBeenCalledTimes(2);
    expect(transaction).not.toHaveBeenCalled();
  });
  it('does not accept a changed readback or configure ambiguous providers', async () => {
    const query = vi
      .fn()
      .mockResolvedValueOnce({ rows: [{ s: head }] })
      .mockResolvedValueOnce({
        rows: [{ s: { ...head, factSha256: 'b'.repeat(64) } }],
      });
    const transaction = vi.fn();
    const create = createRegisteredContinuousRentCohort({
      worldId: 'WORLD_FIXTURE',
      registrationRef: 'REG_FIXTURE',
      database: { query, transaction } as never,
      readActualFrontier: async () => ({ state: 'CURRENT' }),
    });
    await expect(create()).rejects.toThrow('CONTINUOUS_RENT_COHORT_READBACK');
    await expect(create()).rejects.toThrow('RECOVERY_REQUIRED');
    expect(transaction).not.toHaveBeenCalled();
    expect(() =>
      createRegisteredContinuousRentCohort({
        worldId: 'WORLD_FIXTURE',
        registrationRef: 'REG_FIXTURE',
        database: { query, transaction } as never,
        readActualFrontier: async () => ({ state: 'CURRENT' }),
        readExpectedCohort: async () => [],
      }),
    ).toThrow('SCOPE');
  });
});
