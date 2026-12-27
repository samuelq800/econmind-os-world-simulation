-- Source-only, owner-internal component. No login, grants or activation.
-- Invoke from a reviewed Social owner routine under the actual reader session.
-- Day zero alone must never satisfy assert_continuous_social_match_registration.
BEGIN;
DO $review$ BEGIN RAISE EXCEPTION 'SOCIAL_SCOPE_REVIEW_ONLY_UNBOUND'; END $review$;
CREATE FUNCTION world_v2.verify_social_day_zero_source_scope(p_world text,p_admission text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path=pg_catalog,pg_temp
SET econmind.social_custody_world='' SET econmind.revocation_fence_world='' AS $fn$
DECLARE a world_v2.runtime_opening_admission; n integer;
BEGIN
 IF current_user<>'world_v2_social_source_owner' OR p_world IS DISTINCT FROM 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'
    OR nullif(p_admission,'') IS NULL THEN RETURN false; END IF;
 PERFORM world_v2.lock_postwar_source_revocation_fences(p_world);
 PERFORM set_config('econmind.social_custody_world',p_world,true);
 a:=world_v2.social_source_admission(p_world);
 IF a.admission_ref IS DISTINCT FROM p_admission OR a.world_id IS DISTINCT FROM p_world
    OR a.seed_id IS DISTINCT FROM 'SEED_POSTWAR_GCU_OPENING_20261029_V1'
    OR a.seed_fingerprint IS DISTINCT FROM 'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
    OR world_v2.finance_social_exact_chunked_opening_sha(p_world,a.seed_fingerprint)
       IS DISTINCT FROM 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
 THEN RETURN false; END IF;

 -- Both tables have (world_id,country_id) primary keys. The same fence
 -- protects both revocation lists throughout the transaction.
 WITH locked AS MATERIALIZED (
  SELECT r.country_id,g.grant_ref,g.actor_id,g.auth_subject,
   encode(sha256(convert_to(jsonb_build_array(p_world,r.country_id,r.registration_ref,'SOCIAL_JOB_MATCH_RULE_V1')::text,'UTF8')),'hex') h
  FROM world_v2.social_operating_source_registration r
  JOIN world_v2.social_operating_match_publisher g USING(world_id,country_id,registration_ref,admission_ref)
  WHERE r.world_id=p_world AND r.admission_ref=p_admission AND r.seed_fingerprint=a.seed_fingerprint
   AND r.country_id~'^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
   AND r.source_id='SOURCE_POSTWAR_OPERATING_V1'
   AND r.source_payload_hash='sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc'
   AND r.registration_ref='SOCIAL_REG_'||upper(encode(sha256(convert_to(jsonb_build_array(p_world,r.country_id,a.seed_fingerprint,r.source_id)::text,'UTF8')),'hex'))
   AND r.issuer_role='world_v2_social_source_publisher' AND g.issuer_role=r.issuer_role
   AND r.revision=1 AND g.revision=1 AND g.rule_version='SOCIAL_JOB_MATCH_RULE_V1'
   AND g.valid_from_day=0 AND g.valid_until_day=1
   AND NOT EXISTS(SELECT FROM world_v2.social_operating_source_revocation v WHERE v.registration_ref=r.registration_ref)
   AND NOT EXISTS(SELECT FROM world_v2.social_operating_match_publisher_revocation v WHERE v.grant_ref=g.grant_ref)
  ORDER BY r.country_id FOR SHARE OF r,g
 )
 SELECT count(DISTINCT country_id) INTO n FROM locked
 WHERE grant_ref='SOCIAL_MATCH_GRANT_'||upper(h) AND actor_id='ACTOR_SOCIAL_MATCH_'||upper(h)
 AND auth_subject=(substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-a'||substr(h,18,3)||'-'||substr(h,21,12))::uuid;
 RETURN n=70;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.verify_social_day_zero_source_scope(text,text) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION world_v2.verify_social_day_zero_source_scope(text,text) OWNER TO world_v2_social_source_owner;
COMMIT;
