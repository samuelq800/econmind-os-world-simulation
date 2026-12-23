-- REVIEW ONLY. Actual committed work -> one durable wage schedule intent.
-- No trigger attachment, source grant, scheduler drain, lease or start here.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_WAGE_CAPTURE_REVIEW_ONLY_UNBOUND'; END $review_only$;

-- Must eventually be attached only in the same separately approved release
-- as the wage-intent drain and actual source-owner adapter. No private raw
-- source table read or new permission is needed to capture a committed receipt.
CREATE FUNCTION private.capture_continuous_industry_wage_schedule()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO,YMD' AS $fn$
DECLARE c world_v2.command_submission;ctrl private.season1_continuous_control;t private.season1_continuous_ticket;h jsonb;a jsonb;
 e world_v2.authoritative_event;body jsonb;key text;event jsonb;rh text;sim bigint;
BEGIN
 IF NEW.outcome IS DISTINCT FROM 'COMMITTED' THEN RETURN NEW;END IF;
 SELECT * INTO ctrl FROM private.season1_continuous_control WHERE world_id=NEW.world_id;
 IF NOT FOUND THEN RETURN NEW;END IF;
 SELECT * INTO STRICT c FROM world_v2.command_submission WHERE world_id=NEW.world_id AND command_id=NEW.command_id;
 IF c.command_type IS DISTINCT FROM 'CORE_INDUSTRY_FIRST_DAY_WORK_V1' THEN RETURN NEW;END IF;
 SELECT * INTO t FROM private.season1_continuous_ticket x WHERE x.world_id=NEW.world_id AND x.registration_ref=ctrl.registration_ref;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_CAPTURE_TICKET_REQUIRED' USING ERRCODE='55000';END IF;
 PERFORM 1 FROM private.season1_runtime_clock_binding WHERE world_id=NEW.world_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_CAPTURE_BINDING_REQUIRED' USING ERRCODE='55000';END IF;
 a:=private.season1_continuous_owner(NEW.world_id,ctrl.registration_ref,'CONSUME',true);
 h:=private.season1_runtime_clock_current(NEW.world_id);
 IF ctrl.revoked_at IS NOT NULL OR a IS NULL OR a->>'mode' IS DISTINCT FROM 'RUNNING'
  OR h IS NULL OR h->>'startReceiptId' IS DISTINCT FROM ctrl.start_receipt_id
  OR NEW.command_fingerprint IS DISTINCT FROM c.command_fingerprint OR c.office_id IS NOT NULL
  OR coalesce(h->>'simTime','')!~'^(0|[1-9][0-9]{0,18})$'
  THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_CAPTURE_OWNER_REQUIRED' USING ERRCODE='42501';END IF;
 sim:=(h->>'simTime')::bigint;
 -- Work and its wage task must belong to the exact existing first-day rule;
 -- wage is due immediately at current scheduler time, not a fabricated delay.
 IF sim<c.sim_time OR sim>=86400000 THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_CAPTURE_FIRST_DAY_REQUIRED' USING ERRCODE='23514';END IF;
 IF jsonb_typeof(NEW.event_ids) IS DISTINCT FROM 'array' OR jsonb_array_length(NEW.event_ids)<>1
  OR EXISTS(SELECT FROM world_v2.financial_posting_batch x WHERE x.world_id=NEW.world_id AND x.causation_command_id=c.command_id)
  OR EXISTS(SELECT FROM world_v2.inventory_posting x WHERE x.world_id=NEW.world_id AND x.causation_command_id=c.command_id)
  THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_CAPTURE_UNPAID_WORK_REQUIRED' USING ERRCODE='23514';END IF;
 SELECT * INTO e FROM world_v2.authoritative_event x WHERE x.world_id=NEW.world_id
  AND x.event_id=NEW.event_ids->>0 AND x.causation_command_id=c.command_id
  AND x.event_type='INDUSTRY_FIRST_DAY_WORK_COMPLETED_V1' AND x.corrects_event_id IS NULL AND x.world_version=NEW.world_version_after;
 IF NOT FOUND OR e.payload_sha256 IS DISTINCT FROM 'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||e.canonical_payload)
  OR coalesce(e.event_fingerprint,'')!~'^sha256:[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_CAPTURE_EXACT_WORK_EVENT_REQUIRED' USING ERRCODE='23514';END IF;
 body:=e.canonical_payload::jsonb;
 IF body->>'schemaVersion' IS DISTINCT FROM 'postwar-industry-completed-work-v1'
  OR body->>'worldId' IS DISTINCT FROM NEW.world_id OR body->>'countryId' IS DISTINCT FROM c.country_id
  OR coalesce(body->>'seedFingerprint','')!~'^sha256:[a-f0-9]{64}$'
  OR body->>'seedId' IS DISTINCT FROM t.seed_id OR body->>'seedFingerprint' IS DISTINCT FROM t.seed_fingerprint
  OR body->>'admissionRef' IS DISTINCT FROM t.admission_ref
  OR coalesce(body->>'facilityId','')='' OR coalesce(body->>'runId','')=''
  OR coalesce(body->'policy'->>'sourceRef','')='' OR coalesce(body->'policy'->>'sourceRawSha256','')!~'^[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_CAPTURE_WORK_SCOPE_REQUIRED' USING ERRCODE='23514';END IF;
 key:='INDUSTRY_WAGE_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(NEW.world_id,body->>'seedFingerprint',e.event_fingerprint,'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2')),'UTF8')),'hex'));
 event:=jsonb_build_object('eventType','INDUSTRY_OPERATING_WAGE_DUE_V1','priorityId','ORDER_PRIORITY_000','status','PENDING',
  'scheduledEventId',c.command_id,'idempotencyKey',key,'dueSimTime',sim::text);
 rh:=encode(sha256(convert_to(to_jsonb(NEW)::text,'UTF8')),'hex');
 INSERT INTO private.season1_runtime_schedule_intent VALUES (NEW.world_id,ctrl.start_receipt_id,c.command_id,c.command_fingerprint,rh,event);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.capture_continuous_industry_wage_schedule() FROM PUBLIC,anon,authenticated,service_role;
-- Deliberately no CREATE TRIGGER. Install only with exact drain and actual
-- correctly scoped domain publisher/consumer proof in a protected release.
COMMIT;
