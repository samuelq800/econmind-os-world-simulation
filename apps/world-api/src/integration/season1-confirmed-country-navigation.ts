/** Inactive server-side preparation. The caller must verify the session first
 * and load these facts from one trusted snapshot. Never accept them from a
 * browser payload. Registration preferences cannot implement this source port.
 * Navigation context grants no Office, entitlement, seat or command capability.
 */
export interface CountryNavigationMembership {
  readonly seasonId: string;
  readonly teamId: string;
  readonly userId: string;
  readonly accountActive: boolean;
  readonly teamActive: boolean;
}

export interface ConfirmedCountryAllocation {
  readonly seasonId: string;
  readonly worldId: string;
  readonly teamId: string;
  readonly countryCode: string;
  readonly worldCountryId: string;
  readonly status: 'CONFIRMED' | 'DRAFT' | 'RELEASED';
  readonly confirmedAt: string | null;
  readonly confirmationRef: string | null;
}

export type CountryNavigationResult =
  | {
      readonly kind: 'BOUND';
      readonly seasonId: string;
      readonly worldId: string;
      readonly teamId: string;
      readonly countryCode: string;
      readonly worldCountryId: string;
      readonly worldAuthorityGranted: false;
    }
  | {
      readonly kind: 'UNBOUND';
      readonly reason:
        | 'INVALID_CONTEXT'
        | 'NO_ACTIVE_MEMBERSHIP'
        | 'MEMBERSHIP_CONFLICT'
        | 'FINAL_ALLOCATION_SOURCE_UNAVAILABLE'
        | 'NO_CONFIRMED_ALLOCATION'
        | 'ALLOCATION_CONFLICT';
      readonly worldAuthorityGranted: false;
    };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;
const worldIdentifier = /^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u;
const countryCode = /^(?:0[1-9]|[1-6][0-9]|70)$/u;

export function resolveConfirmedCountryNavigation(input: {
  readonly verifiedSubject: string;
  readonly seasonId: string;
  readonly worldId: string;
  readonly memberships: readonly CountryNavigationMembership[];
  /** null means the formal allocation source has not been connected. */
  readonly allocations: readonly ConfirmedCountryAllocation[] | null;
}): CountryNavigationResult {
  const unbound = (
    reason: Extract<CountryNavigationResult, { kind: 'UNBOUND' }>['reason'],
  ): CountryNavigationResult =>
    Object.freeze({ kind: 'UNBOUND', reason, worldAuthorityGranted: false });
  if (
    !uuid.test(input.verifiedSubject) ||
    !uuid.test(input.seasonId) ||
    !worldIdentifier.test(input.worldId)
  )
    return unbound('INVALID_CONTEXT');

  const memberships = input.memberships.filter(
    (row) =>
      row.userId === input.verifiedSubject && row.seasonId === input.seasonId,
  );
  if (memberships.length > 1) return unbound('MEMBERSHIP_CONFLICT');
  const membership = memberships[0];
  if (!membership || !membership.accountActive || !membership.teamActive)
    return unbound('NO_ACTIVE_MEMBERSHIP');
  if (!uuid.test(membership.teamId)) return unbound('INVALID_CONTEXT');
  if (input.allocations === null)
    return unbound('FINAL_ALLOCATION_SOURCE_UNAVAILABLE');

  const allocations = input.allocations.filter(
    (row) =>
      row.seasonId === input.seasonId &&
      row.worldId === input.worldId &&
      row.status === 'CONFIRMED',
  );
  const own = allocations.filter((row) => row.teamId === membership.teamId);
  if (own.length === 0) return unbound('NO_CONFIRMED_ALLOCATION');
  if (own.length !== 1) return unbound('ALLOCATION_CONFLICT');
  const allocation = own[0]!;
  if (
    !countryCode.test(allocation.countryCode) ||
    !worldIdentifier.test(allocation.worldCountryId) ||
    !allocation.confirmationRef?.trim() ||
    allocation.confirmationRef.length > 256 ||
    !allocation.confirmedAt ||
    !Number.isFinite(Date.parse(allocation.confirmedAt)) ||
    allocations.some(
      (other) =>
        other !== allocation &&
        (other.countryCode === allocation.countryCode ||
          other.worldCountryId === allocation.worldCountryId),
    )
  )
    return unbound('ALLOCATION_CONFLICT');

  return Object.freeze({
    kind: 'BOUND',
    seasonId: input.seasonId,
    worldId: input.worldId,
    teamId: membership.teamId,
    countryCode: allocation.countryCode,
    worldCountryId: allocation.worldCountryId,
    worldAuthorityGranted: false,
  });
}
