-- Review-only protected adapter for the existing custody relation. No direct
-- runtime publisher, login, grant or clock activation; no compiled raw data.
-- Invoke only within an independently approved native release transaction
-- that owns the exact compact source manifest and restores its original role
-- edges. The legacy INLINE registration and TEST_ONLY publisher are unchanged.
begin;
create function world_v2.register_beneficial_rent_compact_opening_source(
 p_world text,p_manifest_sha text,p_bundle text,p_bundle_sha text
) returns integer
language plpgsql volatile security invoker set search_path=pg_catalog,pg_temp as $fn$
declare a world_v2.runtime_opening_admission%rowtype; m record; x record; old world_v2.postwar_beneficial_rent_source%rowtype;
 n integer:=0; reg text;
begin
 if current_user<>'postgres' or session_user<>'postgres' or current_setting('role')<>'none'
  or not exists(select 1 from pg_auth_members g join pg_roles r on r.oid=g.roleid
    join pg_roles u on u.oid=g.member join pg_roles issuer on issuer.oid=g.grantor
    where r.rolname='world_v2_beneficial_rent_source_owner' and u.rolname='postgres'
      and issuer.rolname='postgres' and not g.admin_option and g.inherit_option and g.set_option)
 then raise exception 'RENT_COMPACT_PROTECTED_RELEASE_REQUIRED' using errcode='42501';end if;
 a:=world_v2.beneficial_rent_admission(p_world);
 if a.world_id is distinct from p_world or a.authorization_kind is distinct from 'DUAL_ADMIN_NATIVE'
 then raise exception 'RENT_COMPACT_REAL_NATIVE_ADMISSION_REQUIRED' using errcode='55000';end if;
 select * into strict m from world_v2.opening_beneficial_rent_manifest
 where world_id=p_world and manifest_sha256=p_manifest_sha and seed_id=a.seed_id;
 -- The existing world/admission locks are held first. Serialize competing
 -- registrations; the immutable original source rows are never replaced.
 lock table world_v2.postwar_beneficial_rent_source in share row exclusive mode;
 for x in select * from world_v2.verify_beneficial_rent_compact_bundle(p_world,p_manifest_sha,p_bundle,p_bundle_sha) loop
  reg:='BENEFICIAL_RENT_'||upper(encode(sha256(convert_to(jsonb_build_array(p_world,x.country_id,a.seed_fingerprint,p_bundle_sha)::text,'UTF8')),'hex'));
  insert into world_v2.postwar_beneficial_rent_source(
   world_id,country_id,registration_ref,seed_id,seed_fingerprint,parent_seed_fingerprint,admission_ref,
   canonical_seed_sha256,bundle_sha256,receipt_fingerprint,receipt_bytes,source_id,source_payload_hash)
  values(p_world,x.country_id,reg,a.seed_id,a.seed_fingerprint,x.parent_seed_fingerprint,a.admission_ref,
   x.canonical_seed_sha256,p_bundle_sha,x.receipt_fingerprint,x.receipt_bytes,x.source_id,x.source_payload_hash)
  on conflict(world_id,country_id) do nothing;
  select * into strict old from world_v2.postwar_beneficial_rent_source s where s.world_id=p_world and s.country_id=x.country_id;
  if (old.registration_ref,old.seed_id,old.seed_fingerprint,old.parent_seed_fingerprint,old.admission_ref,
      old.canonical_seed_sha256,old.bundle_sha256,old.receipt_fingerprint,old.receipt_bytes,old.source_id,old.source_payload_hash)
    is distinct from (reg,a.seed_id,a.seed_fingerprint,x.parent_seed_fingerprint,a.admission_ref,
      x.canonical_seed_sha256,p_bundle_sha,x.receipt_fingerprint,x.receipt_bytes,x.source_id,x.source_payload_hash)
    or exists(select 1 from world_v2.postwar_beneficial_rent_revocation z where z.world_id=p_world and z.registration_ref=reg)
   then raise exception 'RENT_COMPACT_EXACT_SOURCE_CONFLICT' using errcode='23514';end if;
  n:=n+1;
 end loop;
 if n<>m.country_count or
   (select count(*) from world_v2.postwar_beneficial_rent_source s where s.world_id=p_world)=0
 then raise exception 'RENT_COMPACT_SOURCE_COUNT_MISMATCH' using errcode='23514';end if;
 if (select count(*) from world_v2.postwar_beneficial_rent_source s where s.world_id=p_world and
   s.admission_ref=a.admission_ref and s.seed_fingerprint=a.seed_fingerprint and s.bundle_sha256=p_bundle_sha)<>n
  or (select count(*) from world_v2.postwar_beneficial_rent_source s where s.world_id=p_world)<>n
 then raise exception 'RENT_COMPACT_SOURCE_COUNT_MISMATCH' using errcode='23514';end if;
 return n;
end $fn$;
revoke all on function world_v2.register_beneficial_rent_compact_opening_source(text,text,text,text)
 from public,anon,authenticated,service_role,world_v2_beneficial_rent_source_publisher,world_v2_beneficial_rent_source_reader;
commit;
