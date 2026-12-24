BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WAGE_DRAIN_REVIEW_ONLY_UNBOUND'; END $review_only$;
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
  or not(case event->>'eventType' when 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' then private.continuous_industry_due_source(p_world,event) is not null when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then private.continuous_industry_wage_due_source(p_world,event) is not null else false end)
  then raise exception 'CONTINUOUS_SCHEDULE_RECEIPT_ORIGINAL_REQUIRED';end if;
 if (case event->>'eventType' when 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' then (event->>'dueSimTime')::numeric<=sim when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then (event->>'dueSimTime')::numeric<>sim else true end) or jsonb_typeof(events) is distinct from 'array' or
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
create or replace function world_v2.stage_continuous_due_intent(p_world text,p_registration text,p_key text,p_event jsonb,p_start text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;src jsonb;c world_v2.command_submission;pub world_v2.postwar_industry_work_publication;wage jsonb;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode' is distinct from 'RUNNING' or a->>'startReceiptId' is distinct from p_start
  or p_key is distinct from encode(sha256(convert_to(jsonb_build_array('season1-due-v1',p_world,p_start,p_event-'status')::text,'UTF8')),'hex')
  then raise exception 'INDUSTRY_DUE_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 IF p_event->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' THEN
  wage:=private.continuous_industry_wage_due_publication(p_world,p_event);
  IF wage IS NULL THEN RETURN NULL;END IF;
  RETURN jsonb_build_object('dueKey',p_key,'commandId',wage->>'commandId','commandFingerprint',wage->>'commandFingerprint');
 END IF;
 src:=private.continuous_industry_due_source(p_world,p_event);
 if src is null then return null;end if;
 select * into pub from world_v2.postwar_industry_work_publication x where x.world_id=p_world and x.schedule_command_id=src->>'scheduleCommandId';
 if not found then return null;end if;
 if pub.command_id is distinct from src->>'expectedCommandId' or pub.source_ref is distinct from src->>'sourceRef'
  or pub.rule_version is distinct from 'INDUSTRY_FIRST_DAY_WORK_RULE_V1' then raise exception 'INDUSTRY_DUE_PUBLICATION_SCOPE_INVALID';end if;
 select * into strict c from world_v2.command_submission x where x.world_id=p_world and x.command_id=pub.command_id and x.command_fingerprint=pub.command_fingerprint;
 if c.command_type<>'CORE_INDUSTRY_FIRST_DAY_WORK_V1' or c.office_id is not null or c.country_id is distinct from src->>'countryId'
  or c.idempotency_key is distinct from pub.command_id or c.canonical_payload::jsonb->>'runId' is distinct from src->>'runId'
  or c.canonical_payload::jsonb->>'scheduleCommandFingerprint' is distinct from src->>'scheduleFingerprint' then raise exception 'INDUSTRY_DUE_COMMAND_SCOPE_INVALID';end if;
 return jsonb_build_object('dueKey',p_key,'commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
end $fn$;
CREATE FUNCTION world_v2.read_continuous_industry_wage_due_source(p_world text,p_registration text,p_revision bigint,p_fact text)
 RETURNS jsonb LANGUAGE plpgsql volatile security definer set search_path=pg_catalog,pg_temp AS $fn$
 DECLARE a jsonb;h jsonb;e jsonb;
 BEGIN
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',false);
 h:=private.season1_runtime_clock_current(p_world);
 IF a IS NULL OR a->>'mode' IS DISTINCT FROM 'RUNNING' OR h IS NULL OR a->>'startReceiptId' IS DISTINCT FROM h->>'startReceiptId' OR (h->>'revision')::bigint IS DISTINCT FROM p_revision OR h->>'factSha256' IS DISTINCT FROM p_fact
 THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_DUE_CURRENT_OWNER_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT x INTO e FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x WHERE x->>'status'='PENDING' AND (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric ORDER BY (x->>'dueSimTime')::numeric,(x->>'priorityId') COLLATE "C",(x->>'scheduledEventId') COLLATE "C" LIMIT 1;
 IF NOT FOUND OR e->>'eventType' IS DISTINCT FROM 'INDUSTRY_OPERATING_WAGE_DUE_V1' THEN RETURN NULL;END IF;
 RETURN private.continuous_industry_wage_due_source(p_world,e);
 END $fn$;
 REVOKE ALL ON FUNCTION world_v2.read_continuous_industry_wage_due_source(text,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;
COMMIT;