import { createHash, createHmac } from 'node:crypto';

export const allocationPlanHash = (value) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const ordered = (values) =>
  [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
function shuffle(values, seed, domain) {
  const output = [...values];
  let counter = 0;
  const randomIndex = (size) => {
    const width = 1n << 64n,
      bound = BigInt(size),
      limit = width - (width % bound);
    for (;;) {
      const bytes = createHmac('sha256', Buffer.from(seed, 'hex'))
        .update(domain + ':' + counter++)
        .digest();
      const value = bytes.readBigUInt64BE();
      if (value < limit) return Number(value % bound);
    }
  };
  for (let i = output.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [output[i], output[j]] = [output[j], output[i]];
  }
  return output;
}
const goodTeam = (team, snapshot) =>
  team.seasonId === snapshot.seasonId &&
  !['dissolved', 'frozen'].includes(team.status) &&
  team.validMemberCount > 0 &&
  team.validMemberCount === team.memberCount &&
  team.captainRows === 1 &&
  team.captainMatches &&
  team.capacity === snapshot.maximumTeamSize &&
  team.memberCount <= team.capacity;

/** Country-only planning. No network, database writes, profile output or roles.
 * snapshot is from one read-only query; firstApproval pins the earlier 15 rows.
 * Pool exclusions are operator/server facts, never loosened to satisfy capacity.
 */
export function planSeason1Allocations({
  snapshot,
  baseline,
  approval,
  seedHex,
  excludedCountryCodes = [],
}) {
  if (!/^[0-9a-f]{64}$/u.test(seedHex))
    throw new Error('FIXED_256_BIT_SEED_REQUIRED');
  if (
    snapshot.seasonCode !== 'season-1' ||
    snapshot.seasonId !== baseline.sourceSeasonId ||
    snapshot.maximumTeamSize <= 0 ||
    snapshot.duplicateMembershipSubjects ||
    snapshot.crossSeasonMemberships
  )
    throw new Error('SOURCE_SCOPE_OR_MEMBERSHIP_CONFLICT');
  if (
    snapshot.countryAllocationTable !== null &&
    !Array.isArray(snapshot.existingAllocations)
  )
    throw new Error('EXISTING_ALLOCATION_SNAPSHOT_REQUIRED');
  const existing = snapshot.existingAllocations ?? [];
  const choices = snapshot.activePreferences;
  if (
    new Set(choices.map((x) => x.countryCode)).size !== choices.length ||
    choices.some((x) => !x.seasonMatches)
  )
    throw new Error('PREFERENCE_CONFLICT');
  const protectedCountries = new Set([
    ...choices.map((x) => x.countryCode),
    ...existing.map((x) => x.countryCode),
    ...excludedCountryCodes,
  ]);
  const priorTeams = new Map(existing.map((x) => [x.teamId, x]));
  const teamsByRef = new Map(snapshot.teams.map((x) => [x.teamRef, x]));
  if (teamsByRef.size !== snapshot.teams.length)
    throw new Error('TEAM_REFERENCE_COLLISION');
  const firstIds = new Set();
  const first = [];
  const held = [];
  const alreadyCorrect = [];
  const row = (team, code, batch) => ({
    teamId: team.teamId,
    teamRef: team.teamRef,
    seasonId: snapshot.seasonId,
    countryCode: code,
    assignmentMethod:
      batch === 1 ? 'OWNER_CONFIRMED_SELECTION' : 'OWNER_AUTHORIZED_DRAW',
    approvalRef:
      batch === 1 ? approval.first.messageId : approval.second.messageId,
    confirmedAt: batch === 1 ? approval.first.sentAt : approval.second.sentAt,
    sourceSelectedAt: team.preference?.selectedAt ?? null,
    expectedTeamHash: team.teamHash,
    expectedMembershipHash: team.membershipHash,
    expectedMemberCount: team.memberCount,
    batch,
  });
  for (const old of baseline.selectionAudit) {
    const team = teamsByRef.get(old.teamRef);
    if (team) firstIds.add(team.teamId);
    const unchanged =
      team &&
      goodTeam(team, snapshot) &&
      team.locked &&
      team.memberCount === old.memberCount &&
      team.status === old.teamStatus &&
      team.memberUpdatesSinceApprovedSnapshot === 0 &&
      team.preference?.code === old.countryCode &&
      team.preference.seasonMatches &&
      team.preference.submitterStillMember &&
      Date.parse(team.preference.selectedAt) === Date.parse(old.selectedAt);
    if (!unchanged) {
      held.push({
        teamRef: old.teamRef,
        batch: 1,
        reason: 'APPROVED_SNAPSHOT_DRIFT',
      });
      continue;
    }
    const prior = priorTeams.get(team.teamId);
    if (prior) {
      (prior.countryCode === old.countryCode ? alreadyCorrect : held).push({
        teamRef: team.teamRef,
        batch: 1,
        reason:
          prior.countryCode === old.countryCode
            ? 'ALREADY_CORRECT'
            : 'EXISTING_ALLOCATION_CONFLICT',
      });
      continue;
    }
    if (
      existing.some((x) => x.countryCode === old.countryCode) ||
      excludedCountryCodes.includes(old.countryCode)
    ) {
      held.push({
        teamRef: team.teamRef,
        batch: 1,
        reason: 'COUNTRY_PROTECTED',
      });
      continue;
    }
    first.push(row(team, old.countryCode, 1));
    protectedCountries.add(old.countryCode);
  }
  const eligible = snapshot.teams.filter(
    (team) =>
      !firstIds.has(team.teamId) &&
      !team.preference &&
      !priorTeams.has(team.teamId) &&
      goodTeam(team, snapshot) &&
      (team.locked || team.validMemberCount >= snapshot.maximumTeamSize),
  );
  const pool = ordered(snapshot.selectableCountryCodes).filter(
    (code) => !protectedCountries.has(code),
  );
  if (
    new Set(pool).size !== pool.length ||
    pool.some((x) => !/^(0[1-9]|[1-6][0-9]|70)$/u.test(x))
  )
    throw new Error('INVALID_COUNTRY_POOL');
  const teamOrder = shuffle(
    ordered(eligible.map((x) => x.teamId)),
    seedHex,
    'TEAMS',
  );
  const countryOrder = shuffle(pool, seedHex, 'COUNTRIES');
  const byId = new Map(eligible.map((x) => [x.teamId, x]));
  const second = teamOrder
    .slice(0, countryOrder.length)
    .map((id, i) => row(byId.get(id), countryOrder[i], 2));
  for (const id of teamOrder.slice(countryOrder.length))
    held.push({
      teamRef: byId.get(id).teamRef,
      batch: 2,
      reason: 'INSUFFICIENT_UNRESERVED_COUNTRIES',
    });
  const snapshotHash = allocationPlanHash(snapshot);
  return {
    schema: 'SEASON1_COUNTRY_ALLOCATION_PLAN_V1',
    productionWritten: false,
    seasonId: snapshot.seasonId,
    snapshotAt: snapshot.snapshotAt,
    snapshotHash,
    approval,
    seedHex,
    seedCommitment: allocationPlanHash(seedHex),
    algorithm:
      'HMAC-SHA256 / 64-bit rejection sampling / Fisher-Yates / independent TEAM and COUNTRY domains',
    canonicalTeamOrder: ordered(eligible.map((x) => x.teamId)),
    canonicalCountryOrder: pool,
    protectedCountryCodes: ordered(protectedCountries),
    first,
    second,
    held,
    alreadyCorrect,
    batchId:
      'SEASON1_' +
      allocationPlanHash({ snapshotHash, seedHex, approval }).slice(0, 24),
  };
}

/** Final preflight never re-draws. New selections protect their countries;
 * unlocked/changed/removed teams and conflicts are held rather than overwritten.
 */
export function revalidateSeason1Plan(plan, current) {
  if (
    current.seasonId !== plan.seasonId ||
    current.duplicateMembershipSubjects ||
    current.crossSeasonMemberships
  )
    throw new Error('CURRENT_SNAPSHOT_CONFLICT');
  if (
    current.countryAllocationTable !== null &&
    !Array.isArray(current.existingAllocations)
  )
    throw new Error('EXISTING_ALLOCATION_SNAPSHOT_REQUIRED');
  const existing = current.existingAllocations ?? [],
    teams = new Map(current.teams.map((x) => [x.teamId, x]));
  const valid = [],
    held = [];
  for (const row of [...plan.first, ...plan.second]) {
    const team = teams.get(row.teamId),
      prior = existing.find((x) => x.teamId === row.teamId);
    if (prior) {
      held.push({
        ...row,
        reason:
          prior.countryCode === row.countryCode
            ? 'ALREADY_CORRECT'
            : 'EXISTING_ALLOCATION_CONFLICT',
      });
      continue;
    }
    const countryTaken =
      existing.some((x) => x.countryCode === row.countryCode) ||
      current.activePreferences.some(
        (x) => x.countryCode === row.countryCode && x.teamId !== row.teamId,
      ) ||
      !current.selectableCountryCodes.includes(row.countryCode) ||
      (current.excludedCountryCodes ?? []).includes(row.countryCode);
    const eligibility =
      team &&
      goodTeam(team, current) &&
      team.teamHash === row.expectedTeamHash &&
      team.membershipHash === row.expectedMembershipHash &&
      (row.batch === 1
        ? team.locked &&
          team.preference?.code === row.countryCode &&
          Date.parse(team.preference.selectedAt) ===
            Date.parse(row.sourceSelectedAt)
        : !team.preference &&
          (team.locked || team.validMemberCount >= current.maximumTeamSize));
    if (!eligibility || countryTaken)
      held.push({
        ...row,
        reason: countryTaken ? 'NEW_COUNTRY_CONFLICT' : 'PREFLIGHT_DRIFT',
      });
    else valid.push(row);
  }
  return { valid, held };
}
