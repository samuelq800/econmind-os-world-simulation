-- Protected splice at the existing revocation-fence owner install.
-- No source table grant or additional publisher/reader capability.
do $guard$ begin
 if current_user<>'world_v2_revocation_fence_owner' or session_user<>'postgres'
 then raise exception 'RENT_FORMAL_FENCE_OWNER_INSTALL_REQUIRED';end if;
end $guard$;
create function world_v2.lock_continuous_rent_revocation_fence(p_world text)
returns void language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare n text;
begin
 if p_world is null or p_world!~'^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$' or current_setting('transaction_read_only')<>'off'
 then raise exception 'RENT_FORMAL_FENCE_EXACT_WRITABLE_WORLD_REQUIRED' using errcode='42501';end if;
 foreach n in array array['runtime_admission_publication_revocation','postwar_beneficial_rent_revocation','postwar_beneficial_rent_publication_revocation','world_actor_binding_revocation'] loop
  if not exists(select 1 from pg_trigger x where x.tgrelid=to_regclass('world_v2.'||n)
   and x.tgname='a00_postwar_revocation_fence' and x.tgfoid=to_regprocedure('world_v2.advance_postwar_revocation_fence()') and x.tgenabled='O' and not x.tgisinternal)
   then raise exception 'RENT_FORMAL_REVOCATION_FENCE_REQUIRED' using errcode='55000';end if;
 end loop;
 perform set_config('econmind.revocation_fence_world',p_world,true);
 perform 1 from world_v2.postwar_source_revocation_fence x where x.world_id=p_world for share;
 if not found then raise exception 'RENT_FORMAL_REVOCATION_FENCE_REQUIRED' using errcode='55000';end if;
end $fn$;
revoke all on function world_v2.lock_continuous_rent_revocation_fence(text) from public,anon,authenticated,service_role;
grant execute on function world_v2.lock_continuous_rent_revocation_fence(text) to postgres;
