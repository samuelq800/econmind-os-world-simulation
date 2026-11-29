import test from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { createSeason1LobbySupabaseMyTeamReader } = await import(
  pathToFileURL(
    resolve(
      process.env.SEASON1_REHEARSAL_BUILD_ROOT,
      'apps/world-api/src/integration/season1-lobby-supabase-reader.js',
    ),
  ).href
);
const { createSeason1CountryNavigationRpcSource } = await import(
  pathToFileURL(
    resolve(
      process.env.SEASON1_REHEARSAL_BUILD_ROOT,
      'apps/world-api/src/integration/season1-country-navigation-rpc-source.js',
    ),
  ).href
);
const origin = 'https://abcdefghijklmnopqrst.supabase.co';
const configuration = {
  projectRef: 'abcdefghijklmnopqrst',
  origin,
  publishableKey: 'sb_publishable_synthetic_key_1234567890',
};
function payload(extra = {}) {
  return {
    team: {
      id: '30000000-0000-4000-8000-000000000001',
      name: 'Synthetic team',
      code: 'SYNTHETIC_TEAM',
      description: '',
      capacity: 6,
      status: 'recruiting',
      recruitmentMode: 'open',
      preferredLanguage: 'English',
      teamStyle: 'balanced',
      captainUserId: '10000000-0000-4000-8000-000000000001',
      ...extra,
    },
    membership: { memberRole: 'member', isReady: false },
    members: [],
  };
}
async function read(value) {
  const reader = createSeason1LobbySupabaseMyTeamReader({
    configuration,
    fetch: async (url, init) => {
      assert.equal(url, origin + '/rest/v1/rpc/get_world_preseason_my_team');
      assert.equal(init.body, '{}');
      assert.equal(init.headers.authorization, 'Bearer synthetic-session');
      return Response.json(value);
    },
  });
  return reader.readMyTeam({ accessToken: 'synthetic-session' });
}
test('current live RPC field recruitmentLocked accepts only a boolean', async () => {
  for (const recruitmentLocked of [true, false]) {
    const result = await read(payload({ recruitmentLocked }));
    assert.equal(result.kind, 'OK');
    assert.equal(result.data.team.recruitmentLocked, recruitmentLocked);
  }
  for (const recruitmentLocked of ['true', 1, null])
    assert.equal(
      (await read(payload({ recruitmentLocked }))).kind,
      'CONTRACT_INVALID',
    );
});
test('historical response and no-team response preserve their existing contract', async () => {
  const old = await read(payload());
  assert.equal(old.kind, 'OK');
  assert.equal(Object.hasOwn(old.data.team, 'recruitmentLocked'), false);
  const none = await read({ team: null, membership: null, members: [] });
  assert.equal(none.kind, 'OK');
  assert.equal(none.data.team, null);
});
test('unexpected country or authority fields remain rejected', async () => {
  for (const extra of [
    { countryCode: '67' },
    { worldAuthorityGranted: true },
    { recruitmentLocked: true, office: 'CAPTAIN' },
  ])
    assert.equal((await read(payload(extra))).kind, 'CONTRACT_INVALID');
});

test('country-only registration RPC source uses the verified bearer and fixed no-argument endpoint', async () => {
  const source = createSeason1CountryNavigationRpcSource({
    configuration,
    seasonId: 'SYNTHETIC_SEASON',
    fetch: async (url, init) => {
      assert.equal(url, origin + '/rest/v1/rpc/get_world_preseason_my_country');
      assert.equal(init.method, 'POST');
      assert.equal(init.body, '{}');
      assert.equal(
        init.headers.authorization,
        'Bearer synthetic-verified-session',
      );
      assert.equal(init.credentials, 'omit');
      return Response.json({
        ok: true,
        kind: 'BOUND',
        countryCode: '67',
        href: '/?atlas=explorer&country=67',
        worldAuthorityGranted: false,
      });
    },
  });
  assert.deepEqual(
    await source.readCountry({
      verifiedSubject: 'SYNTHETIC_SUBJECT',
      seasonId: 'SYNTHETIC_SEASON',
      accessToken: 'synthetic-verified-session',
      signal: new AbortController().signal,
    }),
    { kind: 'BOUND', countryCode: '67', worldAuthorityGranted: false },
  );
});
test('an absent registration RPC never falls back to preferences, seats or privileged keys', async () => {
  let calls = 0;
  const source = createSeason1CountryNavigationRpcSource({
    configuration,
    seasonId: 'SYNTHETIC_SEASON',
    fetch: async () => {
      calls++;
      return Response.json({ code: 'PGRST202' }, { status: 404 });
    },
  });
  await assert.rejects(
    () =>
      source.readCountry({
        seasonId: 'SYNTHETIC_SEASON',
        verifiedSubject: 'SYNTHETIC_SUBJECT',
        accessToken: 'synthetic-verified-session',
        signal: new AbortController().signal,
      }),
    /RPC_UNAVAILABLE/,
  );
  assert.equal(calls, 1);
});
test('registration RPC responses cannot inject an authority grant or another navigation URL', async () => {
  for (const value of [
    {
      ok: true,
      kind: 'BOUND',
      countryCode: '67',
      href: 'https://wrong.invalid/',
      worldAuthorityGranted: false,
    },
    {
      ok: true,
      kind: 'BOUND',
      countryCode: '67',
      href: '/?atlas=explorer&country=67',
      worldAuthorityGranted: true,
    },
  ]) {
    const source = createSeason1CountryNavigationRpcSource({
      configuration,
      seasonId: 'SYNTHETIC_SEASON',
      fetch: async () => Response.json(value),
    });
    await assert.rejects(
      () =>
        source.readCountry({
          seasonId: 'SYNTHETIC_SEASON',
          verifiedSubject: 'SYNTHETIC_SUBJECT',
          accessToken: 'synthetic-verified-session',
          signal: new AbortController().signal,
        }),
      /INVALID_COUNTRY_NAVIGATION_RPC/,
    );
  }
});
