-- SOURCE REVIEW ONLY. Independent protected successor must bind every input
-- to the exact reviewed approval and actual source readback. Never derive
-- approval hashes from the installed catalog or caller-selected facility set.
-- Install only after the WORK scope bridge, WAGE coverage and all remaining
-- family verifiers have been independently accepted. No grants or START.
BEGIN;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_ATOMIC_INDUSTRY_REGISTRATION_REVIEW_ONLY_UNBOUND'; END $review_only$;
CREATE FUNCTION private.register_continuous_industry_and_families(
 p_world text,p_registration text,p_ticket_sha256 text,
 p_publisher_oid oid,p_publisher_pid integer,p_publisher_backend_start timestamptz,
 p_scope jsonb,p_scope_count integer,p_scope_sha256 text,
 p_work_publisher_sha256 text,p_scope_helper_sha256 text,
 p_wage_pins jsonb,p_stage_sha256 text,p_verifiers jsonb
) RETURNS void LANGUAGE plpgsql VOLATILE SECURITY INVOKER
SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO, YMD' AS $fn$
DECLARE t private.season1_continuous_ticket; actual_scope text; n integer;
 wage_keys constant text[]:=ARRAY[
 'publisher','cutoff','source','link','ownerSource','ownerLink','capture','drain','stage','reader'];
BEGIN
 -- This is a component of the already protected installer, not a new RPC
 -- granting business authority. No partial invocation outside the installer.
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_INSTALLER_REQUIRED' USING ERRCODE='42501'; END IF;
 SELECT * INTO t FROM private.season1_continuous_ticket
 WHERE world_id=p_world AND registration_ref=p_registration FOR UPDATE;
 IF NOT FOUND OR p_ticket_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')
 OR clock_timestamp()<t.valid_from OR clock_timestamp()>=t.valid_until
 OR private.continuous_live_sessions(t) IS NOT TRUE
 OR EXISTS(SELECT FROM private.season1_runtime_clock_start WHERE world_id=p_world)
 OR EXISTS(SELECT FROM private.season1_continuous_host_release WHERE world_id=p_world)
 OR EXISTS(SELECT FROM private.season1_continuous_control WHERE world_id=p_world)
 THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_CURRENT_UNRELEASED_TICKET_REQUIRED'; END IF;
 IF p_publisher_oid IS NULL OR p_publisher_pid IS NULL OR p_publisher_pid<=0
 OR p_publisher_backend_start IS NULL OR p_publisher_backend_start>clock_timestamp()
 OR p_publisher_oid IN(t.worker_oid,t.writer_oid) OR p_publisher_pid IN(t.worker_pid,t.writer_pid)
 THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_DISTINCT_PUBLISHER_REQUIRED'; END IF;
 -- Exact independently reviewed scope list; facility ids retain the original
 -- source's permitted colon but cannot contain newline or an ambiguous source
 -- ref suffix. Validate shape before using the existing WORK digest encoding.
 IF jsonb_typeof(p_scope) IS DISTINCT FROM 'array'
 OR p_scope_count IS NULL OR p_scope_count NOT BETWEEN 1 AND 10000
 OR jsonb_array_length(p_scope) IS DISTINCT FROM p_scope_count
 OR coalesce(p_scope_sha256,'')!~'^[a-f0-9]{64}$' OR p_scope_sha256~'^0+$'
 OR EXISTS(SELECT FROM jsonb_array_elements(p_scope) x WHERE
   jsonb_typeof(x) IS DISTINCT FROM 'object' OR NOT(x ?& ARRAY['countryId','facilityId','sourceRef','sourceSha256'])
   OR (x-ARRAY['countryId','facilityId','sourceRef','sourceSha256'])<>'{}'::jsonb
   OR EXISTS(SELECT FROM jsonb_each(x) v WHERE jsonb_typeof(v.value)<>'string')
   OR coalesce(x->>'countryId','')!~'^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
   OR coalesce(x->>'facilityId','')!~'^[A-Za-z][A-Za-z0-9_.:-]{0,127}$'
   OR coalesce(x->>'sourceSha256','')!~'^[a-f0-9]{64}$' OR x->>'sourceSha256'~'^0+$'
   OR NOT((x->>'sourceRef')=ANY(ARRAY['INDUSTRY_FIRST_DAY_'||upper(x->>'sourceSha256'),
     'INDUSTRY_POWER_STAFF_'||upper(x->>'sourceSha256'),'INDUSTRY_WATER_STAFF_'||upper(x->>'sourceSha256')])))
 THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_EXACT_SCOPE_REQUIRED'; END IF;
 SELECT count(DISTINCT ROW(x->>'countryId',x->>'facilityId')),
 encode(sha256(convert_to(string_agg((x->>'countryId')||':'||(x->>'facilityId')||':'||(x->>'sourceRef')||':'||(x->>'sourceSha256'),E'\n'
 ORDER BY (x->>'countryId') COLLATE "C",(x->>'facilityId') COLLATE "C"),'UTF8')),'hex')
 INTO n,actual_scope FROM jsonb_array_elements(p_scope) x;
 IF n<>p_scope_count OR (SELECT count(DISTINCT x->>'sourceRef') FROM jsonb_array_elements(p_scope) x)<>n
 OR actual_scope IS DISTINCT FROM p_scope_sha256
 THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_SCOPE_DIGEST_REQUIRED'; END IF;
 IF jsonb_typeof(p_wage_pins) IS DISTINCT FROM 'object' OR NOT(p_wage_pins ?& wage_keys)
 OR (p_wage_pins-wage_keys)<>'{}'::jsonb
 OR EXISTS(SELECT FROM jsonb_each(p_wage_pins) v WHERE jsonb_typeof(v.value)<>'string')
 OR EXISTS(SELECT FROM jsonb_each_text(p_wage_pins) x WHERE coalesce(x.value,'')!~'^[a-f0-9]{64}$' OR x.value~'^0+$')
 OR p_wage_pins->>'stage' IS DISTINCT FROM p_stage_sha256
 OR EXISTS(SELECT FROM unnest(ARRAY[p_work_publisher_sha256,p_scope_helper_sha256]) x
 WHERE coalesce(x,'')!~'^[a-f0-9]{64}$' OR x~'^0+$')
 THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_EXACT_FUNCTION_PINS_REQUIRED'; END IF;
 -- No upsert, no overwrite of immutable custody or pre-enrollment. All rows
 -- here and the six family rows are one statement/outer successor transaction.
 INSERT INTO private.season1_continuous_industry_work_custody
 (world_id,registration_ref,publisher_oid,publisher_pid,publisher_backend_start,
 server_start,source_scope_sha256,count_sources,publisher_sql_sha256,scope_helper_sql_sha256)
 VALUES(p_world,p_registration,p_publisher_oid,p_publisher_pid,p_publisher_backend_start,
 t.server_start,p_scope_sha256,p_scope_count,p_work_publisher_sha256,p_scope_helper_sha256);
 INSERT INTO private.season1_continuous_industry_work_scope
 (world_id,country_id,facility_id,source_ref,source_sha256)
 SELECT p_world,x->>'countryId',x->>'facilityId',x->>'sourceRef',x->>'sourceSha256'
 FROM jsonb_array_elements(p_scope) x;
 INSERT INTO private.season1_continuous_industry_wage_custody
 (world_id,registration_ref,publisher_oid,publisher_pid,publisher_backend_start,server_start,work_scope_sha256,
 publisher_sql_sha256,cutoff_sql_sha256,wage_source_sql_sha256,wage_link_sql_sha256,
 wage_owner_source_sql_sha256,wage_owner_link_sql_sha256,capture_sql_sha256,drain_sql_sha256,stage_sql_sha256,reader_sql_sha256)
 VALUES(p_world,p_registration,p_publisher_oid,p_publisher_pid,p_publisher_backend_start,t.server_start,p_scope_sha256,
 p_wage_pins->>'publisher',p_wage_pins->>'cutoff',p_wage_pins->>'source',p_wage_pins->>'link',
 p_wage_pins->>'ownerSource',p_wage_pins->>'ownerLink',p_wage_pins->>'capture',p_wage_pins->>'drain',
 p_wage_pins->>'stage',p_wage_pins->>'reader');
 -- These are the actual existing role/session/source/ACL/trigger verifiers,
 -- not supplied booleans. The final register repeats every family under lock.
 IF world_v2.assert_continuous_industry_work_registration(p_world,p_registration,t.due_adapter_sha256,true) IS NOT TRUE
 OR world_v2.assert_continuous_industry_wage_registration(p_world,p_registration,t.due_adapter_sha256,true) IS NOT TRUE
 THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_LIVE_CUSTODY_REQUIRED'; END IF;
 PERFORM private.register_continuous_domain_families(p_world,p_registration,p_ticket_sha256,p_stage_sha256,p_verifiers);
 IF clock_timestamp()>=t.valid_until THEN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_TICKET_EXPIRED'; END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.register_continuous_industry_and_families(text,text,text,oid,integer,timestamptz,jsonb,integer,text,text,text,jsonb,text,jsonb)
FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
