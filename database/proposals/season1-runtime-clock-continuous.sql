-- REVIEW ONLY: depends on season1-runtime-clock-start.sql and ACTUAL
-- CONTINUOUS execution owner. PREOPEN #262's lease is not that owner.
-- No credentials, LOGIN, production grant, auto-start, seats or queue writes.
begin;

-- Keep one bounded scheduler snapshot and compact immutable facts, not a
-- 262-KiB scheduler duplicate per tick. World start receipt is never changed.
create table private.season1_runtime_clock_head (
  world_id text primary key references private.season1_runtime_clock_start(world_id),
  start_receipt_id text not null,
  revision bigint not null check(revision>=0),
  observed_at timestamptz not null,
  sim_time bigint not null check(sim_time>=0),
  scheduler_bytes text not null check(octet_length(scheduler_bytes) between 1 and 262144),
  scheduler_sha256 text not null check(scheduler_sha256=encode(sha256(convert_to(scheduler_bytes,'UTF8')),'hex')),
  fact_sha256 text not null check(fact_sha256 ~ '^[a-f0-9]{64}$'),
  check(scheduler_bytes::jsonb->>'seasonStatus'='RUNNING'),
  check(scheduler_bytes::jsonb->'clock'->>'simTime'=sim_time::text)
);
create table private.season1_runtime_clock_advance_fact (
  world_id text not null references private.season1_runtime_clock_start(world_id),
  revision bigint not null check(revision>0),
  start_receipt_id text not null,
  predecessor_sha256 text not null check(predecessor_sha256 ~ '^[a-f0-9]{64}$'),
  observed_at timestamptz not null,
  active_real_ms bigint not null check(active_real_ms>0),
  sim_time bigint not null check(sim_time>0),
  scheduler_sha256 text not null check(scheduler_sha256 ~ '^[a-f0-9]{64}$'),
  fact_original text not null,
  fact_sha256 text not null check(fact_sha256=encode(sha256(convert_to(fact_original,'UTF8')),'hex')),
  primary key(world_id,revision),unique(world_id,fact_sha256)
);
alter table private.season1_runtime_clock_head enable row level security;
alter table private.season1_runtime_clock_advance_fact enable row level security;
revoke all on private.season1_runtime_clock_head,private.season1_runtime_clock_advance_fact from public,anon,authenticated,service_role;
create trigger season1_clock_facts_immutable before update or delete or truncate on private.season1_runtime_clock_advance_fact
for each statement execute function world_v2.reject_authoritative_history_mutation();

create function private.season1_runtime_clock_current(p_world text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare s private.season1_runtime_clock_start%rowtype; h private.season1_runtime_clock_head%rowtype; f private.season1_runtime_clock_advance_fact%rowtype;
begin
  select * into s from private.season1_runtime_clock_start where world_id=p_world;
  if not found then return null; end if;
  select * into h from private.season1_runtime_clock_head where world_id=p_world;
  if not found then
    return jsonb_build_object('startReceiptId',s.receipt_id,'revision','0','observedAt',to_char(s.anchor_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'simTime','0','schedulerBytes',s.scheduler_bytes,'schedulerSha256',s.scheduler_sha256,'factSha256',s.receipt_sha256);
  end if;
  if h.start_receipt_id<>s.receipt_id or h.observed_at<s.anchor_real then raise exception 'CLOCK_START_LINEAGE'; end if;
  if h.revision=0 then
    if h.fact_sha256<>s.receipt_sha256 or h.scheduler_sha256<>s.scheduler_sha256 or h.observed_at<>s.anchor_real or h.sim_time<>0
      then raise exception 'CLOCK_START_LINEAGE'; end if;
  else
    select * into strict f from private.season1_runtime_clock_advance_fact where world_id=p_world and revision=h.revision;
    if f.start_receipt_id<>s.receipt_id or f.fact_sha256<>h.fact_sha256 or f.scheduler_sha256<>h.scheduler_sha256
      or f.observed_at<>h.observed_at or f.sim_time<>h.sim_time then raise exception 'CLOCK_CHECKPOINT_LINEAGE'; end if;
  end if;
  return jsonb_build_object('startReceiptId',s.receipt_id,'revision',h.revision::text,'observedAt',to_char(h.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'simTime',h.sim_time::text,'schedulerBytes',h.scheduler_bytes,'schedulerSha256',h.scheduler_sha256,'factSha256',h.fact_sha256);
end $fn$;
revoke all on function private.season1_runtime_clock_current(text) from public,anon,authenticated,service_role;

-- A restarted *authorized* successor reads the same committed revision, never
-- supplies a replacement start origin, and cannot rewind/cross an unapproved gap.
create function world_v2.read_season1_runtime_clock_checkpoint(p_world text,p_registration_ref text)
returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare a jsonb; h jsonb;
begin
  a:=private.season1_continuous_owner(p_world,p_registration_ref,'READ_CLOCK',false);
  h:=private.season1_runtime_clock_current(p_world);
  if a is null or a->>'mode' is distinct from 'RUNNING' or h is null
     or a->>'startReceiptId' is distinct from h->>'startReceiptId'
  then raise exception 'CONTINUOUS_CLOCK_READ_AUTHORITY' using errcode='42501'; end if;
  return h;
end $fn$;
revoke all on function world_v2.read_season1_runtime_clock_checkpoint(text,text) from public,anon,authenticated,service_role;

create function world_v2.advance_season1_runtime_clock(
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
revoke all on function world_v2.advance_season1_runtime_clock(text,text,bigint,text) from public,anon,authenticated,service_role;
commit;
