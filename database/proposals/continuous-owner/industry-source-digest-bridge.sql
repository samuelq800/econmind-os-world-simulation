-- Source-only splice into the original Industry source-owner installation
-- before existing schema CREATE revoke. No new role/table grant. One bounded
-- aggregate over exact registered original rows replaces N cross-owner reads.
do $guard$
begin
 if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
 or to_regrole('world_v2_industry_source_owner') is null or not has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE')
 or (select count(*) from pg_class where oid in(to_regclass('world_v2.postwar_industry_first_day_source'),to_regclass('world_v2.postwar_industry_first_day_source_revocation'),to_regclass('world_v2.postwar_industry_original_revocation'))
 and relowner='world_v2_industry_source_owner'::regrole and relrowsecurity and relforcerowsecurity)<>3
 then raise exception 'CONTINUOUS_INDUSTRY_SOURCE_DIGEST_INSTALL_SCOPE';end if;
end $guard$;
create function world_v2.read_continuous_industry_source_digest(p_world text,p_seed text,p_fingerprint text,p_admission text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,pg_temp set econmind.industry_source_world='' as $fn$
declare n int;matched int;revoked int;digest text;
begin
 if p_world !~ '^[A-Z][A-Z0-9_-]{0,255}$' or p_seed !~ '^[A-Z][A-Z0-9_-]{0,255}$'
 or p_fingerprint !~ '^sha256:[a-f0-9]{64}$' or p_admission !~ '^ADMISSION_[A-F0-9]{64}$' then return null;end if;
 perform set_config('econmind.industry_source_world',p_world,true);
 select count(*),count(*) filter(where s.seed_id=p_seed and s.seed_fingerprint=p_fingerprint and s.admission_ref=p_admission
  and s.source_sha256=encode(sha256(convert_to(s.source_text,'UTF8')),'hex')),
  count(*) filter(where exists(select 1 from world_v2.postwar_industry_first_day_source_revocation v where v.world_id=s.world_id and v.source_ref=s.source_ref)
   or exists(select 1 from world_v2.postwar_industry_original_revocation v where v.world_id=s.world_id and v.registration_ref=s.registration_ref)),
  encode(sha256(convert_to(string_agg(s.country_id||':'||s.facility_id||':'||s.source_ref||':'||s.source_sha256,E'\n' order by s.country_id collate "C",s.facility_id collate "C"),'UTF8')),'hex')
 into n,matched,revoked,digest from world_v2.postwar_industry_first_day_source s where s.world_id=p_world;
 return jsonb_build_object('count',n,'matched',matched,'revoked',revoked,'digest',digest);
end $fn$;
alter function world_v2.read_continuous_industry_source_digest(text,text,text,text) owner to world_v2_industry_source_owner;
revoke all on function world_v2.read_continuous_industry_source_digest(text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function world_v2.read_continuous_industry_source_digest(text,text,text,text) to postgres;
