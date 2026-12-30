import { describe, expect, it } from 'vitest';
import { startApiRuntime } from '../../apps/world-api/src/runtime.js';
import { preopenObservationDeadline } from '../../apps/world-api/src/runtime/registered-preopen-observation.js';

describe('PREOPEN observation freshness', () => {
  it.each([
    { interval: 5000, remaining: 600, elapsed: 921, budget: 600 },
    { interval: 5000, remaining: 60000, elapsed: 1050, budget: 5000 },
  ])(
    'includes the read duration within the $budget ms readiness window',
    async ({ interval, remaining, elapsed, budget }) => {
      // Pure local timing. No database, registration or identity fixtures.
      const started = 1000;
      let now = started;
      let until = 0;
      const runtime = await startApiRuntime(
        { environment: 'ci', host: '127.0.0.1', port: 0, shutdownGraceMs: 50 },
        { preopenReady: () => now < until },
      );
      const status = async () => {
        const result = await fetch(runtime.origin + '/readyz');
        expect(await result.json()).toMatchObject({
          ready: result.status === 200,
        });
        return result.status;
      };
      try {
        expect(await status()).toBe(503);
        now += elapsed;
        until = preopenObservationDeadline(started, interval, remaining);
        expect(until).toBe(started + budget);
        expect(await status()).toBe(elapsed < budget ? 200 : 503);
        now = Math.max(now, started + budget);
        expect(await status()).toBe(503);
        // A fresh observation can restore readiness without a new listener.
        until = preopenObservationDeadline(now, interval, remaining);
        expect(await status()).toBe(200);
        now += budget;
        expect(await status()).toBe(503);
      } finally {
        await runtime.shutdown();
      }
    },
  );
});
