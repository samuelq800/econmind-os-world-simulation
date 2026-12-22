import test from 'node:test';
import assert from 'node:assert/strict';
import {
  planSeason1Allocations as plan,
  revalidateSeason1Plan as revalidate,
} from '../../scripts/season1-allocation-plan.mjs';
const seedHex = '42'.repeat(32),
  seasonId = '20000000-0000-4000-8000-000000000001';
const approval = {
  first: { messageId: 'SYNTHETIC_A', sentAt: '2026-11-29T00:00:00Z' },
  second: { messageId: 'SYNTHETIC_B', sentAt: '2026-11-29T00:01:00Z' },
};
function team(n, locked = false, members = 1, preference = null) {
  return {
    teamId: `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    teamRef: `SYNTHETIC_${n}`,
    seasonId,
    status: 'recruiting',
    capacity: 6,
    locked,
    memberCount: members,
    validMemberCount: members,
    captainRows: 1,
    captainMatches: true,
    membershipHash: 'a'.repeat(64),
    teamHash: String(n).padStart(64, '0'),
    memberUpdatesSinceApprovedSnapshot: 0,
    preference,
  };
}
function setup() {
  const choice = {
    code: '67',
    selectedAt: '2026-11-28T00:00:00Z',
    seasonMatches: true,
    submitterStillMember: true,
  };
  return {
    snapshot: {
      seasonCode: 'season-1',
      seasonId,
      maximumTeamSize: 6,
      snapshotAt: '2026-11-29T00:02:00Z',
      teams: [
        team(1, true, 3, choice),
        team(2, true),
        team(3, false, 6),
        team(4, false, 5),
      ],
      activePreferences: [
        { teamId: team(1).teamId, countryCode: '67', seasonMatches: true },
      ],
      selectableCountryCodes: ['01', '02', '03', '67'],
      countryAllocationTable: null,
      duplicateMembershipSubjects: 0,
      crossSeasonMemberships: 0,
    },
    baseline: {
      sourceSeasonId: seasonId,
      selectionAudit: [
        {
          teamRef: 'SYNTHETIC_1',
          memberCount: 3,
          teamStatus: 'recruiting',
          countryCode: '67',
          selectedAt: choice.selectedAt,
        },
      ],
    },
    approval,
    seedHex,
  };
}
test('keeps approved choices and implements locked OR full, including locked small teams', () => {
  const p = plan(setup());
  assert.equal(p.first.length, 1);
  assert.equal(p.first[0].countryCode, '67');
  assert.deepEqual(
    new Set(p.second.map((x) => x.teamRef)),
    new Set(['SYNTHETIC_2', 'SYNTHETIC_3']),
  );
  assert.ok(p.second.every((x) => x.countryCode !== '67'));
  assert.equal(new Set(p.second.map((x) => x.countryCode)).size, 2);
});
test('fixed seed and canonical input ordering reproduce exactly without reroll', () => {
  const a = setup(),
    b = structuredClone(a);
  b.snapshot.teams.reverse();
  b.snapshot.selectableCountryCodes.reverse();
  assert.deepEqual(plan(a).second, plan(b).second);
  assert.deepEqual(plan(a), plan(a));
});
test('all new valid selections, existing allocations and exclusions remain protected', () => {
  const input = setup();
  input.snapshot.teams.push(team(5, true, 3, { code: '02' }));
  input.snapshot.activePreferences.push({
    teamId: team(5).teamId,
    countryCode: '02',
    seasonMatches: true,
  });
  input.snapshot.existingAllocations = [
    { teamId: team(6).teamId, countryCode: '03' },
  ];
  input.excludedCountryCodes = ['01'];
  const p = plan(input);
  assert.equal(p.second.length, 0);
  assert.equal(
    p.held.filter((x) => x.reason === 'INSUFFICIENT_UNRESERVED_COUNTRIES')
      .length,
    2,
  );
});
test('drifted approved records are held and never recycled into the second batch', () => {
  for (const change of [
    { locked: false },
    { memberCount: 4, validMemberCount: 4 },
    { memberUpdatesSinceApprovedSnapshot: 1 },
    { preference: { code: '03' } },
  ]) {
    const input = setup();
    Object.assign(input.snapshot.teams[0], change);
    const p = plan(input);
    assert.equal(p.first.length, 0);
    assert.ok(p.held.some((x) => x.teamRef === 'SYNTHETIC_1'));
    assert.ok(!p.second.some((x) => x.teamRef === 'SYNTHETIC_1'));
  }
});
test('ineligible teams do not receive countries even when countries remain', () => {
  for (const change of [
    { status: 'dissolved' },
    { status: 'frozen' },
    { captainRows: 2 },
    { validMemberCount: 0 },
    { validMemberCount: 0, memberCount: 1 },
    { captainMatches: false },
    { seasonId: 'OTHER' },
  ]) {
    const input = setup();
    Object.assign(input.snapshot.teams[1], change);
    assert.ok(!plan(input).second.some((x) => x.teamRef === 'SYNTHETIC_2'));
  }
});
test('shortage creates a fixed fair subset without replacement or reserved-country relaxation', () => {
  const input = setup();
  input.snapshot.selectableCountryCodes = ['01', '67'];
  const p = plan(input);
  assert.equal(p.second.length, 1);
  assert.equal(p.second[0].countryCode, '01');
  assert.equal(p.held.filter((x) => x.batch === 2).length, 1);
});
test('preflight drops changed or newly reserved assignments without changing unaffected draws', () => {
  const input = setup(),
    p = plan(input),
    current = structuredClone(input.snapshot),
    chosen = p.second[0];
  current.activePreferences.push({
    teamId: team(99).teamId,
    countryCode: chosen.countryCode,
    seasonMatches: true,
  });
  const r = revalidate(p, current);
  assert.ok(r.held.some((x) => x.teamId === chosen.teamId));
  assert.deepEqual(
    r.valid,
    p.first.concat(p.second).filter((x) => x.teamId !== chosen.teamId),
  );
});
test('preflight recognizes existing correct records and never proposes overwrites', () => {
  const input = setup(),
    p = plan(input),
    current = structuredClone(input.snapshot);
  current.existingAllocations = [p.first[0]];
  const r = revalidate(p, current);
  assert.ok(r.held.some((x) => x.reason === 'ALREADY_CORRECT'));
  assert.ok(!r.valid.some((x) => x.teamId === p.first[0].teamId));
  current.existingAllocations[0] = { ...p.first[0], countryCode: '01' };
  assert.ok(
    revalidate(p, current).held.some(
      (x) => x.reason === 'EXISTING_ALLOCATION_CONFLICT',
    ),
  );
});
test('preflight removes unlocks, roster changes and newly prohibited countries', () => {
  const input = setup(),
    p = plan(input);
  for (const update of [
    (s) => (s.teams[1].teamHash = 'changed'),
    (s) => (s.teams[1].membershipHash = 'changed'),
    (s) =>
      (s.excludedCountryCodes = [
        p.second.find((x) => x.teamRef === 'SYNTHETIC_2').countryCode,
      ]),
  ]) {
    const current = structuredClone(input.snapshot);
    update(current);
    assert.ok(
      revalidate(p, current).held.some((x) => x.teamRef === 'SYNTHETIC_2'),
    );
  }
});
test('scope errors, duplicate choices and uninspected existing targets fail closed', () => {
  for (const modify of [
    (s) => (s.duplicateMembershipSubjects = 1),
    (s) => (s.countryAllocationTable = 'new.unknown'),
    (s) =>
      s.activePreferences.push({ ...s.activePreferences[0], teamId: 'other' }),
  ]) {
    const input = setup();
    modify(input.snapshot);
    assert.throws(() => plan(input));
  }
});
