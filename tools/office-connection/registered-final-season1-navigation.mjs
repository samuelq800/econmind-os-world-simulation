// Only the local registered-child rehearsal uses this adapter. The API keeps its normal issuer, audience and JWT verification.
export function registeredFinalSeason1Navigation(descriptor) {
  if (descriptor.season1PrivateNavigation === undefined) return undefined;
  const config = descriptor.season1PrivateNavigation;
  const projectRef = 'abcdefghijklmnopqrst';
  const origin = 'https://' + projectRef + '.supabase.co';
  if (
    descriptor.database !== 'postwar_clone_season1_h4_trial' ||
    descriptor.playerCommandOrigin !== 'https://worldplay.test:46443' ||
    config.postgrest !== 'http://127.0.0.1:54946' ||
    typeof config.publishableKey !== 'string'
  )
    throw Error('ISOLATED_SEASON1_BROWSER_FIXTURE_REQUIRED');
  const allowed = new Set([
    '/rest/v1/rpc/get_world_preseason_my_team',
    '/rest/v1/rpc/get_world_preseason_my_country',
  ]);
  return {
    api: {
      season1MyTeam: {
        projectRef,
        origin,
        publishableKey: config.publishableKey,
      },
      season1ConfirmedCountry: true,
    },
    async fetch(input, options) {
      const endpoint = new URL(input);
      if (
        endpoint.origin !== origin ||
        endpoint.username ||
        endpoint.password ||
        endpoint.search ||
        endpoint.hash ||
        !allowed.has(endpoint.pathname) ||
        options?.method !== 'POST' ||
        options.redirect !== 'error' ||
        options.body !== '{}'
      )
        throw Error('EXPECTED_ISOLATED_SEASON1_PLAYER_RPC');
      return fetch(
        new URL(endpoint.pathname.slice('/rest/v1'.length), config.postgrest),
        options,
      );
    },
  };
}
