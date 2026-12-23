-- Review candidate. Install only through the existing protected exact-source
-- owner installer, after immutable A-line CHUNKED import and its two-admin
-- readback. Only verifies the actual 74-source map digest; returns no data.
-- No table access, raw chunk access, new principal, economic grant, or start.
begin;
set local search_path=pg_catalog,pg_temp;
do $check$begin
 if session_user <> 'postgres' or current_user <> 'postgres'
 or not exists(select 1 from pg_roles where rolname=session_user and rolbypassrls)
 or not exists(select 1 from pg_roles where rolname='world_v2_day_one_fx_source_owner'
   and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication)
 or to_regclass('world_v2.opening_seed_payload_manifest') is null
 then raise exception 'FX_CHUNKED_HEADER_PROTECTED_INSTALL_REQUIRED' using errcode='42501';end if;
end $check$;
create function world_v2.assert_postwar_day_one_fx_chunked_opening(p_world text,p_fingerprint text,p_seed_sha text,p_retained_sources jsonb)
returns void language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $header$
declare m record; s record; a record; effective name;
begin
 effective:=case when current_setting('role')='none' then session_user else current_setting('role')::name end;
 if not ((session_user='postgres' and effective='world_v2_day_one_fx_source_owner') or (
  pg_has_role(effective,'world_v2_day_one_fx_source_publisher','MEMBER') and not pg_has_role(effective,'world_v2_day_one_fx_source_reader','MEMBER')
  and not pg_has_role(effective,'world_v2_day_one_fx_source_owner','MEMBER')
  and not exists(select from pg_roles where rolname=effective and(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))))
 then raise exception 'FX_CHUNKED_FIXED_OWNER_CALL_REQUIRED' using errcode='42501';end if;
 if p_world is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
 or p_fingerprint is distinct from 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
 then raise exception 'FX_CHUNKED_EXACT_OPENING_SCOPE_REQUIRED' using errcode='42501';end if;
 select seed_id,seed_fingerprint,payload_storage,canonical_payload is null as inline_absent,
  encode(sha256(convert_to(replay_binding,'UTF8')),'hex') as replay_sha,opening_world_version
 into strict s from world_v2.opening_seed where world_id=p_world and seed_fingerprint=p_fingerprint;
 select canonical_sha256,replay_sha256,canonical_bytes,chunk_count,authorization_manifest_sha256,
  release_manifest_sha256,native_run_id
 into strict m from world_v2.opening_seed_payload_manifest where world_id=p_world and seed_fingerprint=p_fingerprint;
 select authorization_manifest_sha256,release_manifest_sha256,native_run_id
 into strict a from world_v2.opening_seed_simulation_source where world_id=p_world and seed_fingerprint=p_fingerprint;
 if s.seed_id is distinct from 'SEED_POSTWAR_GCU_OPENING_20261029_V1' or s.payload_storage is distinct from 'CHUNKED'
 or s.inline_absent is distinct from true or s.opening_world_version is distinct from 0
 or s.replay_sha is distinct from m.replay_sha256 or m.replay_sha256 is distinct from 'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc'
 or m.canonical_sha256 is distinct from 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
 or m.canonical_bytes is distinct from 125315740 or m.chunk_count is distinct from 60
 or m.authorization_manifest_sha256 is distinct from a.authorization_manifest_sha256
 or m.release_manifest_sha256 is distinct from a.release_manifest_sha256 or m.native_run_id is distinct from a.native_run_id
 or a.native_run_id is null or a.native_run_id <= 0
 or coalesce(a.authorization_manifest_sha256,'') !~ '^[a-f0-9]{64}$'
 or coalesce(a.release_manifest_sha256,'') !~ '^[a-f0-9]{64}$'
 or not exists(select 1 from pg_class where oid='world_v2.opening_seed_payload_manifest'::regclass
   and relowner='postgres'::regrole and relrowsecurity and relforcerowsecurity)
 or exists(select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) e
   where c.oid='world_v2.opening_seed_payload_manifest'::regclass and e.grantee in (0,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole,'world_v2_day_one_fx_source_owner'::regrole))
 or not exists(select 1 from pg_trigger where tgrelid='world_v2.opening_seed_payload_manifest'::regclass
   and tgname='opening_seed_payload_manifest_immutable' and tgenabled='O'
   and tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)
 or not exists(select 1 from pg_trigger where tgrelid='world_v2.opening_seed_payload_manifest'::regclass
   and tgname='opening_seed_payload_manifest_no_truncate' and tgenabled='O'
   and tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)
 or not exists(select 1 from pg_trigger where tgrelid='world_v2.opening_seed'::regclass
   and tgname='opening_seed_is_immutable' and tgenabled='O'
   and tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)
 or (select count(*) from pg_trigger where tgrelid='world_v2.opening_seed_simulation_source'::regclass
   and tgname in ('opening_simulation_immutable','opening_simulation_no_truncate') and tgenabled='O'
   and tgfoid='world_v2.reject_authoritative_history_mutation()'::regprocedure)<>2
 then raise exception 'FX_CHUNKED_EXACT_OPENING_HEADER_REQUIRED' using errcode='23514';end if;
 if jsonb_typeof(p_retained_sources) is distinct from 'object' then raise exception 'FX_CHUNKED_COMPLETE_RETAINED_SOURCE_MAP_REQUIRED' using errcode='23514';end if;
 if p_seed_sha is distinct from m.canonical_sha256
 or (select count(*) from jsonb_object_keys(p_retained_sources))<>74
 or exists(select from jsonb_each(p_retained_sources) x where x.key='' or jsonb_typeof(x.value) is distinct from 'string' or x.value#>>'{}' !~ '^sha256:[a-f0-9]{64}$')
 or octet_length(world_v2.canonical_json(p_retained_sources)) is distinct from 11043
 or encode(sha256(convert_to(world_v2.canonical_json(p_retained_sources),'UTF8')),'hex') is distinct from '00bf5cb63fbc40fc4bf24252c1cebcbe1832e2eea0e73cf7539a8452b4ea382f'
 then raise exception 'FX_CHUNKED_COMPLETE_RETAINED_SOURCE_MAP_REQUIRED' using errcode='23514';end if;
 return;
end $header$;
revoke all on function world_v2.assert_postwar_day_one_fx_chunked_opening(text,text,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function world_v2.assert_postwar_day_one_fx_chunked_opening(text,text,text,jsonb) to world_v2_day_one_fx_source_owner;
commit;
