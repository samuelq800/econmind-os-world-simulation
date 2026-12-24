import assert from 'node:assert/strict';
import test from 'node:test';
import { startApiRuntime } from '../../apps/world-api/dist/runtime.js';
import {
  SEASON1_ADMIN_STATUS,
  SEASON1_ADMIN_START,
} from '../../apps/world-api/dist/integration/season1-admin-launch-route.js';

const fixtureLaunch = {
  origin: 'https://vimksjrhaxdpnkvgsavz.supabase.co',
  publishableKey: 'sb_publishable_validonlyfixture1234',
};

test('H0 standby uses real HTTP but cannot become ready or expose business routes', async () => {
  const config = {
    environment: 'production',
    host: '127.0.0.1',
    port: 0,
    shutdownGraceMs: 1000,
    h0LivenessOnly: true,
  };
  await assert.rejects(
    startApiRuntime(config, { preopenReady: () => true }),
    /H0_LIVENESS_ONLY_REJECTS_PRODUCT_BINDINGS/,
  );
  await assert.rejects(
    startApiRuntime({ ...config, season1AdminLaunch: fixtureLaunch }),
    /H0_LIVENESS_ONLY_REJECTS_PRODUCT_BINDINGS/,
  );
  const runtime = await startApiRuntime(config);
  try {
    assert.equal(runtime.ready(), false);
    for (const [path, status] of [
      ['/healthz', 200],
      ['/readyz', 503],
    ]) {
      const res = await fetch(runtime.origin + path);
      assert.equal(res.status, status);
      const body = await res.json();
      assert.equal(body.mode, 'H0_LIVENESS_ONLY');
      assert.equal(body.ready, false);
      assert.equal(body.seasonStartAllowed, false);
      assert.equal(body.authoritativeMutationEnabled, false);
    }
    for (const path of [
      '/healthz?x=1',
      '/v1/admin/launch/status',
      '/v1/admin/launch/start',
      SEASON1_ADMIN_STATUS,
      SEASON1_ADMIN_START,
      '/readyzX',
    ]) {
      assert.equal((await fetch(runtime.origin + path)).status, 404);
    }
    for (const path of [SEASON1_ADMIN_STATUS, SEASON1_ADMIN_START])
      assert.equal(
        (await fetch(runtime.origin + path, { method: 'POST' })).status,
        404,
      );
    assert.equal(
      (await fetch(runtime.origin + '/healthz', { method: 'POST' })).status,
      405,
    );
  } finally {
    await runtime.shutdown();
  }
});

test('registered PREOPEN read-only explicitly rejects admin launch configuration before binding', async () => {
  await assert.rejects(
    startApiRuntime(
      {
        environment: 'production',
        host: '127.0.0.1',
        port: 0,
        shutdownGraceMs: 1000,
        season1AdminLaunch: fixtureLaunch,
      },
      {
        preopenReady: () => true,
        preopenReadConfiguration: { readerRole: 'fixture' },
      },
    ),
    /PREOPEN_READ_ONLY_SCOPE_REQUIRED/,
  );
});
