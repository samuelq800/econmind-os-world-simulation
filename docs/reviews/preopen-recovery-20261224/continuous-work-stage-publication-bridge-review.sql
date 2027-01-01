-- SOURCE REVIEW ONLY. Reuse the actual immutable WORK publisher, never publish
-- or grant direct table access. This is a candidate for one protected fresh
-- successor BEFORE any family pin/host release/START; it does not enroll a
-- family or qualify PREOPEN. Independent review must pin this new STAGE body
-- together with all six real verifiers. Abort-first, never run as migration.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WORK_STAGE_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $base$
DECLARE stage regprocedure:=to_regprocedure('world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)');
 own oid:='world_v2_industry_source_owner'::regrole::oid;
 pub regclass:='world_v2.postwar_industry_work_publication'::regclass;
BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper)
  OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper)
  OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=own AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
  OR (SELECT count(*) FROM pg_auth_members WHERE roleid=own)<>1
  OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid=own AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
  OR EXISTS(SELECT FROM pg_auth_members WHERE member=own)
  OR pg_has_role('postgres',own,'SET') OR pg_has_role('postgres',own,'USAGE')
  OR has_schema_privilege(own,'private','USAGE') OR has_schema_privilege(own,'private','CREATE') OR has_schema_privilege(own,'world_v2','CREATE')
  OR NOT EXISTS(SELECT FROM pg_class WHERE oid=pub::oid AND relkind='r' AND relowner=own AND relrowsecurity AND relforcerowsecurity)
  OR has_table_privilege('postgres',pub,'SELECT') OR has_any_column_privilege('postgres',pub,'SELECT')
  OR to_regprocedure('world_v2.read_continuous_industry_work_publication_owner(text,text,text,text)') IS NOT NULL
  OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=stage::oid AND p.proowner='postgres'::regrole AND p.prosecdef
    AND p.prokind='f' AND NOT p.proretset AND p.prorettype='jsonb'::regtype
    AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='a680ec9e7aa132d5ab6c4c942b933c4a10578b2a0a19a105a1dfdd8938b14da4')
  OR EXISTS(SELECT FROM private.season1_continuous_domain_family)
  OR EXISTS(SELECT FROM private.season1_runtime_clock_start)
  OR EXISTS(SELECT FROM private.season1_continuous_host_release)
  OR EXISTS(SELECT FROM private.season1_continuous_control)
 THEN RAISE EXCEPTION 'CONTINUOUS_WORK_STAGE_BRIDGE_EXACT_BASELINE_REQUIRED'; END IF;
END $base$;

GRANT world_v2_industry_source_owner TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_industry_source_owner;
CREATE FUNCTION world_v2.read_continuous_industry_work_publication_owner(p_world text,p_schedule text,p_expected_command text,p_source text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $bridge$
DECLARE pub world_v2.postwar_industry_work_publication;
 publication_found boolean;
 previous_scope text:=current_setting('econmind.industry_source_world',true);
BEGIN
 PERFORM set_config('econmind.industry_source_world',p_world,true);
 SELECT * INTO pub FROM world_v2.postwar_industry_work_publication x
  WHERE x.world_id=p_world AND x.schedule_command_id=p_schedule;
 publication_found:=FOUND;
 PERFORM set_config('econmind.industry_source_world',coalesce(previous_scope,''),true);
 IF NOT publication_found THEN RETURN NULL; END IF;
 IF pub.command_id IS DISTINCT FROM p_expected_command OR pub.source_ref IS DISTINCT FROM p_source
  OR pub.rule_version IS DISTINCT FROM 'INDUSTRY_FIRST_DAY_WORK_RULE_V1'
  OR coalesce(pub.command_fingerprint,'')!~'^sha256:[a-f0-9]{64}$'
 THEN RAISE EXCEPTION 'INDUSTRY_DUE_PUBLICATION_SCOPE_INVALID'; END IF;
 RETURN jsonb_build_object('commandId',pub.command_id,'commandFingerprint',pub.command_fingerprint);
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('econmind.industry_source_world',coalesce(previous_scope,''),true);
 RAISE;
END $bridge$;
ALTER FUNCTION world_v2.read_continuous_industry_work_publication_owner(text,text,text,text) OWNER TO world_v2_industry_source_owner;
SET LOCAL ROLE world_v2_industry_source_owner;
REVOKE ALL ON FUNCTION world_v2.read_continuous_industry_work_publication_owner(text,text,text,text)
 FROM PUBLIC,anon,authenticated,service_role,world_v2_industry_source_publisher,world_v2_industry_source_reader;
GRANT EXECUTE ON FUNCTION world_v2.read_continuous_industry_work_publication_owner(text,text,text,text) TO postgres;
RESET ROLE;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_industry_source_owner;
REVOKE world_v2_industry_source_owner FROM postgres GRANTED BY postgres;

create or replace function world_v2.stage_continuous_due_intent(p_world text,p_registration text,p_key text,p_event jsonb,p_start text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;src jsonb;c world_v2.command_submission;pub jsonb; bridge regprocedure;wage jsonb;social jsonb;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode' is distinct from 'RUNNING' or a->>'startReceiptId' is distinct from p_start
  or p_key is distinct from encode(sha256(convert_to(jsonb_build_array('season1-due-v1',p_world,p_start,p_event-'status')::text,'UTF8')),'hex')
  then raise exception 'INDUSTRY_DUE_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 IF p_event->>'eventType'='SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' THEN
  src:=private.continuous_social_match_day_zero_due_source(p_world,p_event);
  IF src IS NULL OR src->>'startReceiptId' IS DISTINCT FROM p_start THEN RETURN NULL;END IF;
  social:=world_v2.read_continuous_social_match_day_zero_publication(p_world,src->>'countryId',src->>'planCommandId',src->>'planFingerprint');
  IF social IS NULL THEN RETURN NULL;END IF;
  IF coalesce(social->>'commandId','')!~'^COMMAND_SOCIAL_MATCH_[A-F0-9]{64}$' OR coalesce(social->>'commandFingerprint','')!~'^sha256:[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_LINK_PUBLICATION_SCOPE_INVALID';END IF;
  RETURN jsonb_build_object('dueKey',p_key,'commandId',social->>'commandId','commandFingerprint',social->>'commandFingerprint');
 END IF;
 IF p_event->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' THEN
  wage:=private.continuous_industry_wage_due_publication(p_world,p_event);
  IF wage IS NULL THEN RETURN NULL;END IF;
  RETURN jsonb_build_object('dueKey',p_key,'commandId',wage->>'commandId','commandFingerprint',wage->>'commandFingerprint');
 END IF;
 src:=private.continuous_industry_due_source(p_world,p_event);
 if src is null then return null;end if;
 -- The clock owner must not acquire raw access to the forced-RLS publisher table.
 -- The STAGE definition pin also fixes the narrow helper body and ACL.
 bridge:=to_regprocedure('world_v2.read_continuous_industry_work_publication_owner(text,text,text,text)');
 IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=bridge::oid AND p.proowner='world_v2_industry_source_owner'::regrole
  AND p.prosecdef AND p.prokind='f' AND NOT p.proretset AND p.prorettype='jsonb'::regtype
  AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp']
  AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='c9d7e5b4251dca10194574b25e203d24a11c40b9455042ab24c66852f4d3b600')
  OR NOT has_function_privilege('postgres',bridge::oid,'EXECUTE')
  OR EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    WHERE p.oid=bridge::oid AND (acl.grantee NOT IN(p.proowner,'postgres'::regrole::oid)
      OR acl.grantor<>p.proowner OR acl.is_grantable OR acl.privilege_type<>'EXECUTE'))
 THEN RAISE EXCEPTION 'INDUSTRY_DUE_REVIEWED_WORK_BRIDGE_REQUIRED'; END IF;
 pub:=world_v2.read_continuous_industry_work_publication_owner(p_world,src->>'scheduleCommandId',src->>'expectedCommandId',src->>'sourceRef');
 IF pub IS NULL THEN RETURN NULL;END IF;
 select * into strict c from world_v2.command_submission x where x.world_id=p_world and x.command_id=pub->>'commandId' and x.command_fingerprint=pub->>'commandFingerprint';
 if c.command_type<>'CORE_INDUSTRY_FIRST_DAY_WORK_V1' or c.office_id is not null or c.country_id is distinct from src->>'countryId'
  or c.idempotency_key is distinct from pub->>'commandId' or c.canonical_payload::jsonb->>'runId' is distinct from src->>'runId'
  or c.canonical_payload::jsonb->>'scheduleCommandFingerprint' is distinct from src->>'scheduleFingerprint' then raise exception 'INDUSTRY_DUE_COMMAND_SCOPE_INVALID';end if;
 return jsonb_build_object('dueKey',p_key,'commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
end $fn$;

-- Preserve owner-only STAGE access; registration will pin the composed body,
-- not any previous WORK/WAGE/SOCIAL-only variant.
REVOKE ALL ON FUNCTION world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)
 FROM PUBLIC,anon,authenticated,service_role;
DO $after$
DECLARE bridge regprocedure:='world_v2.read_continuous_industry_work_publication_owner(text,text,text,text)'::regprocedure;
 own oid:='world_v2_industry_source_owner'::regrole::oid;
 pub regclass:='world_v2.postwar_industry_work_publication'::regclass;
BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid=own)<>1
  OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid=own AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
  OR pg_has_role('postgres',own,'SET') OR pg_has_role('postgres',own,'USAGE')
  OR has_schema_privilege(own,'world_v2','CREATE') OR has_schema_privilege(own,'private','USAGE') OR has_schema_privilege(own,'private','CREATE')
  OR has_table_privilege('postgres',pub,'SELECT') OR has_any_column_privilege('postgres',pub,'SELECT')
  OR NOT has_function_privilege('postgres',bridge::oid,'EXECUTE')
  OR EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl
    WHERE p.oid=bridge::oid AND (acl.grantee NOT IN(p.proowner,'postgres'::regrole::oid)
      OR acl.grantor<>p.proowner OR acl.is_grantable OR acl.privilege_type<>'EXECUTE'))
 THEN RAISE EXCEPTION 'CONTINUOUS_WORK_STAGE_BRIDGE_SCOPE_RESTORE_REQUIRED'; END IF;
END $after$;
COMMIT;
