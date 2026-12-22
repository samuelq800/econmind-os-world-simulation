-- Source-only review after registered continuous owner, additional scheduler,
-- completed-prefix archive and protected compact rent source. Adds immutable
-- genesis-derived schedule facts to the EXISTING clock journal. No role/grant,
-- source publication, economic write, production activation or launch.
begin;
create table private.season1_runtime_rent_schedule_fact(
 world_id text not null references private.season1_runtime_clock_start,
 revision bigint not null check(revision>0),start_receipt_id text not null,
 predecessor_sha256 text not null check(predecessor_sha256~'^[a-f0-9]{64}$'),
 observed_at timestamptz not null,sim_time bigint not null check(sim_time>=0),
 scheduler_sha256 text not null check(scheduler_sha256~'^[a-f0-9]{64}$'),
 manifest_sha256 text not null check(manifest_sha256~'^[a-f0-9]{64}$'),
 due_sim_time bigint not null check(due_sim_time>=sim_time),
 events_original jsonb not null check(jsonb_typeof(events_original)='array' and jsonb_array_length(events_original) between 1 and 244),
 fact_original text not null,fact_sha256 text not null check(fact_sha256=encode(sha256(convert_to(fact_original,'UTF8')),'hex')),
 primary key(world_id,revision),unique(world_id,fact_sha256)
);
create table private.season1_runtime_rent_schedule_event(
 world_id text not null,revision bigint not null,event_id text not null,
 idempotency_key text not null,event_original jsonb not null,
 primary key(world_id,event_id),unique(world_id,idempotency_key),
 foreign key(world_id,revision) references private.season1_runtime_rent_schedule_fact(world_id,revision),
 check(event_id=idempotency_key and event_id~'^BENEFICIAL_RENT_[A-F0-9]{48}$')
);
alter table private.season1_runtime_rent_schedule_fact enable row level security;
alter table private.season1_runtime_rent_schedule_event enable row level security;
revoke all on private.season1_runtime_rent_schedule_fact,private.season1_runtime_rent_schedule_event from public,anon,authenticated,service_role;
create trigger rent_schedule_fact_immutable before update or delete or truncate on private.season1_runtime_rent_schedule_fact for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger rent_schedule_event_immutable before update or delete or truncate on private.season1_runtime_rent_schedule_event for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Include the new typed fact without weakening any of the previously reviewed
-- advance, receipt, command-derived schedule or verified compaction lineages.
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
   union all select revision from private.season1_runtime_compact_fact where world_id=p_world and revision=h.revision
   union all select revision from private.season1_runtime_rent_schedule_fact where world_id=p_world and revision=h.revision)x;
  if n<>1 then raise exception 'CLOCK_CHECKPOINT_FACT_CARDINALITY';end if;
  select * into strict f from (
   select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_clock_advance_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_due_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_schedule_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_compact_fact where world_id=p_world and revision=h.revision
   union all select start_receipt_id,fact_sha256,scheduler_sha256,observed_at,sim_time from private.season1_runtime_rent_schedule_fact where world_id=p_world and revision=h.revision)x;
  if (f.start_receipt_id,f.fact_sha256,f.scheduler_sha256,f.observed_at,f.sim_time)
   is distinct from (s.receipt_id,h.fact_sha256,h.scheduler_sha256,h.observed_at,h.sim_time) then raise exception 'CLOCK_CHECKPOINT_LINEAGE';end if;
 end if;
 return jsonb_build_object('startReceiptId',s.receipt_id,'revision',h.revision::text,'observedAt',to_char(h.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
   'simTime',h.sim_time::text,'schedulerBytes',h.scheduler_bytes,'schedulerSha256',h.scheduler_sha256,'factSha256',h.fact_sha256);
end $fn$;

-- Previous cohort must be entirely represented in the hot scheduler or have
-- immutable due/receipt proof. Archived completed events need not remain hot.
create function private.continuous_rent_cohort_state(p_world text,p_head jsonb)
returns text language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $fn$
declare rev bigint; f private.season1_runtime_rent_schedule_fact%rowtype; r record; ev jsonb; count_events integer; pending_count integer:=0; proof boolean;
begin
 select max(revision) into rev from private.season1_runtime_rent_schedule_fact where world_id=p_world;
 if rev is null then return 'FIRST';end if;
 select * into strict f from private.season1_runtime_rent_schedule_fact where world_id=p_world and revision=rev;
 if f.start_receipt_id is distinct from p_head->>'startReceiptId' or rev>(p_head->>'revision')::bigint then return 'INVALID';end if;
 select count(*) into count_events from private.season1_runtime_rent_schedule_event x where x.world_id=p_world and x.revision=rev;
 if count_events<>jsonb_array_length(f.events_original) then return 'INVALID';end if;
 for r in select * from private.season1_runtime_rent_schedule_event where world_id=p_world and revision=rev loop
  if not exists(select 1 from jsonb_array_elements(f.events_original)x where x=r.event_original) then return 'INVALID';end if;
  select x into ev from jsonb_array_elements((p_head->>'schedulerBytes')::jsonb->'scheduledEvents')x where x->>'scheduledEventId'=r.event_id;
  proof:=exists(select 1 from private.season1_runtime_due_link l join private.season1_runtime_due_fact d using(world_id,due_key)
   where l.world_id=p_world and l.event_id=r.event_id and (l.event_original-'status')=(r.event_original-'status')
   and d.start_receipt_id=f.start_receipt_id and d.sim_time>=f.due_sim_time and d.revision<= (p_head->>'revision')::bigint);
  if ev is not null and (ev-'status') is distinct from (r.event_original-'status') then return 'INVALID';end if;
  if ev->>'status'='PENDING' and not proof then pending_count:=pending_count+1;
  elsif (ev is null or ev->>'status'='COMPLETED') and proof then null;
  else return 'INVALID';end if;
 end loop;
 return case when pending_count>0 then 'PENDING' else 'COMPLETE' end;
end $fn$;
revoke all on function private.continuous_rent_cohort_state(text,jsonb) from public,anon,authenticated,service_role;

-- Clock cannot advance before the first cohort, or after all current rent due
-- work completed but before the next cohort is registered. Exhaustion is true
-- only when all contractual periods have immutable registration and completion.
create function private.assert_continuous_rent_schedule_ready(p_world text)
returns boolean language plpgsql stable security definer set search_path=pg_catalog,pg_temp as $fn$
declare h jsonb; status text; expected numeric; registered bigint; m text; n bigint;
begin
 h:=private.season1_runtime_clock_current(p_world);
 if h is null then return false;end if;
 select manifest_sha256 into m from world_v2.opening_beneficial_rent_manifest where world_id=p_world;
 if not found or world_v2.opening_beneficial_rent_compact_complete(p_world,m) is not true then return false;end if;
 status:=private.continuous_rent_cohort_state(p_world,h);
 if status='PENDING' then return true;end if;
 if status<>'COMPLETE' then return false;end if;
 select coalesce(sum((end_tick::numeric-start_tick)/period_ticks),0) into expected from world_v2.opening_beneficial_rent_lease_index where world_id=p_world;
 select count(*) into registered from private.season1_runtime_rent_schedule_event where world_id=p_world;
 if registered<>expected then return false;end if;
 select count(*) into n from private.season1_runtime_rent_schedule_event e join private.season1_runtime_due_link l
  on l.world_id=e.world_id and l.event_id=e.event_id and (l.event_original-'status')=(e.event_original-'status')
  join private.season1_runtime_due_fact d on d.world_id=l.world_id and d.due_key=l.due_key
 where e.world_id=p_world;
 return n=registered;
end $fn$;
revoke all on function private.assert_continuous_rent_schedule_ready(text) from public,anon,authenticated,service_role;

-- Extend the existing atomic registration barrier; no previous intent may
-- be bypassed to speed up the clock.
create or replace function private.assert_continuous_schedule_registration_clear(p_world text)
returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $fn$
 select not exists(select 1 from private.season1_runtime_schedule_intent i where i.world_id=p_world and not exists
  (select 1 from private.season1_runtime_schedule_fact f where f.world_id=i.world_id and f.schedule_command_id=i.schedule_command_id))
 and private.assert_continuous_rent_schedule_ready(p_world);
$fn$;

-- Register exactly the earliest actual next rent cohort (bounded at 244)
-- from immutable source/custody and paid journal, never caller supplied events.
-- The existing resident uses a repeatable-read transaction and must compare
-- the durable result with genuine Core scheduler state before advancing.
create function world_v2.register_next_continuous_rent_cohort(p_world text,p_registration text,p_revision bigint,p_fact text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO,YMD' as $fn$
declare a jsonb;h jsonb;t private.season1_continuous_ticket;m world_v2.opening_beneficial_rent_manifest%rowtype;
 st text; sim bigint; wv bigint; n integer; earliest numeric; cohort jsonb; ev jsonb; events jsonb;
 bytes text; hash text; original text; fhash text; rev bigint; observed timestamptz;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 if not found then raise exception 'RENT_SCHEDULE_BINDING_REQUIRED' using errcode='55000';end if;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact
 then raise exception 'RENT_SCHEDULE_CHECKPOINT_CHANGED' using errcode='40001';end if;
 st:=private.continuous_rent_cohort_state(p_world,h);
 if st='PENDING' then return jsonb_build_object('state','CURRENT');end if;
 if st not in('FIRST','COMPLETE') then raise exception 'RENT_PRIOR_COHORT_INVALID';end if;
 sim:=(h->>'simTime')::bigint;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 select * into strict m from world_v2.opening_beneficial_rent_manifest where world_id=p_world and seed_id=t.seed_id;
 if world_v2.opening_beneficial_rent_compact_complete(p_world,m.manifest_sha256) is not true then raise exception 'RENT_SCHEDULE_SOURCE_INCOMPLETE';end if;
 select world_version into strict wv from world_v2.world_head where world_id=p_world for share;
 select count(*) into n from world_v2.opening_beneficial_rent_lease_index l
 join world_v2.opening_beneficial_rent_country_index c on c.world_id=l.world_id and c.country_id=l.country_id and c.receipt_fingerprint=l.receipt_fingerprint
 join world_v2.postwar_beneficial_rent_source s on s.world_id=l.world_id and s.country_id=l.country_id
  and s.receipt_fingerprint=l.receipt_fingerprint and s.source_id=c.source_id and s.source_payload_hash=c.source_payload_hash
  and s.seed_fingerprint=t.seed_fingerprint and s.admission_ref=t.admission_ref
 where l.world_id=p_world and not exists(select 1 from world_v2.postwar_beneficial_rent_revocation x where x.world_id=s.world_id and x.registration_ref=s.registration_ref);
 if n<>m.lease_count then raise exception 'RENT_SCHEDULE_CUSTODY_INCOMPLETE';end if;
 with candidates as materialized (
 select l.lease_id,l.receipt_fingerprint,p.paid_period_count,
  l.start_tick::numeric+(p.paid_period_count::numeric+1)*l.period_ticks::numeric due,
  'BENEFICIAL_RENT_'||upper(substr(encode(sha256(convert_to('SHA-256'||chr(10)||world_v2.canonical_json(jsonb_build_object(
  'leaseId',l.lease_id,'periodIndex',p.paid_period_count::text,'receipt',l.receipt_fingerprint)),'UTF8')),'hex'),1,48)) key
 from world_v2.read_beneficial_rent_paid_frontier(p_world,m.manifest_sha256,sim,wv)p
 join world_v2.opening_beneficial_rent_lease_index l on l.world_id=p_world and l.country_id=p.country_id and l.lease_id=p.lease_id and l.receipt_fingerprint=p.genesis_receipt_fingerprint
 where l.start_tick::numeric+(p.paid_period_count::numeric+1)*l.period_ticks::numeric<=l.end_tick
 ), first as (select min(due) due from candidates)
 select f.due,jsonb_agg(jsonb_build_object('eventType','BENEFICIAL_HOUSING_RENT_DUE_V1','status','PENDING','priorityId','ORDER_PRIORITY_000',
  'dueSimTime',c.due::bigint::text,'scheduledEventId',c.key,'idempotencyKey',c.key) order by c.key collate "C") filter(where c.key is not null)
 into earliest,cohort from first f left join candidates c on c.due=f.due group by f.due;
 if earliest is null then
  if private.assert_continuous_rent_schedule_ready(p_world) is not true then raise exception 'RENT_SCHEDULE_EXHAUSTION_UNVERIFIED';end if;
  return jsonb_build_object('state','CURRENT');
 end if;
 if earliest<sim or jsonb_array_length(cohort) not between 1 and 244 then raise exception 'RENT_SCHEDULE_LATE_OR_CAPACITY';end if;
 events:=(h->>'schedulerBytes')::jsonb->'scheduledEvents';
 if jsonb_typeof(events) is distinct from 'array' or p_revision=9223372036854775807 then raise exception 'RENT_SCHEDULE_CLOCK_CAPACITY';end if;
 for ev in select value from jsonb_array_elements(cohort) loop
  if private.continuous_archived_schedule_append_allowed(p_world,ev) is not true or
   exists(select 1 from private.season1_runtime_rent_schedule_event x where x.world_id=p_world and (x.event_id=ev->>'scheduledEventId' or x.idempotency_key=ev->>'idempotencyKey')) or
   exists(select 1 from jsonb_array_elements(events)x where x->>'scheduledEventId'=ev->>'scheduledEventId' or x->>'idempotencyKey'=ev->>'idempotencyKey') or
   exists(select 1 from jsonb_array_elements(events)x where x->>'status'='COMPLETED' and
    ((x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C")>
    ((ev->>'dueSimTime')::numeric,(ev->>'priorityId') collate "C",(ev->>'scheduledEventId') collate "C"))
  then raise exception 'RENT_SCHEDULE_DUPLICATE_OR_COMPLETED_PREFIX';end if;
 end loop;
 select jsonb_agg(x order by (x->>'scheduledEventId') collate "C") into events from jsonb_array_elements(events||cohort)x;
 bytes:=world_v2.canonical_json(jsonb_set((h->>'schedulerBytes')::jsonb,'{scheduledEvents}',events,false));
 if octet_length(bytes)>262144 then raise exception 'RENT_SCHEDULE_CLOCK_CAPACITY';end if;
 hash:=encode(sha256(convert_to(bytes,'UTF8')),'hex');rev:=p_revision+1;observed:=(h->>'observedAt')::timestamptz;
 original:=jsonb_build_array('season1-rent-cohort-registered-v1',p_world,h->>'startReceiptId',rev::text,p_fact,m.manifest_sha256,earliest::bigint::text,cohort,h->>'observedAt',sim::text,hash)::text;
 fhash:=encode(sha256(convert_to(original,'UTF8')),'hex');
 insert into private.season1_runtime_rent_schedule_fact values(p_world,rev,h->>'startReceiptId',p_fact,observed,sim,hash,m.manifest_sha256,earliest::bigint,cohort,original,fhash);
 insert into private.season1_runtime_rent_schedule_event select p_world,rev,x->>'scheduledEventId',x->>'idempotencyKey',x from jsonb_array_elements(cohort)x;
 insert into private.season1_runtime_clock_head values(p_world,h->>'startReceiptId',rev,observed,sim,bytes,hash,fhash)
 on conflict(world_id) do update set revision=excluded.revision,scheduler_bytes=excluded.scheduler_bytes,scheduler_sha256=excluded.scheduler_sha256,fact_sha256=excluded.fact_sha256
 where private.season1_runtime_clock_head.revision=p_revision and private.season1_runtime_clock_head.fact_sha256=p_fact;
 if not found then raise exception 'RENT_SCHEDULE_CHECKPOINT_CHANGED' using errcode='40001';end if;
 return jsonb_build_object('state','REGISTERED','events',cohort,'checkpoint',private.season1_runtime_clock_current(p_world));
end $fn$;
revoke all on function world_v2.register_next_continuous_rent_cohort(text,text,bigint,text) from public,anon,authenticated,service_role;
commit;
