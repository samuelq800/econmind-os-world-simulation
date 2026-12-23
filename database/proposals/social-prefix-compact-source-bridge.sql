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
 or not exists(select 1 from pg_roles where rolname='world_v2_postwar_projection_owner' and not rolcanlogin and not rolsuper and not rolbypassrls and not rolcreaterole and not rolcreatedb and not rolreplication)
 or to_regclass('world_v2.finance_budget_mixed_social_original') is null
 or to_regclass('world_v2.opening_seed_payload_manifest') is null
 then raise exception 'SOCIAL_PREFIX_CHUNKED_HEADER_PROTECTED_INSTALL_REQUIRED' using errcode='42501';end if;
end $check$;
create function world_v2.social_prefix_exact_chunked_opening_sha(p_world text,p_fingerprint text)
returns text language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $header$
declare m record; s record; a record; effective name;
begin
 effective:=case when current_setting('role')='none' then session_user else current_setting('role')::name end;
 if not ((session_user='postgres' and effective='world_v2_postwar_projection_owner') or (
  pg_has_role(effective,'world_v2_postwar_projection_publisher','MEMBER')
  and not exists(select from pg_roles r where r.rolname in ('world_v2_postwar_projection_owner','world_v2_postwar_projection_reader','world_v2_finance_budget_source_owner','world_v2_finance_budget_source_reader','world_v2_finance_budget_source_publisher') and pg_has_role(effective,r.oid,'MEMBER'))
  and not exists(select from pg_roles where rolname=effective and(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))))
 then raise exception 'SOCIAL_PREFIX_CHUNKED_FIXED_OWNER_CALL_REQUIRED' using errcode='42501';end if;
 if p_world is distinct from 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
 or p_fingerprint is distinct from 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
 then raise exception 'SOCIAL_PREFIX_CHUNKED_EXACT_OPENING_SCOPE_REQUIRED' using errcode='42501';end if;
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
   where c.oid='world_v2.opening_seed_payload_manifest'::regclass and e.grantee in (0,'anon'::regrole,'authenticated'::regrole,'service_role'::regrole,'world_v2_finance_budget_source_owner'::regrole,'world_v2_postwar_projection_owner'::regrole))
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
 then raise exception 'SOCIAL_PREFIX_CHUNKED_EXACT_OPENING_HEADER_REQUIRED' using errcode='23514';end if;
 return m.canonical_sha256;
end $header$;
revoke all on function world_v2.social_prefix_exact_chunked_opening_sha(text,text) from public,anon,authenticated,service_role;
grant execute on function world_v2.social_prefix_exact_chunked_opening_sha(text,text) to world_v2_finance_budget_source_owner;
-- Existing source owner can lend only the immutable original scope that the
-- projection owner formerly derived from the full seed. No direct table ACL.
grant create on schema world_v2 to world_v2_finance_budget_source_owner;
create function world_v2.read_social_prefix_compact_scope_for_projection(
 p_world text,p_country text,p_seed_fingerprint text,p_admission_ref text,
 p_bundle_sha256 text,p_canonical_sha256 text,p_source_id text,p_source_payload_hash text)
returns table(scope_document text,scope_sha256 text)
language plpgsql security definer set search_path=pg_catalog,pg_temp as $scope$
declare effective name;r world_v2.finance_budget_mixed_social_original%rowtype; b jsonb; p jsonb;
begin
 effective:=case when current_setting('role')='none' then session_user else current_setting('role')::name end;
 if not ((session_user='postgres' and effective='world_v2_postwar_projection_owner') or (
  pg_has_role(effective,'world_v2_postwar_projection_publisher','MEMBER')
  and not exists(select from pg_roles x where x.rolname in ('world_v2_postwar_projection_owner','world_v2_postwar_projection_reader','world_v2_finance_budget_source_owner','world_v2_finance_budget_source_reader','world_v2_finance_budget_source_publisher') and pg_has_role(effective,x.oid,'MEMBER'))
  and not exists(select from pg_roles where rolname=effective and(rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication))))
 then raise exception 'SOCIAL_PREFIX_FIXED_PROJECTION_SOURCE_REQUIRED' using errcode='42501';end if;
 if p_country is null or p_country !~ '^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
 or p_admission_ref is null or p_bundle_sha256 is null
 or p_source_id is distinct from 'SOURCE_POSTWAR_OPERATING_V1'
 or p_source_payload_hash is distinct from 'sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc'
 or p_canonical_sha256 is distinct from world_v2.social_prefix_exact_chunked_opening_sha(p_world,p_seed_fingerprint)
 then raise exception 'SOCIAL_PREFIX_EXACT_COMPACT_SCOPE_REQUIRED' using errcode='23514';end if;
 if not exists(select 1 from pg_class where oid='world_v2.finance_budget_mixed_social_original'::regclass and relowner='world_v2_finance_budget_source_owner'::regrole)
 or (select count(*) from pg_trigger where tgrelid='world_v2.finance_budget_mixed_social_original'::regclass
 and tgname in ('budget_mixed_original_immutable','budget_mixed_original_truncate_immutable') and tgenabled='O'
 and tgfoid='world_v2.finance_budget_original_immutable()'::regprocedure)<>2
 or exists(select from pg_class c cross join lateral aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) e
 where c.oid='world_v2.finance_budget_mixed_social_original'::regclass and e.grantee<>c.relowner)
 then raise exception 'SOCIAL_PREFIX_ORIGINAL_CUSTODY_REQUIRED' using errcode='23514';end if;
 if (select count(*) from world_v2.finance_budget_mixed_social_original x where x.world_id=p_world and x.seed_fingerprint=p_seed_fingerprint and x.admission_ref=p_admission_ref and x.canonical_seed_sha256=p_canonical_sha256)<>70
 or (select jsonb_agg(x.country_id order by x.country_id collate "C") from world_v2.finance_budget_mixed_social_original x where x.world_id=p_world) is distinct from (select jsonb_agg('COUNTRY_'||lpad(i::text,2,'0') order by i) from generate_series(1,70)i)
 then raise exception 'SOCIAL_PREFIX_COMPLETE_70_ORIGINAL_SCOPES_REQUIRED' using errcode='55000';end if;
 select * into strict r from world_v2.finance_budget_mixed_social_original x where x.world_id=p_world and x.country_id=p_country for share;
 b:=r.source_text::jsonb;p:=r.scope_document::jsonb;
 if r.seed_fingerprint is distinct from p_seed_fingerprint or r.admission_ref is distinct from p_admission_ref or r.canonical_seed_sha256 is distinct from p_canonical_sha256
 or r.source_sha256 is distinct from encode(sha256(convert_to(r.source_text,'UTF8')),'hex')
 or r.scope_sha256 is distinct from encode(sha256(convert_to(r.scope_document,'UTF8')),'hex')
 or b->>'schemaVersion' is distinct from 'finance-budget-mixed-social-source-v1' or b->>'worldId' is distinct from p_world
 or b->>'countryId' is distinct from p_country or b->>'seedFingerprint' is distinct from p_seed_fingerprint
 or b->>'admissionRef' is distinct from p_admission_ref or b->>'sourceBundleSha256' is distinct from p_bundle_sha256
 or b->>'operatingSourceId' is distinct from p_source_id or b->>'operatingSourcePayloadHash' is distinct from p_source_payload_hash
 or b->>'canonicalSeedSha256' is distinct from 'sha256:'||p_canonical_sha256 or b->>'scopeSha256' is distinct from r.scope_sha256
 -- Original bounded publisher canonicalizes the scope and stores both hashes
 -- in its immutable row. Rehash exact retained bytes, not a second recursive
 -- canonicalization of the already-validated source.
 or p->>'countryId' is distinct from p_country
 then raise exception 'SOCIAL_PREFIX_STORED_SCOPE_LINEAGE_REQUIRED' using errcode='23514';end if;
 return query select r.scope_document,r.scope_sha256;
end $scope$;
alter function world_v2.read_social_prefix_compact_scope_for_projection(text,text,text,text,text,text,text,text) owner to world_v2_finance_budget_source_owner;
revoke all on function world_v2.read_social_prefix_compact_scope_for_projection(text,text,text,text,text,text,text,text) from public,anon,authenticated,service_role;
grant execute on function world_v2.read_social_prefix_compact_scope_for_projection(text,text,text,text,text,text,text,text) to world_v2_postwar_projection_owner;
revoke create on schema world_v2 from world_v2_finance_budget_source_owner;
commit;
