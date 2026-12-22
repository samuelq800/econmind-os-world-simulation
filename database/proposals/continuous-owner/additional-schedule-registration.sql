-- Review-only integration: capture additional authoritative committed receipts
-- into the existing immutable journal. Install after the original schedule,
-- Social and wage publication-link components; no grant or deployment.
begin;
create function private.continuous_registered_schedule_source(p_world text,p_event jsonb)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
begin
 case p_event->>'eventType'
  when 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' then return private.continuous_industry_due_source(p_world,p_event);
  when 'SOCIAL_JOB_MATCH_DUE_V1' then return private.continuous_social_match_due_source(p_world,p_event);
  when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then return private.continuous_industry_wage_due_source(p_world,p_event);
  else return null;
 end case;
end $fn$;
revoke all on function private.continuous_registered_schedule_source(text,jsonb) from public,anon,authenticated,service_role;

create function private.capture_continuous_immediate_schedule()
returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare c world_v2.command_submission;ctrl private.season1_continuous_control;
 h jsonb;a jsonb;e world_v2.authoritative_event;g world_v2.social_operating_match_publisher;
 admission world_v2.runtime_opening_admission;event jsonb;key text;rh text;
begin
 if new.outcome is distinct from 'COMMITTED' then return new;end if;
 select * into ctrl from private.season1_continuous_control where world_id=new.world_id;
 if not found then return new;end if;
 select * into strict c from world_v2.command_submission where world_id=new.world_id and command_id=new.command_id;
 if c.command_type not in ('CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1','CORE_INDUSTRY_FIRST_DAY_WORK_V1') then return new;end if;
 perform 1 from private.season1_runtime_clock_binding where world_id=new.world_id for update;
 a:=private.season1_continuous_owner(new.world_id,ctrl.registration_ref,'CONSUME',true);
 h:=private.season1_runtime_clock_current(new.world_id);
 if ctrl.revoked_at is not null or a is null or a->>'mode' is distinct from 'RUNNING'
  or h is null or h->>'startReceiptId' is distinct from ctrl.start_receipt_id
  or new.command_fingerprint is distinct from c.command_fingerprint
 then raise exception 'CONTINUOUS_IMMEDIATE_SCHEDULE_OWNER_REQUIRED' using errcode='42501';end if;
 if c.command_type='CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1' then
  select * into strict g from world_v2.social_operating_match_publisher where world_id=new.world_id and country_id=c.country_id;
  key:='COMMAND_SOCIAL_MATCH_'||upper(encode(sha256(convert_to(jsonb_build_array(g.grant_ref,c.command_fingerprint,g.rule_version)::text,'UTF8')),'hex'));
  event:=jsonb_build_object('eventType','SOCIAL_JOB_MATCH_DUE_V1','priorityId','ORDER_PRIORITY_000','status','PENDING',
    'scheduledEventId',c.command_id,'idempotencyKey',key,'dueSimTime',c.sim_time::text);
 else
  if jsonb_array_length(new.event_ids)<>1 then raise exception 'CONTINUOUS_WAGE_EXACT_WORK_EVENT_REQUIRED';end if;
  select * into strict e from world_v2.authoritative_event where world_id=new.world_id and event_id=new.event_ids->>0;
  select * into strict admission from world_v2.runtime_opening_admission where world_id=new.world_id;
  key:='INDUSTRY_WAGE_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(new.world_id,admission.seed_fingerprint,e.event_fingerprint,'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2')),'UTF8')),'hex'));
  event:=jsonb_build_object('eventType','INDUSTRY_OPERATING_WAGE_DUE_V1','priorityId','ORDER_PRIORITY_000','status','PENDING',
    'scheduledEventId',e.event_id,'idempotencyKey',key,'dueSimTime',e.sim_time::text);
 end if;
 if (event->>'dueSimTime')::numeric is distinct from (h->>'simTime')::numeric
  or private.continuous_registered_schedule_source(new.world_id,event) is null
 then raise exception 'CONTINUOUS_IMMEDIATE_SCHEDULE_LATE_OR_ORIGINAL_MISSING' using errcode='55000';end if;
 rh:=encode(sha256(convert_to(to_jsonb(new)::text,'UTF8')),'hex');
 insert into private.season1_runtime_schedule_intent values(new.world_id,ctrl.start_receipt_id,c.command_id,c.command_fingerprint,rh,event);
 return new;
end $fn$;
revoke all on function private.capture_continuous_immediate_schedule() from public,anon,authenticated,service_role;
create trigger capture_continuous_immediate_schedule after insert on world_v2.command_receipt
 for each row execute function private.capture_continuous_immediate_schedule();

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
  order by (x.event_original->>'dueSimTime')::numeric,(x.event_original->>'priorityId') collate "C",(x.event_original->>'scheduledEventId') collate "C" limit 1;
 if not found then return jsonb_build_object('state','CURRENT');end if;
 event:=i.event_original;sim:=(h->>'simTime')::bigint;events:=(h->>'schedulerBytes')::jsonb->'scheduledEvents';
 select * into strict r from world_v2.command_receipt where world_id=p_world and command_id=i.schedule_command_id and command_fingerprint=i.command_fingerprint;
 if r.outcome<>'COMMITTED' or i.start_receipt_id is distinct from h->>'startReceiptId'
  or i.receipt_sha256<>encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex')
  or private.continuous_registered_schedule_source(p_world,event) is null
  then raise exception 'CONTINUOUS_SCHEDULE_RECEIPT_ORIGINAL_REQUIRED';end if;
 if (event->>'dueSimTime')::numeric<sim
   or (event->>'eventType'='INDUSTRY_FIRST_DAY_WORK_DUE_V1' and (event->>'dueSimTime')::numeric<=sim)
   or jsonb_typeof(events) is distinct from 'array' or
   exists(select 1 from jsonb_array_elements(events)x where x->>'scheduledEventId'=event->>'scheduledEventId' or x->>'idempotencyKey'=event->>'idempotencyKey')
  then raise exception 'CONTINUOUS_SCHEDULE_LATE_OR_CONFLICT' using errcode='55000';end if;
 -- Same-tick additions cannot reorder an already linked (admitted) or
 -- completed scheduler prefix. Never change its priority or due time.
 if exists(select 1 from jsonb_array_elements(events)x
  where (x->>'status'='COMPLETED' or exists(select 1 from private.season1_runtime_due_link d
    where d.world_id=p_world and d.event_id=x->>'scheduledEventId'))
  and ((x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C")
      > ((event->>'dueSimTime')::numeric,(event->>'priorityId') collate "C",(event->>'scheduledEventId') collate "C"))
 then raise exception 'CONTINUOUS_SCHEDULE_PREFIX_CONFLICT' using errcode='55000';end if;
 if p_revision=9223372036854775807 then raise exception 'CLOCK_CAPACITY';end if;
 rev:=p_revision+1;observed:=(h->>'observedAt')::timestamptz;
 select jsonb_agg(x order by (x->>'scheduledEventId') collate "C") into events from jsonb_array_elements(events||jsonb_build_array(event))x;
 next_bytes:=world_v2.canonical_json(jsonb_set((h->>'schedulerBytes')::jsonb,'{scheduledEvents}',events,false));
 next_hash:=encode(sha256(convert_to(next_bytes,'UTF8')),'hex');
 original:=jsonb_build_array('season1-continuous-schedule-registration-v2',p_world,h->>'startReceiptId',rev::text,p_fact,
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
revoke all on function world_v2.register_next_continuous_industry_schedule(text,text,bigint,text) from public,anon,authenticated,service_role;

create or replace function world_v2.stage_continuous_due_intent(p_world text,p_registration text,p_key text,p_event jsonb,p_start text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;src jsonb;c world_v2.command_submission;pub world_v2.postwar_industry_work_publication;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode' is distinct from 'RUNNING' or a->>'startReceiptId' is distinct from p_start
  or p_key is distinct from encode(sha256(convert_to(jsonb_build_array('season1-due-v1',p_world,p_start,p_event-'status')::text,'UTF8')),'hex')
  then raise exception 'INDUSTRY_DUE_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 if p_event->>'eventType'='SOCIAL_JOB_MATCH_DUE_V1' then
  return private.continuous_social_match_publication_link(p_world,p_event,p_key);
 elsif p_event->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' then
  return private.continuous_industry_wage_publication_link(p_world,p_event,p_key);
 elsif p_event->>'eventType'='BENEFICIAL_HOUSING_RENT_DUE_V1' then
  -- Genuine continuous rent publisher supplies this exact immutable link.
  -- The old TEST_ONLY publication is never accepted as an alternative.
  if to_regprocedure('private.continuous_beneficial_rent_publication_link(text,text,jsonb,text)') is null then return null;end if;
  execute 'select private.continuous_beneficial_rent_publication_link($1,$2,$3,$4)' into src using p_world,p_registration,p_event,p_key;
  return src;
 end if;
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
revoke all on function world_v2.stage_continuous_due_intent(text,text,text,jsonb,text) from public,anon,authenticated,service_role;

commit;
