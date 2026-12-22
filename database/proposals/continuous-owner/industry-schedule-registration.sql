-- Review-only: actual COMMITTED Industry run schedules create one immutable
-- scheduler intent in the SAME authoritative receipt transaction, before
-- advancing the clock. No opening schedule, test source, grant or start here.
begin;
create table private.season1_runtime_schedule_intent (
 world_id text not null references private.season1_runtime_clock_start,
 start_receipt_id text not null,
 schedule_command_id text not null,
 command_fingerprint text not null,
 receipt_sha256 text not null check(receipt_sha256~'^[a-f0-9]{64}$'),
 event_original jsonb not null,
 primary key(world_id,schedule_command_id),
 foreign key(world_id,schedule_command_id,command_fingerprint) references world_v2.command_submission(world_id,command_id,command_fingerprint)
);
create table private.season1_runtime_schedule_fact (
 world_id text not null references private.season1_runtime_clock_start,
 revision bigint not null check(revision>0),
 start_receipt_id text not null,
 predecessor_sha256 text not null check(predecessor_sha256~'^[a-f0-9]{64}$'),
 observed_at timestamptz not null,
 sim_time bigint not null check(sim_time>=0),
 scheduler_sha256 text not null check(scheduler_sha256~'^[a-f0-9]{64}$'),
 schedule_command_id text not null,
 fact_original text not null,
 fact_sha256 text not null check(fact_sha256=encode(sha256(convert_to(fact_original,'UTF8')),'hex')),
 primary key(world_id,revision),unique(world_id,fact_sha256),unique(world_id,schedule_command_id),
 foreign key(world_id,schedule_command_id) references private.season1_runtime_schedule_intent(world_id,schedule_command_id)
);
alter table private.season1_runtime_schedule_intent enable row level security;
alter table private.season1_runtime_schedule_fact enable row level security;
revoke all on private.season1_runtime_schedule_intent,private.season1_runtime_schedule_fact from public,anon,authenticated,service_role;
create trigger season1_schedule_intent_immutable before update or delete or truncate on private.season1_runtime_schedule_intent for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger season1_schedule_fact_immutable before update or delete or truncate on private.season1_runtime_schedule_fact for each statement execute function world_v2.reject_authoritative_history_mutation();

create or replace function private.season1_runtime_clock_current(p_world text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare s private.season1_runtime_clock_start%rowtype; h private.season1_runtime_clock_head%rowtype; f record; n integer;
begin
 select * into s from private.season1_runtime_clock_start where world_id=p_world;
 if not found then return null;end if;
 select * into h from private.season1_runtime_clock_head where world_id=p_world;
 if not found then
  return jsonb_build_object('startReceiptId',s.receipt_id,'revision','0','observedAt',to_char(s.anchor_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'simTime','0','schedulerBytes',s.scheduler_bytes,'schedulerSha256',s.scheduler_sha256,'factSha256',s.receipt_sha256);
 end if;
 if h.start_receipt_id<>s.receipt_id or h.observed_at<s.anchor_real then raise exception 'CLOCK_START_LINEAGE';end if;
 if h.revision=0 then
  if h.fact_sha256<>s.receipt_sha256 or h.scheduler_sha256<>s.scheduler_sha256 or h.observed_at<>s.anchor_real or h.sim_time<>0 then raise exception 'CLOCK_START_LINEAGE';end if;
 else
  select count(*) into n from (
   select revision from private.season1_runtime_clock_advance_fact where world_id=p_world and revision=h.revision
   union all select revision from private.season1_runtime_due_fact where world_id=p_world and revision=h.revision
   union all select revision from private.season1_runtime_schedule_fact where world_id=p_world and revision=h.revision)x;
  if n<>1 then raise exception 'CLOCK_CHECKPOINT_FACT_CARDINALITY';end if;
  select * into strict f from (
   select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_clock_advance_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_due_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_schedule_fact where world_id=p_world and revision=h.revision)x;
  if (f.start_receipt_id,f.fact_sha256,f.scheduler_sha256,f.observed_at,f.sim_time)
   is distinct from (s.receipt_id,h.fact_sha256,h.scheduler_sha256,h.observed_at,h.sim_time) then raise exception 'CLOCK_CHECKPOINT_LINEAGE';end if;
 end if;
 return jsonb_build_object('startReceiptId',s.receipt_id,'revision',h.revision::text,'observedAt',to_char(h.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'simTime',h.sim_time::text,'schedulerBytes',h.scheduler_bytes,'schedulerSha256',h.scheduler_sha256,'factSha256',h.fact_sha256);
end $fn$;

-- A receipt cannot create scheduler work before a real authorized START or
-- for a MANUAL_FINITE host. A RUNNING continuous owner is checked on the
-- actual authoritative receipt transaction's same worker session. Any failure
-- rolls the economic schedule + event + receipt back together.
create function private.capture_continuous_industry_schedule()
returns trigger language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare c world_v2.command_submission;ctrl private.season1_continuous_control; h jsonb; a jsonb; terms jsonb; event jsonb; key text; rh text;
begin
 if new.outcome is distinct from 'COMMITTED' then return new;end if;
 select * into ctrl from private.season1_continuous_control where world_id=new.world_id;
 if not found then return new;end if;
 select * into strict c from world_v2.command_submission where world_id=new.world_id and command_id=new.command_id;
 if c.command_type is distinct from 'CORE_INDUSTRY_RUN_SCHEDULE_V1' then return new;end if;
 perform 1 from private.season1_runtime_clock_binding where world_id=new.world_id for update;
 a:=private.season1_continuous_owner(new.world_id,ctrl.registration_ref,'CONSUME',true);
 h:=private.season1_runtime_clock_current(new.world_id);
 if ctrl.revoked_at is not null or a is null or a->>'mode' is distinct from 'RUNNING'
   or h is null or h->>'startReceiptId' is distinct from ctrl.start_receipt_id or new.command_fingerprint is distinct from c.command_fingerprint
   or c.office_id is distinct from 'INDUSTRY' or c.sim_time>(h->>'simTime')::bigint
   then raise exception 'CONTINUOUS_INDUSTRY_SCHEDULE_OWNER_REQUIRED' using errcode='42501';end if;
 terms:=c.canonical_payload::jsonb;
 if coalesce(terms->>'endsAtSimTime','')!~'^(0|[1-9][0-9]{0,18})$'
   or (terms->>'endsAtSimTime')::numeric>(9223372036854775807::numeric)
   or (terms->>'endsAtSimTime')::numeric<=(h->>'simTime')::numeric
   then raise exception 'CONTINUOUS_INDUSTRY_SCHEDULE_FUTURE_DEADLINE_REQUIRED' using errcode='23514';end if;
 key:='INDUSTRY_WORK_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(new.world_id,c.command_fingerprint,'INDUSTRY_FIRST_DAY_WORK_RULE_V1')),'UTF8')),'hex'));
 event:=jsonb_build_object('eventType','INDUSTRY_FIRST_DAY_WORK_DUE_V1','priorityId','ORDER_PRIORITY_000','status','PENDING',
  'scheduledEventId',c.command_id,'idempotencyKey',key,'dueSimTime',terms->>'endsAtSimTime');
 if private.continuous_industry_due_source(new.world_id,event) is null
  then raise exception 'CONTINUOUS_INDUSTRY_COMMITTED_SOURCE_REQUIRED' using errcode='23514';end if;
 rh:=encode(sha256(convert_to(to_jsonb(new)::text,'UTF8')),'hex');
 insert into private.season1_runtime_schedule_intent values(new.world_id,ctrl.start_receipt_id,c.command_id,c.command_fingerprint,rh,event);
 return new;
end $fn$;
revoke all on function private.capture_continuous_industry_schedule() from public,anon,authenticated,service_role;
create trigger capture_continuous_industry_schedule after insert on world_v2.command_receipt
 for each row execute function private.capture_continuous_industry_schedule();

create function private.assert_continuous_schedule_registration_clear(p_world text)
returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $fn$
 select not exists(select 1 from private.season1_runtime_schedule_intent i where i.world_id=p_world and not exists
  (select 1 from private.season1_runtime_schedule_fact f where f.world_id=i.world_id and f.schedule_command_id=i.schedule_command_id));
$fn$;
revoke all on function private.assert_continuous_schedule_registration_clear(text) from public,anon,authenticated,service_role;

-- Drain one immutable committed schedule, before clock advancement. The Core
-- state sort is by canonical Event ID, while due order is time/priority/ID.
-- No historical event may be retroactively inserted before current time.
create function world_v2.register_next_continuous_industry_schedule(p_world text,p_registration text,p_revision bigint,p_fact text)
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
  or private.continuous_industry_due_source(p_world,event) is null
  then raise exception 'CONTINUOUS_SCHEDULE_RECEIPT_ORIGINAL_REQUIRED';end if;
 if (event->>'dueSimTime')::numeric<=sim or jsonb_typeof(events) is distinct from 'array' or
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
revoke all on function world_v2.register_next_continuous_industry_schedule(text,text,bigint,text) from public,anon,authenticated,service_role;
commit;
