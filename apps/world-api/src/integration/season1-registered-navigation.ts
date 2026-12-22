import type { ExplicitReadPreparationConfig } from '../runtime-preparation/explicit-read-preparation-config.js';
import {
  createSeason1ConfirmedCountryRoute,
  createSeason1ConfirmedCountryFetchHandler,
} from './season1-confirmed-country-route.js';
import { createSeason1CountryNavigationRpcSource } from './season1-country-navigation-rpc-source.js';
import type { Season1LobbySupabaseConfiguration } from './season1-lobby-supabase-reader.js';
import { readSeason1MyTeamRouteConfiguration } from './season1-my-team-route.js';
import { createSupabaseJwksSignatureVerifier } from './supabase-jwks-signature-verifier.js';

export interface Season1NodeRoutes {
  readonly season1MyTeam?: Season1LobbySupabaseConfiguration;
  readonly season1ConfirmedCountry?: true;
}

export function readSeason1NodeRoutes(
  environment: NodeJS.ProcessEnv,
): Season1NodeRoutes {
  const lobby = readSeason1MyTeamRouteConfiguration(environment);
  const enabled = environment.WORLD_LOBBY_COUNTRY_NAVIGATION_ENABLED;
  if (enabled !== undefined && enabled !== 'true' && enabled !== 'false')
    throw Error('SEASON1_COUNTRY_NAVIGATION_FLAG_INVALID');
  if (enabled === 'true' && !lobby)
    throw Error('SEASON1_COUNTRY_REGISTERED_LOBBY_REQUIRED');
  return {
    ...(lobby ? { season1MyTeam: lobby } : {}),
    ...(enabled === 'true' ? { season1ConfirmedCountry: true } : {}),
  };
}

function registeredCountryConfiguration(
  lobby: Season1LobbySupabaseConfiguration | undefined,
  read:
    Pick<ExplicitReadPreparationConfig, 'auth' | 'routeOptions'> | undefined,
  requestFetch?: typeof fetch,
  jwksFetch?: typeof fetch,
) {
  if (
    !lobby ||
    !read ||
    lobby.projectRef !== read.auth.projectRef ||
    lobby.origin + '/auth/v1' !== read.auth.expectedIssuer
  )
    throw Error('SEASON1_COUNTRY_REGISTERED_IDENTITY_REQUIRED');
  // The fixed zero-argument RPC resolves the season-1 record inside its snapshot.
  const seasonId = 'season-1';
  return {
    browserOrigin: read.routeOptions.allowedOrigins,
    expectedIssuer: read.auth.expectedIssuer,
    audience: read.auth.audience,
    seasonId,
    verifier: createSupabaseJwksSignatureVerifier({
      ...read.auth,
      ...(jwksFetch ? { fetch: jwksFetch } : {}),
    }),
    source: createSeason1CountryNavigationRpcSource({
      configuration: lobby,
      seasonId,
      ...(requestFetch ? { fetch: requestFetch } : {}),
    }),
  };
}

export function createRegisteredSeason1CountryRoute(
  ...configuration: Parameters<typeof registeredCountryConfiguration>
) {
  return createSeason1ConfirmedCountryRoute(
    registeredCountryConfiguration(...configuration),
  );
}

export function createRegisteredSeason1CountryFetchHandler(
  ...configuration: Parameters<typeof registeredCountryConfiguration>
) {
  return createSeason1ConfirmedCountryFetchHandler(
    registeredCountryConfiguration(...configuration),
  );
}
