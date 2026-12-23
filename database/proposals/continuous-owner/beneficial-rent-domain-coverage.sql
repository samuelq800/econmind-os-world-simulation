-- Source-only exact rent verifier for the existing six-family host
-- attestation. No ticket/actor/source/publication or new role granted.
begin;
create function world_v2.assert_continuous_beneficial_rent_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare t private.season1_continuous_ticket; m record; actual jsonb; expected text; ok boolean; x text; proc regprocedure; owner_proc regprocedure;
begin
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or t.due_adapter_sha256 is distinct from p_adapter or private.continuous_live_sessions(t) is not true then return false;end if;
 if to_regclass('world_v2.opening_beneficial_rent_manifest') is null or to_regclass('world_v2.opening_beneficial_rent_country_index') is null
 or to_regclass('world_v2.opening_beneficial_rent_lease_index') is null
 or to_regprocedure('world_v2.opening_beneficial_rent_compact_complete(text,text)') is null
 or to_regprocedure('private.assert_continuous_beneficial_rent_publisher(text,text,text,boolean)') is null
 or to_regprocedure('private.continuous_beneficial_rent_publication_link(text,text,jsonb,text)') is null
 or to_regclass('private.season1_runtime_rent_schedule_fact') is null
 or to_regclass('world_v2.postwar_source_revocation_fence') is null then return false;end if;
 -- The fence is updated by each original revocation, so a held older RR
 -- snapshot cannot silently approve a later committed revocation.
 foreach x in array array['runtime_admission_publication_revocation','postwar_beneficial_rent_revocation','postwar_beneficial_rent_publication_revocation','world_actor_binding_revocation'] loop
  if not exists(select 1 from pg_trigger g where g.tgrelid=to_regclass('world_v2.'||x) and g.tgname='a00_postwar_revocation_fence'
    and g.tgfoid=to_regprocedure('world_v2.advance_postwar_revocation_fence()') and g.tgenabled='O' and not g.tgisinternal) then return false;end if;
 end loop;
 if p_lock then perform 1 from world_v2.postwar_source_revocation_fence where world_id=p_world for share;
 else perform 1 from world_v2.postwar_source_revocation_fence where world_id=p_world;end if;
 if not found then return false;end if;
 if world_v2.continuous_opening_authority(p_world,t.admission_ref,t.preopen_capacity_sha256,p_lock) is not true then return false;end if;
 owner_proc:=to_regprocedure('world_v2.read_continuous_beneficial_rent_source_digest(text,text,text,text,text)');
 if owner_proc is null or to_regrole('world_v2_beneficial_rent_source_owner') is null
 or not exists(select 1 from pg_proc p where p.oid=owner_proc::oid and p.prosecdef and p.proowner='world_v2_beneficial_rent_source_owner'::regrole)
 or not has_function_privilege('postgres',owner_proc::oid,'EXECUTE') or has_function_privilege(t.worker_oid,owner_proc::oid,'EXECUTE')
 or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=owner_proc::oid and a.grantee=0)
 then return false;end if;
 foreach x in array array['world_v2.read_continuous_beneficial_rent_due_source(text,text,bigint,text)','world_v2.register_next_continuous_rent_cohort(text,text,bigint,text)','world_v2.read_continuous_beneficial_rent_frontier(text,text,bigint,text)'] loop
  proc:=to_regprocedure(x);
  if proc is null or not exists(select 1 from pg_proc p where p.oid=proc::oid and p.prosecdef and p.proowner='postgres'::regrole)
   or not has_function_privilege(t.worker_oid,proc::oid,'EXECUTE')
   or exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where p.oid=proc::oid and a.grantee=0)
  then return false;end if;
 end loop;
 select * into m from world_v2.opening_beneficial_rent_manifest where world_id=p_world and seed_id=t.seed_id;
 if not found or m.country_count<>70 or m.lease_count<>244
  or m.canonical_sha256<>'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
  or world_v2.opening_beneficial_rent_compact_complete(p_world,m.manifest_sha256) is not true then return false;end if;
 if (select array_agg(c.country_id order by c.country_id collate "C") from world_v2.opening_beneficial_rent_country_index c where c.world_id=p_world)
  is distinct from array(select 'COUNTRY_'||lpad(i::text,2,'0') from generate_series(1,70)i) then return false;end if;
 select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(c.country_id,c.source_id,c.source_payload_hash,c.receipt_fingerprint,c.receipt_sha256)
   order by c.country_id collate "C")::text,'UTF8')),'hex')
 into expected from world_v2.opening_beneficial_rent_country_index c where c.world_id=p_world;
 actual:=world_v2.read_continuous_beneficial_rent_source_digest(p_world,t.seed_id,t.seed_fingerprint,t.admission_ref,m.canonical_sha256);
 if actual->>'count' is distinct from '70' or actual->>'matched' is distinct from '70' or actual->>'revoked' is distinct from '0'
  or actual->>'bundles' is distinct from '1' or actual->>'digest' is distinct from expected or expected is null then return false;end if;
 -- This separately checks the live publisher SCRAM role/PID, actual
 -- dedicated actor original/revocation and exact deployed issuer SQL.
 execute 'select private.assert_continuous_beneficial_rent_publisher($1,$2,$3,$4)' into ok using p_world,p_registration,p_adapter,p_lock;
 return ok is true;
exception when no_data_found then return false;
end $fn$;
revoke all on function world_v2.assert_continuous_beneficial_rent_registration(text,text,text,boolean) from public,anon,authenticated,service_role;
commit;
