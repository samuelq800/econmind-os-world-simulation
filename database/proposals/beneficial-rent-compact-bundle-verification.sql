-- Review-only, invoker-scoped source adapter. Does not enroll roles, register
-- a publisher, write a country receipt or start a scheduler.
-- Verify the existing canonical runtime bundle against the independently
-- installed compact opening index, without reading/reassembling the raw seed.
begin;
create function world_v2.verify_beneficial_rent_compact_bundle(
  p_world text,p_manifest_sha text,p_bundle text,p_bundle_sha text
) returns table(country_id text,receipt_bytes text,receipt_fingerprint text,
                source_id text,source_payload_hash text,canonical_seed_sha256 text,
                parent_seed_fingerprint text)
language plpgsql stable security invoker set search_path=pg_catalog,pg_temp as $fn$
declare
 m world_v2.opening_beneficial_rent_manifest%rowtype;
 b jsonb; r jsonb; n integer; k integer; sf text;
begin
 if p_bundle is null or octet_length(p_bundle)>4194304 or
    p_bundle_sha is distinct from encode(sha256(convert_to(p_bundle,'UTF8')),'hex') or
    not coalesce(world_v2.opening_beneficial_rent_compact_complete(p_world,p_manifest_sha),false)
 then raise exception 'BENEFICIAL_RENT_COMPACT_COMPLETE_PIN_REQUIRED' using errcode='23514';end if;
 select * into strict m from world_v2.opening_beneficial_rent_manifest x
 where x.world_id=p_world and x.manifest_sha256=p_manifest_sha;
 select s.seed_fingerprint into strict sf from world_v2.opening_seed s
 where s.world_id=p_world and s.seed_id=m.seed_id and s.payload_storage='CHUNKED'
 and s.canonical_payload is null;
 b:=p_bundle::jsonb;
 if jsonb_typeof(b) is distinct from 'object' or
    b->>'schemaVersion' is distinct from 'postwar-beneficial-housing-rent-source-v1' or
    b->>'worldId' is distinct from p_world or b->>'seedId' is distinct from m.seed_id or
    b->>'seedFingerprint' is distinct from sf or
    coalesce(b->>'parentSeedFingerprint','')!~'^sha256:[a-f0-9]{64}$' or
    jsonb_typeof(b->'receipts') is distinct from 'array' or
    world_v2.canonical_json(b) is distinct from p_bundle
 then raise exception 'BENEFICIAL_RENT_COMPACT_BUNDLE_SCOPE' using errcode='23514';end if;
 n:=jsonb_array_length(b->'receipts');
 select count(distinct x->>'countryId') into k from jsonb_array_elements(b->'receipts') x;
 if n<>m.country_count or k<>n then
   raise exception 'BENEFICIAL_RENT_COMPACT_BUNDLE_CARDINALITY' using errcode='23514';end if;
 for r in select value from jsonb_array_elements(b->'receipts') loop
  if r->>'worldId' is distinct from p_world or r->>'seedId' is distinct from m.seed_id or
     r->>'parentSeedFingerprint' is distinct from b->>'parentSeedFingerprint' or
     r->>'rentPaidAtOpening' is distinct from '0' or r->>'rentAccruedAtOpening' is distinct from '0' or
     r->'newLegalClaims' is distinct from 'false'::jsonb or
     r->>'fingerprint' is distinct from 'sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||world_v2.canonical_json(r-'fingerprint'),'UTF8')),'hex') or
     not exists(select 1 from world_v2.opening_beneficial_rent_country_index c
       where c.world_id=p_world and c.country_id=r->>'countryId'
         and c.source_id=r->>'supplementalSourceId'
         and c.reclassification_batch_id=r->>'reclassificationBatchId'
         and c.receipt_fingerprint=r->>'fingerprint'
         and c.receipt_sha256=encode(sha256(convert_to(world_v2.canonical_json(r),'UTF8')),'hex'))
  then raise exception 'BENEFICIAL_RENT_COMPACT_RECEIPT_ORIGINAL' using errcode='23514';end if;
 end loop;
 return query select c.country_id,x::text,c.receipt_fingerprint,c.source_id,c.source_payload_hash,
  m.canonical_sha256,b->>'parentSeedFingerprint'
 from jsonb_array_elements(b->'receipts') x
 join world_v2.opening_beneficial_rent_country_index c on c.world_id=p_world and c.country_id=x->>'countryId'
 order by c.country_id collate "C";
end $fn$;
revoke all on function world_v2.verify_beneficial_rent_compact_bundle(text,text,text,text)
 from public,anon,authenticated,service_role;
commit;
