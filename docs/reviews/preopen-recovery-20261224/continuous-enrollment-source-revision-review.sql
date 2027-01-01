-- SOURCE REVIEW ONLY. Compose during the FIRST reviewed source-fence owner
-- installation under its existing temporary CREATE/SET scope, never reinstall
-- an installed foundation. No raw grant, new LOGIN, RR runtime change or START.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_ENROLLMENT_SOURCE_REVISION_REVIEW_ONLY_UNBOUND'; END $review_only$;
DO $guard$ BEGIN
 IF session_user<>'postgres' OR current_user<>'world_v2_revocation_fence_owner'
 OR current_setting('role')<>'world_v2_revocation_fence_owner'
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR NOT EXISTS(SELECT FROM pg_class WHERE oid=to_regclass('world_v2.postwar_source_revocation_fence')
    AND relowner=current_user::regrole AND relkind='r' AND relrowsecurity AND relforcerowsecurity)
 OR EXISTS(SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
    WHERE c.oid=to_regclass('world_v2.postwar_source_revocation_fence') AND a.grantee<>c.relowner)
 THEN RAISE EXCEPTION 'CONTINUOUS_ENROLLMENT_SOURCE_OWNER_INSTALL_REQUIRED'; END IF;
END $guard$;
CREATE FUNCTION world_v2.inspect_continuous_enrollment_source_revision(p_world text,p_expected bigint,p_lock boolean)
RETURNS bigint LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE actual bigint; prior_scope text;
BEGIN
 IF session_user<>'postgres' OR current_user<>'world_v2_revocation_fence_owner'
 OR current_setting('role')<>'none' OR p_world IS DISTINCT FROM 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
 OR current_setting('transaction_isolation')<>'read committed' OR p_lock IS NULL
 OR (p_lock AND (current_setting('transaction_read_only')<>'off' OR p_expected IS NULL OR p_expected<0))
 OR (NOT p_lock AND current_setting('transaction_read_only')<>'on')
 THEN RAISE EXCEPTION 'CONTINUOUS_ENROLLMENT_SOURCE_REVISION_SCOPE' USING ERRCODE='42501'; END IF;
 prior_scope:=current_setting('econmind.revocation_fence_world',true);
 PERFORM set_config('econmind.revocation_fence_world',p_world,true);
 IF p_lock THEN SELECT revision INTO actual FROM world_v2.postwar_source_revocation_fence WHERE world_id=p_world FOR SHARE;
 ELSE SELECT revision INTO actual FROM world_v2.postwar_source_revocation_fence WHERE world_id=p_world; END IF;
 IF NOT FOUND OR (p_expected IS NOT NULL AND actual IS DISTINCT FROM p_expected)
 THEN RAISE EXCEPTION 'CONTINUOUS_ENROLLMENT_SOURCE_REVISION_CHANGED' USING ERRCODE='40001'; END IF;
 PERFORM set_config('econmind.revocation_fence_world',coalesce(prior_scope,''),true);
 RETURN actual;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.inspect_continuous_enrollment_source_revision(text,bigint,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION world_v2.inspect_continuous_enrollment_source_revision(text,bigint,boolean) TO postgres;
-- Outer approved installer restores temporary CREATE/SET exactly.
COMMIT;
