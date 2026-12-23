-- Source-only splice during original Social owner CREATE/SET window. The
-- private postgres-owned registered due adapter gets only the exact tuple;
-- no source table ACL or user-facing grant is added.
do $g$ begin
 if current_user<>'world_v2_social_source_owner' or session_user<>'postgres'
 then raise exception 'CONTINUOUS_SOCIAL_ORIGINAL_OWNER_INSTALL_REQUIRED';end if;
end $g$;
create function world_v2.inspect_continuous_social_match_original(p_world text,p_country text,p_plan text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $f$
declare g world_v2.social_operating_match_publisher; p world_v2.social_operating_match_publication;
begin
 perform set_config('econmind.social_custody_world',p_world,true);
 select * into g from world_v2.social_operating_match_publisher x where x.world_id=p_world and x.country_id=p_country
  and x.rule_version='SOCIAL_JOB_MATCH_RULE_V1';
 if not found or exists(select 1 from world_v2.social_operating_match_publisher_revocation x where x.grant_ref=g.grant_ref)
  or exists(select 1 from world_v2.social_operating_source_revocation x where x.registration_ref=g.registration_ref)
  then return null;end if;
 select * into p from world_v2.social_operating_match_publication x where x.world_id=p_world and x.plan_command_id=p_plan and x.rule_version=g.rule_version;
 return jsonb_build_object('grantRef',g.grant_ref,'ruleVersion',g.rule_version,
 'publication',case when p.world_id is null then null else to_jsonb(p) end);
end $f$;
revoke all on function world_v2.inspect_continuous_social_match_original(text,text,text)
 from public,anon,authenticated,service_role,world_v2_social_source_publisher,world_v2_social_source_reader;
grant execute on function world_v2.inspect_continuous_social_match_original(text,text,text) to postgres;

-- Verify exact day-zero roster through the existing compact reader under the
-- original source owner. No raw payload, source rows or table grant escapes.
create function world_v2.inspect_continuous_social_day_zero_coverage(p_world text,p_seed_fp text,p_admission text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $f$
declare n bigint; good bigint;
begin
 if p_world is null or p_world!~'^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'
  or p_seed_fp is null or p_seed_fp!~'^sha256:[a-f0-9]{64}$'
  or p_admission is null or p_admission!~'^ADMISSION_[A-F0-9]{64}$' then return false;end if;
 perform set_config('econmind.social_custody_world',p_world,true);
 if to_regprocedure('world_v2.read_opening_social_roster_v2(text,text)') is null
  or (select count(*) from world_v2.social_operating_source_registration where world_id=p_world)<>70
  or (select count(*) from world_v2.social_operating_match_publisher where world_id=p_world)<>70 then return false;end if;
 select count(*),count(*) filter(where r.registration_ref is not null and g.grant_ref is not null
  and r.seed_fingerprint=p_seed_fp and r.admission_ref=p_admission
  and r.source_id=i.source_id and r.source_payload_hash=i.source_payload_hash
  and g.registration_ref=r.registration_ref and g.admission_ref=p_admission
  and g.issuer_role='world_v2_social_source_publisher' and g.rule_version='SOCIAL_JOB_MATCH_RULE_V1'
  and g.valid_from_day=0 and g.valid_until_day=1 and g.revision=1
  and not exists(select 1 from world_v2.social_operating_source_revocation x where x.registration_ref=r.registration_ref)
  and not exists(select 1 from world_v2.social_operating_match_publisher_revocation x where x.grant_ref=g.grant_ref))
 into n,good
 from world_v2.read_opening_social_roster_v2(p_world,p_seed_fp) i
 left join world_v2.social_operating_source_registration r on r.world_id=p_world and r.country_id=i.country_id
 left join world_v2.social_operating_match_publisher g on g.world_id=p_world and g.country_id=i.country_id;
 return n=70 and good=70;
exception when undefined_function or undefined_table or insufficient_privilege then return false;
end $f$;
revoke all on function world_v2.inspect_continuous_social_day_zero_coverage(text,text,text)
 from public,anon,authenticated,service_role,world_v2_social_source_publisher,world_v2_social_source_reader;
grant execute on function world_v2.inspect_continuous_social_day_zero_coverage(text,text,text) to postgres;
