-- REVIEW ONLY, requires exact pre-opening ACL and genuine existing source.
-- Narrow publication mapping only, never a generic raw-table grant or enqueue.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_OWNER_LINK_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $base$ BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper)
  OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper)
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='world_v2_social_source_owner' AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
  OR NOT((SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_social_source_owner'::regrole)=1 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member='world_v2_social_source_owner'::regrole)
    AND EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_social_source_owner'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option))
  OR has_schema_privilege('world_v2_social_source_owner','private','USAGE') OR has_schema_privilege('world_v2_social_source_owner','private','CREATE')
  OR has_schema_privilege('world_v2_social_source_owner','world_v2','CREATE')
  OR NOT EXISTS(SELECT FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0)
  OR EXISTS(SELECT FROM world_v2.world_writer_lease) OR EXISTS(SELECT FROM world_v2.command_submission) OR EXISTS(SELECT FROM world_v2.authoritative_event) OR EXISTS(SELECT FROM world_v2.runtime_read_seat)
  OR to_regprocedure('world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text)') IS NOT NULL
  OR NOT EXISTS(SELECT FROM pg_proc WHERE oid=to_regprocedure('world_v2.social_source_admission(text)') AND proowner='world_v2_social_source_owner'::regrole AND prosecdef)
  OR NOT EXISTS(SELECT FROM pg_proc WHERE oid=to_regprocedure('world_v2.publish_social_operating_paged_match_due(text,text,text,text)') AND proowner='world_v2_social_source_owner'::regrole AND prosecdef)
  OR to_regprocedure('world_v2.lock_postwar_source_revocation_fences(text)') IS NULL
 THEN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_EXACT_BASELINE_REQUIRED';END IF;
 IF EXISTS(SELECT FROM unnest(ARRAY['world_v2.social_operating_source_registration','world_v2.social_operating_source_revocation','world_v2.social_operating_match_publisher','world_v2.social_operating_match_publisher_revocation','world_v2.social_operating_match_publication']) t(name)
  WHERE NOT has_table_privilege('world_v2_social_source_owner',name,'SELECT') OR has_table_privilege('postgres',name,'SELECT') OR has_any_column_privilege('postgres',name,'SELECT')) THEN
  RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_RAW_ACL_REFUSED';END IF;
END $base$;
GRANT world_v2_social_source_owner TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_social_source_owner;
CREATE FUNCTION world_v2.read_continuous_social_match_day_zero_publication(p_world text,p_country text,p_plan text,p_plan_fp text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE prev text;prev_fence text;effective name;a world_v2.runtime_opening_admission;
 r world_v2.social_operating_source_registration;g world_v2.social_operating_match_publisher;
 pub world_v2.social_operating_match_publication;p world_v2.command_submission;c world_v2.command_submission;
 id text;terms jsonb;cmd jsonb;answer jsonb;
BEGIN
 prev:=current_setting('econmind.social_custody_world',true);
 prev_fence:=current_setting('econmind.revocation_fence_world',true);
 effective:=case when current_setting('role')='none' then session_user else current_setting('role')::name end;
 IF p_world IS NULL OR p_world!~'^[A-Z][A-Z0-9_-]{0,255}$' OR coalesce(p_country,'')!~'^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
  OR coalesce(p_plan,'')!~'^[A-Z][A-Z0-9_-]{0,255}$' OR coalesce(p_plan_fp,'')!~'^sha256:[a-f0-9]{64}$'
  OR NOT pg_has_role(effective,'world_v2_social_source_reader','MEMBER')
  OR pg_has_role(effective,'world_v2_social_source_owner','MEMBER') OR pg_has_role(effective,'world_v2_social_source_publisher','MEMBER')
  OR EXISTS(SELECT FROM pg_roles WHERE rolname=effective AND(rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 THEN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_EXACT_READER_SESSION_REQUIRED' USING ERRCODE='42501';END IF;
 PERFORM world_v2.lock_postwar_source_revocation_fences(p_world);
 PERFORM set_config('econmind.social_custody_world',p_world,true);
 a:=world_v2.social_source_admission(p_world);
 SELECT * INTO r FROM world_v2.social_operating_source_registration x WHERE x.world_id=p_world AND x.country_id=p_country FOR SHARE;
 IF NOT FOUND OR r.admission_ref IS DISTINCT FROM a.admission_ref OR r.seed_fingerprint IS DISTINCT FROM a.seed_fingerprint
  OR EXISTS(SELECT FROM world_v2.social_operating_source_revocation x WHERE x.registration_ref=r.registration_ref)
 THEN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_SOURCE_REVOKED_OR_MISSING';END IF;
 SELECT * INTO g FROM world_v2.social_operating_match_publisher x WHERE x.world_id=p_world AND x.country_id=p_country FOR SHARE;
 IF NOT FOUND OR g.registration_ref IS DISTINCT FROM r.registration_ref OR g.admission_ref IS DISTINCT FROM a.admission_ref
  OR g.issuer_role IS DISTINCT FROM 'world_v2_social_source_publisher'::name OR g.rule_version IS DISTINCT FROM 'SOCIAL_JOB_MATCH_RULE_V1'
  OR g.valid_from_day IS DISTINCT FROM 0::bigint OR g.valid_until_day IS DISTINCT FROM 1::bigint OR g.revision IS DISTINCT FROM 1::bigint
  OR EXISTS(SELECT FROM world_v2.social_operating_match_publisher_revocation x WHERE x.grant_ref=g.grant_ref)
 THEN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_PUBLISHER_REVOKED_OR_MISSING';END IF;
 SELECT * INTO p FROM world_v2.command_submission x WHERE x.world_id=p_world AND x.command_id=p_plan FOR SHARE;
 IF NOT FOUND OR p.command_type IS DISTINCT FROM 'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1' OR p.office_id IS DISTINCT FROM 'SOCIAL'
  OR p.country_id IS DISTINCT FROM p_country OR p.command_fingerprint IS DISTINCT FROM p_plan_fp OR p.sim_time<0 OR p.sim_time>=86400000
  OR p.canonical_payload::jsonb->>'dueDayIndex' IS DISTINCT FROM '0'
  OR NOT EXISTS(SELECT FROM world_v2.command_receipt x WHERE x.world_id=p_world AND x.command_id=p_plan AND x.command_fingerprint=p_plan_fp AND x.outcome='COMMITTED')
 THEN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_IMMUTABLE_PLAN_REQUIRED';END IF;
 SELECT * INTO pub FROM world_v2.social_operating_match_publication x WHERE x.world_id=p_world AND x.plan_command_id=p_plan AND x.rule_version='SOCIAL_JOB_MATCH_RULE_V1' FOR SHARE;
 IF NOT FOUND THEN answer:=NULL;
 ELSE
  id:='COMMAND_SOCIAL_MATCH_'||upper(encode(sha256(convert_to(jsonb_build_array(g.grant_ref,p_plan_fp,g.rule_version)::text,'UTF8')),'hex'));
  SELECT * INTO STRICT c FROM world_v2.command_submission x WHERE x.world_id=p_world AND x.command_id=pub.command_id AND x.command_fingerprint=pub.command_fingerprint FOR SHARE;
  terms:=jsonb_build_object('schemaVersion','social-job-match-settlement-v1','planCommandId',p_plan,'planFingerprint',p_plan_fp,'dueDayIndex','0','ruleVersion',g.rule_version);
  cmd:=jsonb_build_object('actorId',c.actor_id,'authSubject',c.auth_subject::text,'commandId',c.command_id,'commandType',c.command_type,'countryId',c.country_id,
   'expectedWorldVersion',c.expected_world_version::text,'idempotencyKey',c.idempotency_key,'officeId',c.office_id,'canonicalPayload',c.canonical_payload,
   'schemaVersion',c.schema_version,'simTime',c.sim_time::text,'worldId',p_world);
  IF pub.grant_ref IS DISTINCT FROM g.grant_ref OR pub.command_id IS DISTINCT FROM id OR c.idempotency_key IS DISTINCT FROM id
   OR c.command_type IS DISTINCT FROM 'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1' OR c.office_id IS NOT NULL OR c.country_id IS DISTINCT FROM p_country
   OR c.actor_id IS DISTINCT FROM g.actor_id OR c.auth_subject IS DISTINCT FROM g.auth_subject OR c.sim_time IS DISTINCT FROM p.sim_time
   OR c.schema_version IS DISTINCT FROM 'command-v1' OR c.canonical_payload IS DISTINCT FROM world_v2.canonical_json(terms)
   OR c.payload_sha256 IS DISTINCT FROM 'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||c.canonical_payload)
   OR c.command_fingerprint IS DISTINCT FROM 'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||world_v2.canonical_json(cmd))
   OR NOT EXISTS(SELECT FROM world_v2.command_queue q WHERE q.world_id=p_world AND q.command_id=c.command_id AND q.authority_kind='VERSIONED_AUTOMATIC' AND q.available_at_sim_time=c.sim_time)
  THEN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_PUBLICATION_SCOPE_CHANGED';END IF;
  answer:=jsonb_build_object('commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
 END IF;
 PERFORM set_config('econmind.social_custody_world',coalesce(prev,''),true);
 PERFORM set_config('econmind.revocation_fence_world',coalesce(prev_fence,''),true);
 RETURN answer;
 EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('econmind.social_custody_world',coalesce(prev,''),true);
 PERFORM set_config('econmind.revocation_fence_world',coalesce(prev_fence,''),true);RAISE;
END $fn$;
ALTER FUNCTION world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text) OWNER TO world_v2_social_source_owner;
SET LOCAL ROLE world_v2_social_source_owner;
REVOKE ALL ON FUNCTION world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text) FROM PUBLIC,anon,authenticated,service_role,world_v2_social_source_reader,world_v2_social_source_publisher;
GRANT EXECUTE ON FUNCTION world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text) TO postgres;
RESET ROLE;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_social_source_owner;
REVOKE world_v2_social_source_owner FROM postgres GRANTED BY postgres;
DO $after$ BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_social_source_owner'::regrole)<>1
 OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_social_source_owner'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR has_schema_privilege('world_v2_social_source_owner','private','USAGE') OR has_schema_privilege('world_v2_social_source_owner','world_v2','CREATE')
 OR EXISTS(SELECT FROM unnest(ARRAY['world_v2.social_operating_source_registration','world_v2.social_operating_source_revocation','world_v2.social_operating_match_publisher','world_v2.social_operating_match_publisher_revocation','world_v2.social_operating_match_publication']) t(name)
  WHERE has_table_privilege('postgres',name,'SELECT') OR has_any_column_privilege('postgres',name,'SELECT'))
 OR has_function_privilege('world_v2_social_source_reader','world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text)','EXECUTE')
 OR has_function_privilege('world_v2_social_source_publisher','world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text)','EXECUTE')
 OR NOT has_function_privilege('postgres','world_v2.read_continuous_social_match_day_zero_publication(text,text,text,text)','EXECUTE')
 THEN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_LINK_ACL_RESTORE_REQUIRED';END IF;
END $after$;
COMMIT;
