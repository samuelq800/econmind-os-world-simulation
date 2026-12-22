-- Protected splice at original actor-registry owner. This does not create,
-- adopt or change any actor; it reads only exact existing dedicated binding.
do $guard$ begin
 if current_user<>'world_v2_actor_registry_owner' or session_user<>'postgres'
 then raise exception 'RENT_FORMAL_ACTOR_OWNER_INSTALL_REQUIRED';end if;
end $guard$;
create function world_v2.read_continuous_rent_actor_binding(p_world text,p_binding text,p_original text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a world_v2.world_actor_binding;
begin
 select * into a from world_v2.world_actor_binding x where x.world_id=p_world and x.binding_ref=p_binding
  and x.original_sha256=p_original and x.actor_id~'^ACTOR_BENEFICIAL_RENT_[A-Z0-9_]+$';
 if not found or exists(select 1 from world_v2.world_actor_binding_revocation x where x.world_id=p_world and x.binding_ref=p_binding)
 then return null;end if;
 return jsonb_build_object('actorId',a.actor_id,'authSubject',a.auth_subject,'bindingRef',a.binding_ref,'originalSha256',a.original_sha256);
end $fn$;
revoke all on function world_v2.read_continuous_rent_actor_binding(text,text,text) from public,anon,authenticated,service_role,world_v2_actor_registry_reader,world_v2_actor_registry_publisher;
grant execute on function world_v2.read_continuous_rent_actor_binding(text,text,text) to postgres;
