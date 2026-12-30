-- ADR-01 stage 01 source proof only; cannot close a day, create a receipt,
-- change a clock, enqueue economic commands, or certify absent families.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_DAILY_SCHEDULED_EVIDENCE_REVIEW_ONLY_UNBOUND'; END $review_only$;
CREATE FUNCTION world_v2.read_continuous_daily_scheduled_evidence(
 p_world text,p_registration text,p_revision bigint,p_fact_sha text,p_boundary bigint)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO,YMD' AS $fn$
DECLARE a jsonb;h jsonb;events jsonb;e jsonb;bound numeric;key text;clear boolean;
 l private.season1_runtime_due_link;f private.season1_runtime_due_fact;
 c world_v2.command_submission;q world_v2.command_queue;r world_v2.command_receipt;
 is_archived boolean; evidence jsonb[]:='{}';receipt_hash text;matches bigint;causal_count bigint;n integer:=0;late integer:=0;
BEGIN
 IF p_boundary IS NULL OR p_boundary<1 OR p_revision IS NULL OR p_revision<0
 OR coalesce(p_fact_sha,'')!~'^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'DAILY_EVIDENCE_SCOPE_REQUIRED' USING errcode='22023';END IF;
 bound:=p_boundary::numeric*86400000;
 IF bound>9223372036854775807 THEN RAISE EXCEPTION 'DAILY_EVIDENCE_BOUNDARY_CAPACITY' USING errcode='22023';END IF;
 PERFORM 1 FROM private.season1_runtime_clock_binding WHERE world_id=p_world FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'DAILY_EVIDENCE_BINDING_REQUIRED' USING errcode='55000';END IF;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 IF a IS NULL OR a->>'mode' IS DISTINCT FROM 'RUNNING' THEN RAISE EXCEPTION 'DAILY_EVIDENCE_OWNER_REQUIRED' USING errcode='42501';END IF;
 h:=private.season1_runtime_clock_current(p_world);
 IF h IS NULL OR a->>'startReceiptId' IS DISTINCT FROM h->>'startReceiptId' OR
 (h->>'revision')::bigint IS DISTINCT FROM p_revision OR h->>'factSha256' IS DISTINCT FROM p_fact_sha
 THEN RAISE EXCEPTION 'DAILY_EVIDENCE_CHECKPOINT_CHANGED' USING errcode='40001';END IF;
 IF bound>(h->>'simTime')::numeric THEN RETURN jsonb_build_object('state','NOT_DUE');END IF;
 -- An unregistered durable schedule can never be interpreted as empty work.
 IF to_regprocedure('private.assert_continuous_schedule_registration_clear(text)') IS NULL
 THEN RETURN jsonb_build_object('state','WAIT_SCHEDULE_AUTHORITY');END IF;
 EXECUTE 'select private.assert_continuous_schedule_registration_clear($1)' INTO clear USING p_world;
 IF clear IS NOT TRUE THEN RETURN jsonb_build_object('state','WAIT_SCHEDULE_REGISTRATION');END IF;
 events:=(h->>'schedulerBytes')::jsonb->'scheduledEvents';
 IF jsonb_typeof(events) IS DISTINCT FROM 'array' OR jsonb_array_length(events)>10000 OR
 EXISTS(SELECT FROM jsonb_array_elements(events)x WHERE coalesce(x->>'status','') NOT IN ('PENDING','COMPLETED')
 OR coalesce(x->>'priorityId','') NOT IN ('ORDER_PRIORITY_000','ORDER_PRIORITY_100','ORDER_PRIORITY_200')
 OR coalesce(x->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,18})$'
 OR coalesce(x->>'scheduledEventId','')!~'^[A-Z][A-Z0-9_-]{0,255}$') OR
 (SELECT count(DISTINCT x->>'scheduledEventId') FROM jsonb_array_elements(events)x)<>jsonb_array_length(events)
 THEN RAISE EXCEPTION 'DAILY_EVIDENCE_SCHEDULER_INVALID';END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(events)x WHERE x->>'status'='PENDING' AND (x->>'dueSimTime')::numeric<=bound)
 THEN RETURN jsonb_build_object('state','WAIT_DUE_EVENTS');END IF;
 -- A filtered queue cannot establish absence of unfinished work.
 IF pg_catalog.row_security_active('world_v2.command_queue'::regclass)
 THEN RAISE EXCEPTION 'DAILY_EVIDENCE_QUEUE_VISIBILITY_REQUIRED' USING errcode='42501';END IF;
 IF EXISTS(SELECT FROM world_v2.command_queue x WHERE x.world_id=p_world AND x.authority_kind='VERSIONED_AUTOMATIC'
 AND x.queue_state<>'FINALIZED' AND x.available_at_sim_time<=bound)
 THEN RETURN jsonb_build_object('state','WAIT_AUTOMATIC_QUEUE');END IF;
 -- Compaction removes completed events from schedulerBytes, but never from
 -- the immutable due links. Merge that prefix back into the original order.
 -- A link absent from the hot head is not itself proof of archival.
 IF row_security_active('private.season1_runtime_due_link') OR row_security_active('private.season1_runtime_due_fact')
 THEN RAISE EXCEPTION 'DAILY_EVIDENCE_DUE_VISIBILITY_REQUIRED';END IF;
 -- Missing dueSimTime would otherwise disappear in the numeric WHERE.
 -- Bind even cold links to this epoch and to the original due key first.
 IF EXISTS(
  SELECT FROM private.season1_runtime_due_link d WHERE d.world_id=p_world AND (
   d.start_receipt_id IS DISTINCT FROM h->>'startReceiptId'
   OR d.event_original->>'status' IS DISTINCT FROM 'PENDING'
   OR d.event_original->>'scheduledEventId' IS DISTINCT FROM d.event_id
   OR coalesce(d.event_original->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,18})$'
   OR coalesce(d.event_original->>'priorityId','') NOT IN ('ORDER_PRIORITY_000','ORDER_PRIORITY_100','ORDER_PRIORITY_200')
   OR d.due_key IS DISTINCT FROM encode(sha256(convert_to(jsonb_build_array(
    'season1-due-v1',p_world,d.start_receipt_id,d.event_original-'status')::text,'UTF8')),'hex')
  )
 ) THEN RAISE EXCEPTION 'DAILY_EVIDENCE_LINK_SCOPE_INVALID';END IF;
 -- Validate identity before the boundary filter. A changed hot time must
 -- never suppress a due link by reusing its ID on the far side of the day.
 IF EXISTS(
  SELECT FROM jsonb_array_elements(events) e_hot(item)
  JOIN private.season1_runtime_due_link d
    ON d.world_id=p_world AND d.event_id=e_hot.item->>'scheduledEventId'
  WHERE d.start_receipt_id IS DISTINCT FROM h->>'startReceiptId'
     OR d.event_original IS DISTINCT FROM jsonb_set(e_hot.item,'{status}','"PENDING"'::jsonb,false)
 ) THEN RAISE EXCEPTION 'DAILY_EVIDENCE_HOT_LINK_CONFLICT';END IF;
 FOR e,is_archived IN
  WITH hot AS (SELECT x FROM jsonb_array_elements(events)x),
  scope AS (
   SELECT x,false AS archived FROM hot
   UNION ALL
   SELECT d.event_original,true FROM private.season1_runtime_due_link d
    WHERE d.world_id=p_world AND NOT EXISTS(SELECT FROM hot WHERE x->>'scheduledEventId'=d.event_id)
  )
  SELECT x,archived FROM scope WHERE (x->>'dueSimTime')::numeric<=bound
  ORDER BY (x->>'dueSimTime')::numeric,(x->>'priorityId') COLLATE "C",(x->>'scheduledEventId') COLLATE "C" LOOP
  key:=encode(sha256(convert_to(jsonb_build_array('season1-due-v1',p_world,h->>'startReceiptId',e-'status')::text,'UTF8')),'hex');
  SELECT * INTO l FROM private.season1_runtime_due_link x WHERE x.world_id=p_world AND x.due_key=key;
  IF NOT FOUND OR (l.start_receipt_id,l.event_id,l.event_original) IS DISTINCT FROM
  (h->>'startReceiptId',e->>'scheduledEventId',jsonb_set(e,'{status}','"PENDING"'::jsonb,false))
  THEN RAISE EXCEPTION 'DAILY_EVIDENCE_DUE_LINK_INVALID';END IF;
  SELECT * INTO f FROM private.season1_runtime_due_fact x WHERE x.world_id=p_world AND x.due_key=key;
  IF NOT FOUND OR f.start_receipt_id<>l.start_receipt_id OR f.revision>p_revision OR
  f.sim_time<(e->>'dueSimTime')::numeric OR f.sim_time>(h->>'simTime')::bigint OR
  f.fact_sha256<>encode(sha256(convert_to(f.fact_original,'UTF8')),'hex')
  THEN RAISE EXCEPTION 'DAILY_EVIDENCE_DUE_FACT_INVALID';END IF;
  IF is_archived THEN
   IF to_regclass('private.season1_runtime_completed_archive') IS NULL OR to_regclass('private.season1_runtime_compact_fact') IS NULL
   THEN RAISE EXCEPTION 'DAILY_EVIDENCE_ARCHIVE_REQUIRED';END IF;
   IF NOT EXISTS(
    SELECT FROM private.season1_runtime_completed_archive ar
    JOIN private.season1_runtime_compact_fact cf ON cf.world_id=ar.world_id AND cf.revision=ar.archived_revision
    WHERE ar.world_id=p_world AND ar.start_receipt_id=l.start_receipt_id AND ar.event_id=l.event_id AND ar.due_key=key
     AND ar.event_original=jsonb_set(e,'{status}','"COMPLETED"'::jsonb,false) AND ar.receipt_sha256=f.receipt_sha256
     AND ar.archived_revision>f.revision AND ar.archived_revision<=p_revision AND cf.start_receipt_id=l.start_receipt_id
     AND cf.sim_time BETWEEN f.sim_time AND (h->>'simTime')::bigint
     AND cf.fact_sha256=encode(sha256(convert_to(cf.fact_original,'UTF8')),'hex')
     AND cf.fact_original::jsonb=jsonb_build_array('season1-completed-prefix-archive-v1',p_world,cf.start_receipt_id,
      cf.revision::text,cf.predecessor_sha256,to_char(cf.observed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      cf.sim_time::text,cf.archived_events,cf.scheduler_sha256)
     AND cf.archived_events @> jsonb_build_array(jsonb_build_object(
      'eventId',l.event_id,'dueKey',key,'receiptSha256',f.receipt_sha256)))
   THEN RAISE EXCEPTION 'DAILY_EVIDENCE_ARCHIVE_LINEAGE_INVALID';END IF;
  END IF;
  SELECT * INTO STRICT c FROM world_v2.command_submission x WHERE x.world_id=p_world AND x.command_id=l.command_id;
  SELECT * INTO STRICT q FROM world_v2.command_queue x WHERE x.world_id=p_world AND x.command_id=l.command_id FOR SHARE;
  SELECT * INTO STRICT r FROM world_v2.command_receipt x WHERE x.world_id=p_world AND x.command_id=l.command_id;
  receipt_hash:=encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex');
  IF c.command_fingerprint<>l.command_fingerprint OR q.authority_kind<>'VERSIONED_AUTOMATIC' OR q.queue_state<>'FINALIZED'
  OR q.available_at_sim_time<>c.sim_time OR q.available_at_sim_time<(e->>'dueSimTime')::numeric OR q.available_at_sim_time>f.sim_time
  OR q.priority_rank<>right(e->>'priorityId',3)::integer OR r.command_fingerprint<>l.command_fingerprint
  OR r.outcome<>'COMMITTED' OR r.sim_time>f.sim_time OR r.sim_time<(e->>'dueSimTime')::numeric
  OR receipt_hash<>f.receipt_sha256 OR jsonb_typeof(r.event_ids) IS DISTINCT FROM 'array' OR jsonb_array_length(r.event_ids)<1
  THEN RAISE EXCEPTION 'DAILY_EVIDENCE_RECEIPT_INVALID';END IF;
  -- This is an exact causal event set, not just a subset of one version.
  IF row_security_active('world_v2.authoritative_event') THEN RAISE EXCEPTION 'DAILY_EVIDENCE_EVENT_VISIBILITY_REQUIRED';END IF;
  SELECT count(*),count(*) FILTER(WHERE x.world_version=r.world_version_after
   AND x.event_id IN(SELECT jsonb_array_elements_text(r.event_ids))) INTO causal_count,matches
   FROM world_v2.authoritative_event x WHERE x.world_id=p_world AND x.causation_command_id=l.command_id;
  IF causal_count<>jsonb_array_length(r.event_ids) OR matches<>causal_count
  THEN RAISE EXCEPTION 'DAILY_EVIDENCE_EVENT_LINEAGE_INVALID';END IF;
  -- Bind the original due fact fields, not merely a checksum supplied by caller.
  IF f.fact_original::jsonb IS DISTINCT FROM jsonb_build_array('season1-due-committed-v1',p_world,l.start_receipt_id,
     f.revision::text,f.predecessor_sha256,key,l.command_id,receipt_hash,to_char(f.observed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),f.sim_time::text,f.scheduler_sha256)
  THEN RAISE EXCEPTION 'DAILY_EVIDENCE_DUE_FACT_LINEAGE_INVALID';END IF;
  evidence:=array_append(evidence,jsonb_build_array(key,l.command_id,f.fact_sha256,receipt_hash));n:=n+1;
  IF f.sim_time>bound THEN late:=late+1;END IF;
 END LOOP;
 RETURN jsonb_build_object('state','KNOWN_SCHEDULED_EVIDENCE_ONLY_NOT_PHASE_CLOSURE','worldId',p_world,'startReceiptId',h->>'startReceiptId',
 'boundaryIndex',p_boundary::text,'boundarySimTime',bound::bigint::text,'stageId','EXECUTE_SCHEDULED_EVENTS',
 'stageRegistryVersion','SETTLEMENT_STAGE_REGISTRY_V1','engineMappingVersion','ENGINE_STAGE_MAPPING_V1',
 'checkpointRevision',p_revision::text,'checkpointFactSha256',p_fact_sha,'verifiedCompletedCount',n,'completedAfterBoundaryCount',late,
 'evidenceSha256',encode(sha256(convert_to(to_jsonb(evidence)::text,'UTF8')),'hex'));
END $fn$;
REVOKE ALL ON FUNCTION world_v2.read_continuous_daily_scheduled_evidence(text,text,bigint,text,bigint) FROM public,anon,authenticated,service_role;
COMMIT;
