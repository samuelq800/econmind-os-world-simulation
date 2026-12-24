// Review-only exact source rendition. No DB connection or authorization.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
export function renderPostwarSocialPrefixChunked(source, helper) {
  if (
    createHash('sha256').update(source).digest('hex') !==
    'bb34d9eafa6cb30f52d4f1e8bbbd52878848790cbaa9718e720bad7534407d6b'
  )
    throw Error('SOCIAL_PREFIX_EXACT_REVIEWED_SOURCE_REQUIRED');
  const opening = 'begin;\nset local search_path=pg_catalog,pg_temp;\n',
    end = '\ncommit;\n';
  if (helper.split(opening).length !== 2 || !helper.endsWith(end))
    throw Error('SOCIAL_PREFIX_ONE_BRIDGE_TRANSACTION_REQUIRED');
  const body = helper.slice(
    helper.indexOf(opening) + opening.length,
    -end.length,
  );
  const anchor =
    'create function world_v2.prepare_postwar_social_prefix_scopes(';
  const start =
    " select * into strict s from world_v2.opening_seed x where x.world_id=p_world;\n raw_sha:=encode(sha256(convert_to(s.canonical_payload,'UTF8')),'hex');root:=s.canonical_payload::jsonb;";
  const tail =
    ' -- Actual identifiers, not naming conventions, must have one country owner.';
  const decl = 'raw_sha text;count_sources integer;begin';
  const repeated =
    ' if exists(select 1 from world_v2.postwar_social_prefix_scope x where x.world_id=p_world)then\n';
  for (const exact of [anchor, start, tail, decl, repeated])
    if (source.split(exact).length !== 2)
      throw Error('SOCIAL_PREFIX_EXACT_SPLICE_REQUIRED');
  const sourceId = 'SOURCE_POSTWAR_OPERATING_V1',
    sourceHash =
      'sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc',
    rawSha = 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4';
  const repeatBranch = `  if exists(select 1 from world_v2.opening_seed s0 where s0.world_id=p_world and s0.canonical_payload is null)then
   if (select count(*) from world_v2.postwar_social_prefix_scope x where x.world_id=p_world)<>70
   or (select jsonb_agg(x.country_id order by x.country_id collate "C") from world_v2.postwar_social_prefix_scope x where x.world_id=p_world) is distinct from (select jsonb_agg('COUNTRY_'||lpad(i::text,2,'0') order by i) from generate_series(1,70)i)
   or exists(select from world_v2.postwar_social_prefix_scope x where x.world_id=p_world and (x.canonical_seed_sha256 is distinct from '${rawSha}' or x.source_id is distinct from '${sourceId}' or x.source_payload_hash is distinct from '${sourceHash}' or x.scope_sha256 is distinct from encode(sha256(convert_to(x.scope_document,'UTF8')),'hex')))
   then raise exception 'SOCIAL_PREFIX_COMPACT_RETAINED_SCOPE_CONFLICT' using errcode='23514';end if;
   select * into strict compact from world_v2.read_social_prefix_compact_scope_for_projection(p_world,'COUNTRY_01',a.seed_fingerprint,a.admission_ref,a.source_bundle_sha256,'${rawSha}','${sourceId}','${sourceHash}');
   if not exists(select from world_v2.postwar_social_prefix_scope x where x.world_id=p_world and x.country_id='COUNTRY_01' and x.scope_document=compact.scope_document and x.scope_sha256=compact.scope_sha256)
   then raise exception 'SOCIAL_PREFIX_COMPACT_RETAINED_SCOPE_STALE' using errcode='23514';end if;
  end if;
`;
  const newBranch = ` select * into strict s from world_v2.opening_seed x where x.world_id=p_world;
 if s.canonical_payload is null then
  if s.seed_fingerprint is distinct from a.seed_fingerprint or s.opening_world_version is distinct from 0 then raise exception 'SOCIAL_PREFIX_EXACT_CHUNKED_SEED_REQUIRED' using errcode='23514';end if;
  perform 1 from world_v2.runtime_admission_publication_permit p where 'ADMISSION_'||upper(p.authorization_sha256)=a.admission_ref and p.world_id=p_world and p.seed_id=a.seed_id and p.seed_fingerprint=a.seed_fingerprint and p.source_bundle_sha256=a.source_bundle_sha256 for share;
  if not found or exists(select 1 from world_v2.runtime_admission_publication_revocation r join world_v2.runtime_admission_publication_permit p using(authorization_id) where 'ADMISSION_'||upper(p.authorization_sha256)=a.admission_ref) then raise exception 'SOCIAL_PREFIX_COMPACT_ADMISSION_REVOKED' using errcode='55000';end if;
  select * into strict base from world_v2.postwar_office_projection_document d where d.world_id=p_world and d.office_id='SOCIAL' and d.admission_ref=a.admission_ref and d.seed_fingerprint=a.seed_fingerprint and d.seed_id=a.seed_id and d.source_bundle_sha256=a.source_bundle_sha256 and d.canonical_seed_sha256='${rawSha}' and d.source_id='${sourceId}' and d.source_payload_hash='${sourceHash}' and d.world_version=0 and d.event_sequence=0 and not exists(select from world_v2.postwar_office_projection_revocation r where r.document_ref=d.document_ref) order by d.country_id,d.document_ref limit 1;
  for country in select 'COUNTRY_'||lpad(i::text,2,'0') from generate_series(1,70)i loop
   select * into strict compact from world_v2.read_social_prefix_compact_scope_for_projection(p_world,country,a.seed_fingerprint,a.admission_ref,a.source_bundle_sha256,base.canonical_seed_sha256,base.source_id,base.source_payload_hash);
   body:=compact.scope_document::jsonb;
   if body->>'countryId' is distinct from country or jsonb_typeof(body->'populationAvailability') is distinct from 'array' or jsonb_typeof(body->'funding') is distinct from 'array' or jsonb_array_length(body->'funding')=0 or exists(select from jsonb_array_elements((body->'positions')||(body->'aggregates')||(body->'servicePools')||(body->'populationAvailability')||(body->'funding')||(body->'wages'))x where x->>'countryId' is distinct from country) then raise exception 'SOCIAL_PREFIX_COMPACT_CROSS_COUNTRY_SCOPE' using errcode='23514';end if;
   insert into world_v2.postwar_social_prefix_scope values(p_world,country,s.seed_fingerprint,a.admission_ref,base.canonical_seed_sha256,a.source_bundle_sha256,base.source_id,base.source_payload_hash,compact.scope_document,compact.scope_sha256);
  end loop;
  -- The old five scans have the same category-specific collision predicates.
  -- Parse each bounded country scope once during the one-time CHUNKED seal.
  if exists(
   with decoded as materialized (
    select x.country_id,x.scope_document::jsonb as doc from world_v2.postwar_social_prefix_scope x where x.world_id=p_world
   ), identifiers as (
    select d.country_id,k.kind,k.id from decoded d cross join lateral jsonb_array_elements(d.doc->'funding')f cross join lateral(values('fund-account',f->>'accountRef'),('fund-claim',f->>'claimId'))k(kind,id)
    union all select d.country_id,'position',x->>'positionId' from decoded d cross join lateral jsonb_array_elements(d.doc->'positions')x
    union all select d.country_id,'pool',x->>'poolId' from decoded d cross join lateral jsonb_array_elements(d.doc->'servicePools')x
    union all select d.country_id,'cohort',x from decoded d cross join lateral jsonb_array_elements_text(d.doc->'cohorts')x
   ) select 1 from identifiers group by kind,id having count(distinct country_id)>1
  ) then raise exception 'POSTWAR_PREFIX_SOURCE_IDENTIFIERS_SHARE_FOREIGN_OWNER' using errcode='23514';end if;
  return;
 else
  raw_sha:=encode(sha256(convert_to(s.canonical_payload,'UTF8')),'hex');root:=s.canonical_payload::jsonb;`;
  return source
    .replace(decl, () =>
      decl.replace('begin', 'compact record;country text;begin'),
    )
    .replace(repeated, () => repeated + repeatBranch)
    .replace(start, () => newBranch)
    .replace(tail, () => ' end if;\n' + tail)
    .replace(anchor, () => body + '\n' + anchor);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(
    renderPostwarSocialPrefixChunked(
      readFileSync(
        new URL('../postwar-social-current-prefix-read.sql', import.meta.url),
        'utf8',
      ),
      readFileSync(
        new URL('../social-prefix-compact-source-bridge.sql', import.meta.url),
        'utf8',
      ),
    ),
  );
