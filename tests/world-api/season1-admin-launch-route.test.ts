import { afterEach, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import {
  createSeason1AdminLaunchRoute,
  SEASON1_ADMIN_START,
  SEASON1_ADMIN_STATUS,
} from '../../apps/world-api/src/integration/season1-admin-launch-route.js';

const receipt = {
  id: 'START_EXACT',
  sha256: 'a'.repeat(64),
  committedAt: '2026-12-22T00:00:00.000Z',
};
const started = { status: 'started', readinessVersion: null, receipt };
const ready = { status: 'ready', readinessVersion: 'b'.repeat(64) };
const auth = {
  authorization: 'Bearer eyJ.demo.signature',
  origin: 'https://econmind.group',
};
const key = 'request-exact-0001';
let server: Server | undefined;
afterEach(
  () =>
    new Promise<void>((resolve) => {
      if (!server) {
        resolve();
        return;
      }
      server.close(() => resolve());
      server.closeAllConnections();
      server = undefined;
    }),
);
async function fixture(
  options: {
    allow?: boolean;
    available?: boolean;
    mismatch?: boolean;
    configured?: boolean;
    conflict?: boolean;
  } = {},
) {
  const calls: string[] = [];
  let committed = false;
  const http = async (url: URL | Request | string, init?: RequestInit) => {
    const path = String(url).split('/').at(-1)!;
    calls.push(path);
    expect(String(url)).toMatch(
      /^https:\/\/vimksjrhaxdpnkvgsavz\.supabase\.co\/rest\/v1\/rpc\//u,
    );
    expect((init!.headers as Record<string, string>).authorization).toBe(
      auth.authorization,
    );
    expect(init?.redirect).toBe('error');
    if (path === 'get_season1_world_launch_access')
      return Response.json(options.allow !== false);
    if (path === 'start_world_season1_runtime') {
      if (options.conflict) return new Response('', { status: 409 });
      expect(JSON.parse(String(init!.body))).toEqual({
        p_readiness_version: ready.readinessVersion,
        p_idempotency_key: key,
      });
      committed = true;
      return Response.json(started);
    }
    return Response.json(
      committed ? (options.mismatch ? ready : started) : ready,
    );
  };
  const route = createSeason1AdminLaunchRoute(
    options.configured === false
      ? undefined
      : {
          origin: 'https://vimksjrhaxdpnkvgsavz.supabase.co',
          publishableKey: 'sb_publishable_validonlyfixture1234',
        },
    http,
    () => options.available !== false,
    async () => (committed ? receipt : null),
  );
  server = createServer((req, res) => void route(req, res));
  await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (typeof address !== 'object' || !address) throw Error('listen');
  const origin = 'http://127.0.0.1:' + address.port;
  const get = (headers: HeadersInit = auth) =>
    fetch(origin + SEASON1_ADMIN_STATUS, { headers });
  const post = () =>
    fetch(origin + SEASON1_ADMIN_START, {
      method: 'POST',
      headers: {
        ...auth,
        'content-type': 'application/json',
        'idempotency-key': key,
      },
      body: JSON.stringify({ readinessVersion: ready.readinessVersion }),
    });
  return { calls, get, post, origin };
}
describe('real loopback Season1 admin API with isolated Supabase RPC transport', () => {
  it('restricts origins and bearer authorization before calling upstream', async () => {
    const f = await fixture();
    expect(
      (await f.get({ ...auth, origin: 'https://other.example' })).status,
    ).toBe(403);
    expect((await f.get({ origin: auth.origin })).status).toBe(401);
    expect(f.calls).toEqual([]);
  });
  it('refuses guard denial and unready local host', async () => {
    const f = await fixture({ allow: false });
    expect((await f.post()).status).toBe(403);
    expect(f.calls).toEqual(['get_season1_world_launch_access']);
  });
  it('reports local hold as failure without invoking writer', async () => {
    const f = await fixture({ available: false });
    expect((await f.post()).status).toBe(503);
    expect(f.calls).toEqual(['get_season1_world_launch_access']);
  });
  it('returns current version and verifies original readback only after start', async () => {
    const f = await fixture();
    expect(await (await f.get()).json()).toEqual(ready);
    const r = await f.post();
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(started);
    expect(f.calls).toEqual([
      'get_season1_world_launch_access',
      'get_world_season1_runtime_status',
      'get_season1_world_launch_access',
      'start_world_season1_runtime',
      'get_world_season1_runtime_status',
    ]);
  });
  it('refuses ambiguous committed response; never retries', async () => {
    const f = await fixture({ mismatch: true });
    const r = await f.post();
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({
      ok: false,
      error: { code: 'START_OUTCOME_UNKNOWN' },
    });
    expect(
      f.calls.filter((x) => x === 'start_world_season1_runtime'),
    ).toHaveLength(1);
  });
  it('preserves CAS conflict without attempting readback or retry', async () => {
    const f = await fixture({ conflict: true });
    expect((await f.post()).status).toBe(409);
    expect(f.calls).toEqual([
      'get_season1_world_launch_access',
      'start_world_season1_runtime',
    ]);
  });
  it('preflight is exact and unconfigured path cannot start', async () => {
    const f = await fixture({ configured: false });
    const r = await fetch(f.origin + SEASON1_ADMIN_START, {
      method: 'OPTIONS',
      headers: {
        origin: auth.origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers':
          'authorization, content-type, idempotency-key',
      },
    });
    expect(r.status).toBe(204);
    expect(r.headers.get('access-control-allow-origin')).toBe(auth.origin);
    expect((await f.post()).status).toBe(503);
    expect(f.calls).toEqual([]);
  });
});
