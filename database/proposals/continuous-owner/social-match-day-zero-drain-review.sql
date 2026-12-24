BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_DRAIN_REVIEW_ONLY_UNBOUND'; END $review_only$;
CREATE FUNCTION private.continuous_social_match_day_zero_due_source(p_world text,p_event jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE src jsonb;i private.season1_runtime_schedule_intent;r world_v2.command_receipt;d bigint;
BEGIN
 IF p_event->>'eventType' IS DISTINCT FROM 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' OR p_event->>'priorityId' IS DISTINCT FROM 'ORDER_PRIORITY_000'
  OR p_event->>'status' IS DISTINCT FROM 'PENDING' OR coalesce(p_event->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,7})$' THEN RETURN NULL;END IF;
 src:=private.continuous_social_match_day_zero_plan(p_world,p_event->>'scheduledEventId');
 IF src IS NULL OR p_event->>'idempotencyKey' IS DISTINCT FROM src->>'schedulerKey' THEN RETURN NULL;END IF;
 d:=(p_event->>'dueSimTime')::bigint;
 IF d<(src->>'planSimTime')::bigint OR d>=86400000 THEN RETURN NULL;END IF;
 SELECT * INTO i FROM private.season1_runtime_schedule_intent x WHERE x.world_id=p_world AND x.schedule_command_id=src->>'planCommandId';
 IF NOT FOUND OR i.event_original IS DISTINCT FROM p_event OR i.command_fingerprint IS DISTINCT FROM src->>'planFingerprint' THEN RETURN NULL;END IF;
 SELECT * INTO r FROM world_v2.command_receipt x WHERE x.world_id=p_world AND x.command_id=i.schedule_command_id AND x.command_fingerprint=i.command_fingerprint AND x.outcome='COMMITTED';
 IF NOT FOUND OR i.receipt_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') THEN RETURN NULL;END IF;
 RETURN src||jsonb_build_object('dueSimTime',d::text,'startReceiptId',i.start_receipt_id);
END $fn$;
REVOKE ALL ON FUNCTION private.continuous_social_match_day_zero_due_source(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
create or replace function world_v2.register_next_continuous_industry_schedule(p_world text,p_registration text,p_revision bigint,p_fact text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO,YMD' as $fn$
declare a jsonb;h jsonb;i private.season1_runtime_schedule_intent;r world_v2.command_receipt;
 events jsonb;event jsonb;next_bytes text;next_hash text;original text;fhash text;rev bigint;observed timestamptz;sim bigint;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact
  then raise exception 'CONTINUOUS_SCHEDULE_CHECKPOINT_CHANGED' using errcode='40001';end if;
 select * into i from private.season1_runtime_schedule_intent x where x.world_id=p_world
  and not exists(select 1 from private.season1_runtime_schedule_fact f where f.world_id=x.world_id and f.schedule_command_id=x.schedule_command_id)
  order by (x.event_original->>'dueSimTime')::numeric,x.schedule_command_id collate "C" limit 1;
 if not found then return jsonb_build_object('state','CURRENT');end if;
 event:=i.event_original;sim:=(h->>'simTime')::bigint;events:=(h->>'schedulerBytes')::jsonb->'scheduledEvents';
 select * into strict r from world_v2.command_receipt where world_id=p_world and command_id=i.schedule_command_id and command_fingerprint=i.command_fingerprint;
 if r.outcome<>'COMMITTED' or i.start_receipt_id is distinct from h->>'startReceiptId'
  or i.receipt_sha256<>encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex')
  or not(case event->>'eventType' when 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' then private.continuous_industry_due_source(p_world,event) is not null when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then private.continuous_industry_wage_due_source(p_world,event) is not null when 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' then private.continuous_social_match_day_zero_due_source(p_world,event) is not null else false end)
  then raise exception 'CONTINUOUS_SCHEDULE_RECEIPT_ORIGINAL_REQUIRED';end if;
 if (case event->>'eventType' when 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' then (event->>'dueSimTime')::numeric<=sim when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then (event->>'dueSimTime')::numeric<>sim when 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' then (event->>'dueSimTime')::numeric<>sim else true end) or jsonb_typeof(events) is distinct from 'array' or
   exists(select 1 from jsonb_array_elements(events)x where x->>'scheduledEventId'=event->>'scheduledEventId' or x->>'idempotencyKey'=event->>'idempotencyKey')
  then raise exception 'CONTINUOUS_SCHEDULE_LATE_OR_CONFLICT' using errcode='55000';end if;
 if p_revision=9223372036854775807 then raise exception 'CLOCK_CAPACITY';end if;
 rev:=p_revision+1;observed:=(h->>'observedAt')::timestamptz;
 select jsonb_agg(x order by (x->>'scheduledEventId') collate "C") into events from jsonb_array_elements(events||jsonb_build_array(event))x;
 next_bytes:=world_v2.canonical_json(jsonb_set((h->>'schedulerBytes')::jsonb,'{scheduledEvents}',events,false));
 next_hash:=encode(sha256(convert_to(next_bytes,'UTF8')),'hex');
 original:=jsonb_build_array('season1-industry-schedule-registration-v1',p_world,h->>'startReceiptId',rev::text,p_fact,
  i.schedule_command_id,i.receipt_sha256,h->>'observedAt',sim::text,next_hash)::text;
 fhash:=encode(sha256(convert_to(original,'UTF8')),'hex');
 insert into private.season1_runtime_schedule_fact values(p_world,rev,h->>'startReceiptId',p_fact,observed,sim,next_hash,i.schedule_command_id,original,fhash);
 insert into private.season1_runtime_clock_head values(p_world,h->>'startReceiptId',rev,observed,sim,next_bytes,next_hash,fhash)
 on conflict(world_id) do update set revision=excluded.revision,scheduler_bytes=excluded.scheduler_bytes,
   scheduler_sha256=excluded.scheduler_sha256,fact_sha256=excluded.fact_sha256
   where private.season1_runtime_clock_head.revision=p_revision and private.season1_runtime_clock_head.fact_sha256=p_fact;
 if not found then raise exception 'CONTINUOUS_SCHEDULE_CHECKPOINT_CHANGED' using errcode='40001';end if;
 return jsonb_build_object('state','REGISTERED','event',event,'checkpoint',private.season1_runtime_clock_current(p_world));
end $fn$;
CREATE FUNCTION world_v2.read_continuous_social_match_day_zero_due_source(p_world text,p_registration text,p_revision bigint,p_fact text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE a jsonb;h jsonb;e jsonb;s jsonb;
BEGIN
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',false);
 h:=private.season1_runtime_clock_current(p_world);
 IF a IS NULL OR a->>'mode' IS DISTINCT FROM 'RUNNING' OR h IS NULL OR a->>'startReceiptId' IS DISTINCT FROM h->>'startReceiptId'
  OR (h->>'revision')::bigint IS DISTINCT FROM p_revision OR h->>'factSha256' IS DISTINCT FROM p_fact
 THEN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DUE_CURRENT_OWNER_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT x INTO e FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x WHERE x->>'status'='PENDING'
 AND (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric
 ORDER BY (x->>'dueSimTime')::numeric,(x->>'priorityId') COLLATE "C",(x->>'scheduledEventId') COLLATE "C" LIMIT 1;
 IF NOT FOUND OR e->>'eventType' IS DISTINCT FROM 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' THEN RETURN NULL;END IF;
 s:=private.continuous_social_match_day_zero_due_source(p_world,e);
 IF s IS NULL OR s->>'startReceiptId' IS DISTINCT FROM h->>'startReceiptId' OR (h->>'simTime')::numeric>=86400000 THEN
  RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DUE_PLAN_SCOPE_CHANGED' USING ERRCODE='55000';END IF;
 RETURN s;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.read_continuous_social_match_day_zero_due_source(text,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;