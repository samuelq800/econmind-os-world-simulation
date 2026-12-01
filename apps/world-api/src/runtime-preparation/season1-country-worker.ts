import { SEASON1_CONFIRMED_COUNTRY_PATH } from '../integration/season1-confirmed-country-route.js';
import {
  createRegisteredSeason1CountryFetchHandler,
  readSeason1NodeRoutes,
} from '../integration/season1-registered-navigation.js';

// Workerd accepts manual redirects. Both readers reject non-2xx responses.
const upstream: typeof fetch = (input, init) =>
  fetch(input, { ...init, redirect: 'manual' });

const handlers = new WeakMap<
  NodeJS.ProcessEnv,
  ReturnType<typeof createRegisteredSeason1CountryFetchHandler>
>();

export default {
  async fetch(
    request: Request,
    environment: NodeJS.ProcessEnv,
  ): Promise<Response> {
    const headers = { 'cache-control': 'private, no-store' };
    if (new URL(request.url).pathname !== SEASON1_CONFIRMED_COUNTRY_PATH)
      return new Response(null, { status: 404, headers });

    let handle = handlers.get(environment);
    if (!handle) {
      try {
        const { season1MyTeam: lobby, season1ConfirmedCountry } =
          readSeason1NodeRoutes(environment);
        if (!season1ConfirmedCountry || !lobby)
          return new Response(null, { status: 503, headers });

        const issuer = lobby.origin + '/auth/v1';
        handle = createRegisteredSeason1CountryFetchHandler(
          lobby,
          {
            auth: {
              projectRef: lobby.projectRef,
              expectedIssuer: issuer,
              jwksUrl: issuer + '/.well-known/jwks.json',
              audience: 'authenticated',
            },
            routeOptions: { allowedOrigins: ['https://econmind.group'] },
          },
          upstream,
          upstream,
        );
        handlers.set(environment, handle);
      } catch {
        return new Response(null, { status: 503, headers });
      }
    }
    return handle(request);
  },
};
