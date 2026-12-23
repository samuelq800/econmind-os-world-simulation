// Review-only renderer for the existing day-zero grant. No new database role,
// source authority or period is created. Run against actual verified source and
// independently read back pg_get_functiondef; never accept a caller-made proof.
import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const must = (ok, why) => {
  if (!ok) throw Error('CHUNKED_SOCIAL_MATCH_' + why);
};
const token = (x) =>
  typeof x === 'string' && /^[A-Z][A-Z0-9_-]{0,255}$/u.test(x);
const hash = (x) => typeof x === 'string' && /^sha256:[a-f0-9]{64}$/u.test(x);
const anchor = (s, key) => {
  must(
    s.indexOf(key) !== -1 && s.indexOf(key) === s.lastIndexOf(key),
    'EXACT_ORIGINAL_ANCHOR',
  );
};
export function deriveSocialDayZeroMatchProof(
  seed,
  { canonicalSha256, seedFingerprint },
) {
  must(
    typeof seed === 'string' &&
      sha(seed) === canonicalSha256 &&
      hash(seedFingerprint) &&
      'sha256:' + sha('SHA-256\n' + seed) === seedFingerprint,
    'CANONICAL_SOURCE_DIGEST',
  );
  const root = JSON.parse(seed);
  must(
    token(root.worldId) && token(root.seedId) && Array.isArray(root.sources),
    'WORLD_SCOPE',
  );
  const candidates = root.sources
    .map((envelope) => ({
      envelope,
      body: JSON.parse(envelope.canonicalPayload),
    }))
    .filter(
      (x) =>
        x.body.schemaVersion === 'postwar-operating-genesis-seed-source-v1',
    );
  must(candidates.length === 1, 'EXACT_OPERATING_SOURCE');
  const { envelope, body } = candidates[0];
  must(
    token(envelope.sourceId) && hash(envelope.payloadHash),
    'ORIGINAL_IDENTITY',
  );
  const countries = body.carrier.socialEmployment.countries;
  must(
    Array.isArray(countries) &&
      countries.length === 70 &&
      new Set(countries.map((r) => r.countryId)).size === 70,
    '70_COUNTRY_SCOPE',
  );
  for (const c of countries) {
    must(
      token(c.countryId) &&
        String(c.validationReadFacts.facts.boundary.dayIndex) === '0' &&
        String(c.minimumWage.validUntilDayIndex) === '1' &&
        c.state.servicePools.some(
          (r) => r.ruleVersion === 'SOCIAL_JOB_MATCH_RULE_V1',
        ),
      'ACTUAL_DAY_ZERO_RULE',
    );
  }
  const roster = countries
    .map(
      (c) => c.countryId + ':' + envelope.sourceId + ':' + envelope.payloadHash,
    )
    .sort()
    .join('\n');
  return Object.freeze({
    worldId: root.worldId,
    seedId: root.seedId,
    seedFingerprint,
    canonicalSha256,
    rosterSha256: sha(roster),
    countryCount: 70,
    validFromDay: 0,
    validUntilDay: 1,
  });
}
const inline = ` select (x->>'canonicalPayload')::jsonb into strict o from jsonb_array_elements(s.canonical_payload::jsonb->'sources')x where x->>'sourceId'=r.source_id and x->>'payloadHash'=r.source_payload_hash;
 select x into strict c from jsonb_array_elements(o->'carrier'->'socialEmployment'->'countries')x where x->>'countryId'=p_country;
 if c#>>'{validationReadFacts,facts,boundary,dayIndex}'<>'0'or c#>>'{minimumWage,validUntilDayIndex}'<>'1'or not exists(select 1 from jsonb_array_elements(c#>'{state,servicePools}')x where x->>'ruleVersion'='SOCIAL_JOB_MATCH_RULE_V1')then raise exception 'SOCIAL_MATCH_REAL_DAY_ZERO_RULE_REQUIRED'using errcode='23514';end if;`;
const declaration = 'o jsonb;c jsonb;h text;';
export function renderSocialOpeningMatchPublisher({
  definition,
  approvedDefinitionSha256,
  seed,
  canonicalSha256,
  seedFingerprint,
}) {
  must(
    typeof definition === 'string' &&
      /^[a-f0-9]{64}$/u.test(approvedDefinitionSha256) &&
      sha(definition) === approvedDefinitionSha256,
    'EXACT_REVIEWED_DEFINITION',
  );
  must(
    /CREATE (?:OR REPLACE )?FUNCTION world_v2\.register_social_operating_match_publisher\(p_world text, p_country text\)/iu.test(
      definition,
    ) ||
      /create function world_v2\.register_social_operating_match_publisher\(p_world text,p_country text\)/u.test(
        definition,
      ),
    'EXACT_FUNCTION',
  );
  anchor(definition, inline);
  anchor(definition, declaration);
  const proof = deriveSocialDayZeroMatchProof(seed, {
    canonicalSha256,
    seedFingerprint,
  });
  const branch = ` if s.payload_storage='CHUNKED' then
  -- Verified original day-zero facts, not a future/renewable grant. The
  -- existing compact reader rechecks the immutable manifest/roster.
  if p_world<>'${proof.worldId}' or s.seed_id<>'${proof.seedId}' or s.seed_fingerprint<>'${proof.seedFingerprint}'
    or r.seed_fingerprint is distinct from s.seed_fingerprint then raise exception 'SOCIAL_MATCH_CHUNKED_SEED_SCOPE' using errcode='23514';end if;
  select count(*),encode(sha256(convert_to(string_agg(z.country_id||':'||z.source_id||':'||z.source_payload_hash,E'\\n' order by z.country_id collate "C"),'UTF8')),'hex'),
   count(*) filter(where z.country_id=p_country and z.source_id=r.source_id and z.source_payload_hash=r.source_payload_hash)
  into checked_count,checked_digest,checked_country from world_v2.read_opening_social_roster_v2(p_world,s.seed_fingerprint) z;
  if checked_count<>70 or checked_digest is distinct from '${proof.rosterSha256}' or checked_country<>1
  then raise exception 'SOCIAL_MATCH_CHUNKED_ORIGINAL_DAY_ZERO_ROSTER_REQUIRED' using errcode='23514';end if;
 else
${inline}
 end if;`;
  const rendered = definition
    .replace(
      declaration,
      () =>
        declaration +
        'checked_count bigint;checked_digest text;checked_country bigint;',
    )
    .replace(inline, () => branch);
  return Object.freeze({
    proof,
    definition: rendered,
    definitionSha256: sha(rendered),
  });
}
