-- Review only, requires approved #262 bridge and #261 clock SQL already
-- installed. No ticket row, role enrollment, start, lease or seat is created.
begin;
do $guard$
begin
 if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
  or to_regprocedure('world_v2.inspect_continuous_preopen_predecessor(text,text,boolean)') is null
  or to_regprocedure('world_v2.consume_continuous_preopen_predecessor(text,text,text,text)') is null
  or to_regprocedure('world_v2.continuous_opening_authority(text,text,text,boolean)') is null
  then raise exception 'CONTINUOUS_OWNER_INSTALL_BRIDGE_REQUIRED'; end if;
end $guard$;

-- Existing protected release must pin ACTUAL deployed host/Core due-stage
-- and sole consumer evidence. This artifact never manufactures or inserts a
-- ticket. PREOPEN evidence alone is not an authorized continuous host.
create table private.season1_continuous_ticket (
 world_id text primary key check(world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1'),
 registration_ref text unique not null check(registration_ref ~ '^[A-Z][A-Z0-9_-]{0,255}$'),
 preopen_ref text not null check(preopen_ref<>registration_ref),
 preopen_binding_sha256 text not null check(preopen_binding_sha256 ~ '^[a-f0-9]{64}$'),
 opening_batch_id text not null,
 admission_ref text not null,
 preopen_capacity_sha256 text not null check(preopen_capacity_sha256 ~ '^[a-f0-9]{64}$'),
 seed_id text not null, seed_fingerprint text not null, model_version text not null,
 worker_id text not null, worker_role name not null,
 worker_oid oid not null, worker_pid integer not null, worker_backend_start timestamptz not null,
 writer_oid oid not null, writer_pid integer not null, writer_backend_start timestamptz not null,
 server_start timestamptz not null,
 clock_source_ref text not null, clock_source_sha256 text not null check(clock_source_sha256 ~ '^[a-f0-9]{64}$'),
 control_source_ref text not null, control_source_sha256 text not null check(control_source_sha256 ~ '^[a-f0-9]{64}$'),
 sole_consumer_ref text not null, due_adapter_sha256 text not null check(due_adapter_sha256 ~ '^[a-f0-9]{64}$' and due_adapter_sha256 !~ '^0+$'),
 host_candidate_sha256 text not null check(host_candidate_sha256 ~ '^[a-f0-9]{64}$'),
 valid_from timestamptz not null, valid_until timestamptz not null,
 ttl_ms integer not null check(ttl_ms between 1000 and 86400000),
 check(valid_from<valid_until and worker_role<>'world_v2_preopen_writer' and worker_pid<>writer_pid)
);
create table private.season1_continuous_control (
 world_id text primary key references private.season1_continuous_ticket,
 registration_ref text unique not null,
 start_receipt_id text unique not null, control_revision bigint not null check(control_revision=1),
 anchor_real timestamptz not null, revoked_at timestamptz,
 reason_ref text, check((revoked_at is null)=(reason_ref is null))
);
create table private.season1_continuous_lease_fact (
 world_id text not null references private.season1_continuous_control,
 ordinal bigint not null check(ordinal>=1), registration_ref text not null, start_receipt_id text not null,
 holder_id text not null,fencing_token bigint not null check(fencing_token>0),
 acquired_at_real timestamptz not null, renewed_at_real timestamptz not null, lease_expires_at_real timestamptz not null,
 primary key(world_id,ordinal),check(acquired_at_real<=renewed_at_real and renewed_at_real<lease_expires_at_real)
);
alter table private.season1_continuous_ticket enable row level security;
alter table private.season1_continuous_control enable row level security;
alter table private.season1_continuous_lease_fact enable row level security;
revoke all on private.season1_continuous_ticket,private.season1_continuous_control,private.season1_continuous_lease_fact from public,anon,authenticated,service_role;
create trigger continuous_ticket_immutable before update or delete or truncate on private.season1_continuous_ticket
for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger continuous_fact_immutable before update or delete or truncate on private.season1_continuous_lease_fact
for each statement execute function world_v2.reject_authoritative_history_mutation();

create function private.continuous_live_sessions(t private.season1_continuous_ticket)
returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $fn$
 select not pg_is_in_recovery() and t.server_start=pg_postmaster_start_time()
  and exists(select 1 from pg_stat_activity a join pg_roles r on r.oid=a.usesysid
   where a.pid=t.worker_pid and a.backend_start=t.worker_backend_start and a.datname=current_database()
     and a.usesysid=t.worker_oid and a.usename=t.worker_role and a.backend_type='client backend'
     and r.rolcanlogin and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
  and exists(select 1 from pg_stat_activity a join pg_roles r on r.oid=a.usesysid
   where a.pid=t.writer_pid and a.backend_start=t.writer_backend_start and a.datname=current_database()
     and a.usesysid=t.writer_oid and a.usename='world_v2_preopen_writer' and a.backend_type='client backend'
     and r.rolcanlogin and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
$fn$;
revoke all on function private.continuous_live_sessions(private.season1_continuous_ticket) from public,anon,authenticated,service_role;

-- Called solely by #261 postgres-owned guard. PRESTART/START are admin
-- decisions, worker operations are exact direct SCRAM live PID; no bearer
-- token or arbitrary service role can pretend to be the worker.
create function world_v2.season1_continuous_execution_authority(p_world text,p_registration text,p_operation text,p_lock boolean)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare t private.season1_continuous_ticket; c private.season1_continuous_control; b private.season1_runtime_clock_binding;
 s private.season1_runtime_clock_start; l world_v2.world_writer_lease; f private.season1_continuous_lease_fact;
 pred jsonb; ticket_sha text; mode text; host_ok boolean;
begin
 if p_operation not in ('PRESTART','START','READ_CLOCK','ADVANCE_CLOCK','CONSUME','RENEW') then return null; end if;
 if p_lock then select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration for update;
 else select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration; end if;
 if not found or t.valid_from>clock_timestamp() or t.valid_until<=clock_timestamp() or private.continuous_live_sessions(t) is not true then return null; end if;
 -- This ownership proof is deliberately missing from #262 PREOPEN host.
 -- An approved real runtime must prove the stable due adapter, actual sole
 -- business consumer and recoverable successor before START is allowed.
 if to_regprocedure('world_v2.assert_continuous_registered_host(text,text,text,text,boolean)') is null then return null; end if;
 execute 'select world_v2.assert_continuous_registered_host($1,$2,$3,$4,$5)'
   into host_ok using p_world,p_registration,t.host_candidate_sha256,t.due_adapter_sha256,p_lock;
 if host_ok is not true then return null; end if;
 ticket_sha:=encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex');
 select * into strict b from private.season1_runtime_clock_binding where world_id=p_world and registration_ref=p_registration;
 if b.registration_sha256<>ticket_sha or b.worker_id<>t.worker_id or b.seed_fingerprint<>t.seed_fingerprint
  or b.admission_ref<>t.admission_ref or b.opening_batch_id<>t.opening_batch_id or b.candidate_sha256<>t.host_candidate_sha256 then return null; end if;
 if p_operation in ('PRESTART','START') then perform public.require_season1_world_launch_admin();
 elsif p_operation='RENEW' then
  if session_user<>'world_v2_preopen_writer' or system_user is distinct from 'scram-sha-256:'||session_user
    or pg_backend_pid()<>t.writer_pid or current_setting('role')<>'none' then return null; end if;
 else
  if session_user<>t.worker_role or system_user is distinct from 'scram-sha-256:'||session_user
    or pg_backend_pid()<>t.worker_pid or current_setting('role') not in ('none',session_user::text) then return null; end if;
 end if;
 if p_lock then select * into c from private.season1_continuous_control where world_id=p_world for update;
 else select * into c from private.season1_continuous_control where world_id=p_world; end if;
 if not found then
  if p_operation not in ('PRESTART','START','READ_CLOCK') then return null; end if;
  pred:=world_v2.inspect_continuous_preopen_predecessor(p_world,t.preopen_ref,p_lock);
  if pred->>'bindingSha256' is distinct from t.preopen_binding_sha256
   or pred->'ticket'->>'batch_id' is distinct from t.opening_batch_id
   or pred->'ticket'->>'admission_ref' is distinct from t.admission_ref
   or pred->'ticket'->>'capacity_binding_sha256' is distinct from t.preopen_capacity_sha256
   or pred->'ticket'->>'holder_id' is distinct from t.worker_id
   or (pred->'ticket'->>'login_oid')::oid is distinct from t.writer_oid
   or (pred->'ticket'->>'session_pid')::int is distinct from t.writer_pid
   or (pred->'ticket'->>'backend_start')::timestamptz is distinct from t.writer_backend_start
   or (pred->'ticket'->>'server_start')::timestamptz is distinct from t.server_start
   or (pred->'ticket'->>'valid_until')::timestamptz<t.valid_until then return null; end if;
  mode:='PREOPEN';
 else
  if p_operation in ('PRESTART','START') or c.revoked_at is not null or c.registration_ref<>t.registration_ref
    then return null; end if;
  select * into strict s from private.season1_runtime_clock_start where world_id=p_world;
  if s.receipt_id<>c.start_receipt_id or s.anchor_real<>c.anchor_real then return null; end if;
  if world_v2.continuous_opening_authority(p_world,t.admission_ref,t.preopen_capacity_sha256,p_lock) is not true then return null; end if;
  mode:='RUNNING';
 end if;
 if p_lock then select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;
 else select * into strict l from world_v2.world_writer_lease where world_id=p_world; end if;
 if l.holder_id<>t.worker_id or l.fencing_token<>1 or l.lease_expires_at_real<=clock_timestamp() then return null; end if;
 if mode='RUNNING' then
  select * into strict f from private.season1_continuous_lease_fact where world_id=p_world order by ordinal desc limit 1;
  if (f.registration_ref,f.start_receipt_id,f.holder_id,f.fencing_token,f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)
   is distinct from (c.registration_ref,c.start_receipt_id,l.holder_id,l.fencing_token,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real) then return null; end if;
 end if;
 return jsonb_build_object('worldId',t.world_id,'registrationRef',t.registration_ref,'registrationSha256',ticket_sha,
   'holderId',t.worker_id,'fencingToken',l.fencing_token::text,'controlRevision',coalesce(c.control_revision,0)::text,
   'validFrom',t.valid_from,'validUntil',least(t.valid_until,l.lease_expires_at_real),
   'mode',mode,'intake','CLOSED','startReceiptId',c.start_receipt_id,'activeFrom',c.anchor_real,
   'consumerBound',true,'clockWriterBound',true,'restartSafe',true);
exception when no_data_found or check_violation then return null;
end $fn$;
revoke all on function world_v2.season1_continuous_execution_authority(text,text,text,boolean) from public,anon,authenticated,service_role;

-- Exact owner-only start transfer. #261 invokes this after writing its start
-- receipt, before the same commit; any refusal rolls the entire start back.
create function world_v2.commit_continuous_season1_start(p_world text,p_registration text,p_receipt text)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare a jsonb; t private.season1_continuous_ticket; s private.season1_runtime_clock_start; l world_v2.world_writer_lease;
begin
 perform public.require_season1_world_launch_admin();
 a:=world_v2.season1_continuous_execution_authority(p_world,p_registration,'START',true);
 if a is null or a->>'mode'<>'PREOPEN' then raise exception 'CONTINUOUS_HANDOFF_AUTHORITY' using errcode='42501'; end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world;
 select * into strict s from private.season1_runtime_clock_start where world_id=p_world and receipt_id=p_receipt;
 if s.operator_id is distinct from auth.uid() or s.anchor_real>clock_timestamp()
   then raise exception 'CONTINUOUS_EXACT_START_REQUIRED' using errcode='42501'; end if;
 select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;
 insert into private.season1_continuous_control values(p_world,p_registration,p_receipt,1,s.anchor_real,null,null);
 insert into private.season1_continuous_lease_fact values(p_world,1,p_registration,p_receipt,l.holder_id,l.fencing_token,
   l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real);
 perform world_v2.consume_continuous_preopen_predecessor(p_world,t.preopen_ref,t.preopen_binding_sha256,p_receipt);
end $fn$;
revoke all on function world_v2.commit_continuous_season1_start(text,text,text) from public,anon,authenticated,service_role;

-- Only the original live scoped writer session, not a new PID or an admin
-- request, may renew. This does not acquire or take over a lease.
create function world_v2.extend_continuous_held(p_world text,p_registration text,p_next bigint,p_previous_expiry timestamptz)
returns void language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare a jsonb;t private.season1_continuous_ticket;c private.season1_continuous_control;
  l world_v2.world_writer_lease;f private.season1_continuous_lease_fact;observed timestamptz; deadline timestamptz;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 a:=world_v2.season1_continuous_execution_authority(p_world,p_registration,'RENEW',true);
 if a is null or a->>'mode'<>'RUNNING' then raise exception 'CONTINUOUS_RENEWAL_AUTHORITY' using errcode='42501'; end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world;
 select * into strict c from private.season1_continuous_control where world_id=p_world;
 select * into strict l from world_v2.world_writer_lease where world_id=p_world for update;
 select * into strict f from private.season1_continuous_lease_fact where world_id=p_world order by ordinal desc limit 1;
 observed:=date_trunc('milliseconds',clock_timestamp());deadline:=observed+t.ttl_ms*interval '1 millisecond';
 if p_next is distinct from f.ordinal+1 or p_previous_expiry is distinct from l.lease_expires_at_real
   or observed<=l.renewed_at_real or observed>=l.lease_expires_at_real
   or deadline<=l.lease_expires_at_real or deadline>t.valid_until
 then raise exception 'CONTINUOUS_RENEWAL_PREDECESSOR' using errcode='55000'; end if;
 update world_v2.world_writer_lease set renewed_at_real=observed,lease_expires_at_real=deadline
   where world_id=p_world and holder_id=l.holder_id and fencing_token=l.fencing_token and lease_expires_at_real=p_previous_expiry;
 if not found then raise exception 'CONTINUOUS_RENEWAL_PREDECESSOR'; end if;
 insert into private.season1_continuous_lease_fact values(p_world,p_next,p_registration,c.start_receipt_id,l.holder_id,l.fencing_token,
   l.acquired_at_real,observed,deadline);
end $fn$;
revoke all on function world_v2.extend_continuous_held(text,text,bigint,timestamptz) from public,anon,authenticated,service_role;
grant execute on function world_v2.extend_continuous_held(text,text,bigint,timestamptz) to world_v2_preopen_writer;

create function world_v2.read_continuous_lease_fact(p_world text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $fn$
declare f private.season1_continuous_lease_fact;
begin
 if session_user<>'world_v2_preopen_fact' or system_user is distinct from 'scram-sha-256:'||session_user
  or current_setting('role')<>'none' or current_setting('transaction_read_only')<>'on' then raise exception 'CONTINUOUS_FACT_SCOPE' using errcode='42501'; end if;
 select * into strict f from private.season1_continuous_lease_fact where world_id=p_world order by ordinal desc limit 1;
 return to_jsonb(f);
end $fn$;
create function world_v2.read_continuous_lease_state(p_world text) returns jsonb
language plpgsql security definer set search_path=pg_catalog,pg_temp as $fn$
declare c private.season1_continuous_control;t private.season1_continuous_ticket;l world_v2.world_writer_lease;
begin
 if session_user<>'world_v2_preopen_state' or system_user is distinct from 'scram-sha-256:'||session_user
  or current_setting('role')<>'none' or current_setting('transaction_read_only')<>'on' then raise exception 'CONTINUOUS_STATE_SCOPE' using errcode='42501'; end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world;
 select * into strict c from private.season1_continuous_control where world_id=p_world;
 select * into strict l from world_v2.world_writer_lease where world_id=p_world;
 return jsonb_build_object('registrationRef',c.registration_ref,'startReceiptId',c.start_receipt_id,'lease',to_jsonb(l),
  'observedAt',clock_timestamp(),'revoked',c.revoked_at is not null or t.valid_until<=clock_timestamp() or l.lease_expires_at_real<=clock_timestamp() or private.continuous_live_sessions(t) is not true
  or world_v2.continuous_opening_authority(p_world,t.admission_ref,t.preopen_capacity_sha256,false) is not true);
end $fn$;
revoke all on function world_v2.read_continuous_lease_fact(text),world_v2.read_continuous_lease_state(text) from public,anon,authenticated,service_role;
grant execute on function world_v2.read_continuous_lease_fact(text) to world_v2_preopen_fact;
grant execute on function world_v2.read_continuous_lease_state(text) to world_v2_preopen_state;

-- Existing controlled release can revoke the new owner without changing
-- historical start/clock/lease facts. No user-facing revoke or player grant.
create function world_v2.revoke_continuous_execution(p_world text,p_registration text,p_reason text) returns void
language plpgsql security definer set search_path=pg_catalog,pg_temp as $fn$
begin
 if p_reason is null or length(btrim(p_reason)) not between 1 and 256 then raise exception 'CONTINUOUS_REVOKE_REASON'; end if;
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 update private.season1_continuous_control set revoked_at=clock_timestamp(),reason_ref=p_reason
  where world_id=p_world and registration_ref=p_registration and revoked_at is null;
 if not found then raise exception 'CONTINUOUS_ACTIVE_SCOPE_REQUIRED'; end if;
end $fn$;
revoke all on function world_v2.revoke_continuous_execution(text,text,text) from public,anon,authenticated,service_role;

-- Business worker uses the exact same locked checkpoint through its entire
-- transaction. A later tick/renew/revoke waits for the binding SHARE/owner
-- lock. Missing dedicated worker enrollment means no caller has EXECUTE.
create function world_v2.lock_continuous_world_command_execution(p_world text,p_worker text,p_registration text)
returns table(registration_text text,registration_sha256 text)
language plpgsql security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare a jsonb; h jsonb;t private.season1_continuous_ticket; raw text;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for share;
 a:=world_v2.season1_continuous_execution_authority(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode'<>'RUNNING' or a->>'holderId'<>p_worker then raise exception 'CONTINUOUS_CUTOFF_AUTHORITY' using errcode='42501'; end if;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world;
 h:=private.season1_runtime_clock_current(p_world);
 if h is null or h->>'startReceiptId' is distinct from a->>'startReceiptId' then raise exception 'CONTINUOUS_CUTOFF_CLOCK'; end if;
 raw:=world_v2.canonical_json(jsonb_build_object(
  'schemaVersion','world-continuous-execution-registration-v1','registrationRef',t.registration_ref,'worldId',p_world,
  'workerId',t.worker_id,'seedId',t.seed_id,'seedFingerprint',t.seed_fingerprint,'admissionRef',t.admission_ref,'modelVersion',t.model_version,
  'consumerRole',t.worker_role::text,'controlMode','CONTINUOUS','mode','RUNNING','clockSourceRef',t.clock_source_ref,'clockSourceSha256',t.clock_source_sha256,
  'controlSourceRef',t.control_source_ref,'controlSourceSha256',t.control_source_sha256,'soleConsumerRef',t.sole_consumer_ref,
  'clockVersion','SIMULATION_CLOCK_V1','simTime',h->>'simTime','startReceiptId',h->>'startReceiptId',
  'clockRevision',h->>'revision','clockFactSha256',h->>'factSha256','controlRevision',a->>'controlRevision','fencingToken',a->>'fencingToken',
  'validFromReal',to_char((a->>'validFrom')::timestamptz at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'validUntilReal',to_char((a->>'validUntil')::timestamptz at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')));
 return query select raw,encode(sha256(convert_to(raw,'UTF8')),'hex');
end $fn$;
revoke all on function world_v2.lock_continuous_world_command_execution(text,text,text) from public,anon,authenticated,service_role;
-- Separate approved release must grant worker EXECUTE ONLY to exact live
-- registered low-privilege account for cutoff and clock read/advance.
commit;
