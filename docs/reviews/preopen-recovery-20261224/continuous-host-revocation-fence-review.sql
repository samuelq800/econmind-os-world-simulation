-- SOURCE REVIEW ONLY. Apply only in the separately authorized fresh successor
-- after the exact registered host DDL, before ANY actual release/pulse/revoke/
-- control/START. This creates no release, ticket, grant, host or season start.
-- Existing releases require a separate migration review. Never dispatch as-is.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_HOST_REVOCATION_FENCE_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $base$
BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid='private.current_continuous_host_release(text,text,boolean)'::regprocedure
     AND p.proowner='postgres'::regrole AND p.prosecdef AND p.prokind='f'
     AND p.prorettype='text'::regtype AND NOT p.proretset
     AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='aac26948e5ad6e9b3a7663bbe74356140d1892030ced7d35c4d99f00cd6beca9')
 OR to_regclass('private.season1_continuous_host_revocation_fence') IS NOT NULL
 OR EXISTS(SELECT FROM private.season1_continuous_host_release)
 OR EXISTS(SELECT FROM private.season1_continuous_host_pulse)
 OR EXISTS(SELECT FROM private.season1_continuous_host_revoke)
 OR EXISTS(SELECT FROM private.season1_continuous_control)
 OR EXISTS(SELECT FROM private.season1_runtime_clock_start)
 THEN RAISE EXCEPTION 'CONTINUOUS_HOST_REVOCATION_FENCE_EXACT_UNRELEASED_BASELINE_REQUIRED'; END IF;
END $base$;
CREATE TABLE private.season1_continuous_host_revocation_fence(
 world_id text PRIMARY KEY REFERENCES private.season1_continuous_host_release,
 revision smallint NOT NULL CHECK(revision IN (0,1))
);
ALTER TABLE private.season1_continuous_host_revocation_fence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.season1_continuous_host_revocation_fence FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.initialize_continuous_host_revocation_fence()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fence$
BEGIN
 IF TG_OP<>'INSERT' OR TG_RELID<>'private.season1_continuous_host_release'::regclass
 THEN RAISE EXCEPTION 'CONTINUOUS_HOST_RELEASE_FENCE_TRIGGER_REQUIRED'; END IF;
 INSERT INTO private.season1_continuous_host_revocation_fence(world_id,revision) VALUES(NEW.world_id,0);
 RETURN NEW;
END $fence$;
CREATE FUNCTION private.advance_continuous_host_revocation_fence()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fence$
BEGIN
 IF TG_OP<>'INSERT' OR TG_RELID<>'private.season1_continuous_host_revoke'::regclass
 THEN RAISE EXCEPTION 'CONTINUOUS_HOST_REVOCATION_FENCE_TRIGGER_REQUIRED'; END IF;
 UPDATE private.season1_continuous_host_revocation_fence SET revision=1 WHERE world_id=NEW.world_id AND revision=0;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTINUOUS_HOST_REVOCATION_FENCE_REQUIRED'; END IF;
 RETURN NEW;
END $fence$;
REVOKE ALL ON FUNCTION private.initialize_continuous_host_revocation_fence(),private.advance_continuous_host_revocation_fence()
 FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER continuous_host_release_fence_initialize AFTER INSERT ON private.season1_continuous_host_release
 FOR EACH ROW EXECUTE FUNCTION private.initialize_continuous_host_revocation_fence();
CREATE TRIGGER continuous_host_revocation_fence_advance BEFORE INSERT ON private.season1_continuous_host_revoke
 FOR EACH ROW EXECUTE FUNCTION private.advance_continuous_host_revocation_fence();

create or replace function private.current_continuous_host_release(p_world text,p_registration text,p_lock boolean)
returns text language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare t private.season1_continuous_ticket;r private.season1_continuous_host_release; due_ok boolean;revoke_revision smallint;
begin
 -- Dynamic backend activity is cached for the transaction, unlike real time.
 PERFORM pg_stat_clear_snapshot();
 if p_lock then select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration for update;
 else select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;end if;
 if not found or t.valid_from>clock_timestamp() or t.valid_until<=clock_timestamp() or private.continuous_live_sessions(t) is not true then return null;end if;

 -- An immutable FK parent lock is not a row-version fence in REPEATABLE READ.
 -- Check the exact installed two trigger paths and owner-only privileges before
 -- relying on the version. No runtime role can initialize, update or reset it.
 IF NOT EXISTS(SELECT FROM pg_class c WHERE c.oid='private.season1_continuous_host_revocation_fence'::regclass
    AND c.relkind='r' AND c.relowner='postgres'::regrole AND c.relrowsecurity)
   OR EXISTS(SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
     WHERE c.oid='private.season1_continuous_host_revocation_fence'::regclass AND a.grantee<>c.relowner)
   OR (SELECT count(*) FROM (VALUES
     ('private.season1_continuous_host_release'::regclass,'continuous_host_release_fence_initialize',
       'private.initialize_continuous_host_revocation_fence()'::regprocedure,5,'708e5a10b45efe7d196776e71d5f60110a73a9c917380736fbcf292848865370'),
     ('private.season1_continuous_host_revoke'::regclass,'continuous_host_revocation_fence_advance',
       'private.advance_continuous_host_revocation_fence()'::regprocedure,7,'75c706221015193ada0ae1b2e31fd906202866e3730d754a528d47a634bad49c')) v(rel_id,trigger_name,proc_id,trigger_type,body_sha)
     JOIN pg_trigger tr ON tr.tgrelid=v.rel_id::oid AND tr.tgname=v.trigger_name
     JOIN pg_proc p ON p.oid=v.proc_id::oid
     WHERE tr.tgtype=v.trigger_type AND tr.tgfoid=p.oid AND tr.tgenabled='O' AND NOT tr.tgisinternal
       AND tr.tgqual IS NULL AND tr.tgnargs=0 AND p.proowner='postgres'::regrole AND p.prosecdef
       AND p.prokind='f' AND p.prorettype='trigger'::regtype AND NOT p.proretset
       AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
       AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=v.body_sha
       AND NOT EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
         WHERE a.grantee<>p.proowner OR a.is_grantable))<>2
 THEN RETURN NULL; END IF;
 -- Worker-first keeps this lock through its original transaction. A revoker
 -- committed after the RR snapshot must cause serialization failure instead
 -- of disappearing from that snapshot; a current revocation always denies.
 IF p_lock OR current_setting('transaction_isolation') IN ('repeatable read','serializable') THEN
   SELECT revision INTO revoke_revision FROM private.season1_continuous_host_revocation_fence WHERE world_id=p_world FOR SHARE;
 ELSE
   SELECT revision INTO revoke_revision FROM private.season1_continuous_host_revocation_fence WHERE world_id=p_world;
 END IF;
 IF NOT FOUND OR revoke_revision IS DISTINCT FROM 0 THEN RETURN NULL; END IF;

 if p_lock then select * into r from private.season1_continuous_host_release where world_id=p_world for update;
 else select * into r from private.season1_continuous_host_release where world_id=p_world;end if;
 if not found or r.registration_ref<>p_registration or r.published_at>clock_timestamp() or r.valid_until<=clock_timestamp()
  or r.valid_until>t.valid_until or r.ticket_sha256<>encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')
  or (r.candidate_sha256,r.due_adapter_sha256,r.clock_source_sha256,r.control_source_sha256,r.sole_consumer_ref)
     is distinct from (t.host_candidate_sha256,t.due_adapter_sha256,t.clock_source_sha256,t.control_source_sha256,t.sole_consumer_ref)
  or exists(select 1 from private.season1_continuous_host_revoke where world_id=p_world)
  or to_regprocedure('world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean)') is null
  then return null;end if;
 execute 'select world_v2.assert_continuous_due_consumer_ownership($1,$2,$3,$4)' into due_ok using p_world,p_registration,r.due_adapter_sha256,p_lock;
 if due_ok is not true then return null;end if;
 return encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex');
end $fn$;
REVOKE ALL ON FUNCTION private.current_continuous_host_release(text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
