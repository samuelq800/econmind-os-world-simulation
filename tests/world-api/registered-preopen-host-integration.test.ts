import { describe, expect, it } from 'vitest';
import {
  parseRegisteredNodeArguments,
  registeredPreopenHttpGate,
} from '../../apps/world-api/src/runtime/registered-node-arguments.js';
import { startApiRuntime } from '../../apps/world-api/src/runtime.js';

describe('integrated PREOPEN registered host actions', () => {
  it('preserves either explicit action without combining or selecting finite consumption', () => {
    const path = '/run/econmind/node.json';
    const http = parseRegisteredNodeArguments([path, '--preopen-http']).action;
    const resident = parseRegisteredNodeArguments([
      path,
      '--preopen-resident',
    ]).action;
    expect(http).toEqual({ kind: 'PREOPEN_HTTP' });
    expect(resident).toEqual({ kind: 'PREOPEN_RESIDENT' });
    expect(registeredPreopenHttpGate(http, {})?.()).toBe(true);
    // The resident is a different read-only composition, not the old HTTP
    // path with an implicit MANUAL_FINITE registration.
    expect(registeredPreopenHttpGate(resident, {})).toBeUndefined();
    expect(() =>
      parseRegisteredNodeArguments([
        path,
        '--preopen-http',
        '--preopen-resident',
      ]),
    ).toThrow('EXPLICIT_REGISTERED_NODE_ACTION_REQUIRED');
    expect(() =>
      parseRegisteredNodeArguments([
        path,
        '--preopen-resident',
        '--consume',
        '1',
      ]),
    ).toThrow('EXPLICIT_REGISTERED_NODE_ACTION_REQUIRED');
  });

  it('keeps listener health independent from expiring PREOPEN readiness without a command port', async () => {
    // Synthetic readiness signal verifies the transport boundary only. The
    // native PG17 fixture separately checks real lease and revocation custody.
    let current = false;
    const runtime = await startApiRuntime(
      { environment: 'ci', host: '127.0.0.1', port: 0, shutdownGraceMs: 50 },
      { preopenReady: () => current },
    );
    try {
      const health = await fetch(runtime.origin + '/healthz');
      expect(health.status).toBe(200);
      expect(await health.json()).toMatchObject({
        ready: false,
        authoritativeMutationEnabled: false,
      });
      expect((await fetch(runtime.origin + '/readyz')).status).toBe(503);
      current = true;
      expect((await fetch(runtime.origin + '/readyz')).status).toBe(200);
      expect(runtime.ready()).toBe(true);
      // Publisher-disabled PREOPEN supplies no seat-bound configuration. The
      // real HTTP server must not accidentally attach its authenticated data
      // route even while the independently supplied readiness signal is true.
      expect((await fetch(runtime.origin + '/v1/current-seat')).status).toBe(
        404,
      );
      expect(
        (await fetch(runtime.origin + '/v1/postwar-office-runtime')).status,
      ).toBe(404);

      current = false;
      expect(runtime.ready()).toBe(false);
      expect((await fetch(runtime.origin + '/readyz')).status).toBe(503);
      expect(
        (
          await fetch(runtime.origin + '/v1/office-command', {
            method: 'POST',
          })
        ).status,
      ).toBe(405);
    } finally {
      await runtime.shutdown();
    }
  });
});
