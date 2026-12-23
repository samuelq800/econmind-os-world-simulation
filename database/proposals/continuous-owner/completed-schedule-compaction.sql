-- REVIEW ONLY. After #261/266 clock, due receipts and additional schedule
-- registration. The durable receipt/intent histories remain immutable.
-- Compact only an exact verified completed prefix; never remove pending
-- work, weaken uniqueness, introduce a new clock origin or issue commands.
begin;
create table private.season1_runtime_compact_fact (
 world_id text not null references private.season1_runtime_clock_start,
 revision bigint not null check(revision>0),start_receipt_id text not null,
 predecessor_sha256 text not null check(predecessor_sha256~'^[a-f0-9]{64}$'),
 observed_at timestamptz not null,sim_time bigint not null check(sim_time>=0),
 scheduler_sha256 text not null check(scheduler_sha256~'^[a-f0-9]{64}$'),
 archived_events jsonb not null check(jsonb_typeof(archived_events)='array' and jsonb_array_length(archived_events)=64),
 fact_original text not null,fact_sha256 text not null check(fact_sha256=encode(sha256(convert_to(fact_original,'UTF8')),'hex')),
 primary key(world_id,revision),unique(world_id,fact_sha256)
);
create table private.season1_runtime_completed_archive (
 world_id text not null references private.season1_runtime_clock_start,
 event_id text not null,idempotency_key text not null,
 due_sim_time bigint not null check(due_sim_time>=0),priority_id text not null check(priority_id in ('ORDER_PRIORITY_000','ORDER_PRIORITY_100','ORDER_PRIORITY_200')),
 start_receipt_id text not null,due_key text not null,receipt_sha256 text not null check(receipt_sha256~'^[a-f0-9]{64}$'),
 archived_revision bigint not null,event_original jsonb not null,
 primary key(world_id,event_id),unique(world_id,idempotency_key),unique(world_id,due_key),
 foreign key(world_id,due_key) references private.season1_runtime_due_fact(world_id,due_key),
 foreign key(world_id,archived_revision) references private.season1_runtime_compact_fact(world_id,revision),
 check(event_original->>'status'='COMPLETED' and event_original->>'scheduledEventId'=event_id
 and event_original->>'idempotencyKey'=idempotency_key and event_original->>'priorityId'=priority_id and event_original->>'dueSimTime'=due_sim_time::text)
);
create index completed_archive_order on private.season1_runtime_completed_archive(world_id,due_sim_time desc,priority_id collate "C" desc,event_id collate "C" desc);
alter table private.season1_runtime_compact_fact enable row level security;
alter table private.season1_runtime_completed_archive enable row level security;
revoke all on private.season1_runtime_compact_fact,private.season1_runtime_completed_archive from public,anon,authenticated,service_role;
create trigger continuous_compact_fact_immutable before update or delete or truncate on private.season1_runtime_compact_fact for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger continuous_completed_archive_immutable before update or delete or truncate on private.season1_runtime_completed_archive for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Completed prefix remains a permanent global ordering/idempotency fence.
-- Independently verify every new scheduler registration against this archive.
create function private.continuous_archived_schedule_append_allowed(p_world text,p_event jsonb)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $fn$
declare f private.season1_runtime_completed_archive;
begin
 if coalesce(p_event->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,18})$'
  or coalesce(p_event->>'priorityId','') not in ('ORDER_PRIORITY_000','ORDER_PRIORITY_100','ORDER_PRIORITY_200')
  or coalesce(p_event->>'scheduledEventId','')!~'^[A-Z][A-Z0-9]*([_-][A-Z0-9]+)*$'
  or coalesce(p_event->>'idempotencyKey','')='' then return false;end if;
 if exists(select 1 from private.season1_runtime_completed_archive x where x.world_id=p_world
  and (x.event_id=p_event->>'scheduledEventId' or x.idempotency_key=p_event->>'idempotencyKey')) then return false;end if;
 select * into f from private.season1_runtime_completed_archive x where x.world_id=p_world
 order by due_sim_time desc,priority_id collate "C" desc,event_id collate "C" desc limit 1;
 if not found then return true;end if;
 return ((p_event->>'dueSimTime')::numeric,(p_event->>'priorityId') collate "C",(p_event->>'scheduledEventId') collate "C")
  > (f.due_sim_time::numeric,f.priority_id collate "C",f.event_id collate "C");
end $fn$;
revoke all on function private.continuous_archived_schedule_append_allowed(text,jsonb) from public,anon,authenticated,service_role;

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
   union all select revision from private.season1_runtime_schedule_fact where world_id=p_world and revision=h.revision
   union all select revision from private.season1_runtime_compact_fact where world_id=p_world and revision=h.revision)x;
  if n<>1 then raise exception 'CLOCK_CHECKPOINT_FACT_CARDINALITY';end if;
  select * into strict f from (
   select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_clock_advance_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_due_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_schedule_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_compact_fact where world_id=p_world and revision=h.revision)x;
  if (f.start_receipt_id,f.fact_sha256,f.scheduler_sha256,f.observed_at,f.sim_time)
   is distinct from (s.receipt_id,h.fact_sha256,h.scheduler_sha256,h.observed_at,h.sim_time) then raise exception 'CLOCK_CHECKPOINT_LINEAGE';end if;
 end if;
 return jsonb_build_object('startReceiptId',s.receipt_id,'revision',h.revision::text,'observedAt',to_char(h.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'simTime',h.sim_time::text,'schedulerBytes',h.scheduler_bytes,'schedulerSha256',h.scheduler_sha256,'factSha256',h.fact_sha256);
end $fn$;

-- Remove 64 verified completed events per turn, retaining a small hot head.
-- Original due and receipt rows remain, with a compact lineage fact. No
-- caller-controlled event IDs, limits, timestamps or alternative source.
create function world_v2.compact_completed_continuous_schedule(p_world text,p_registration text,p_revision bigint,p_fact text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO,YMD' as $fn$
declare a jsonb;h jsonb;events jsonb;ev jsonb;selected jsonb:='[]'::jsonb;retained jsonb;removed jsonb:='[]'::jsonb;
 l private.season1_runtime_due_link;d private.season1_runtime_due_fact;
 sim bigint;rev bigint;observed timestamptz;next_bytes text;next_hash text;fact_text text;fact_hash text;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 if not found then raise exception 'COMPACTION_BINDING_REQUIRED' using errcode='55000';end if;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact then raise exception 'COMPACTION_CHECKPOINT_CHANGED' using errcode='40001';end if;
 events:=(h->>'schedulerBytes')::jsonb->'scheduledEvents';sim:=(h->>'simTime')::bigint;
 if jsonb_typeof(events) is distinct from 'array' then raise exception 'COMPACTION_SCHEDULER_INVALID';end if;
 if (select count(*) from jsonb_array_elements(events)x where x->>'status'='COMPLETED')<64 then return jsonb_build_object('state','CURRENT');end if;
 for ev in select x from jsonb_array_elements(events)x
  order by (x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C" limit 64 loop
  if ev->>'status' is distinct from 'COMPLETED' or (ev->>'dueSimTime')::numeric>sim
   or private.continuous_archived_schedule_append_allowed(p_world,ev) is not true
   then raise exception 'COMPACTION_COMPLETED_PREFIX_REQUIRED';end if;
  select * into strict l from private.season1_runtime_due_link x where world_id=p_world and event_id=ev->>'scheduledEventId';
  select * into strict d from private.season1_runtime_due_fact x where world_id=p_world and due_key=l.due_key;
  if l.start_receipt_id is distinct from h->>'startReceiptId' or d.start_receipt_id is distinct from h->>'startReceiptId'
   or (l.event_original-'status') is distinct from (ev-'status') or d.revision>p_revision
   or d.sim_time<(ev->>'dueSimTime')::numeric or d.receipt_sha256!~'^[a-f0-9]{64}$'
   then raise exception 'COMPACTION_DUE_ORIGINAL_REQUIRED';end if;
  selected:=selected||jsonb_build_array(ev);
  removed:=removed||jsonb_build_array(jsonb_build_object('eventId',ev->>'scheduledEventId','dueKey',l.due_key,'receiptSha256',d.receipt_sha256));
 end loop;
 if jsonb_array_length(selected)<>64 or p_revision=9223372036854775807 then raise exception 'COMPACTION_CAPACITY';end if;
 select coalesce(jsonb_agg(x order by (x->>'scheduledEventId') collate "C"),'[]'::jsonb) into retained from jsonb_array_elements(events)x
 where not exists(select 1 from jsonb_array_elements(selected)y where y->>'scheduledEventId'=x->>'scheduledEventId');
 if jsonb_array_length(events)-jsonb_array_length(retained)<>64 then raise exception 'COMPACTION_EXACT_REMOVAL_REQUIRED';end if;
 rev:=p_revision+1;observed:=(h->>'observedAt')::timestamptz;
 next_bytes:=world_v2.canonical_json(jsonb_set((h->>'schedulerBytes')::jsonb,'{scheduledEvents}',retained,false));
 next_hash:=encode(sha256(convert_to(next_bytes,'UTF8')),'hex');
 fact_text:=jsonb_build_array('season1-completed-prefix-archive-v1',p_world,h->>'startReceiptId',rev::text,p_fact,h->>'observedAt',sim::text,removed,next_hash)::text;
 fact_hash:=encode(sha256(convert_to(fact_text,'UTF8')),'hex');
 insert into private.season1_runtime_compact_fact values(p_world,rev,h->>'startReceiptId',p_fact,observed,sim,next_hash,removed,fact_text,fact_hash);
 insert into private.season1_runtime_completed_archive
 select p_world,x->>'scheduledEventId',x->>'idempotencyKey',(x->>'dueSimTime')::bigint,x->>'priorityId',h->>'startReceiptId',l2.due_key,d2.receipt_sha256,rev,x
 from jsonb_array_elements(selected)x join private.season1_runtime_due_link l2 on l2.world_id=p_world and l2.event_id=x->>'scheduledEventId'
 join private.season1_runtime_due_fact d2 on d2.world_id=p_world and d2.due_key=l2.due_key;
 update private.season1_runtime_clock_head set revision=rev,scheduler_bytes=next_bytes,scheduler_sha256=next_hash,fact_sha256=fact_hash
 where world_id=p_world and revision=p_revision and fact_sha256=p_fact;
 if not found then raise exception 'COMPACTION_CHECKPOINT_CHANGED' using errcode='40001';end if;
 return jsonb_build_object('state','COMPACTED','archived',removed,'checkpoint',private.season1_runtime_clock_current(p_world));
end $fn$;
revoke all on function world_v2.compact_completed_continuous_schedule(text,text,bigint,text) from public,anon,authenticated,service_role;

-- Replace the current additional-family registrar solely to add the archived
-- prefix check; normal independently reviewed installation order is required.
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
 if private.continuous_archived_schedule_append_allowed(p_world,event) is not true then raise exception 'CONTINUOUS_ARCHIVED_SCHEDULE_PREFIX_CONFLICT' using errcode='55000';end if;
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


commit;
