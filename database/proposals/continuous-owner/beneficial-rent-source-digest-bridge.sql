-- Source-only splice into the original beneficial-rent custody owner
-- installation, before the exact existing schema CREATE revoke. No regrant,
-- extra membership or direct worker table privileges. The original-owner
-- function returns only a digest and counts, not receipt bytes.
do $guard$
begin
 if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
 or to_regrole('world_v2_beneficial_rent_source_owner') is null
 or not has_schema_privilege('world_v2_beneficial_rent_source_owner','world_v2','CREATE')
 or not exists(select 1 from pg_class where oid=to_regclass('world_v2.postwar_beneficial_rent_source') and relowner='world_v2_beneficial_rent_source_owner'::regrole and relrowsecurity and relforcerowsecurity)
 or not exists(select 1 from pg_class where oid=to_regclass('world_v2.postwar_beneficial_rent_revocation') and relowner='world_v2_beneficial_rent_source_owner'::regrole and relrowsecurity and relforcerowsecurity)
 then raise exception 'CONTINUOUS_RENT_SOURCE_DIGEST_INSTALL_SCOPE';end if;
end $guard$;
create function world_v2.read_continuous_beneficial_rent_source_digest(p_world text,p_seed text,p_fingerprint text,p_admission text,p_canonical text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp set econmind.beneficial_rent_world='' as $fn$
declare n integer;matched integer;revoked integer;bundles integer;digest text;
begin
 if p_world !~ '^[A-Z][A-Z0-9_-]{0,255}$' or p_seed !~ '^[A-Z][A-Z0-9_-]{0,255}$'
 or p_fingerprint !~ '^sha256:[a-f0-9]{64}$' or p_admission !~ '^ADMISSION_[A-F0-9]{64}$' or p_canonical !~ '^[a-f0-9]{64}$'
 then return null;end if;
 perform set_config('econmind.beneficial_rent_world',p_world,true);
 select count(*),count(*) filter(where s.seed_id=p_seed and s.seed_fingerprint=p_fingerprint and s.admission_ref=p_admission
  and s.canonical_seed_sha256=p_canonical and s.receipt_fingerprint='sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||world_v2.canonical_json(s.receipt_bytes::jsonb-'fingerprint'),'UTF8')),'hex')
  and s.receipt_bytes::jsonb->>'fingerprint'=s.receipt_fingerprint
  and s.receipt_bytes::jsonb->>'countryId'=s.country_id
  and s.receipt_bytes::jsonb->>'worldId'=p_world
  and s.receipt_bytes::jsonb->>'seedId'=p_seed
  and s.receipt_bytes::jsonb->>'rentPaidAtOpening'='0' and s.receipt_bytes::jsonb->>'rentAccruedAtOpening'='0'
  and s.receipt_bytes::jsonb->'newLegalClaims'='false'::jsonb),
  count(*) filter(where v.registration_ref is not null),count(distinct s.bundle_sha256),
  encode(sha256(convert_to(jsonb_agg(jsonb_build_array(s.country_id,s.source_id,s.source_payload_hash,
    s.receipt_fingerprint,encode(sha256(convert_to(world_v2.canonical_json(s.receipt_bytes::jsonb),'UTF8')),'hex'))
    order by s.country_id collate "C")::text,'UTF8')),'hex')
 into n,matched,revoked,bundles,digest
 from world_v2.postwar_beneficial_rent_source s left join world_v2.postwar_beneficial_rent_revocation v
 on v.world_id=s.world_id and v.registration_ref=s.registration_ref where s.world_id=p_world;
 return jsonb_build_object('count',n,'matched',matched,'revoked',revoked,'bundles',bundles,'digest',digest);
end $fn$;
alter function world_v2.read_continuous_beneficial_rent_source_digest(text,text,text,text,text) owner to world_v2_beneficial_rent_source_owner;
revoke all on function world_v2.read_continuous_beneficial_rent_source_digest(text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function world_v2.read_continuous_beneficial_rent_source_digest(text,text,text,text,text) to postgres;
