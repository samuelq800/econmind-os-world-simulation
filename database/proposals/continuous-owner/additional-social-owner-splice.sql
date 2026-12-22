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
