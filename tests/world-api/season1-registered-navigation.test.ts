import { describe, expect, it, vi } from 'vitest';
import {
  createRegisteredSeason1CountryRoute,
  readSeason1NodeRoutes,
} from '../../apps/world-api/src/integration/season1-registered-navigation.js';

const projectRef = 'abcdefghijklmnopqrst';
const origin = 'https://' + projectRef + '.supabase.co';
const lobby = {
  projectRef,
  origin,
  publishableKey: 'sb_publishable_synthetic_lobby_key_123456',
};
const environment = {
  WORLD_LOBBY_API_ENABLED: 'true',
  WORLD_LOBBY_SUPABASE_PROJECT_REF: projectRef,
  WORLD_LOBBY_SUPABASE_URL: origin,
  WORLD_LOBBY_SUPABASE_PUBLISHABLE_KEY: lobby.publishableKey,
};

describe('registered Season 1 country navigation', () => {
  it('keeps country navigation opt-in independently of the team reader', () => {
    expect(readSeason1NodeRoutes({})).toEqual({});
    expect(readSeason1NodeRoutes(environment)).toEqual({
      season1MyTeam: lobby,
    });
    expect(
      readSeason1NodeRoutes({
        ...environment,
        WORLD_LOBBY_COUNTRY_NAVIGATION_ENABLED: 'true',
      }),
    ).toEqual({
      season1MyTeam: lobby,
      season1ConfirmedCountry: true,
    });
    expect(() =>
      readSeason1NodeRoutes({ WORLD_LOBBY_COUNTRY_NAVIGATION_ENABLED: 'true' }),
    ).toThrow('REGISTERED_LOBBY_REQUIRED');
  });

  it('requires the same Supabase project for the registered JWT and the country RPC', () => {
    const read = {
      auth: {
        projectRef,
        expectedIssuer: origin + '/auth/v1',
        jwksUrl: origin + '/auth/v1/.well-known/jwks.json',
        audience: 'authenticated',
      },
      routeOptions: { allowedOrigins: ['https://player.example'] },
    };
    const upstream = vi.fn<typeof fetch>();
    expect(
      typeof createRegisteredSeason1CountryRoute(lobby, read, upstream),
    ).toBe('function');
    expect(() =>
      createRegisteredSeason1CountryRoute(lobby, undefined, upstream),
    ).toThrow('REGISTERED_IDENTITY_REQUIRED');
    expect(() =>
      createRegisteredSeason1CountryRoute(
        { ...lobby, projectRef: 'tsrqponmlkjihgfedcba' },
        read,
        upstream,
      ),
    ).toThrow('REGISTERED_IDENTITY_REQUIRED');
    expect(upstream).not.toHaveBeenCalled();
  });
});
