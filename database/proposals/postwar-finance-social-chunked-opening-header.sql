-- Review candidate. Install only through the existing protected exact-source
-- owner installer, after immutable A-line CHUNKED import and its two-admin
-- readback. This returns only the already-authorized exact original digest.
-- No table access, raw chunk access, new principal, economic grant, or start.
begin;
set local search_path=pg_catalog,pg_temp;
do $check$begin
 if session_user <> 'postgres' or current_user <> 'postgres'
 or not exists(select 1 from pg_roles where rolname=session_user and rolbypassrls)
 or not exists(select 1 from pg_roles where rolname='world_v2_finance_budget_source_owner'
   and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication)
 or not exists(select 1 from pg_roles where rolname='world_v2_social_source_owner' and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication)
 or to_regclass('world_v2.opening_seed_payload_manifest') is null
 then raise exception 'FINANCE_SOCIAL_CHUNKED_HEADER_PROTECTED_INSTALL_REQUIRED' using errcode='42501';end if;
end $check$;
create function world_v2.finance_social_exact_chunked_opening_sha(p_world text,p_fingerprint text)
returns text language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $header$
declare m record; s record; a record; effective name;
begin
 effective:=case when current_setting('role')='none' then session_user else current_setting('role')::name end;
 if not ((session_user='postgres' and effective in ('world_v2_finance_budget_source_owner','world_v2_social_source_owner')) or (
  ((pg_has_role(effective,'world_v2_finance_budget_source_publisher','MEMBER') <> pg_has_role(effective,'world_v2_social_source_publisher','MEMBER'))
   and not exists(select from pg_roles r where r.rolname in ('world_v2_finance_budget_source_reader','world_v2_social_source_reader') and pg_has_role(effective,r.oid,'MEMBER'))
   or (effective='world_v2_social_source_reader' and not exists(select from pg_roles r where r.rolname in ('world_v2_finance_budget_source_publisher','world_v2_social_source_publisher','world_v2_finance_budget_source_reader') and pg_has_role(effective,r.oid,'MEMBER'))))
  and not exists(select from pg_roles r where r.rolname in ('world_v2_finance_budget_source_owner','world_v2_social_source_owner') and pg_has_role(effective,r.oid,'MEMBER'))
  and not exists(select from pg_roles where rolname=effective and(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))))
 then raise exception 'FINANCE_SOCIAL_CHUNKED_FIXED_OWNER_CALL_REQUIRED' using errcode='42501';end if;
 if p_world is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
 or p_fingerprint is distinct from 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
 then raise exception 'FINANCE_SOCIAL_CHUNKED_EXACT_OPENING_SCOPE_REQUIRED' using errcode='42501';end if;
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
   where c.oid='world_v2.opening_seed_payload_manifest'::regclass and e.grantee in (0,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole,'world_v2_finance_budget_source_owner'::regrole,'world_v2_social_source_owner'::regrole))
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
 then raise exception 'FINANCE_SOCIAL_CHUNKED_EXACT_OPENING_HEADER_REQUIRED' using errcode='23514';end if;
 return m.canonical_sha256;
end $header$;
revoke all on function world_v2.finance_social_exact_chunked_opening_sha(text,text) from public,anon,authenticated,service_role;
grant execute on function world_v2.finance_social_exact_chunked_opening_sha(text,text) to world_v2_finance_budget_source_owner,world_v2_social_source_owner;
commit;
