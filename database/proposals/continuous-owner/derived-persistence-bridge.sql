-- Review-only splice inside the original paged projection installation,
-- before its existing schema CREATE revoke. Do not reacquire owner membership
-- or expand table ACLs after installation. The recovery owner sees one boolean.
do $guard$
begin
 if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
 or to_regrole('world_v2_postwar_projection_owner') is null
 or not has_schema_privilege('world_v2_postwar_projection_owner','world_v2','CREATE')
 or not exists(select 1 from pg_class where oid=to_regclass('world_v2.postwar_paged_current_document') and relowner='world_v2_postwar_projection_owner'::regrole and relrowsecurity and relforcerowsecurity)
 or not exists(select 1 from pg_class where oid=to_regclass('world_v2.postwar_paged_current_revocation') and relowner='world_v2_postwar_projection_owner'::regrole and relrowsecurity and relforcerowsecurity)
 then raise exception 'CONTINUOUS_DERIVED_PERSISTENCE_INSTALL_SCOPE';end if;
end $guard$;
create function world_v2.confirm_continuous_derived_document(p_world text,p_country text,p_version bigint,p_sequence bigint)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,pg_temp set econmind.postwar_projection_world='' as $fn$
begin
 if p_world !~ '^[A-Z][A-Z0-9_-]{0,255}$' or p_country !~ '^COUNTRY_(0[1-9]|[1-6][0-9]|70)$' or p_version<1 or p_sequence<1
 then return false;end if;
 perform set_config('econmind.postwar_projection_world',p_world,true);
 return exists(select 1 from world_v2.postwar_paged_current_document d
  where d.world_id=p_world and d.country_id=p_country and d.world_version=p_version and d.event_sequence=p_sequence
  and not exists(select 1 from world_v2.postwar_paged_current_revocation v where v.world_id=p_world and v.document_ref=d.document_ref));
end $fn$;
alter function world_v2.confirm_continuous_derived_document(text,text,bigint,bigint) owner to world_v2_postwar_projection_owner;
revoke all on function world_v2.confirm_continuous_derived_document(text,text,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function world_v2.confirm_continuous_derived_document(text,text,bigint,bigint) to postgres;
