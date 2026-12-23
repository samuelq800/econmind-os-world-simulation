-- Review-only: persist a single due-key/command link and complete only after
-- the real automatic publisher and immutable authoritative COMMITTED receipt.
-- This does not invent a generic economy publisher or grant worker authority.
begin;
create table private.season1_runtime_due_link (
 world_id text not null references private.season1_runtime_clock_start,
 start_receipt_id text not null,
 due_key text not null check(due_key~'^[a-f0-9]{64}$'),
 event_id text not null, event_original jsonb not null,
 command_id text not null, command_fingerprint text not null check(command_fingerprint~'^sha256:[a-f0-9]{64}$'),
 primary key(world_id,event_id),unique(world_id,due_key),unique(world_id,command_id),
 foreign key(world_id,command_id,command_fingerprint) references world_v2.command_submission(world_id,command_id,command_fingerprint)
);
create table private.season1_runtime_due_fact (
 world_id text not null references private.season1_runtime_clock_start,
 revision bigint not null check(revision>0),
 start_receipt_id text not null,
 predecessor_sha256 text not null check(predecessor_sha256~'^[a-f0-9]{64}$'),
 observed_at timestamptz not null,sim_time bigint not null check(sim_time>=0),
 scheduler_sha256 text not null check(scheduler_sha256~'^[a-f0-9]{64}$'),
 due_key text not null,receipt_sha256 text not null check(receipt_sha256~'^[a-f0-9]{64}$'),
 fact_original text not null,fact_sha256 text not null check(fact_sha256=encode(sha256(convert_to(fact_original,'UTF8')),'hex')),
 primary key(world_id,revision),unique(world_id,fact_sha256),unique(world_id,due_key),
 foreign key(world_id,due_key) references private.season1_runtime_due_link(world_id,due_key)
);
alter table private.season1_runtime_due_link enable row level security;
alter table private.season1_runtime_due_fact enable row level security;
revoke all on private.season1_runtime_due_link,private.season1_runtime_due_fact from public,anon,authenticated,service_role;
create trigger season1_due_link_immutable before update or delete or truncate on private.season1_runtime_due_link for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger season1_due_fact_immutable before update or delete or truncate on private.season1_runtime_due_fact for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Extend head validation to accept exactly one of the two immutable fact types.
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
   union all select revision from private.season1_runtime_due_fact where world_id=p_world and revision=h.revision)x;
  if n<>1 then raise exception 'CLOCK_CHECKPOINT_FACT_CARDINALITY';end if;
  select * into strict f from (
   select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_clock_advance_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_due_fact where world_id=p_world and revision=h.revision)x;
  if (f.start_receipt_id,f.fact_sha256,f.scheduler_sha256,f.observed_at,f.sim_time)
   is distinct from (s.receipt_id,h.fact_sha256,h.scheduler_sha256,h.observed_at,h.sim_time) then raise exception 'CLOCK_CHECKPOINT_LINEAGE';end if;
 end if;
 return jsonb_build_object('startReceiptId',s.receipt_id,'revision',h.revision::text,'observedAt',to_char(h.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'simTime',h.sim_time::text,'schedulerBytes',h.scheduler_bytes,'schedulerSha256',h.scheduler_sha256,'factSha256',h.fact_sha256);
end $fn$;

-- Actual earliest scheduler item, stable identity independent of clock tick or
-- revision. World Core V2 priority registry is pinned to 000,100,200.
-- Domain owner must atomically stage/read its exact canonical command under the
-- passed original and stable key. No supplied command ID/receipt is trusted.
-- The owner adapter must itself prove actual economic original and scope;
-- no adapter is currently installed. A missing/unknown mapping stays HOLD.
create function world_v2.process_continuous_due_head(p_world text,p_registration text,p_revision bigint,p_fact_sha text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO,YMD' as $fn$
declare a jsonb;h jsonb;events jsonb;e jsonb; event_id_text text;idx integer;key text;actual jsonb;
 link private.season1_runtime_due_link; c world_v2.command_submission; q world_v2.command_queue; r world_v2.command_receipt;
 next_bytes text; next_hash text; original text; fact text; receipt_hash text; rev bigint; observed timestamptz; sim bigint; first_id text;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 if not found then raise exception 'DUE_BINDING_REQUIRED' using errcode='55000';end if;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode' is distinct from 'RUNNING' then raise exception 'DUE_OWNER_REQUIRED' using errcode='42501';end if;
 h:=private.season1_runtime_clock_current(p_world);
 if h is null or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact_sha
  then raise exception 'DUE_CHECKPOINT_CHANGED' using errcode='40001';end if;
 events:=(h->>'schedulerBytes')::jsonb->'scheduledEvents';sim:=(h->>'simTime')::bigint;
 if jsonb_typeof(events) is distinct from 'array' or exists(select 1 from jsonb_array_elements(events)x where
   coalesce(x->>'status','') not in ('PENDING','COMPLETED') or coalesce(x->>'priorityId','') not in ('ORDER_PRIORITY_000','ORDER_PRIORITY_100','ORDER_PRIORITY_200')
   or coalesce(x->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,18})$' or coalesce(x->>'scheduledEventId','')!~'^[A-Z][A-Z0-9_-]{0,255}$')
  then raise exception 'DUE_SCHEDULER_SCHEMA';end if;
 select x.value,(x.ordinality-1)::int into e,idx from jsonb_array_elements(events) with ordinality x(value,ordinality)
 where x.value->>'status'='PENDING' and (x.value->>'dueSimTime')::numeric<=sim
 order by (x.value->>'dueSimTime')::numeric,(x.value->>'priorityId') collate "C",(x.value->>'scheduledEventId') collate "C" limit 1;
 if not found then
  if exists(select 1 from world_v2.command_queue x where x.world_id=p_world and x.authority_kind='VERSIONED_AUTOMATIC' and x.queue_state<>'FINALIZED' and x.available_at_sim_time<=sim) then return jsonb_build_object('state','HOLD');end if;
  return jsonb_build_object('state','CURRENT');
 end if;
 event_id_text:=e->>'scheduledEventId';
 key:=encode(sha256(convert_to(jsonb_build_array('season1-due-v1',p_world,h->>'startReceiptId',e-'status')::text,'UTF8')),'hex');
 select * into link from private.season1_runtime_due_link x where x.world_id=p_world and x.event_id=event_id_text for update;
 if not found then
  if to_regprocedure('world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)') is null then return jsonb_build_object('state','HOLD');end if;
  execute 'select world_v2.stage_continuous_due_intent($1,$2,$3,$4,$5)' into actual using p_world,p_registration,key,e,h->>'startReceiptId';
  if actual is null then return jsonb_build_object('state','HOLD','needsPublication',true);end if;
  if actual->>'dueKey' is distinct from key or actual->>'commandId' is null or actual->>'commandFingerprint' is null then raise exception 'DUE_OWNER_MAPPING_INVALID';end if;
  insert into private.season1_runtime_due_link values(p_world,h->>'startReceiptId',key,event_id_text,e,actual->>'commandId',actual->>'commandFingerprint') returning * into link;
 end if;
 if (link.start_receipt_id,link.due_key,link.event_original) is distinct from (h->>'startReceiptId',key,e) then raise exception 'DUE_STABLE_INTENT_CONFLICT';end if;
 select * into strict c from world_v2.command_submission x where x.world_id=p_world and x.command_id=link.command_id;
 select * into strict q from world_v2.command_queue x where x.world_id=p_world and x.command_id=link.command_id for update;
 if c.command_fingerprint<>link.command_fingerprint or q.authority_kind<>'VERSIONED_AUTOMATIC' or q.available_at_sim_time::numeric<(e->>'dueSimTime')::numeric or q.available_at_sim_time>sim or q.available_at_sim_time<>c.sim_time
  or q.priority_rank<>(right(e->>'priorityId',3))::int then raise exception 'DUE_COMMAND_SCOPE_INVALID';end if;
 select * into r from world_v2.command_receipt x where x.world_id=p_world and x.command_id=link.command_id;
 if not found then
  if q.queue_state<>'PENDING' then return jsonb_build_object('state','HOLD');end if;
  select x.command_id into first_id from world_v2.command_queue x where x.world_id=p_world and x.queue_state<>'FINALIZED' and x.available_at_sim_time<=sim
  order by x.available_at_sim_time,x.priority_rank,x.command_id collate "C" limit 1;
  if first_id is distinct from link.command_id then return jsonb_build_object('state','HOLD');end if;
  return jsonb_build_object('state','BACKLOG','dueKey',key,'commandId',link.command_id);
 end if;
 if r.outcome<>'COMMITTED' or q.queue_state<>'FINALIZED' or r.command_fingerprint<>link.command_fingerprint
  or jsonb_array_length(r.event_ids)<1 or r.sim_time>sim or r.sim_time::numeric<(e->>'dueSimTime')::numeric
  then return jsonb_build_object('state','HOLD');end if;
 -- Authoritative receipt trigger already enforces exact immutable causation.
 -- Recheck the actual event originals before durable scheduler completion.
 if (select count(*) from world_v2.authoritative_event x where x.world_id=p_world and x.causation_command_id=link.command_id
      and x.world_version=r.world_version_after and x.event_id in (select jsonb_array_elements_text(r.event_ids)))<>jsonb_array_length(r.event_ids)
  then raise exception 'DUE_RECEIPT_EVENT_MISMATCH';end if;
 if p_revision=9223372036854775807 then raise exception 'CLOCK_CAPACITY';end if;
 rev:=p_revision+1;observed:=(h->>'observedAt')::timestamptz;
 next_bytes:=world_v2.canonical_json(jsonb_set((h->>'schedulerBytes')::jsonb,array['scheduledEvents',idx::text,'status'],'"COMPLETED"'::jsonb,false));
 next_hash:=encode(sha256(convert_to(next_bytes,'UTF8')),'hex');
 receipt_hash:=encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex');
 original:=jsonb_build_array('season1-due-committed-v1',p_world,h->>'startReceiptId',rev::text,p_fact_sha,key,link.command_id,receipt_hash,h->>'observedAt',sim::text,next_hash)::text;
 fact:=encode(sha256(convert_to(original,'UTF8')),'hex');
 insert into private.season1_runtime_due_fact values(p_world,rev,h->>'startReceiptId',p_fact_sha,observed,sim,next_hash,key,receipt_hash,original,fact);
 update private.season1_runtime_clock_head set revision=rev,scheduler_bytes=next_bytes,scheduler_sha256=next_hash,fact_sha256=fact
 where world_id=p_world and revision=p_revision and fact_sha256=p_fact_sha;
 if not found then raise exception 'DUE_CHECKPOINT_CHANGED' using errcode='40001';end if;
 -- One completion per turn; next scheduler head requires fresh observation,
 -- never infer that economic queue is now empty.
 return jsonb_build_object('state','HOLD','completedDueKey',key,'checkpoint',private.season1_runtime_clock_current(p_world));
end $fn$;
revoke all on function world_v2.process_continuous_due_head(text,text,bigint,text) from public,anon,authenticated,service_role;
commit;
