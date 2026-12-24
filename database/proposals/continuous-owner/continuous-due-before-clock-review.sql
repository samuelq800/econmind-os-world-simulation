BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_DUE_BEFORE_CLOCK_REVIEW_ONLY_UNBOUND'; END $review_only$;
CREATE OR REPLACE FUNCTION world_v2.advance_season1_runtime_clock(
 p_world text,p_registration_ref text,p_expected_revision bigint,p_expected_fact_sha256 text)
returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare a jsonb; h jsonb; s private.season1_runtime_clock_start%rowtype; observed timestamptz;
 previous timestamptz; elapsed bigint; next_time numeric; next_rev bigint; next_state text; state_hash text;
 fact_text text; fact_hash text; held record; schedule_clear boolean;
begin
  if p_expected_revision<0 or coalesce(p_expected_fact_sha256,'') !~ '^[a-f0-9]{64}$'
    then raise exception 'CLOCK_BAD_PREDECESSOR' using errcode='22023'; end if;
  -- This is the same lock ordering as explicit START: immutable World binding
  -- then actual CONTINUOUS owner. No PREOPEN or MANUAL_FINITE fallback.
  perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
  if not found then raise exception 'CLOCK_BINDING_REQUIRED' using errcode='55000'; end if;
  a:=private.season1_continuous_owner(p_world,p_registration_ref,'ADVANCE_CLOCK',true);
  if a is null or a->>'mode' is distinct from 'RUNNING' then raise exception 'CONTINUOUS_CLOCK_WRITE_AUTHORITY' using errcode='42501'; end if;
  select * into strict s from private.season1_runtime_clock_start where world_id=p_world;
  if a->>'startReceiptId' is distinct from s.receipt_id then raise exception 'CLOCK_START_LINEAGE' using errcode='42501'; end if;
  h:=private.season1_runtime_clock_current(p_world);
  if (h->>'revision')::bigint is distinct from p_expected_revision or h->>'factSha256' is distinct from p_expected_fact_sha256
    then raise exception 'CLOCK_PREDECESSOR_CHANGED' using errcode='23505'; end if;
  -- A committed economic schedule intent must be registered before advancing.
  -- The actual host release must install the schedule owner artifact.
  if to_regprocedure('private.assert_continuous_schedule_registration_clear(text)') is not null then
    execute 'select private.assert_continuous_schedule_registration_clear($1)' into schedule_clear using p_world;
    if schedule_clear is not true then raise exception 'CONTINUOUS_SCHEDULE_REGISTRATION_PENDING' using errcode='55000';end if;
  end if;
  previous:=(h->>'observedAt')::timestamptz;
  observed:=date_trunc('milliseconds',clock_timestamp());
  -- activeFrom is OWNER evidence for uninterrupted active coverage of the
  -- predecessor. A restarted process cannot make downtime active merely by
  -- supplying its own timestamp. Gaps require separately reviewed continuity.
  if a->>'activeFrom' is null or (a->>'activeFrom')::timestamptz>previous
    or observed<previous or observed>=(a->>'validUntil')::timestamptz
    then raise exception 'CLOCK_CONTINUITY_UNKNOWN' using errcode='55000'; end if;
  select * into strict held from world_v2.world_writer_lease where world_id=p_world for share;
  if held.holder_id is distinct from a->>'holderId' or held.fencing_token::text is distinct from a->>'fencingToken'
    or held.lease_expires_at_real<=observed then raise exception 'CLOCK_CURRENT_FENCE_REQUIRED' using errcode='55000'; end if;
  -- No clock tick can outrun already-due work. The owner/lease and
  -- checkpoint are still checked above; host processes the exact current item.
  IF jsonb_typeof((h->>'schedulerBytes')::jsonb->'scheduledEvents') IS DISTINCT FROM 'array'
   OR EXISTS(SELECT FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
       WHERE coalesce(x->>'status','') NOT IN ('PENDING','COMPLETED') OR coalesce(x->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,18})$')
   THEN RAISE EXCEPTION 'CONTINUOUS_DUE_BEFORE_CLOCK_SCHEDULER_INVALID';END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
       WHERE x->>'status'='PENDING' AND (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric)
   THEN RETURN h;END IF;
  elapsed:=floor(extract(epoch from observed-previous)*1000)::bigint;
  if elapsed=0 then return h; end if;
  next_time:=(h->>'simTime')::numeric+elapsed::numeric*10; -- Core SIMULATION_CLOCK_V1
  if next_time>9223372036854775807 or p_expected_revision=9223372036854775807 then raise exception 'CLOCK_CAPACITY'; end if;
  next_rev:=p_expected_revision+1;
  -- The only changed scheduler field is clock.simTime. Pending work is neither
  -- staged nor completed by a clock observation; the actual Core consumer owns
  -- the due-task cursor and its economic receipts.
  next_state:=world_v2.canonical_json(jsonb_set((h->>'schedulerBytes')::jsonb,'{clock,simTime}',to_jsonb(next_time::bigint::text),false));
  if (next_state::jsonb->'clock'->>'simTime') is distinct from next_time::bigint::text then raise exception 'CLOCK_STATE_INVALID'; end if;
  state_hash:=encode(sha256(convert_to(next_state,'UTF8')),'hex');
  fact_text:=jsonb_build_array('season1-clock-advance-v1',p_world,s.receipt_id,next_rev::text,p_expected_fact_sha256,
    to_char(observed at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),elapsed::text,next_time::bigint::text,state_hash,
    p_registration_ref,a->>'fencingToken',a->>'controlRevision')::text;
  fact_hash:=encode(sha256(convert_to(fact_text,'UTF8')),'hex');
  insert into private.season1_runtime_clock_advance_fact values(p_world,next_rev,s.receipt_id,p_expected_fact_sha256,observed,elapsed,next_time::bigint,state_hash,fact_text,fact_hash);
  insert into private.season1_runtime_clock_head values(p_world,s.receipt_id,next_rev,observed,next_time::bigint,next_state,state_hash,fact_hash)
    on conflict(world_id) do update set revision=excluded.revision,observed_at=excluded.observed_at,
      sim_time=excluded.sim_time,scheduler_bytes=excluded.scheduler_bytes,scheduler_sha256=excluded.scheduler_sha256,fact_sha256=excluded.fact_sha256
    where private.season1_runtime_clock_head.revision=p_expected_revision
      and private.season1_runtime_clock_head.fact_sha256=p_expected_fact_sha256;
  if not found then raise exception 'CLOCK_PREDECESSOR_CHANGED' using errcode='23505'; end if;
  return private.season1_runtime_clock_current(p_world);
end $fn$;
CREATE OR REPLACE FUNCTION private.capture_continuous_social_match_day_zero()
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
 IF src IS NULL OR sim<>c.sim_time OR sim>=86400000 THEN
  RAISE EXCEPTION 'CONTINUOUS_SOCIAL_MATCH_EXACT_DAY_ZERO_PLAN_REQUIRED' USING ERRCODE='23514';END IF;
 event:=jsonb_build_object('eventType','SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1','priorityId','ORDER_PRIORITY_000','status','PENDING',
  'scheduledEventId',c.command_id,'idempotencyKey',src->>'schedulerKey','dueSimTime',sim::text);
 rh:=encode(sha256(convert_to(to_jsonb(NEW)::text,'UTF8')),'hex');
 INSERT INTO private.season1_runtime_schedule_intent VALUES (NEW.world_id,ctrl.start_receipt_id,c.command_id,c.command_fingerprint,rh,event);
 RETURN NEW;
END $fn$;
CREATE OR REPLACE FUNCTION private.continuous_social_match_day_zero_due_source(p_world text,p_event jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE src jsonb;i private.season1_runtime_schedule_intent;r world_v2.command_receipt;d bigint;
BEGIN
 IF p_event->>'eventType' IS DISTINCT FROM 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' OR p_event->>'priorityId' IS DISTINCT FROM 'ORDER_PRIORITY_000'
  OR p_event->>'status' IS DISTINCT FROM 'PENDING' OR coalesce(p_event->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,7})$' THEN RETURN NULL;END IF;
 src:=private.continuous_social_match_day_zero_plan(p_world,p_event->>'scheduledEventId');
 IF src IS NULL OR p_event->>'idempotencyKey' IS DISTINCT FROM src->>'schedulerKey' THEN RETURN NULL;END IF;
 d:=(p_event->>'dueSimTime')::bigint;
 IF d<>(src->>'planSimTime')::bigint OR d>=86400000 THEN RETURN NULL;END IF;
 SELECT * INTO i FROM private.season1_runtime_schedule_intent x WHERE x.world_id=p_world AND x.schedule_command_id=src->>'planCommandId';
 IF NOT FOUND OR i.event_original IS DISTINCT FROM p_event OR i.command_fingerprint IS DISTINCT FROM src->>'planFingerprint' THEN RETURN NULL;END IF;
 SELECT * INTO r FROM world_v2.command_receipt x WHERE x.world_id=p_world AND x.command_id=i.schedule_command_id AND x.command_fingerprint=i.command_fingerprint AND x.outcome='COMMITTED';
 IF NOT FOUND OR i.receipt_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') THEN RETURN NULL;END IF;
 RETURN src||jsonb_build_object('dueSimTime',d::text,'startReceiptId',i.start_receipt_id);
END $fn$;
COMMIT;