BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WAGE_OWNER_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $bridge_base$ BEGIN IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper)
 OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper)
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='world_v2_industry_source_owner' AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR NOT((SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole)=1 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member='world_v2_industry_source_owner'::regrole) AND EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option) AND NOT pg_has_role('postgres','world_v2_industry_source_owner','SET') AND NOT pg_has_role('postgres','world_v2_industry_source_owner','USAGE')) OR NOT(to_regclass('world_v2.command_submission') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.command_submission','SELECT') AND to_regclass('world_v2.command_receipt') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.command_receipt','SELECT') AND to_regclass('world_v2.authoritative_event') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.authoritative_event','SELECT') AND to_regclass('world_v2.runtime_opening_admission') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.runtime_opening_admission','SELECT') AND to_regclass('world_v2.runtime_admission_publication_permit') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.runtime_admission_publication_permit','SELECT') AND to_regclass('world_v2.runtime_admission_publication_revocation') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.runtime_admission_publication_revocation','SELECT') AND to_regclass('world_v2.financial_posting_batch') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.financial_posting_batch','SELECT') AND to_regclass('world_v2.inventory_posting') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.inventory_posting','SELECT') AND to_regclass('world_v2.postwar_industry_first_day_source') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.postwar_industry_first_day_source','SELECT') AND to_regclass('world_v2.postwar_industry_first_day_source_revocation') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND to_regclass('world_v2.postwar_industry_original_revocation') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.postwar_industry_original_revocation','SELECT') AND to_regclass('world_v2.postwar_industry_wage_publication') IS NOT NULL AND has_table_privilege('world_v2_industry_source_owner','world_v2.postwar_industry_wage_publication','SELECT')) OR NOT(NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_wage_publication','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_wage_publication','SELECT'))
 OR has_schema_privilege('world_v2_industry_source_owner','private','USAGE') OR has_schema_privilege('world_v2_industry_source_owner','private','CREATE') OR has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE')
 OR to_regprocedure('world_v2.read_continuous_industry_wage_source_owner(text,jsonb)') IS NOT NULL OR to_regprocedure('world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)') IS NOT NULL
 OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN(to_regprocedure('private.continuous_industry_wage_due_source(text,jsonb)'),to_regprocedure('private.continuous_industry_wage_due_publication(text,jsonb)')) AND p.proowner='postgres'::regrole AND NOT p.prosecdef)<>2
 THEN RAISE EXCEPTION 'WAGE_OWNER_BRIDGE_EXACT_BASELINE';END IF;END $bridge_base$;
GRANT world_v2_industry_source_owner TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_industry_source_owner;
CREATE FUNCTION world_v2.read_continuous_industry_wage_source_owner(p_world text,p_event jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE scope_prev text;c world_v2.command_submission;r world_v2.command_receipt;e world_v2.authoritative_event;
 a world_v2.runtime_opening_admission;s world_v2.postwar_industry_first_day_source;
 body jsonb;key text;due numeric;
BEGIN
 scope_prev:=current_setting('econmind.industry_source_world',true);PERFORM set_config('econmind.industry_source_world',p_world,true);
 IF p_event->>'eventType' IS DISTINCT FROM 'INDUSTRY_OPERATING_WAGE_DUE_V1'
  OR p_event->>'priorityId' IS DISTINCT FROM 'ORDER_PRIORITY_000'
  OR p_event->>'status' IS DISTINCT FROM 'PENDING'
  OR coalesce(p_event->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,18})$'
  THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 due:=(p_event->>'dueSimTime')::numeric;
 -- Existing actual wage publisher is first-day only and inserts default
 -- queue priority 0. Do not invent a different timing or queue priority.
 IF due>=86400000 THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 SELECT * INTO c FROM world_v2.command_submission x WHERE x.world_id=p_world
  AND x.command_id=p_event->>'scheduledEventId'
  AND x.command_type='CORE_INDUSTRY_FIRST_DAY_WORK_V1' AND x.office_id IS NULL;
 IF NOT FOUND OR due<c.sim_time THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 SELECT * INTO r FROM world_v2.command_receipt x WHERE x.world_id=p_world
  AND x.command_id=c.command_id AND x.command_fingerprint=c.command_fingerprint
  AND x.outcome='COMMITTED';
 IF NOT FOUND OR jsonb_typeof(r.event_ids) IS DISTINCT FROM 'array' OR jsonb_array_length(r.event_ids)<>1
  OR EXISTS(SELECT FROM world_v2.financial_posting_batch x WHERE x.world_id=p_world AND x.causation_command_id=c.command_id)
  OR EXISTS(SELECT FROM world_v2.inventory_posting x WHERE x.world_id=p_world AND x.causation_command_id=c.command_id)
  THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 SELECT * INTO e FROM world_v2.authoritative_event x WHERE x.world_id=p_world
  AND x.event_id=r.event_ids->>0 AND x.causation_command_id=c.command_id
  AND x.event_type='INDUSTRY_FIRST_DAY_WORK_COMPLETED_V1' AND x.corrects_event_id IS NULL
  AND x.world_version=r.world_version_after;
 IF NOT FOUND OR e.payload_sha256 IS DISTINCT FROM 'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||e.canonical_payload)
  OR coalesce(e.event_fingerprint,'')!~'^sha256:[a-f0-9]{64}$' THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 SELECT * INTO a FROM world_v2.runtime_opening_admission x WHERE x.world_id=p_world;
 IF NOT FOUND OR NOT EXISTS(SELECT FROM world_v2.runtime_admission_publication_permit p
  WHERE p.world_id=a.world_id AND 'ADMISSION_'||upper(p.authorization_sha256)=a.admission_ref
   AND p.seed_id=a.seed_id AND p.seed_fingerprint=a.seed_fingerprint AND p.model_version=a.model_version
   AND p.replay_binding=a.replay_binding AND a.admitted_at_real>=p.valid_from AND a.admitted_at_real<p.valid_until
   AND NOT EXISTS(SELECT FROM world_v2.runtime_admission_publication_revocation v WHERE v.authorization_id=p.authorization_id))
 THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 body:=e.canonical_payload::jsonb;
 IF body->>'schemaVersion' IS DISTINCT FROM 'postwar-industry-completed-work-v1'
  OR body->>'worldId' IS DISTINCT FROM p_world OR body->>'countryId' IS DISTINCT FROM c.country_id
  OR body->>'seedId' IS DISTINCT FROM a.seed_id OR body->>'seedFingerprint' IS DISTINCT FROM a.seed_fingerprint
  OR body->>'admissionRef' IS DISTINCT FROM a.admission_ref
  OR coalesce(body->>'facilityId','')='' OR coalesce(body->>'runId','')=''
  THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 SELECT * INTO s FROM world_v2.postwar_industry_first_day_source x WHERE x.world_id=p_world
  AND x.country_id=c.country_id AND x.facility_id=body->>'facilityId'
  AND x.source_ref=body->'policy'->>'sourceRef' AND x.source_sha256=body->'policy'->>'sourceRawSha256'
  AND x.seed_id=a.seed_id AND x.seed_fingerprint=a.seed_fingerprint AND x.admission_ref=a.admission_ref;
 IF NOT FOUND OR s.source_sha256<>encode(sha256(convert_to(s.source_text,'UTF8')),'hex')
  OR EXISTS(SELECT FROM world_v2.postwar_industry_first_day_source_revocation v WHERE v.world_id=p_world AND v.source_ref=s.source_ref)
  OR EXISTS(SELECT FROM world_v2.postwar_industry_original_revocation v WHERE v.world_id=p_world AND v.registration_ref=s.registration_ref)
  THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 key:='INDUSTRY_WAGE_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(p_world,a.seed_fingerprint,e.event_fingerprint,'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2')),'UTF8')),'hex'));
 IF p_event->>'idempotencyKey' IS DISTINCT FROM key THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN jsonb_build_object('countryId',c.country_id,'facilityId',body->>'facilityId','runId',body->>'runId',
  'workCommandId',c.command_id,'workCommandFingerprint',c.command_fingerprint,'workEventId',e.event_id,
  'workEventFingerprint',e.event_fingerprint,'sourceRef',s.source_ref,'seedFingerprint',a.seed_fingerprint,
  'admissionRef',a.admission_ref,'expectedCommandId','COMMAND_'||key,'idempotencyKey',key);
EXCEPTION WHEN OTHERS THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RAISE;
END $fn$;
CREATE FUNCTION world_v2.read_continuous_industry_wage_publication_owner(p_world text,p_event jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE scope_prev text;src jsonb;p world_v2.postwar_industry_wage_publication;c world_v2.command_submission;
BEGIN
 scope_prev:=current_setting('econmind.industry_source_world',true);PERFORM set_config('econmind.industry_source_world',p_world,true);
 src:=world_v2.read_continuous_industry_wage_source_owner(p_world,p_event);
 IF src IS NULL THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 SELECT * INTO p FROM world_v2.postwar_industry_wage_publication x WHERE x.world_id=p_world
  AND x.work_event_id=src->>'workEventId' AND x.policy_version='INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2';
 IF NOT FOUND THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN NULL;END IF;
 IF p.work_event_fingerprint IS DISTINCT FROM src->>'workEventFingerprint'
  OR p.command_id IS DISTINCT FROM src->>'expectedCommandId' OR p.source_ref IS DISTINCT FROM src->>'sourceRef'
  OR p.country_id IS DISTINCT FROM src->>'countryId' OR p.facility_id IS DISTINCT FROM src->>'facilityId' OR p.run_id IS DISTINCT FROM src->>'runId'
  OR p.seed_fingerprint IS DISTINCT FROM src->>'seedFingerprint' OR p.admission_ref IS DISTINCT FROM src->>'admissionRef'
  THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_PUBLICATION_SCOPE_INVALID';END IF;
 SELECT * INTO STRICT c FROM world_v2.command_submission x WHERE x.world_id=p_world
  AND x.command_id=p.command_id AND x.command_fingerprint=p.command_fingerprint;
 IF c.command_type IS DISTINCT FROM 'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1' OR c.office_id IS NOT NULL
  OR c.country_id IS DISTINCT FROM src->>'countryId' OR c.idempotency_key IS DISTINCT FROM src->>'idempotencyKey'
  OR c.canonical_payload::jsonb->>'schemaVersion' IS DISTINCT FROM 'industry-operating-wage-payment-v1'
  OR c.canonical_payload::jsonb->>'workEventId' IS DISTINCT FROM src->>'workEventId'
  OR c.canonical_payload::jsonb->>'workEventFingerprint' IS DISTINCT FROM src->>'workEventFingerprint'
  OR c.canonical_payload::jsonb->>'policyVersion' IS DISTINCT FROM 'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2'
  THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_COMMAND_SCOPE_INVALID';END IF;
 PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RETURN jsonb_build_object('commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
EXCEPTION WHEN OTHERS THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); RAISE;
END $fn$;
ALTER FUNCTION world_v2.read_continuous_industry_wage_source_owner(text,jsonb) OWNER TO world_v2_industry_source_owner;
ALTER FUNCTION world_v2.read_continuous_industry_wage_publication_owner(text,jsonb) OWNER TO world_v2_industry_source_owner;
SET LOCAL ROLE world_v2_industry_source_owner;
REVOKE ALL ON FUNCTION world_v2.read_continuous_industry_wage_source_owner(text,jsonb),world_v2.read_continuous_industry_wage_publication_owner(text,jsonb) FROM PUBLIC,anon,authenticated,service_role,world_v2_industry_source_publisher,world_v2_industry_source_reader;
GRANT EXECUTE ON FUNCTION world_v2.read_continuous_industry_wage_source_owner(text,jsonb),world_v2.read_continuous_industry_wage_publication_owner(text,jsonb) TO postgres;
RESET ROLE;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_industry_source_owner;
REVOKE world_v2_industry_source_owner FROM postgres GRANTED BY postgres;
CREATE OR REPLACE FUNCTION private.continuous_industry_wage_due_source(p_world text,p_event jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $bridge$SELECT world_v2.read_continuous_industry_wage_source_owner(p_world,p_event)$bridge$;
CREATE OR REPLACE FUNCTION private.continuous_industry_wage_due_publication(p_world text,p_event jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $bridge$SELECT world_v2.read_continuous_industry_wage_publication_owner(p_world,p_event)$bridge$;
REVOKE ALL ON FUNCTION private.continuous_industry_wage_due_source(text,jsonb),private.continuous_industry_wage_due_publication(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
DO $bridge_after$ BEGIN IF NOT((SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole)=1 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member='world_v2_industry_source_owner'::regrole) AND EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option) AND NOT pg_has_role('postgres','world_v2_industry_source_owner','SET') AND NOT pg_has_role('postgres','world_v2_industry_source_owner','USAGE')) OR NOT(NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_wage_publication','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_wage_publication','SELECT')) OR has_schema_privilege('world_v2_industry_source_owner','private','USAGE') OR has_schema_privilege('world_v2_industry_source_owner','private','CREATE') OR has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE')
 OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN('world_v2.read_continuous_industry_wage_source_owner(text,jsonb)'::regprocedure,'world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)'::regprocedure) AND p.proowner='world_v2_industry_source_owner'::regrole AND p.prosecdef)<>2
 OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN('private.continuous_industry_wage_due_source(text,jsonb)'::regprocedure,'private.continuous_industry_wage_due_publication(text,jsonb)'::regprocedure) AND p.proowner='postgres'::regrole AND p.prosecdef)<>2
 OR NOT(NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='world_v2.read_continuous_industry_wage_source_owner(text,jsonb)'::regprocedure AND (a.grantee NOT IN(p.proowner,'postgres'::regrole::oid) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable)) AND has_function_privilege('postgres','world_v2.read_continuous_industry_wage_source_owner(text,jsonb)','EXECUTE') AND NOT has_function_privilege('world_v2_industry_source_publisher','world_v2.read_continuous_industry_wage_source_owner(text,jsonb)','EXECUTE') AND NOT has_function_privilege('world_v2_industry_source_reader','world_v2.read_continuous_industry_wage_source_owner(text,jsonb)','EXECUTE') AND NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)'::regprocedure AND (a.grantee NOT IN(p.proowner,'postgres'::regrole::oid) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable)) AND has_function_privilege('postgres','world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)','EXECUTE') AND NOT has_function_privilege('world_v2_industry_source_publisher','world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)','EXECUTE') AND NOT has_function_privilege('world_v2_industry_source_reader','world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)','EXECUTE')) THEN RAISE EXCEPTION 'WAGE_OWNER_BRIDGE_EXACT_SCOPE_RESTORE';END IF;END $bridge_after$;
COMMIT;