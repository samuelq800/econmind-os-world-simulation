-- CANDIDATE: install only after the exact two-admin OS guard, A's import,
-- real admission/registration/renewal and core clock adoption have been reviewed.
-- No rows seeded, no login/approval service created, no player/seat/queue writes.
begin;

create table private.season1_runtime_clock_binding (
  world_id text primary key check(world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1'),
  seed_fingerprint text not null check(seed_fingerprint='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'),
  registration_ref text not null,
  registration_sha256 text not null check(registration_sha256 ~ '^[a-f0-9]{64}$'),
  admission_ref text not null,
  worker_id text not null,
  fence bigint not null check(fence=1),
  candidate_sha256 text not null check(candidate_sha256 ~ '^[a-f0-9]{64}$'),
  opening_batch_id text not null,
  -- Exact digest of the OTHER existing admin's actual read-only evidence,
  -- pinned by the reviewed deployment. This is not a self-issued receipt.
  independent_readback_sha256 text not null check(independent_readback_sha256 ~ '^[a-f0-9]{64}$' and independent_readback_sha256 !~ '^0+$'),
  capacity_sha256 text not null check(capacity_sha256 ~ '^[a-f0-9]{64}$'),
  preopen_scheduler text not null check(octet_length(preopen_scheduler) between 1 and 262144),
  running_scheduler text not null check(octet_length(running_scheduler) between 1 and 262144),
  check(preopen_scheduler::jsonb->>'seasonStatus'='PREOPEN'),
  check(preopen_scheduler::jsonb->'clock'->>'simTime'='0'),
  check(preopen_scheduler::jsonb->'clock'->>'clockVersion'='SIMULATION_CLOCK_V1'),
  check(running_scheduler::jsonb=preopen_scheduler::jsonb || '{"seasonStatus":"RUNNING"}'::jsonb)
);
create table private.season1_runtime_clock_start (
  world_id text primary key references private.season1_runtime_clock_binding(world_id),
  receipt_id text not null unique,
  receipt_sha256 text not null check(receipt_sha256 ~ '^[a-f0-9]{64}$'),
  receipt_original text not null check(receipt_sha256=encode(sha256(convert_to(receipt_original,'UTF8')),'hex')),
  idempotency_key text not null unique,
  readiness_version text not null,
  operator_id uuid not null,
  anchor_real timestamptz not null,
  scheduler_bytes text not null,
  scheduler_sha256 text not null check(scheduler_sha256=encode(sha256(convert_to(scheduler_bytes,'UTF8')),'hex'))
);
alter table private.season1_runtime_clock_binding enable row level security;
alter table private.season1_runtime_clock_start enable row level security;
revoke all on private.season1_runtime_clock_binding,private.season1_runtime_clock_start from public,anon,authenticated,service_role;
-- Existing postgres-owned release authority alone can adopt a binding. Never
-- expose an authenticated binding writer; do not insert a hypothetical row.
create trigger season1_clock_binding_immutable before update or delete on private.season1_runtime_clock_binding
for each row execute function world_v2.reject_authoritative_history_mutation();
create trigger season1_clock_binding_no_truncate before truncate on private.season1_runtime_clock_binding
for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger season1_start_immutable before update or delete on private.season1_runtime_clock_start
for each row execute function world_v2.reject_authoritative_history_mutation();
create trigger season1_start_no_truncate before truncate on private.season1_runtime_clock_start
for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Exact contract owned by the future CONTINUOUS host. No implementation is
-- supplied by PREOPEN, MANUAL_FINITE, an OS decision or an authenticated user.
-- The provider must verify its live dedicated writer, immutable registration,
-- B handoff, fencing, current authority, independent originals, and retain
-- its locks for START/ADVANCE. No grant to the browser.
create function private.season1_continuous_owner(p_world text,p_registration text,p_operation text,p_lock boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare a jsonb;
begin
  if to_regprocedure('world_v2.season1_continuous_execution_authority(text,text,text,boolean)') is null
    or to_regprocedure('world_v2.commit_continuous_season1_start(text,text,text)') is null
    then return null; end if;
  execute 'select world_v2.season1_continuous_execution_authority($1,$2,$3,$4)'
    into a using p_world,p_registration,p_operation,p_lock;
  if jsonb_typeof(a) is distinct from 'object'
    or a->>'worldId' is distinct from p_world
    or a->>'registrationRef' is distinct from p_registration
    or coalesce(a->>'registrationSha256','') !~ '^[a-f0-9]{64}$'
    or coalesce(a->>'holderId','') !~ '^[A-Z][A-Z0-9_-]{0,255}$'
    or coalesce(a->>'fencingToken','') !~ '^[1-9][0-9]{0,18}$'
    or coalesce(a->>'controlRevision','') !~ '^(0|[1-9][0-9]{0,18})$'
    or (a->>'validFrom')::timestamptz > clock_timestamp()
    or (a->>'validUntil')::timestamptz <= clock_timestamp()
    or a->>'validFrom' is null or a->>'validUntil' is null
    or a->'consumerBound' is distinct from 'true'::jsonb
    or a->'clockWriterBound' is distinct from 'true'::jsonb
    or a->'restartSafe' is distinct from 'true'::jsonb
    or coalesce(a->>'mode','') not in ('PREOPEN','RUNNING')
    then return null; end if;
  return a;
exception when undefined_function or undefined_table or invalid_text_representation or datetime_field_overflow then return null;
end $fn$;
revoke all on function private.season1_continuous_owner(text,text,text,boolean) from public,anon,authenticated,service_role;

create function private.season1_runtime_ready_version(p_lock boolean default false)
returns text language plpgsql volatile security definer set search_path='' as $fn$
declare b private.season1_runtime_clock_binding%rowtype; h record; a record; r jsonb; l record; c public.season1_world_launch_check%rowtype;
        cap_count bigint; cap_digest text; import_batch text;
begin
  select * into b from private.season1_runtime_clock_binding;
  if not found then return null; end if;
  r:=private.season1_continuous_owner(b.world_id,b.registration_ref,case when p_lock then 'START' else 'PRESTART' end,p_lock);
  if r is null or r->>'mode' is distinct from 'PREOPEN' or r->>'intake' is distinct from 'CLOSED'
    or r->>'registrationSha256' is distinct from b.registration_sha256 or r->>'holderId' is distinct from b.worker_id
    or r->>'fencingToken' is distinct from b.fence::text or r->>'startReceiptId' is not null then return null; end if;
  select * into h from world_v2.world_head where world_id=b.world_id;
  if not found or h.world_version<>0 or h.event_sequence<>0 then return null; end if;
  if exists(select 1 from world_v2.command_submission where world_id=b.world_id)
    or exists(select 1 from world_v2.authoritative_event where world_id=b.world_id)
    or exists(select 1 from world_v2.runtime_read_seat where world_id=b.world_id) then return null; end if;
  select authorization_reference into import_batch from world_v2.opening_seed_simulation_source
    where world_id=b.world_id and seed_fingerprint=b.seed_fingerprint
      and octet_length(rows_jsonl)=2255861
      and encode(sha256(convert_to(rows_jsonl,'UTF8')),'hex')='8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee';
  if not found or import_batch is distinct from b.opening_batch_id then return null; end if;
  select * into a from world_v2.runtime_opening_admission where world_id=b.world_id
    and admission_ref=b.admission_ref and seed_fingerprint=b.seed_fingerprint;
  if not found or not exists(
    select 1 from world_v2.runtime_admission_publication_permit p
    where 'ADMISSION_'||upper(p.authorization_sha256)=a.admission_ref
      and p.world_id=a.world_id and p.seed_id=a.seed_id and p.seed_fingerprint=a.seed_fingerprint
      and p.replay_binding=a.replay_binding and p.model_version=a.model_version
      and a.admitted_at_real>=p.valid_from and a.admitted_at_real<p.valid_until
      and not exists(select 1 from world_v2.runtime_admission_publication_revocation x where x.authorization_id=p.authorization_id)
  ) then return null; end if;
  -- PREOPEN #262 and MANUAL_FINITE are mutually exclusive; reject the
  -- old path outright. The real CONTINUOUS owner is bound above.
  if exists(select 1 from world_v2.world_command_execution_registration where world_id=b.world_id) then return null; end if;
  select * into l from world_v2.world_writer_lease where world_id=b.world_id
    and holder_id=b.worker_id and fencing_token=b.fence;
  if not found or l.lease_expires_at_real<=clock_timestamp() or l.renewed_at_real<=l.acquired_at_real then return null; end if;
  select count(*),encode(sha256(convert_to(string_agg(country_id||':'||source_sha256,chr(10) order by country_id collate "C"),'UTF8')),'hex')
    into cap_count,cap_digest from world_v2.finance_budget_capacity_original f
    where f.world_id=b.world_id and f.seed_fingerprint=b.seed_fingerprint and f.admission_ref=b.admission_ref
      and f.source_sha256=encode(sha256(convert_to(f.source_text,'UTF8')),'hex')
      and not exists(select 1 from world_v2.finance_budget_capacity_revocation x where x.capacity_ref=f.capacity_ref);
  if cap_count<>70 or cap_digest is distinct from b.capacity_sha256 then return null; end if;
  select * into c from public.season1_world_launch_check where season_code='season-1' and world_id=b.world_id and candidate_sha256=b.candidate_sha256;
  if not found or not (c.database_connected and c.opening_verified and c.runtime_authorized)
      or c.checked_at<=clock_timestamp()-interval '10 minutes' then return null; end if;
  return encode(sha256(convert_to(jsonb_build_array(b.world_id,b.seed_fingerprint,b.admission_ref,b.registration_ref,b.registration_sha256,b.worker_id,b.fence,r->>'controlRevision',b.candidate_sha256,c.evidence_sha256,c.checked_at,b.opening_batch_id,b.independent_readback_sha256,b.capacity_sha256,encode(sha256(convert_to(b.preopen_scheduler,'UTF8')),'hex'),encode(sha256(convert_to(b.running_scheduler,'UTF8')),'hex'))::text,'UTF8')),'hex');
exception when undefined_table or undefined_column then
  -- An incomplete deployment is HOLD, not a synthetic ready response.
  return null;
end $fn$;
revoke all on function private.season1_runtime_ready_version(boolean) from public,anon,authenticated,service_role;

create function private.season1_runtime_started_status()
returns jsonb language sql stable security definer set search_path='' as $fn$
  select jsonb_build_object('status','started','readinessVersion',null,'receipt',
    jsonb_build_object('id',receipt_id,'sha256',receipt_sha256,'committedAt',to_char(anchor_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
    from private.season1_runtime_clock_start where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1';
$fn$;
revoke all on function private.season1_runtime_started_status() from public,anon,authenticated,service_role;

create function public.get_world_season1_runtime_status()
returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare s jsonb; v text;
begin
  perform public.require_season1_world_launch_admin();
  s:=private.season1_runtime_started_status();
  if s is not null then return s; end if;
  v:=private.season1_runtime_ready_version();
  return jsonb_build_object('status',case when v is null then 'hold' else 'ready' end,'readinessVersion',v);
end $fn$;
revoke all on function public.get_world_season1_runtime_status() from public,anon,authenticated,service_role;
grant execute on function public.get_world_season1_runtime_status() to authenticated;

create function public.start_world_season1_runtime(p_readiness_version text,p_idempotency_key text)
returns jsonb language plpgsql volatile security definer set search_path='' as $fn$
declare b private.season1_runtime_clock_binding%rowtype; old private.season1_runtime_clock_start%rowtype;
  authoritative_version text; at_real timestamptz; receipt_text text; receipt_hash text; receipt_id text;
begin
  perform public.require_season1_world_launch_admin();
  if p_readiness_version is null or p_readiness_version !~ '^[a-f0-9]{64}$' or p_idempotency_key is null
    or p_idempotency_key !~ '^[A-Za-z0-9._:-]{16,128}$'
    then raise exception 'Invalid start parameters' using errcode='22023'; end if;
  -- One fixed Season1 row serializes simultaneous operators. Ordinary
  -- retries do not recompute a timestamp, acquire a lease, or restart.
  select * into b from private.season1_runtime_clock_binding where world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' for update;
  if not found then raise exception 'Clock binding absent' using errcode='23505'; end if;
  select * into old from private.season1_runtime_clock_start where world_id=b.world_id;
  if found then
    if old.idempotency_key is distinct from p_idempotency_key or old.readiness_version is distinct from p_readiness_version
       or old.operator_id is distinct from auth.uid()
      then raise exception 'Season already started with another request' using errcode='23505'; end if;
    return private.season1_runtime_started_status();
  end if;
  -- The dedicated owner owns registration/lease/admission lock ordering;
  -- do not acquire MANUAL_FINITE registration locks or reuse a PREOPEN port.
  lock table public.profiles,private.superme_platform_admins in share mode;
  perform public.require_season1_world_launch_admin();
  authoritative_version:=private.season1_runtime_ready_version(true);
  if authoritative_version is null or authoritative_version<>p_readiness_version then
    raise exception 'Current readiness changed' using errcode='23505';
  end if;
  at_real:=date_trunc('milliseconds',clock_timestamp());
  receipt_id:='START_'||upper(encode(sha256(convert_to(b.world_id||chr(10)||p_readiness_version,'UTF8')),'hex'));
  receipt_text:=jsonb_build_object('schemaVersion','season1-runtime-clock-start-v1','worldId',b.world_id,'registrationRef',b.registration_ref,
    'receiptId',receipt_id,'readinessVersion',p_readiness_version,'idempotencyKey',p_idempotency_key,'operatorId',auth.uid(),
    'startedAt',to_char(at_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
    'schedulerSha256',encode(sha256(convert_to(b.running_scheduler,'UTF8')),'hex'))::text;
  receipt_hash:=encode(sha256(convert_to(receipt_text,'UTF8')),'hex');
  insert into private.season1_runtime_clock_start values(b.world_id,receipt_id,receipt_hash,receipt_text,p_idempotency_key,p_readiness_version,auth.uid(),
    at_real,b.running_scheduler,encode(sha256(convert_to(b.running_scheduler,'UTF8')),'hex'));
  -- The actual successor must consume the exact PREOPEN predecessor in the
  -- same transaction. A failure rolls back the start receipt itself.
  perform world_v2.commit_continuous_season1_start(b.world_id,b.registration_ref,receipt_id);
  return private.season1_runtime_started_status();
end $fn$;
revoke all on function public.start_world_season1_runtime(text,text) from public,anon,authenticated,service_role;
grant execute on function public.start_world_season1_runtime(text,text) to authenticated;

-- Read the actual committed Core scheduler and real anchor (not the OS
-- readiness/decision row). Runtime reader access is deliberately ungranted
-- until the exact registered-host deployment attaches it.
create function world_v2.read_season1_runtime_clock(p_world text,p_registration_ref text)
returns table(scheduler_bytes text,scheduler_sha256 text,anchor_real text,receipt_id text,receipt_sha256 text)
language plpgsql volatile security definer set search_path='' as $fn$
declare a jsonb;
begin
  a:=private.season1_continuous_owner(p_world,p_registration_ref,'READ_CLOCK',false);
  if a is null
    then raise exception 'Registered continuous consumer required' using errcode='42501'; end if;
  return query select s.scheduler_bytes,s.scheduler_sha256,to_char(s.anchor_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),s.receipt_id,s.receipt_sha256
    from private.season1_runtime_clock_start s join private.season1_runtime_clock_binding b using(world_id)
    where s.world_id=p_world and a->>'mode'='RUNNING' and s.receipt_id=a->>'startReceiptId';
end $fn$;
revoke all on function world_v2.read_season1_runtime_clock(text,text) from public,anon,authenticated,service_role;
commit;
