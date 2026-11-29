import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveConfirmedCountryNavigation as resolve } from '../../apps/world-api/src/integration/season1-confirmed-country-navigation.ts';

// Synthetic identifiers only. No live account, team or assignment fixtures.
const subject = '10000000-0000-4000-8000-000000000001';
const teammate = '10000000-0000-4000-8000-000000000002';
const outsider = '10000000-0000-4000-8000-000000000003';
const seasonId = '20000000-0000-4000-8000-000000000001';
const otherSeason = '20000000-0000-4000-8000-000000000002';
const teamId = '30000000-0000-4000-8000-000000000001';
const otherTeam = '30000000-0000-4000-8000-000000000002';
const worldId = 'WORLD_FIXTURE';
const membership = {
  seasonId,
  teamId,
  userId: subject,
  accountActive: true,
  teamActive: true,
};
const allocation = {
  seasonId,
  teamId,
  worldId,
  countryCode: '67',
  worldCountryId: 'COUNTRY_FIXTURE',
  status: 'CONFIRMED',
  confirmedAt: '2026-11-29T00:00:00Z',
  confirmationRef: 'FIXTURE_CONFIRMATION_1',
};
const base = {
  verifiedSubject: subject,
  seasonId,
  worldId,
  memberships: [membership],
  allocations: [allocation],
};
const reason = (input) => {
  const result = resolve({ ...base, ...input });
  assert.equal(result.kind, 'UNBOUND');
  assert.equal(result.worldAuthorityGranted, false);
  return result.reason;
};

test('current members resolve the same formal country without gaining authority', () => {
  const memberships = [membership, { ...membership, userId: teammate }];
  const captain = resolve({ ...base, memberships });
  const member = resolve({ ...base, memberships, verifiedSubject: teammate });
  assert.equal(captain.kind, 'BOUND');
  assert.deepEqual(member, captain);
  assert.equal(member.worldAuthorityGranted, false);
});
test('no connected final source stays unbound', () => {
  assert.equal(
    reason({ allocations: null }),
    'FINAL_ALLOCATION_SOURCE_UNAVAILABLE',
  );
});
test('saved preferences and drafts cannot grant a default country', () => {
  assert.equal(
    reason({ allocations: [{ ...allocation, status: 'DRAFT' }] }),
    'NO_CONFIRMED_ALLOCATION',
  );
  assert.equal(
    reason({
      allocations: [
        {
          teamId,
          countryCode: '67',
          selectedAt: allocation.confirmedAt,
          releasedAt: null,
        },
      ],
    }),
    'NO_CONFIRMED_ALLOCATION',
  );
});
test('outsiders and removed members receive no assignment', () => {
  assert.equal(reason({ verifiedSubject: outsider }), 'NO_ACTIVE_MEMBERSHIP');
  assert.equal(reason({ memberships: [] }), 'NO_ACTIVE_MEMBERSHIP');
});
test('inactive accounts and dissolved teams stay unbound', () => {
  for (const field of ['accountActive', 'teamActive'])
    assert.equal(
      reason({ memberships: [{ ...membership, [field]: false }] }),
      'NO_ACTIVE_MEMBERSHIP',
    );
});
test('cross-season membership and allocation cannot leak into this season', () => {
  assert.equal(
    reason({ memberships: [{ ...membership, seasonId: otherSeason }] }),
    'NO_ACTIVE_MEMBERSHIP',
  );
  assert.equal(
    reason({ allocations: [{ ...allocation, seasonId: otherSeason }] }),
    'NO_CONFIRMED_ALLOCATION',
  );
});
test('another team or another World does not supply a default', () => {
  assert.equal(
    reason({ allocations: [{ ...allocation, teamId: otherTeam }] }),
    'NO_CONFIRMED_ALLOCATION',
  );
  assert.equal(
    reason({ allocations: [{ ...allocation, worldId: 'OTHER_WORLD' }] }),
    'NO_CONFIRMED_ALLOCATION',
  );
});
test('duplicate membership and conflicting team assignments fail closed', () => {
  assert.equal(
    reason({ memberships: [membership, { ...membership, teamId: otherTeam }] }),
    'MEMBERSHIP_CONFLICT',
  );
  assert.equal(
    reason({ allocations: [allocation, { ...allocation, countryCode: '68' }] }),
    'ALLOCATION_CONFLICT',
  );
});
test('two teams cannot share the same country code or canonical country ID', () => {
  for (const other of [
    { ...allocation, teamId: otherTeam, worldCountryId: 'OTHER_COUNTRY' },
    { ...allocation, teamId: otherTeam, countryCode: '68' },
  ])
    assert.equal(
      reason({ allocations: [allocation, other] }),
      'ALLOCATION_CONFLICT',
    );
});
test('released allocations and missing confirmation provenance remain unusable', () => {
  assert.equal(
    reason({ allocations: [{ ...allocation, status: 'RELEASED' }] }),
    'NO_CONFIRMED_ALLOCATION',
  );
  for (const invalid of [
    { confirmationRef: null },
    { confirmedAt: null },
    { confirmedAt: 'invalid' },
    { countryCode: '71' },
    { worldCountryId: '../other' },
  ])
    assert.equal(
      reason({ allocations: [{ ...allocation, ...invalid }] }),
      'ALLOCATION_CONFLICT',
    );
});
test('client country selectors do not choose the navigation context', () => {
  assert.deepEqual(
    resolve({ ...base, countryCode: '01', teamId: otherTeam }),
    resolve(base),
  );
});
test('repeated resolution is stable and leaves all source records unchanged', () => {
  const before = JSON.stringify(base);
  assert.deepEqual(resolve(base), resolve(base));
  assert.equal(JSON.stringify(base), before);
});
