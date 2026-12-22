import type { Season1MyTeamReader } from './season1-lobby-supabase-reader.js';
import type { Season1CountryFactsSource } from './season1-confirmed-country-route.js';
import type { ConfirmedCountryAllocation } from './season1-confirmed-country-navigation.js';

/** Optional source composition, never auto-enabled. The manifest must be a
 * reviewed, formally confirmed SERVER allocation snapshot, not preferences.
 * Its immutable rows are paired with a fresh same-user RPC membership snapshot.
 * No new database table, privileged credential, role or seat is needed here.
 */
export function createSeason1ConfirmedManifestSource(input: {
  readonly reader: Season1MyTeamReader;
  /** Operator-verified UUID for the RPC's fixed season-1 source, not a selector. */
  readonly seasonId: string;
  readonly worldId: string;
  readonly allocations: readonly ConfirmedCountryAllocation[] | null;
}): Season1CountryFactsSource {
  const allocations =
    input.allocations === null
      ? null
      : Object.freeze(
          input.allocations.map((row) => Object.freeze({ ...row })),
        );
  return Object.freeze({
    async readSnapshot(
      request: Parameters<Season1CountryFactsSource['readSnapshot']>[0],
    ) {
      if (
        request.seasonId !== input.seasonId ||
        request.worldId !== input.worldId
      )
        throw new Error('COUNTRY_SOURCE_SCOPE_MISMATCH');
      const result = await input.reader.readMyTeam({
        accessToken: request.accessToken,
        signal: request.signal,
      });
      if (
        result.kind === 'UNAUTHENTICATED' ||
        result.kind === 'AUTHORIZATION_DENIED'
      )
        return { memberships: [], allocations };
      if (result.kind !== 'OK')
        throw new Error('MEMBERSHIP_SOURCE_UNAVAILABLE');
      const { team, membership, members } = result.data;
      if (!team || !membership) return { memberships: [], allocations };
      const own = members.filter(
        (row) => row.userId === request.verifiedSubject,
      );
      if (own.length !== 1 || own[0]!.memberRole !== membership.memberRole)
        throw new Error('MEMBERSHIP_SOURCE_NOT_COHERENT');
      return {
        memberships: [
          {
            seasonId: input.seasonId,
            teamId: team.id,
            userId: request.verifiedSubject,
            // The reviewed RPC calls world_preseason_require_participant, which
            // enforces the caller's active account before returning a snapshot.
            accountActive: true,
            teamActive: !['dissolved', 'frozen'].includes(team.status),
          },
        ],
        allocations,
      };
    },
  });
}
