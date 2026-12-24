import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const h = (x) => createHash('sha256').update(x).digest('hex');
// Exact source-only rendition of existing day-zero fixed publisher.
// Original function, identity, existing table and grant scope remain.
export function renderSocialMatchRegistrationChunked(source, pinBytes) {
  if (
    h(source) !==
      '9b05eba79ee5c4fca10cc084dc4d9383859354ea106b190982333c70a8a15042' ||
    h(pinBytes) !==
      '41f582e6056a795d2067015956889a30003ff8416b6a57a1fd6d8a39a1820060'
  )
    throw Error('SOCIAL_MATCH_EXACT_SOURCE_PINS_REQUIRED');
  const pins = JSON.parse(pinBytes);
  if (
    pins.countries.length !== 70 ||
    pins.countries.some(
      (v, i) =>
        v.countryId !== 'COUNTRY_' + String(i + 1).padStart(2, '0') ||
        v.dayIndex !== '0' ||
        v.validUntilDayIndex !== '1' ||
        v.ruleVersion !== 'SOCIAL_JOB_MATCH_RULE_V1',
    )
  )
    throw Error('SOCIAL_MATCH_EXACT_DAY_ZERO_ROSTER_REQUIRED');
  const start =
    " select (x->>'canonicalPayload')::jsonb into strict o from jsonb_array_elements(s.canonical_payload::jsonb->'sources')x";
  const end =
    " h:=encode(sha256(convert_to(jsonb_build_array(p_world,p_country,r.registration_ref,'SOCIAL_JOB_MATCH_RULE_V1')::text,'UTF8')),'hex');";
  const a = source.indexOf(start),
    b = source.indexOf(end, a);
  if (
    a < 0 ||
    b <= a ||
    source.indexOf(start, a + 1) >= 0 ||
    source.indexOf(end, b + 1) >= 0
  )
    throw Error('SOCIAL_MATCH_EXACT_SPLICE_REQUIRED');
  const roster = pins.countries.map((x) => "'" + x.countryId + "'").join(',');
  const branch =
    ` if s.payload_storage='CHUNKED' then
  -- Complete 70 original country day-zero rule proof was derived from the
  -- exact A raw source before release; no guessed economic assertion.
  if s.canonical_payload is not null or p_world is distinct from '${pins.worldId}' or p_country is null or p_country not in (${roster})
   or s.seed_id is distinct from '${pins.seedId}' or s.seed_fingerprint is distinct from '${pins.seedFingerprint}'
   or r.seed_fingerprint is distinct from s.seed_fingerprint or r.source_id is distinct from '${pins.operatingSourceId}' or r.source_payload_hash is distinct from '${pins.operatingSourcePayloadHash}'
   or r.issuer_role is distinct from 'world_v2_social_source_publisher'::name or r.revision is distinct from 1
   or r.registration_ref is distinct from 'SOCIAL_REG_'||upper(encode(sha256(convert_to(jsonb_build_array(p_world,p_country,s.seed_fingerprint,r.source_id)::text,'UTF8')),'hex'))
   or world_v2.finance_social_exact_chunked_opening_sha(p_world,s.seed_fingerprint) is distinct from '${pins.canonicalSeedSha256}'
   then raise exception 'SOCIAL_MATCH_REAL_DAY_ZERO_RULE_REQUIRED' using errcode='23514';end if;
  if not exists(select 1 from pg_class where oid='world_v2.social_operating_source_registration'::regclass and relowner='world_v2_social_source_owner'::regrole)
   or exists(select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) e where c.oid='world_v2.social_operating_source_registration'::regclass and e.grantee<>c.relowner)
   or (select count(*) from pg_trigger where tgrelid='world_v2.social_operating_source_registration'::regclass and tgname in ('social_operating_source_registration_immutable','social_operating_source_registration_no_truncate') and tgenabled='O' and tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)<>2
   then raise exception 'SOCIAL_MATCH_IMMUTABLE_ORIGINAL_REGISTRATION_REQUIRED' using errcode='23514';end if;
  perform 1 from world_v2.runtime_admission_publication_permit q where 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref and q.world_id=a.world_id and q.seed_id=a.seed_id and q.seed_fingerprint=a.seed_fingerprint and q.model_version=a.model_version and q.replay_binding=a.replay_binding for share;
  if not found or exists(select from world_v2.runtime_admission_publication_revocation r0 join world_v2.runtime_admission_publication_permit q using(authorization_id) where 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref) then raise exception 'SOCIAL_MATCH_SOURCE_REVOKED' using errcode='55000';end if;
 else
` +
    source.slice(a, b) +
    ' end if;\n';
  const tail =
    " if g.registration_ref<>r.registration_ref or g.admission_ref<>a.admission_ref then raise exception 'SOCIAL_MATCH_GRANT_CONFLICT'using errcode='23514';end if;";
  if (source.split(tail).length !== 2)
    throw Error('SOCIAL_MATCH_EXACT_GRANT_TAIL_REQUIRED');
  return (source.slice(0, a) + branch + source.slice(b)).replace(
    tail,
    () =>
      tail +
      "\n if s.payload_storage='CHUNKED' and exists(select from world_v2.social_operating_match_publisher_revocation x where x.grant_ref=g.grant_ref) then raise exception 'SOCIAL_MATCH_CURRENT_PUBLISHER_REQUIRED' using errcode='55000';end if;",
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(
    renderSocialMatchRegistrationChunked(
      readFileSync(
        new URL('../social-operating-match-publisher.sql', import.meta.url),
        'utf8',
      ),
      readFileSync(
        new URL(
          '../../../config/postwar-genesis/social-match-day-zero-chunked-pins.v1.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
