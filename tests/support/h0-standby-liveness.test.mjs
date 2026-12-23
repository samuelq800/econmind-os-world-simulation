import assert from 'node:assert/strict';
import test from 'node:test';
import { startApiRuntime } from '../../apps/world-api/dist/runtime.js';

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
      '/readyzX',
    ]) {
      assert.equal((await fetch(runtime.origin + path)).status, 404);
    }
    assert.equal(
      (await fetch(runtime.origin + '/healthz', { method: 'POST' })).status,
      405,
    );
  } finally {
    await runtime.shutdown();
  }
});
