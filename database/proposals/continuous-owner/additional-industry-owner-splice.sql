-- Original Industry owner splice, before revoking its exact temporary role
-- and schema CREATE rights. No cross-owner table grant or new real issuer.
do $g$ begin
 if current_user<>'world_v2_industry_source_owner' or session_user<>'postgres'
 then raise exception 'CONTINUOUS_INDUSTRY_ORIGINAL_OWNER_INSTALL_REQUIRED';end if;
end $g$;
create function world_v2.inspect_continuous_industry_wage_original(
 p_world text,p_country text,p_facility text,p_source text,p_raw_sha text,p_seed_id text,p_seed_fp text,p_admission text,p_work_event text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $f$
declare s world_v2.postwar_industry_first_day_source;p world_v2.postwar_industry_wage_publication;
begin
 perform set_config('econmind.industry_source_world',p_world,true);
 select * into s from world_v2.postwar_industry_first_day_source x where x.world_id=p_world and x.country_id=p_country and x.facility_id=p_facility
  and x.source_ref=p_source and x.source_sha256=p_raw_sha and x.seed_id=p_seed_id and x.seed_fingerprint=p_seed_fp and x.admission_ref=p_admission;
 if not found or s.source_sha256 is distinct from encode(sha256(convert_to(s.source_text,'UTF8')),'hex')
  or exists(select 1 from world_v2.postwar_industry_first_day_source_revocation x where x.world_id=p_world and x.source_ref=s.source_ref)
  or exists(select 1 from world_v2.postwar_industry_original_revocation x where x.world_id=p_world and x.registration_ref=s.registration_ref)
 then return null;end if;
 select * into p from world_v2.postwar_industry_wage_publication x where x.world_id=p_world and x.work_event_id=p_work_event and x.policy_version='INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2';
 return jsonb_build_object('sourceRef',s.source_ref,'seedFingerprint',s.seed_fingerprint,'admissionRef',s.admission_ref,
 'publication',case when p.world_id is null then null else to_jsonb(p) end);
end $f$;
revoke all on function world_v2.inspect_continuous_industry_wage_original(text,text,text,text,text,text,text,text,text)
 from public,anon,authenticated,service_role,world_v2_industry_source_publisher,world_v2_industry_source_reader;
grant execute on function world_v2.inspect_continuous_industry_wage_original(text,text,text,text,text,text,text,text,text) to postgres;
