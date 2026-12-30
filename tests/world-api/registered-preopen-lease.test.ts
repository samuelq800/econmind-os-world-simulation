import { describe, expect, it, vi } from 'vitest';
import { parseWorldWriterLease } from '@econmind/core';
import {
  createRegisteredResident,
  type RegisteredPreopenLease,
  type RegisteredResidentInput,
} from '../../apps/world-api/src/runtime/registered-resident-consumer.js';
import {
  bindRegisteredResidentHost,
  runConfiguredRegisteredResident,
} from '../../apps/world-api/src/runtime/registered-resident-entry.js';

type Control = Awaited<ReturnType<RegisteredResidentInput['observe']>>;
const iso = (t: number) => new Date(t).toISOString();
const scope = {
  worldId: 'WORLD_TEST_ONLY',
  workerId: 'TEST_HOLDER',
  registrationRef: 'TEST_REGISTRATION',
  fencingToken: '1',
};
const path = '/test-only/node.json';

// Synthetic control and two separate projections of one committed transaction.
// The real Resident and Core parser run in-process. No network, PG or scheduler.
function example(fence = '1', observedFence = fence) {
  const start = Date.now();
  const original = parseWorldWriterLease({
    schemaVersion: 'world-writer-lease-v1',
    worldId: scope.worldId,
    holderId: scope.workerId,
    fencingToken: observedFence,
    acquiredAtReal: iso(start - 4000),
    renewedAtReal: iso(start - 4000),
    expiresAtReal: iso(start + 1800),
  });
  const held = {
    ordinal: '1',
    registrationRef: scope.registrationRef,
    revision: '1',
    lease: original,
  };
  let record = { ...held };
  const readLatestFact = vi.fn(async () => record);
  const readCurrent = vi.fn(async () => ({
    registrationRef: record.registrationRef,
    revision: record.revision,
    observedAtReal: iso(Date.now()),
    revoked: false,
    lease: record.lease,
  }));
  const commit = () => {
    const t = Date.now();
    record = {
      ...record,
      ordinal: (BigInt(record.ordinal) + 1n).toString(),
      lease: parseWorldWriterLease({
        ...original,
        renewedAtReal: iso(t),
        expiresAtReal: iso(t + 9000),
      }),
    };
  };
  const extendHeld = vi.fn<RegisteredPreopenLease['extendHeld']>(async () => {
    commit();
    return 'COMMITTED';
  });
  const onConfirmedRenewal = vi.fn(() => undefined);
  const port = { readCurrent, readLatestFact, extendHeld, onConfirmedRenewal };
  const control = (
    mode: Control['mode'] = 'PREOPEN',
    revision = '1',
  ): Control => ({
    worldId: scope.worldId,
    workerId: scope.workerId,
    registrationRef: scope.registrationRef,
    revision,
    mode,
    executionMode: 'CONTINUOUS',
    intake: 'CLOSED',
    recovery: 'CLEAR',
    observedAtReal: iso(Date.now()),
    checkInMs: 5000,
  });
  const observe = vi.fn(async () => control());
  const status = vi.fn(() => ({
    ready: true,
    lastConfirmedLease: record.lease,
  }));
  const never = vi.fn(async (): Promise<never> => {
    throw Error('UNEXPECTED_OPERATION');
  });
  const drain = vi.fn(async () => {});
  const stop = new AbortController();
  const input = {
    ...scope,
    fencingToken: fence,
    observe,
    lease: { status, renew: never, drain },
    advanceAndStage: never,
    idleMinMs: 2,
    idleMaxMs: 2,
    renewBeforeMs: 2500,
  };
  const turn = {
    worldId: scope.worldId,
    consumer: { consumeOnce: never },
    signal: stop.signal,
    report: never,
    ready: () => true,
  };
  const resident = createRegisteredResident(input, port);
  const run = () => resident.run(turn);
  const stopped = () => {
    expect(resident.commandRecoveryRequired()).toBe(true);
    expect(drain).toHaveBeenCalledTimes(1);
    expect(never).not.toHaveBeenCalled();
  };
  return {
    original,
    held,
    commit,
    control,
    observe,
    status,
    port,
    input,
    turn,
    resident,
    run,
    stopped,
    never,
    drain,
    stop,
  };
}

describe('trusted PREOPEN extension only', () => {
  it('requires an actual host binding and stays closed across the previous expiry', async () => {
    const f = example();
    await expect(
      runConfiguredRegisteredResident(path, f.turn.signal),
    ).rejects.toThrow('REGISTERED_CONTINUOUS_HOST_REQUIRED');
    const expiry = Date.parse(f.original.expiresAtReal);
    const shutdown = vi.fn(async () => {});
    let gate: () => boolean = () => false;
    let after = 0;
    f.observe.mockImplementation(async () => {
      expect(gate()).toBe(true);
      const t = Date.now();
      if (t > expiry) {
        after = t;
        return f.control('ENDED', '2');
      }
      return f.control();
    });
    bindRegisteredResidentHost({
      configurationPath: path,
      control: {
        ...f.input,
        renewBeforeMs: 1200,
        idleMinMs: 2250,
        idleMaxMs: 2250,
      },
      preopenLease: f.port,
      checkQueue: f.never,
      async open(input) {
        gate = input.commandRecoveryRequired;
        expect(gate()).toBe(true);
        return {
          ...scope,
          ready: f.turn.ready,
          port: 0,
          consumer: f.turn.consumer,
          shutdown,
        };
      },
    });
    await runConfiguredRegisteredResident(path, f.turn.signal);
    expect(f.port.extendHeld).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        mode: 'PREOPEN',
        intake: 'CLOSED',
        revision: '1',
      }),
      f.held,
      '2',
      expect.any(AbortSignal),
    );
    expect(f.port.readLatestFact).toHaveBeenCalledTimes(2);
    expect(f.port.readCurrent).toHaveBeenCalledTimes(2);
    const lease = (await f.port.readCurrent()).lease;
    expect(lease).toMatchObject({
      holderId: scope.workerId,
      fencingToken: '1',
      acquiredAtReal: f.original.acquiredAtReal,
    });
    expect(Date.parse(lease.renewedAtReal)).toBeLessThan(expiry);
    expect(after).toBeGreaterThan(expiry);
    expect(after).toBeLessThan(Date.parse(lease.expiresAtReal));
    expect(gate()).toBe(true);
    expect(f.never).not.toHaveBeenCalled();
    expect(f.drain).toHaveBeenCalledTimes(1);
    expect(shutdown).toHaveBeenCalledTimes(1);
  });

  it('refreshes PREOPEN exactly once after confirmed renewal before resuming idle cadence', async () => {
    // Only the existing observation restores readiness after a committed write.
    // Keep real setImmediate turns and freeze the idle timer to detect a blind wait.
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const f = example();
    const resident = createRegisteredResident(
      { ...f.input, idleMinMs: 1000, idleMaxMs: 3000 },
      f.port,
    );
    const events: string[] = [];
    f.observe.mockImplementation(async () => {
      events.push('observe');
      return f.control();
    });
    f.port.extendHeld.mockImplementation(async () => {
      events.push('extend');
      f.commit();
      return 'COMMITTED';
    });
    const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
    const running = resident.run(f.turn);
    try {
      await turn();
      await turn();
      expect(events).toEqual(['observe', 'extend', 'observe']);
      expect(f.port.readLatestFact).toHaveBeenCalledTimes(2);
      expect(f.port.readCurrent).toHaveBeenCalledTimes(2);
      expect(resident.commandRecoveryRequired()).toBe(true);
      await vi.advanceTimersByTimeAsync(999);
      expect(f.observe).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(f.observe).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1999);
      expect(f.observe).toHaveBeenCalledTimes(3);
      await vi.advanceTimersByTimeAsync(1);
      expect(f.observe).toHaveBeenCalledTimes(4);
      expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    } finally {
      f.stop.abort();
      vi.useRealTimers();
      await running;
    }
    expect(f.drain).toHaveBeenCalledTimes(1);
    expect(f.never).not.toHaveBeenCalled();
  });

  it('keeps the original wait on a short extension window and preserves an explicit wake', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const f = example();
    f.observe.mockImplementation(async () => ({
      ...f.control(),
      checkInMs: 6500,
    }));
    const running = f.run();
    const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
    try {
      await turn();
      await turn();
      expect(f.observe).toHaveBeenCalledTimes(1);
      f.resident.wake();
      await turn();
      expect(f.observe).toHaveBeenCalledTimes(2);
      expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    } finally {
      f.stop.abort();
      vi.useRealTimers();
      await running;
    }
    f.stopped();
  });

  it('does not suppress a wake during the post-renewal observation', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const f = example();
    f.observe.mockImplementation(async () => {
      if (f.observe.mock.calls.length === 2) f.resident.wake();
      return f.control();
    });
    const running = f.run();
    const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
    try {
      await turn();
      await turn();
      await turn();
      expect(f.observe).toHaveBeenCalledTimes(3);
      expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    } finally {
      f.stop.abort();
      vi.useRealTimers();
      await running;
    }
    f.stopped();
  });

  it('drains if stopped at the renewal handoff without another observation', async () => {
    const f = example();
    f.port.extendHeld.mockImplementation(async () => {
      f.commit();
      setImmediate(() => f.stop.abort());
      return 'COMMITTED';
    });
    await f.run();
    expect(f.port.readLatestFact).toHaveBeenCalledTimes(2);
    expect(f.port.readCurrent).toHaveBeenCalledTimes(2);
    expect(f.observe).toHaveBeenCalledTimes(1);
    expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    f.stopped();
  });

  it('keeps a legal renewal after a delayed follow-up without chaining immediate observations', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const f = example();
    const startedAt = Date.now();
    const resident = createRegisteredResident(
      { ...f.input, idleMinMs: 1000, idleMaxMs: 3000 },
      f.port,
    );
    const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
    f.observe.mockImplementation(async () => {
      // A real database clock could move into the next soft renewal window
      // between the readback and its follow-up. The lease is still valid.
      if (f.observe.mock.calls.length === 2)
        vi.setSystemTime(Date.now() + 6500);
      return f.control();
    });
    const running = resident.run(f.turn);
    try {
      await turn();
      await turn();
      await turn();
      expect(f.port.extendHeld.mock.calls.map((call) => call[2])).toEqual([
        '2',
        '3',
      ]);
      expect(f.port.readLatestFact).toHaveBeenCalledTimes(4);
      expect(f.port.readCurrent).toHaveBeenCalledTimes(4);
      expect(f.port.onConfirmedRenewal.mock.calls).toStrictEqual([
        [
          {
            priorOrdinal: '1',
            priorObservedAtReal: iso(startedAt),
            ordinal: '2',
            observedAtReal: iso(startedAt),
          },
        ],
        [
          {
            priorOrdinal: '2',
            priorObservedAtReal: iso(startedAt + 6500),
            ordinal: '3',
            observedAtReal: iso(startedAt + 6500),
          },
        ],
      ]);
      await vi.advanceTimersByTimeAsync(999);
      expect(f.observe).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1);
      expect(f.observe).toHaveBeenCalledTimes(3);
      expect(f.port.extendHeld).toHaveBeenCalledTimes(2);
    } finally {
      f.stop.abort();
      vi.useRealTimers();
      await running;
    }
    expect(f.drain).toHaveBeenCalledTimes(1);
    expect(f.never).not.toHaveBeenCalled();
  });

  it('renews only the explicitly pinned successor epoch, with no clock or command', async () => {
    const f = example('2');
    f.observe
      .mockImplementationOnce(async () => f.control())
      .mockImplementation(async () => f.control('ENDED', '2'));
    await f.run();
    expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    expect((await f.port.readCurrent()).lease.fencingToken).toBe('2');
    expect(f.port.onConfirmedRenewal).toHaveBeenCalledTimes(1);
    f.stopped();
  });

  it.each(['1', '3'])(
    'rejects a DB-observed fence %s instead of adopting it',
    async (observed) => {
      const f = example('2', observed);
      await expect(f.run()).rejects.toThrow(
        'REGISTERED_RESIDENT_LEASE_MISMATCH',
      );
      expect(f.port.extendHeld).not.toHaveBeenCalled();
      f.stopped();
    },
  );

  it('rejects split old-fence readback while the pinned successor is held', async () => {
    const f = example('2');
    f.port.readLatestFact.mockResolvedValue({
      ...f.held,
      lease: parseWorldWriterLease({ ...f.original, fencingToken: '1' }),
    });
    await expect(f.run()).rejects.toThrow('REGISTERED_RESIDENT_LEASE_MISMATCH');
    expect(f.port.extendHeld).not.toHaveBeenCalled();
    f.stopped();
  });

  it('does not retry a committed renewal if the local diagnostic sink is unavailable', async () => {
    const f = example('2');
    f.port.onConfirmedRenewal.mockImplementation(() => {
      throw Error('synthetic diagnostic failure');
    });
    f.observe
      .mockImplementationOnce(async () => f.control())
      .mockImplementation(async () => f.control('ENDED', '2'));
    await f.run();
    expect(f.port.onConfirmedRenewal).toHaveBeenCalledTimes(1);
    expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    expect(f.port.readLatestFact).toHaveBeenCalledTimes(2);
    expect(f.port.readCurrent).toHaveBeenCalledTimes(2);
    f.stopped();
  });

  it('keeps legacy PREOPEN and PAUSED paths idle without a renewal port', async () => {
    const f = example();
    f.observe
      .mockResolvedValueOnce(f.control())
      .mockResolvedValueOnce(f.control('PAUSED', '2'))
      .mockResolvedValueOnce(f.control('ENDED', '3'));
    const legacy = createRegisteredResident(f.input);
    await legacy.run(f.turn);
    expect(legacy.commandRecoveryRequired()).toBe(true);
    expect(f.status).not.toHaveBeenCalled();
    expect(f.never).not.toHaveBeenCalled();
  });

  it.each([
    'foreign',
    'expired',
    'revoked',
    'revision',
    'ordinal',
    'registration',
    'invalidated',
    'no lease',
    'recovery',
  ])('rejects %s before a renewal', async (kind) => {
    const f = example();
    const current = await f.port.readCurrent();
    const live = () => ({ ...current, observedAtReal: iso(Date.now()) });
    if (kind === 'foreign')
      f.port.readCurrent.mockImplementation(async () => ({
        ...live(),
        lease: parseWorldWriterLease({
          ...f.original,
          holderId: 'OTHER_HOLDER',
        }),
      }));
    if (kind === 'expired')
      f.observe.mockResolvedValue({
        ...f.control(),
        observedAtReal: f.original.expiresAtReal,
      });
    if (kind === 'revoked')
      f.port.readCurrent.mockImplementation(async () => ({
        ...live(),
        revoked: true,
      }));
    if (kind === 'revision')
      f.port.readLatestFact.mockResolvedValue({ ...f.held, revision: '0' });
    if (kind === 'ordinal')
      f.port.readLatestFact.mockResolvedValue({ ...f.held, ordinal: '0' });
    if (kind === 'registration')
      f.port.readCurrent.mockImplementation(async () => ({
        ...live(),
        registrationRef: 'OTHER_REGISTRATION',
      }));
    if (kind === 'no lease')
      f.status.mockReturnValue({
        ready: false,
        lastConfirmedLease: f.original,
      });
    if (kind === 'recovery')
      f.observe.mockResolvedValue({ ...f.control(), recovery: 'REQUIRED' });
    if (kind === 'invalidated')
      f.port.readLatestFact.mockImplementation(async () => {
        f.resident.invalidate();
        return f.held;
      });
    const codes: Record<string, string> = {
      foreign: 'REGISTERED_RESIDENT_LEASE_MISMATCH',
      expired: 'REGISTERED_RESIDENT_LEASE_MISMATCH',
      'no lease': 'REGISTERED_RESIDENT_LEASE_NOT_ACTIVE',
      recovery: 'REGISTERED_CONSUMER_REQUIRES_RECOVERY',
      invalidated: 'REGISTERED_RESIDENT_STALE_OBSERVATION',
    };
    await expect(f.run()).rejects.toThrow(
      codes[kind] ?? 'REGISTERED_PREOPEN_READBACK_MISMATCH',
    );
    expect(f.port.extendHeld).not.toHaveBeenCalled();
    f.stopped();
  });

  it('honors a rejection inside the transaction', async () => {
    const f = example();
    f.port.extendHeld.mockResolvedValue('REJECTED');
    await expect(f.run()).rejects.toThrow(
      'REGISTERED_PREOPEN_RENEWAL_REJECTED',
    );
    expect(f.port.onConfirmedRenewal).not.toHaveBeenCalled();
    expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    f.stopped();
  });

  it('bounds a silent provider by the existing control deadline', async () => {
    const f = example();
    f.observe.mockResolvedValue({ ...f.control(), checkInMs: 100 });
    f.port.extendHeld.mockImplementation(
      async () => new Promise<never>(() => {}),
    );
    await expect(f.run()).rejects.toThrow('REGISTERED_PREOPEN_IO_INTERRUPTED');
    expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    expect(f.port.extendHeld.mock.calls[0]?.[3].aborted).toBe(true);
    f.stopped();
  }, 1800);

  it('drains cleanly when stopped with a read in flight', async () => {
    const f = example();
    f.port.readCurrent.mockImplementation(async () => {
      f.stop.abort();
      return new Promise<never>(() => {});
    });
    await f.run();
    expect(f.port.extendHeld).not.toHaveBeenCalled();
    f.stopped();
  });

  it('never invokes the PREOPEN capability in PAUSED or ENDED', async () => {
    const f = example();
    f.observe
      .mockResolvedValueOnce(f.control('PAUSED'))
      .mockResolvedValueOnce(f.control('ENDED', '2'));
    await f.run();
    expect(f.port.readLatestFact).not.toHaveBeenCalled();
    expect(f.port.extendHeld).not.toHaveBeenCalled();
    f.stopped();
  });

  it.each([
    'lost reply',
    'unknown outcome',
    'duplicate',
    'changed fence',
    'changed acquisition',
    'stale original',
    'stale status',
  ])('stops after %s without a second write', async (kind) => {
    const f = example();
    f.port.extendHeld.mockImplementation(async () => {
      if (kind !== 'duplicate') f.commit();
      if (kind === 'lost reply') throw Error('synthetic connection closed');
      if (kind === 'unknown outcome') return 'UNKNOWN';
      if (kind === 'stale original')
        f.port.readLatestFact.mockResolvedValue(f.held);
      if (kind === 'changed fence' || kind === 'changed acquisition') {
        const record = await f.port.readLatestFact();
        const lease = parseWorldWriterLease({
          ...record.lease,
          ...(kind === 'changed fence'
            ? { fencingToken: '2' }
            : {
                acquiredAtReal: iso(Date.parse(f.original.acquiredAtReal) - 1),
              }),
        });
        f.port.readCurrent.mockResolvedValue({
          ...(await f.port.readCurrent()),
          lease,
        });
        f.port.readLatestFact.mockResolvedValue({ ...record, lease });
      }
      if (kind === 'stale status')
        f.status.mockReturnValue({
          ready: true,
          lastConfirmedLease: f.original,
        });
      return 'COMMITTED';
    });
    const codes: Record<string, string> = {
      'changed fence': 'REGISTERED_RESIDENT_LEASE_MISMATCH',
      'stale original': 'REGISTERED_PREOPEN_READBACK_MISMATCH',
      'stale status': 'REGISTERED_PREOPEN_PREDECESSOR_MISMATCH',
    };
    await expect(f.run()).rejects.toThrow(
      codes[kind] ?? 'REGISTERED_PREOPEN_RENEWAL_UNCONFIRMED',
    );
    expect(f.port.extendHeld).toHaveBeenCalledTimes(1);
    // Stale local status can fail the later readiness check even after the
    // two readers confirmed a committed renewal. The event is not readiness.
    expect(f.port.onConfirmedRenewal).toHaveBeenCalledTimes(
      kind === 'stale status' ? 1 : 0,
    );
    if (kind === 'lost reply' || kind === 'unknown outcome') {
      expect(f.port.readLatestFact).toHaveBeenCalledTimes(2);
      expect(f.port.readCurrent).toHaveBeenCalledTimes(2);
      expect(f.observe).toHaveBeenCalledTimes(1);
    }
    f.stopped();
  });
});
