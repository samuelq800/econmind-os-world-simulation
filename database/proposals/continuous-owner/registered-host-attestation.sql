-- Review-only, after registered-continuous-owner.sql. No release/pulse row,
-- worker grant, credential, start or production attestation is created here.
-- A protected release must bind the reviewed immutable image and real due-
-- adapter + restart/sole-consumer evidence to the current scoped live ticket.
begin;
do $guard$
begin
 if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
  or to_regclass('private.season1_continuous_ticket') is null
  then raise exception 'CONTINUOUS_ATTESTATION_INSTALL_OWNER_REQUIRED'; end if;
end $guard$;
create table private.season1_continuous_host_release (
 world_id text primary key references private.season1_continuous_ticket,
 registration_ref text unique not null,
 ticket_sha256 text not null check(ticket_sha256~'^[a-f0-9]{64}$'),
 candidate_sha256 text not null check(candidate_sha256~'^[a-f0-9]{64}$'),
 image_digest text not null check(image_digest~'^sha256:[a-f0-9]{64}$'),
 source_commit text not null check(source_commit~'^[a-f0-9]{40}$'),
 due_adapter_sha256 text not null check(due_adapter_sha256~'^[a-f0-9]{64}$'),
 clock_source_sha256 text not null check(clock_source_sha256~'^[a-f0-9]{64}$'),
 control_source_sha256 text not null check(control_source_sha256~'^[a-f0-9]{64}$'),
 sole_consumer_ref text not null,
 qualification_run_ref text not null check(qualification_run_ref~'^[A-Z][A-Z0-9_-]{0,255}$'),
 qualification_receipt_sha256 text not null check(qualification_receipt_sha256~'^[a-f0-9]{64}$' and qualification_receipt_sha256!~'^0+$'),
 restart_receipt_sha256 text not null check(restart_receipt_sha256~'^[a-f0-9]{64}$' and restart_receipt_sha256!~'^0+$'),
 published_at timestamptz not null,
 valid_until timestamptz not null,
 check(published_at<valid_until)
);
create table private.season1_continuous_host_pulse (
 world_id text primary key references private.season1_continuous_host_release,
 registration_ref text not null,
 release_sha256 text not null check(release_sha256~'^[a-f0-9]{64}$'),
 sequence bigint not null check(sequence>=1),
 observed_at timestamptz not null
);
create table private.season1_continuous_host_revoke (
 world_id text primary key references private.season1_continuous_host_release,
 revoked_at timestamptz not null,
 reason_ref text not null check(length(reason_ref) between 1 and 256)
);
alter table private.season1_continuous_host_release enable row level security;
alter table private.season1_continuous_host_pulse enable row level security;
alter table private.season1_continuous_host_revoke enable row level security;
revoke all on private.season1_continuous_host_release,private.season1_continuous_host_pulse,private.season1_continuous_host_revoke from public,anon,authenticated,service_role;
create trigger continuous_host_release_immutable before update or delete or truncate on private.season1_continuous_host_release for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger continuous_host_revoke_immutable before update or delete or truncate on private.season1_continuous_host_revoke for each statement execute function world_v2.reject_authoritative_history_mutation();
-- The separately reviewed, *real* due adapter must expose its owner-side
-- verification. It must prove sole FIFO staging/receipt completion under this
-- same ticket. A hash alone, a heartbeat alone or an empty queue is no proof.
-- Missing implementation means HOLD. Do not install a constant-true stub.
create function private.current_continuous_host_release(p_world text,p_registration text,p_lock boolean)
returns text language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare t private.season1_continuous_ticket;r private.season1_continuous_host_release; due_ok boolean;
begin
 if p_lock then select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration for update;
 else select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;end if;
 if not found or t.valid_from>clock_timestamp() or t.valid_until<=clock_timestamp() or private.continuous_live_sessions(t) is not true then return null;end if;
 if p_lock then select * into r from private.season1_continuous_host_release where world_id=p_world for update;
 else select * into r from private.season1_continuous_host_release where world_id=p_world;end if;
 if not found or r.registration_ref<>p_registration or r.published_at>clock_timestamp() or r.valid_until<=clock_timestamp()
  or r.valid_until>t.valid_until or r.ticket_sha256<>encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')
  or (r.candidate_sha256,r.due_adapter_sha256,r.clock_source_sha256,r.control_source_sha256,r.sole_consumer_ref)
     is distinct from (t.host_candidate_sha256,t.due_adapter_sha256,t.clock_source_sha256,t.control_source_sha256,t.sole_consumer_ref)
  or exists(select 1 from private.season1_continuous_host_revoke where world_id=p_world)
  or to_regprocedure('world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean)') is null
  then return null;end if;
 execute 'select world_v2.assert_continuous_due_consumer_ownership($1,$2,$3,$4)' into due_ok using p_world,p_registration,r.due_adapter_sha256,p_lock;
 if due_ok is not true then return null;end if;
 return encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex');
end $fn$;
revoke all on function private.current_continuous_host_release(text,text,boolean) from public,anon,authenticated,service_role;

-- Worker composition may emit this pulse only after binding actual scheduler,
-- due adapter and the sole consumer. Caller cannot supply observed time,
-- candidate, ticket digest or a Boolean "healthy" proof. Exact direct scoped
-- SCRAM PID and release ownership are mandatory. No renewal of a dead ticket.
create function world_v2.observe_continuous_host_pulse(p_world text,p_registration text,p_prior bigint)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare t private.season1_continuous_ticket; release_sha text; current_p private.season1_continuous_host_pulse; now_real timestamptz;
begin
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration for update;
 if session_user<>t.worker_role or system_user is distinct from 'scram-sha-256:'||session_user
  or current_setting('role')<>'none' or pg_backend_pid()<>t.worker_pid or p_prior is null or p_prior<0 or p_prior>=9223372036854775807
  then raise exception 'CONTINUOUS_HOST_PULSE_DENIED' using errcode='42501';end if;
 release_sha:=private.current_continuous_host_release(p_world,p_registration,true);
 if release_sha is null then raise exception 'CONTINUOUS_HOST_RELEASE_UNBOUND' using errcode='42501';end if;
 select * into current_p from private.season1_continuous_host_pulse where world_id=p_world for update;
 if found then
  if p_prior<>current_p.sequence or current_p.registration_ref<>p_registration or current_p.release_sha256<>release_sha then
   raise exception 'CONTINUOUS_HOST_PULSE_CAS' using errcode='40001';end if;
 else
  if p_prior<>0 then raise exception 'CONTINUOUS_HOST_PULSE_CAS' using errcode='40001';end if;
 end if;
 now_real:=clock_timestamp();
 -- Once START committed, a missed heartbeat means unknown continuous
 -- custody. A replacement pulse must not silently count downtime.
 if current_p.sequence is not null and exists(select 1 from private.season1_continuous_control where world_id=p_world)
   and (current_p.observed_at>now_real or current_p.observed_at<=now_real-interval '15 seconds')
   then raise exception 'CONTINUOUS_HOST_PULSE_GAP_REQUIRES_SUCCESSOR' using errcode='55000';end if;
 insert into private.season1_continuous_host_pulse values(p_world,p_registration,release_sha,p_prior+1,now_real)
 on conflict(world_id) do update set sequence=excluded.sequence,observed_at=excluded.observed_at;
 return jsonb_build_object('sequence',(p_prior+1)::text,'observedAt',to_char(now_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'releaseSha256',release_sha);
exception when no_data_found then raise exception 'CONTINUOUS_HOST_PULSE_DENIED' using errcode='42501';
end $fn$;
revoke all on function world_v2.observe_continuous_host_pulse(text,text,bigint) from public,anon,authenticated,service_role;

create function world_v2.assert_continuous_registered_host(p_world text,p_registration text,p_candidate text,p_due_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare release_sha text; r private.season1_continuous_host_release; p private.season1_continuous_host_pulse; n timestamptz;
begin
 release_sha:=private.current_continuous_host_release(p_world,p_registration,p_lock);
 if release_sha is null then return false;end if;
 select * into strict r from private.season1_continuous_host_release where world_id=p_world;
 if r.candidate_sha256 is distinct from p_candidate or r.due_adapter_sha256 is distinct from p_due_adapter then return false;end if;
 if p_lock then select * into p from private.season1_continuous_host_pulse where world_id=p_world for update;
 else select * into p from private.season1_continuous_host_pulse where world_id=p_world;end if;
 if not found then return false;end if;
 n:=clock_timestamp();
 return p.registration_ref=p_registration and p.release_sha256=release_sha and p.observed_at<=n and p.observed_at>n-interval '15 seconds';
exception when no_data_found then return false;
end $fn$;
revoke all on function world_v2.assert_continuous_registered_host(text,text,text,text,boolean) from public,anon,authenticated,service_role;
-- No worker GRANT here. Protected enrollment grants pulse only to the exact
-- non-elevated worker_role bound to the ticket. Restart/PID change denies until
-- a separately implemented explicit successor transition; never auto-rebind.
commit;
