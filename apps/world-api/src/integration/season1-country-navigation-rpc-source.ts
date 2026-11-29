import {
  parseSeason1LobbySupabaseConfiguration,
  type Season1LobbySupabaseConfiguration,
} from './season1-lobby-supabase-reader.js';
import type { Season1CountryNavigationSource } from './season1-confirmed-country-route.js';

/** Candidate reader for the candidate country-only registration RPC. It neither
 * installs that RPC nor falls back to preferences or an Office/seat table.
 * Constructor input is reviewed server configuration, never request parameters.
 */
export function createSeason1CountryNavigationRpcSource(input: {
  readonly configuration: Season1LobbySupabaseConfiguration;
  readonly seasonId: string;
  readonly fetch?: typeof fetch;
}): Season1CountryNavigationSource {
  const configuration = parseSeason1LobbySupabaseConfiguration({
    WORLD_LOBBY_SUPABASE_PROJECT_REF: input.configuration.projectRef,
    WORLD_LOBBY_SUPABASE_URL: input.configuration.origin,
    WORLD_LOBBY_SUPABASE_PUBLISHABLE_KEY: input.configuration.publishableKey,
  });
  const endpoint =
    configuration.origin + '/rest/v1/rpc/get_world_preseason_my_country';
  const requestFetch = input.fetch ?? fetch;
  return Object.freeze({
    async readCountry(
      request: Parameters<Season1CountryNavigationSource['readCountry']>[0],
    ) {
      if (request.seasonId !== input.seasonId)
        throw new Error('NAVIGATION_SEASON_MISMATCH');
      const response = await requestFetch(endpoint, {
        method: 'POST',
        body: '{}',
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          apikey: configuration.publishableKey,
          authorization: 'Bearer ' + request.accessToken,
        },
        signal: request.signal,
      });
      if (!response.ok) throw new Error('COUNTRY_NAVIGATION_RPC_UNAVAILABLE');
      const text = await response.text();
      if (text.length > 4096) throw new Error('INVALID_COUNTRY_NAVIGATION_RPC');
      const value: unknown = JSON.parse(text);
      if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('INVALID_COUNTRY_NAVIGATION_RPC');
      const row = value as Record<string, unknown>;
      if (row.ok !== true || row.worldAuthorityGranted !== false)
        throw new Error('INVALID_COUNTRY_NAVIGATION_RPC');
      if (
        row.kind === 'UNBOUND' &&
        Object.keys(row).sort().join(',') ===
          'kind,ok,reason,worldAuthorityGranted' &&
        ['NO_ACTIVE_MEMBERSHIP', 'NO_CONFIRMED_ALLOCATION'].includes(
          String(row.reason),
        )
      )
        return {
          kind: 'UNBOUND' as const,
          reason: row.reason as string,
          worldAuthorityGranted: false as const,
        };
      if (
        row.kind === 'BOUND' &&
        Object.keys(row).sort().join(',') ===
          'countryCode,href,kind,ok,worldAuthorityGranted' &&
        typeof row.countryCode === 'string' &&
        /^(0[1-9]|[1-6][0-9]|70)$/u.test(row.countryCode) &&
        row.href === `/?atlas=explorer&country=${row.countryCode}`
      )
        return {
          kind: 'BOUND' as const,
          countryCode: row.countryCode,
          worldAuthorityGranted: false as const,
        };
      throw new Error('INVALID_COUNTRY_NAVIGATION_RPC');
    },
  });
}
