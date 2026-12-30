-- REVIEW ONLY: the existing SOCIAL_JOB_MATCH_RULE_V1 authorizes day zero only.
-- Captures a genuine COMMITTED plan; no trigger, grant, publication or activation.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_MATCH_CAPTURE_REVIEW_ONLY_UNBOUND'; END $review_only$;

CREATE FUNCTION private.continuous_social_match_day_zero_plan(p_world text,p_plan text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE c world_v2.command_submission;r world_v2.command_receipt;e world_v2.authoritative_event;
 terms jsonb;body jsonb;wire jsonb;cmd jsonb;ev jsonb;key text;
BEGIN
 SELECT * INTO c FROM world_v2.command_submission x WHERE x.world_id=p_world AND x.command_id=p_plan
  AND x.command_type='CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1' AND x.office_id='SOCIAL';
 IF NOT FOUND OR coalesce(c.country_id,'')!~'^COUNTRY_(0[1-9]|[1-6][0-9]|70)$' OR c.sim_time<0 OR c.sim_time>=86400000
  OR coalesce(c.command_fingerprint,'')!~'^sha256:[a-f0-9]{64}$' OR c.payload_sha256 IS DISTINCT FROM
  'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||c.canonical_payload) THEN RETURN NULL;END IF;
 cmd:=jsonb_build_object('actorId',c.actor_id,'authSubject',c.auth_subject::text,'commandId',c.command_id,
  'commandType',c.command_type,'countryId',c.country_id,'expectedWorldVersion',c.expected_world_version::text,
  'idempotencyKey',c.idempotency_key,'officeId',c.office_id,'canonicalPayload',c.canonical_payload,
  'schemaVersion',c.schema_version,'simTime',c.sim_time::text,'worldId',p_world);
 IF c.schema_version IS DISTINCT FROM 'command-v1' OR c.expected_world_version IS NULL OR c.idempotency_key IS NULL
  OR c.command_fingerprint IS DISTINCT FROM 'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||world_v2.canonical_json(cmd)) THEN RETURN NULL;END IF;
 terms:=c.canonical_payload::jsonb;
 IF terms->>'schemaVersion' IS DISTINCT FROM 'social-employment-service-plan-v1'
  OR terms->>'dueDayIndex' IS DISTINCT FROM '0' OR coalesce(terms->>'requestedMatches','')!~'^[1-9][0-9]*$'
  OR coalesce(terms->>'positionId','')='' OR coalesce(terms->>'locationId','')=''
  OR coalesce(terms->>'servicePoolId','')='' OR coalesce(terms->>'skill','')=''
  OR c.canonical_payload IS DISTINCT FROM world_v2.canonical_json(terms) THEN RETURN NULL;END IF;
 SELECT * INTO r FROM world_v2.command_receipt x WHERE x.world_id=p_world AND x.command_id=p_plan
  AND x.command_fingerprint=c.command_fingerprint AND x.outcome='COMMITTED';
 IF NOT FOUND OR r.world_version_after IS DISTINCT FROM c.expected_world_version+1 OR jsonb_typeof(r.event_ids) IS DISTINCT FROM 'array' OR jsonb_array_length(r.event_ids)<>1
  -- A filtered ledger cannot establish the absence of causal postings.
  OR pg_catalog.row_security_active('world_v2.financial_posting_batch'::regclass)
  OR pg_catalog.row_security_active('world_v2.inventory_posting'::regclass)
  OR EXISTS(SELECT FROM world_v2.financial_posting_batch x WHERE x.world_id=p_world AND x.causation_command_id=p_plan)
  OR EXISTS(SELECT FROM world_v2.inventory_posting x WHERE x.world_id=p_world AND x.causation_command_id=p_plan)
  THEN RETURN NULL;END IF;
 -- A one-event receipt is exact only if no other causal event exists.
 IF row_security_active('world_v2.authoritative_event') OR
  (SELECT count(*) FROM world_v2.authoritative_event x WHERE x.world_id=p_world AND x.causation_command_id=p_plan)<>1
 THEN RETURN NULL;END IF;
 SELECT * INTO e FROM world_v2.authoritative_event x WHERE x.world_id=p_world AND x.event_id=r.event_ids->>0
  AND x.causation_command_id=p_plan AND x.event_type='SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1'
  AND x.world_version=r.world_version_after AND x.sim_time=c.sim_time AND x.corrects_event_id IS NULL;
 IF NOT FOUND OR coalesce(e.event_fingerprint,'')!~'^sha256:[a-f0-9]{64}$' OR e.payload_sha256 IS DISTINCT FROM
  'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||e.canonical_payload) THEN RETURN NULL;END IF;
 ev:=jsonb_build_object('causationCommandId',e.causation_command_id,'correlationId',e.correlation_id,
  'correctsEventId',e.corrects_event_id,'eventId',e.event_id,'eventType',e.event_type,
  'canonicalPayload',e.canonical_payload,'schemaVersion',e.schema_version,'sequence',e.event_sequence::text,
  'simTime',e.sim_time::text,'worldId',p_world,'worldVersion',e.world_version::text);
 IF e.schema_version IS DISTINCT FROM 'event-v1' OR e.correlation_id IS DISTINCT FROM c.correlation_id
  OR e.canonical_payload IS DISTINCT FROM world_v2.canonical_json(e.canonical_payload::jsonb)
  OR e.event_fingerprint IS DISTINCT FROM 'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||world_v2.canonical_json(ev)) THEN RETURN NULL;END IF;
 body:=e.canonical_payload::jsonb;wire:=body->'command';
 IF body->>'schemaVersion' IS DISTINCT FROM 'social-employment-service-event-v1'
  OR coalesce(body->>'beforeStateHash','')!~'^sha256:[a-f0-9]{64}$' OR coalesce(body->>'afterStateHash','')!~'^sha256:[a-f0-9]{64}$'
  OR wire->>'worldId' IS DISTINCT FROM p_world OR wire->>'commandId' IS DISTINCT FROM p_plan
  OR wire->>'countryId' IS DISTINCT FROM c.country_id OR wire->>'officeId' IS DISTINCT FROM c.office_id
  OR wire->>'commandType' IS DISTINCT FROM c.command_type OR wire->>'simTime' IS DISTINCT FROM c.sim_time::text
  OR wire->'payload' IS DISTINCT FROM terms OR wire->>'idempotencyKey' IS DISTINCT FROM c.idempotency_key
  OR wire->>'expectedWorldVersion' IS DISTINCT FROM c.expected_world_version::text
  OR wire->>'schemaVersion' IS DISTINCT FROM c.schema_version OR wire->>'correlationId' IS DISTINCT FROM c.correlation_id
  OR wire->>'actorId' IS DISTINCT FROM c.actor_id OR wire->>'authSubject' IS DISTINCT FROM c.auth_subject::text
  OR coalesce(body->'readFacts'->'boundary'->>'dayIndex','') IS DISTINCT FROM '0'
  THEN RETURN NULL;END IF;
 key:='SOCIAL_MATCH_DUE_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(
  p_world,c.command_fingerprint,e.event_fingerprint,'SOCIAL_JOB_MATCH_RULE_V1')),'UTF8')),'hex'));
 RETURN jsonb_build_object('countryId',c.country_id,'planCommandId',p_plan,'planFingerprint',c.command_fingerprint,
  'planEventFingerprint',e.event_fingerprint,'planSimTime',c.sim_time::text,'dueDayIndex','0',
  'ruleVersion','SOCIAL_JOB_MATCH_RULE_V1','schedulerKey',key);
END $fn$;
REVOKE ALL ON FUNCTION private.continuous_social_match_day_zero_plan(text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.capture_continuous_social_match_day_zero()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO,YMD' AS $fn$
DECLARE c world_v2.command_submission;ctrl private.season1_continuous_control;h jsonb;a jsonb;
 src jsonb;event jsonb;sim bigint;rh text;
BEGIN
 IF NEW.outcome IS DISTINCT FROM 'COMMITTED' THEN RETURN NEW;END IF;
 SELECT * INTO ctrl FROM private.season1_continuous_control WHERE world_id=NEW.world_id;
 IF NOT FOUND THEN RETURN NEW;END IF;
 SELECT * INTO STRICT c FROM world_v2.command_submission WHERE world_id=NEW.world_id AND command_id=NEW.command_id;
 IF c.command_type IS DISTINCT FROM 'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1' THEN RETURN NEW;END IF;
 PERFORM 1 FROM private.season1_runtime_clock_binding WHERE world_id=NEW.world_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_MATCH_BINDING_REQUIRED' USING ERRCODE='55000';END IF;
 a:=private.season1_continuous_owner(NEW.world_id,ctrl.registration_ref,'CONSUME',true);
 h:=private.season1_runtime_clock_current(NEW.world_id);
 IF ctrl.revoked_at IS NOT NULL OR a IS NULL OR a->>'mode' IS DISTINCT FROM 'RUNNING'
  OR h IS NULL OR h->>'startReceiptId' IS DISTINCT FROM ctrl.start_receipt_id
  OR a->>'startReceiptId' IS DISTINCT FROM ctrl.start_receipt_id
  OR NEW.command_fingerprint IS DISTINCT FROM c.command_fingerprint
  OR coalesce(h->>'simTime','')!~'^(0|[1-9][0-9]{0,18})$'
 THEN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_MATCH_OWNER_REQUIRED' USING ERRCODE='42501';END IF;
 sim:=(h->>'simTime')::bigint;
 src:=private.continuous_social_match_day_zero_plan(NEW.world_id,c.command_id);
 IF src IS NULL OR sim<c.sim_time OR sim>=86400000 THEN
  RAISE EXCEPTION 'CONTINUOUS_SOCIAL_MATCH_EXACT_DAY_ZERO_PLAN_REQUIRED' USING ERRCODE='23514';END IF;
 event:=jsonb_build_object('eventType','SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1','priorityId','ORDER_PRIORITY_000','status','PENDING',
  'scheduledEventId',c.command_id,'idempotencyKey',src->>'schedulerKey','dueSimTime',sim::text);
 rh:=encode(sha256(convert_to(to_jsonb(NEW)::text,'UTF8')),'hex');
 INSERT INTO private.season1_runtime_schedule_intent VALUES (NEW.world_id,ctrl.start_receipt_id,c.command_id,c.command_fingerprint,rh,event);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.capture_continuous_social_match_day_zero() FROM PUBLIC,anon,authenticated,service_role;
-- No CREATE TRIGGER: only install with a separately approved full-season
-- publisher/consumer rule, drain/fence, and coverage verification.
COMMIT;
