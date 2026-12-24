// Exact review-only adaptation of the existing finite T0 licence validator.
// No DB connection, policy adoption, new role, actual source or installation.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const h = (x) => createHash('sha256').update(x).digest('hex');
export function renderPostwarSocialLicenceChunked(source, pinBytes) {
  if (
    h(source) !==
    'd010fa633fcb29d89e3deb669e71b5cd95f55bad74f37eafbeb7465687c1fb5e'
  )
    throw Error('SOCIAL_LICENCE_EXACT_SOURCE_REQUIRED');
  if (
    h(pinBytes) !==
    'c474a836aa62f9f0e437c15a9c6e5298a1f71ab2f1152d9bae8f74d4f290e666'
  )
    throw Error('SOCIAL_LICENCE_EXACT_PINS_REQUIRED');
  const pins = JSON.parse(pinBytes);
  const start =
    'create function world_v2.prepare_postwar_social_employment_creation_licences(p_world text)returns integer';
  const end = '\n-- Private source/effect validation';
  const a = source.indexOf(start),
    b = source.indexOf(end, a);
  if (a < 0 || b <= a || source.indexOf(start, a + 1) >= 0)
    throw Error('SOCIAL_LICENCE_EXACT_FUNCTION_REQUIRED');
  const original = source.slice(a, b);
  const oldStart =
    ' if seed.seed_fingerprint is distinct from a.seed_fingerprint';
  const oldEnd =
    " if doc->>'schemaVersion'is distinct from 'postwar-social-employment-state-v1'";
  const c = original.indexOf(oldStart),
    d = original.indexOf(oldEnd, c);
  if (c < 0 || d <= c)
    throw Error('SOCIAL_LICENCE_EXACT_SOURCE_SPLICE_REQUIRED');
  const cases = pins.countries
    .map((x) => `when '${x.countryId}' then '${x.sha256}'`)
    .join(' ');
  const sizes = pins.countries
    .map((x) => `when '${x.countryId}' then ${x.bytes}`)
    .join(' ');
  const counts = pins.countries
    .map((x) => `when '${x.countryId}' then ${x.licences}`)
    .join(' ');
  const cut = ` if p_world is distinct from '${pins.worldId}' or seed.seed_id is distinct from '${pins.seedId}' or seed.seed_fingerprint is distinct from '${pins.seedFingerprint}' or seed.seed_fingerprint is distinct from a.seed_fingerprint
 or seed.payload_storage is distinct from 'CHUNKED' or seed.canonical_payload is not null or seed.opening_world_version is distinct from 0
 or p_country is null or p_text is null or octet_length(p_text) is distinct from (case p_country ${sizes} else -1 end)
 or encode(sha256(convert_to(p_text,'UTF8')),'hex') is distinct from (case p_country ${cases} else '' end)
 then raise exception 'SOCIAL_LICENCE_EXACT_CHUNKED_COUNTRY_REQUIRED' using errcode='23514';end if;
 perform 1 from world_v2.runtime_admission_publication_permit q where 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref and q.world_id=p_world and q.seed_id=a.seed_id and q.seed_fingerprint=a.seed_fingerprint and q.source_bundle_sha256=a.source_bundle_sha256 for share;
 if not found or exists(select from world_v2.runtime_admission_publication_revocation r join world_v2.runtime_admission_publication_permit q using(authorization_id) where 'ADMISSION_'||upper(q.authorization_sha256)=a.admission_ref) then raise exception 'SOCIAL_CREATION_ADMISSION_REVOKED' using errcode='55000';end if;
 select * into strict compact from world_v2.read_social_prefix_compact_scope_for_projection(p_world,p_country,a.seed_fingerprint,a.admission_ref,a.source_bundle_sha256,'${pins.canonicalSeedSha256}','${pins.operatingSourceId}','${pins.operatingPayloadHash}');
 if not exists(select from world_v2.postwar_social_prefix_scope x where x.world_id=p_world and x.country_id=p_country and x.scope_document=compact.scope_document and x.scope_sha256=compact.scope_sha256) then raise exception 'SOCIAL_CREATION_EXACT_PREFIX_SCOPE_REQUIRED' using errcode='23514';end if;
 src:=json_build_object('sourceId','${pins.operatingSourceId}','payloadHash','${pins.operatingPayloadHash}');
 doc:=p_text::jsonb;
 if jsonb_array_length(doc->'countries') is distinct from 1 or doc->'countries'->0->>'countryId' is distinct from p_country
 or jsonb_array_length(doc->'countries'->0->'npcUsageLicenses') is distinct from (case p_country ${counts} else -1 end)
 then raise exception 'SOCIAL_LICENCE_EXACT_COMPACT_ROSTER_REQUIRED' using errcode='23514';end if;
`;
  let bounded = (original.slice(0, c) + cut + original.slice(d))
    .replace(
      start,
      'create function world_v2.prepare_postwar_social_employment_creation_licences_bounded(p_world text,p_country text,p_text text)returns integer',
    )
    .replace(
      'alter function world_v2.prepare_postwar_social_employment_creation_licences(text)',
      'alter function world_v2.prepare_postwar_social_employment_creation_licences_bounded(text,text,text)',
    )
    .replace(
      'count_sources integer;n integer:=0;',
      'count_sources integer;n integer:=0;compact record;',
    )
    .replace(
      "scope.canonical_seed_sha256<>encode(sha256(convert_to(seed.canonical_payload,'UTF8')),'hex')",
      "scope.canonical_seed_sha256 is distinct from '" +
        pins.canonicalSeedSha256 +
        "'",
    )
    .replace(
      ' return n;',
      ' if n is distinct from (case p_country ' +
        counts +
        " else -1 end) then raise exception 'SOCIAL_LICENCE_EXACT_COUNTRY_COUNT_REQUIRED' using errcode='23514';end if;\n return n;",
    );
  if (bounded.includes("seed.canonical_payload,'UTF8'"))
    throw Error('SOCIAL_LICENCE_UNEXPECTED_RAW_SOURCE');
  // The old INLINE function remains unchanged; the new counterpart consumes
  // only exact independently derived compact source pins and retains all old
  // licence/duty/ordinal/no-overlap checks and original immutable table.
  return (
    source.slice(0, b) +
    '\n' +
    bounded +
    'revoke all on function world_v2.prepare_postwar_social_employment_creation_licences_bounded(text,text,text) from public,anon,authenticated,service_role;\n' +
    'grant execute on function world_v2.prepare_postwar_social_employment_creation_licences_bounded(text,text,text) to world_v2_postwar_projection_publisher;\n' +
    source.slice(b)
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(
    renderPostwarSocialLicenceChunked(
      readFileSync(
        new URL('../postwar-social-employment-creation.sql', import.meta.url),
        'utf8',
      ),
      readFileSync(
        new URL(
          '../../../config/postwar-genesis/social-employment-creation-chunked-pins.v1.json',
          import.meta.url,
        ),
        'utf8',
      ),
    ),
  );
