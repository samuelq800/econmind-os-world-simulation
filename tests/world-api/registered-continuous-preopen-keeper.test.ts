import { describe, expect, it, vi } from 'vitest';
import { holdPreopenDuringPreparation } from '../../apps/world-api/src/runtime/registered-continuous-preopen-keeper.js';
import type { RegisteredResidentHost } from '../../apps/world-api/src/runtime/registered-resident-entry.js';
import type { RegisteredPreopenLease } from '../../apps/world-api/src/runtime/registered-resident-consumer.js';

const at = '2026-01-01T00:00:05.000Z';
const expiry = '2026-01-01T00:00:08.000Z';
function fixture(outcome: 'COMMITTED' | 'UNKNOWN' | 'REJECTED' = 'COMMITTED') {
  let lease = {
    schemaVersion: 'world-writer-lease-v1' as const,
    worldId: 'WORLD_TEST',
    holderId: 'WORKER_TEST',
    fencingToken: '1',
    acquiredAtReal: '2026-01-01T00:00:00.000Z',
    renewedAtReal: '2026-01-01T00:00:00.000Z',
    expiresAtReal: expiry,
  };
  let ordinal = '1';
  let observed = at;
  const scope = {
    worldId: lease.worldId,
    workerId: lease.holderId,
    registrationRef: 'PREOPEN_TEST',
    fencingToken: '1',
  };
  const observation = () => ({
    ...scope,
    revision: '1',
    mode: 'PREOPEN' as const,
    executionMode: 'CONTINUOUS' as const,
    intake: 'CLOSED' as const,
    recovery: 'CLEAR' as const,
    observedAtReal: observed,
    checkInMs: 5000,
  });
  const drain = vi.fn(async () => {});
  const control: RegisteredResidentHost['control'] = {
    ...scope,
    idleMinMs: 1,
    idleMaxMs: 1,
    renewBeforeMs: 4000,
    observe: vi.fn(async () => observation()),
    lease: {
      status: () => ({ ready: true, lastConfirmedLease: lease }),
      renew: async () => {
        throw Error('GENERIC_RENEWAL_FORBIDDEN');
      },
      drain,
    },
  };
  const extend = vi.fn(async (_c: unknown, _p: unknown, n: string) => {
    if (outcome === 'COMMITTED') {
      ordinal = n;
      observed = '2026-01-01T00:00:05.100Z';
      lease = {
        ...lease,
        renewedAtReal: observed,
        expiresAtReal: '2026-01-01T00:01:05.100Z',
      };
    }
    return outcome;
  });
  const port: RegisteredPreopenLease = {
    readLatestFact: async () => ({
      registrationRef: scope.registrationRef,
      revision: '1',
      ordinal,
      lease,
    }),
    readCurrent: async () => ({
      registrationRef: scope.registrationRef,
      revision: '1',
      revoked: false,
      observedAtReal: observed,
      lease,
    }),
    extendHeld: extend,
  };
  return { control, port, extend, drain };
}
describe('same-session PREOPEN during preparation', () => {
  it('renews exact original lease and returns only after independent confirmation', async () => {
    const f = fixture();
    const prepare = vi.fn(async () => 'prepared');
    expect(
      await holdPreopenDuringPreparation({
        ...f,
        signal: new AbortController().signal,
        prepare,
      }),
    ).toBe('prepared');
    expect(f.extend).toHaveBeenCalledTimes(1);
    expect(f.extend.mock.calls[0]?.[2]).toBe('2');
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(f.drain).not.toHaveBeenCalled();
  });
  for (const outcome of ['UNKNOWN', 'REJECTED'] as const)
    it('retires without retry when ' + outcome, async () => {
      const f = fixture(outcome),
        prepare = vi.fn(async () => 'prepared');
      await expect(
        holdPreopenDuringPreparation({
          ...f,
          signal: new AbortController().signal,
          prepare,
        }),
      ).rejects.toThrow('CONTINUOUS_PREPARATION_RENEWAL_UNCONFIRMED');
      expect(f.extend).toHaveBeenCalledTimes(1);
      expect(prepare).not.toHaveBeenCalled();
      expect(f.drain).toHaveBeenCalledTimes(1);
    });
  it('never converts preparation into a RUNNING authorization', async () => {
    const f = fixture();
    const observe = f.control.observe;
    const control = {
      ...f.control,
      observe: async () => ({ ...(await observe()), mode: 'RUNNING' as const }),
    };
    const prepare = vi.fn(async () => 'prepared');
    await expect(
      holdPreopenDuringPreparation({
        ...f,
        control,
        signal: new AbortController().signal,
        prepare,
      }),
    ).rejects.toThrow('CONTINUOUS_PREPARATION_PREOPEN_REQUIRED');
    expect(f.extend).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
  });
});
