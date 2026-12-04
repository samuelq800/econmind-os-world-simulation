import { DurableObject } from 'cloudflare:workers';
import {
  classifyProbe,
  handleStagingContainerProbe,
  respondProbe,
} from './probe.mjs';

const portNumber = 4101;

export class WorldStagingContainer extends DurableObject {
  #starting;
  #monitoring;

  #observeExit(container) {
    if (this.#monitoring) return;
    this.#monitoring = container
      .monitor()
      .catch(() => console.error('WORLD_STAGING_CONTAINER_STOPPED'))
      .finally(() => {
        this.#monitoring = undefined;
      });
    this.ctx.waitUntil(this.#monitoring);
  }

  async #probe() {
    const container = this.ctx.container;
    if (!container) return false;
    if (!container.running)
      container.start({
        image: container.images.base,
        instance: 'lite',
        enableInternet: false,
      });
    this.#observeExit(container);
    await container.setInactivityTimeout(120_000);
    const port = container.getTcpPort(portNumber);
    for (let attempt = 0; attempt < 12; attempt++) {
      try {
        const response = await port.fetch('http://container/healthz', {
          method: 'HEAD',
          signal: AbortSignal.timeout(700),
        });
        await response.body?.cancel();
        if (
          response.status === 200 &&
          response.headers.get('x-econmind-probe') === 'staging-hold-v1'
        )
          return true;
      } catch {
        // The port may not be listening yet. Never forward caller traffic.
      }
      if (attempt < 11) await globalThis.scheduler.wait(200);
    }
    return false;
  }

  fetch(request) {
    return handleStagingContainerProbe(request, () => {
      this.#starting ??= this.#probe().finally(() => {
        this.#starting = undefined;
      });
      return this.#starting;
    });
  }
}

export default {
  async fetch(request, env) {
    const match = classifyProbe(request);
    if (!match.path) return respondProbe(request, match.status);
    try {
      const probe = new Request(
        new URL(match.path, 'https://staging.internal'),
        {
          method: request.method,
        },
      );
      return await env.WORLD_STAGING_CONTAINER.getByName(
        'season1-staging',
      ).fetch(probe);
    } catch {
      return respondProbe(request, 503, 'container-unavailable');
    }
  },
};
