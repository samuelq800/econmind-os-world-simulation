import { describe, expect, it, vi, beforeEach } from 'vitest';
const state = vi.hoisted(() => ({
  fact: '2',
  current: '2',
  writes: [] as unknown[][],
  queries: [] as string[],
  conn: 0,
  wrongRegistration: false,
}));
vi.mock('pg', () => ({
  Client: class {
    readonly user: string;
    constructor(c: { user: string }) {
      this.user = c.user;
      state.conn++;
    }
    on() {}
    async connect() {}
    async end() {}
    async query(sql: string, args?: unknown[]) {
      state.queries.push(sql);
      if (sql.includes('session_user::text'))
        return {
          rowCount: 1,
          rows: [
            {
              login: this.user,
              effective_login: this.user,
              auth: 'scram-sha-256:' + this.user,
              login_oid: '123',
              session_pid: 456,
              server_start: '2026-01-01 00:00:00+00',
              backend_start: '2026-01-01 00:00:01+00',
              read_only: this.user.endsWith('_writer') ? 'off' : 'on',
            },
          ],
        };
      if (/extend_preopen_(epoch_)?held/.test(sql)) {
        state.writes.push(args ?? []);
        return { rows: [] };
      }
      const t = Date.now(),
        iso = (n: number) => new Date(n).toISOString();
      return {
        rows: [
          {
            registration_ref: state.wrongRegistration
              ? 'OTHER_REG'
              : 'TEST_REG',
            holder_id: 'TEST_HOLDER',
            fencing_token: /read_preopen_(epoch_)?fact/.test(sql)
              ? state.fact
              : state.current,
            acquired: iso(t - 1000),
            renewed: iso(t - 1000),
            expiry: iso(t + 30000),
            revision: '0',
            ordinal: '1',
            revoked: false,
            observed: iso(t),
          },
        ],
      };
    }
  },
}));
import { connectPreopenPostgres } from '../../apps/world-api/src/runtime/registered-preopen-postgres.js';
const opts = (
  fencingToken = '2',
  leaseProtocol: 'legacy-v1' | 'epoch-v2' = 'epoch-v2',
) => ({
  leaseProtocol,
  worldId: 'WORLD_TEST',
  workerId: 'TEST_HOLDER',
  registrationRef: 'TEST_REG',
  fencingToken,
  idleMinMs: 10,
  idleMaxMs: 10,
  renewBeforeMs: 100,
  checkInMs: 5000,
  writer: { user: 'world_v2_preopen_writer' },
  fact: { user: 'world_v2_preopen_fact' },
  state: { user: 'world_v2_preopen_state' },
});
beforeEach(() => {
  state.fact = '2';
  state.current = '2';
  state.writes = [];
  state.queries = [];
  state.conn = 0;
  state.wrongRegistration = false;
});
describe('trusted direct-session PREOPEN epoch pin', () => {
  it('allows only known pinned fence 2 and rejects incorrect predecessor before writing', async () => {
    // Mock transport only; actual connector and core lease validation run.
    vi.useFakeTimers();
    const c = await connectPreopenPostgres(opts());
    const s = new AbortController().signal;
    try {
      const o = await c.control.observe();
      expect(c.control.fencingToken).toBe('2');
      expect(c.isReady()).toBe(true);
      const f = await c.preopenLease.readLatestFact(s);
      expect(
        await c.preopenLease.extendHeld(
          o,
          { ...f, lease: { ...f.lease, fencingToken: '1' } },
          '2',
          s,
        ),
      ).toBe('REJECTED');
      expect(state.writes).toHaveLength(0);
      expect(await c.preopenLease.extendHeld(o, f, '2', s)).toBe('COMMITTED');
      expect(state.writes).toHaveLength(1);
    } finally {
      await c.control.lease.drain();
      vi.useRealTimers();
    }
  });
  it.each([
    ['1', '1'],
    ['3', '3'],
    ['2', '1'],
    ['1', '2'],
  ])('does not adopt fact fence %s/current %s', async (f, s) => {
    state.fact = f;
    state.current = s;
    const c = await connectPreopenPostgres(opts());
    try {
      await expect(c.control.observe()).rejects.toThrow(
        'PREOPEN_SCOPE_MISMATCH',
      );
      expect(c.isReady()).toBe(false);
      expect(state.writes).toHaveLength(0);
    } finally {
      await c.control.lease.drain();
    }
  });
  it('mixed legacy protocol and successor pin fails before connecting', async () => {
    await expect(
      connectPreopenPostgres(opts('2', 'legacy-v1')),
    ).rejects.toThrow('PREOPEN_EXACT_LEASE_PROTOCOL_REQUIRED');
    expect(state.conn).toBe(0);
  });
  it('legacy v1 keeps exact old 8-argument RPC and pin 1', async () => {
    vi.useFakeTimers();
    state.fact = '1';
    state.current = '1';
    const c = await connectPreopenPostgres(opts('1', 'legacy-v1'));
    const s = new AbortController().signal;
    try {
      const o = await c.control.observe(),
        f = await c.preopenLease.readLatestFact(s);
      expect(await c.preopenLease.extendHeld(o, f, '2', s)).toBe('COMMITTED');
      expect(state.writes[0]).toHaveLength(8);
      expect(
        state.queries.some((q) => q.includes('extend_preopen_held(')),
      ).toBe(true);
      expect(state.queries.some((q) => q.includes('read_preopen_epoch_'))).toBe(
        false,
      );
    } finally {
      await c.control.lease.drain();
      vi.useRealTimers();
    }
  });
  it.each(['0', '02', '9223372036854775808', '2.0', '-1'])(
    'invalid pin %s never connects',
    async (f) => {
      await expect(connectPreopenPostgres(opts(f))).rejects.toThrow(
        'PREOPEN_EXPECTED_FENCE_REQUIRED',
      );
      expect(state.conn).toBe(0);
    },
  );
  it('refuses a different registration even with matching epoch', async () => {
    state.wrongRegistration = true;
    const c = await connectPreopenPostgres(opts());
    try {
      await expect(c.control.observe()).rejects.toThrow(
        'PREOPEN_SCOPE_MISMATCH',
      );
      expect(c.isReady()).toBe(false);
    } finally {
      await c.control.lease.drain();
    }
  });
});
