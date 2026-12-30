-- Review-only bounded SQL check of the next unpaid period from actual opening
-- rent originals and immutable committed history. A supplied tick is DATA;
-- the separate CONTINUOUS owner and actual Core replay must agree before any
-- scheduler registration or publisher call. No command, grant of write access,
-- lease, runtime activation, or failure-as-payment is created here.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_ORIGINAL_REVIEW_ONLY_UNBOUND'; END $review_only$;
DO $scope$ BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_beneficial_rent_source_owner'::regrole)<>1
 OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_beneficial_rent_source_owner'::regrole
  AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR has_schema_privilege('world_v2_beneficial_rent_source_owner','private','USAGE')
 OR has_schema_privilege('world_v2_beneficial_rent_source_owner','world_v2','CREATE')
 THEN RAISE EXCEPTION 'RENT_DUE_EXACT_EXISTING_INSTALLER_SCOPE_REQUIRED';END IF;
END $scope$;
GRANT world_v2_beneficial_rent_source_owner TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_beneficial_rent_source_owner;
CREATE FUNCTION world_v2.read_continuous_beneficial_rent_due_original(
 p_world text,p_country text,p_lease text,p_tick bigint,p_version bigint,p_sequence bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE prev text;source world_v2.postwar_beneficial_rent_source; h record;l jsonb;v record;
 paid bigint:=0;due numeric;starts numeric;ends numeric;period numeric;
 ans jsonb;lease_count bigint;event_count bigint;event_ok boolean;previous_sequence bigint:=0;next_sequence bigint;previous_version bigint:=-1;
BEGIN
 prev:=current_setting('econmind.beneficial_rent_world',true);
 IF coalesce(p_world,'')!~'^[A-Z][A-Z0-9_-]{0,255}$' OR coalesce(p_country,'')!~'^COUNTRY_(0[1-9]|[1-6][0-9]|70)$'
 OR coalesce(p_lease,'')!~'^[A-Z][A-Z0-9_-]{0,255}$' OR p_tick IS NULL OR p_tick<0
 OR p_version IS NULL OR p_version<0 OR p_sequence IS NULL OR p_sequence<0
 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_EXACT_SCOPE_REQUIRED' USING ERRCODE='22023';END IF;
 -- Existing exact admission/source reader owns the role check, current
 -- admission and shared source lock; the source revoker locks this row FOR UPDATE.
 SELECT * INTO source FROM world_v2.lock_postwar_beneficial_rent_header(p_world,p_country);
 IF NOT FOUND OR source.receipt_fingerprint!~'^sha256:[a-f0-9]{64}$'
 OR source.receipt_bytes::jsonb->>'fingerprint' IS DISTINCT FROM source.receipt_fingerprint
 OR source.receipt_bytes::jsonb->>'countryId' IS DISTINCT FROM p_country
 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_SOURCE_REQUIRED';END IF;
 SELECT world_version,event_sequence INTO STRICT h FROM world_v2.world_head WHERE world_id=p_world;
 IF (h.world_version,h.event_sequence) IS DISTINCT FROM(p_version,p_sequence)
 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_HEAD_CHANGED' USING ERRCODE='40001';END IF;
 IF jsonb_typeof(source.receipt_bytes::jsonb->'leases') IS DISTINCT FROM 'array'
 OR jsonb_array_length(source.receipt_bytes::jsonb->'leases')>10000
 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_LEASE_SCHEMA';END IF;
 SELECT count(*) INTO lease_count FROM jsonb_array_elements(source.receipt_bytes::jsonb->'leases')x WHERE x->>'leaseId'=p_lease;
 IF lease_count<>1 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_EXACT_LEASE_REQUIRED';END IF;
 SELECT x INTO STRICT l FROM jsonb_array_elements(source.receipt_bytes::jsonb->'leases')x WHERE x->>'leaseId'=p_lease;
 IF coalesce(l->>'startTick','')!~'^(0|[1-9][0-9]{0,18})$' OR coalesce(l->>'endTick','')!~'^(0|[1-9][0-9]{0,18})$' OR coalesce(l->>'periodTicks','')!~'^[1-9][0-9]{0,18}$'
 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_LEASE_SCHEMA';END IF;
 starts:=(l->>'startTick')::numeric;ends:=(l->>'endTick')::numeric;period:=(l->>'periodTicks')::numeric;
 IF ends<=starts OR ends>9223372036854775807 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_LEASE_RANGE';END IF;
 -- Count only real COMMITTED receipts with the exact immutable command and
 -- event lineage. A failed/rejected command cannot pay a period. No
 -- discretionary actor or test-only publication can be substituted here.
 FOR v IN SELECT c.command_id,c.command_fingerprint,c.canonical_payload,c.sim_time AS command_sim,c.office_id,
   r.command_fingerprint AS receipt_fp,r.world_version_after,r.sim_time AS receipt_sim,r.event_ids
  FROM world_v2.command_submission c JOIN world_v2.command_receipt r ON r.world_id=c.world_id AND r.command_id=c.command_id
  WHERE c.world_id=p_world AND c.country_id=p_country AND c.command_type='POSTWAR_BENEFICIAL_HOUSING_RENT_V1' AND r.outcome='COMMITTED'
  AND c.canonical_payload::jsonb->>'leaseId'=p_lease
  ORDER BY r.world_version_after,c.command_id COLLATE "C"
 LOOP
  IF paid>=10000 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_BOUNDED_HISTORY_REQUIRED';END IF;
  IF v.office_id IS NOT NULL OR v.command_fingerprint IS DISTINCT FROM v.receipt_fp
   OR v.canonical_payload::jsonb IS DISTINCT FROM jsonb_build_object(
    'schemaVersion','beneficial-housing-rent-command.v1','genesisReceiptFingerprint',source.receipt_fingerprint,
    'leaseId',p_lease,'periodIndex',paid::text)
   OR v.world_version_after<=previous_version OR v.world_version_after>p_version
   OR v.command_sim IS DISTINCT FROM v.receipt_sim OR v.receipt_sim>p_tick
   OR v.receipt_sim<starts+(paid+1)::numeric*period OR starts+(paid+1)::numeric*period>ends
   OR jsonb_typeof(v.event_ids) IS DISTINCT FROM 'array' OR jsonb_array_length(v.event_ids)<1
  THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_COMMITTED_PERIOD_LINEAGE_INVALID';END IF;
  -- Core settles one event per command. Count the entire causal set first
  -- so a second, unlisted event cannot disappear behind the receipt filter.
  SELECT count(*),min(e.event_sequence),bool_and(
    e.world_version=v.world_version_after AND e.sim_time=v.receipt_sim
    AND e.event_sequence>previous_sequence AND e.event_sequence<=p_sequence
    AND v.event_ids=jsonb_build_array(e.event_id)
    AND e.event_type='POSTWAR_BENEFICIAL_HOUSING_RENT_SETTLED_V1'
    AND e.canonical_payload::jsonb @> jsonb_build_object(
      'schemaVersion','beneficial-housing-rent-event.v1',
      'genesisReceiptFingerprint',source.receipt_fingerprint,'leaseId',p_lease,'periodIndex',paid::text))
  INTO event_count,next_sequence,event_ok FROM world_v2.authoritative_event e
  WHERE e.world_id=p_world AND e.causation_command_id=v.command_id;
  IF event_count<>1 OR event_ok IS NOT TRUE THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_EVENT_LINEAGE_INVALID';END IF;
  previous_sequence:=next_sequence;
  previous_version:=v.world_version_after;paid:=paid+1;
 END LOOP;
 -- Owner policies legitimately scope reads to this world. Check completeness
 -- against the locked head before returning even a zero-payment answer.
 -- One COMMITTED command advances one version; every event advances sequence.
 IF (SELECT count(*) FROM world_v2.command_receipt r JOIN world_v2.command_submission c
     USING(world_id,command_id,command_fingerprint)
     WHERE r.world_id=p_world AND r.outcome='COMMITTED') IS DISTINCT FROM p_version
 OR (SELECT count(*) FROM world_v2.authoritative_event e
     WHERE e.world_id=p_world) IS DISTINCT FROM p_sequence
 THEN RAISE EXCEPTION 'CONTINUOUS_RENT_DUE_HISTORY_INCOMPLETE' USING ERRCODE='55000';END IF;
 due:=starts+(paid+1)::numeric*period;
 ans:=jsonb_build_object('classification','SQL_RENT_DUE_ORIGINAL_DATA_NOT_EXECUTION_AUTHORITY','worldId',p_world,'countryId',p_country,'leaseId',p_lease,
 'seedFingerprint',source.seed_fingerprint,'registrationRef',source.registration_ref,'genesisReceiptFingerprint',source.receipt_fingerprint,
 'head',jsonb_build_object('worldVersion',p_version::text,'eventSequence',p_sequence::text),'observedSimTime',p_tick::text,
 'periodIndex',paid::text,'dueSimTime',due::text,'state',CASE WHEN due>ends THEN 'COMPLETE' WHEN p_tick<due THEN 'NOT_DUE' ELSE 'DUE' END);
 PERFORM set_config('econmind.beneficial_rent_world',coalesce(prev,''),true);
 RETURN ans;
EXCEPTION WHEN OTHERS THEN
 PERFORM set_config('econmind.beneficial_rent_world',coalesce(prev,''),true);
 RAISE;
END $fn$;
ALTER FUNCTION world_v2.read_continuous_beneficial_rent_due_original(text,text,text,bigint,bigint,bigint) OWNER TO world_v2_beneficial_rent_source_owner;
SET LOCAL ROLE world_v2_beneficial_rent_source_owner;
REVOKE ALL ON FUNCTION world_v2.read_continuous_beneficial_rent_due_original(text,text,text,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role,world_v2_beneficial_rent_source_publisher;
GRANT EXECUTE ON FUNCTION world_v2.read_continuous_beneficial_rent_due_original(text,text,text,bigint,bigint,bigint) TO world_v2_beneficial_rent_source_reader;
RESET ROLE;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_beneficial_rent_source_owner;
REVOKE world_v2_beneficial_rent_source_owner FROM postgres GRANTED BY postgres;
DO $restored$ BEGIN
 IF (SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_beneficial_rent_source_owner'::regrole)<>1
 OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_beneficial_rent_source_owner'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR has_schema_privilege('world_v2_beneficial_rent_source_owner','private','USAGE') OR has_schema_privilege('world_v2_beneficial_rent_source_owner','world_v2','CREATE')
 OR has_function_privilege('world_v2_beneficial_rent_source_publisher','world_v2.read_continuous_beneficial_rent_due_original(text,text,text,bigint,bigint,bigint)','EXECUTE')
 OR NOT has_function_privilege('world_v2_beneficial_rent_source_reader','world_v2.read_continuous_beneficial_rent_due_original(text,text,text,bigint,bigint,bigint)','EXECUTE')
 THEN RAISE EXCEPTION 'RENT_DUE_EXACT_ACL_RESTORE_REQUIRED';END IF;
END $restored$;
COMMIT;
