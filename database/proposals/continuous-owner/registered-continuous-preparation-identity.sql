-- Exact DATA-only cold preparation on the already registered live worker.
-- It does not grant CONSUME, start Clock, mutate a lease, or report readiness.
-- Worker EXECUTE is separately protected; no browser or table grant.
begin;
create function world_v2.read_continuous_preparation_identity(p_world text,p_worker text,p_registration text)
returns table(identity_text text,identity_sha256 text)
language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO, YMD' as $fn$
declare t private.season1_continuous_ticket; b private.season1_runtime_clock_binding; c private.season1_continuous_control;
 l world_v2.world_writer_lease; pred jsonb; a jsonb; mode text; release_sha text; bytes text; ticket_sha text;
begin
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration and worker_id=p_worker;
 if not found or t.valid_from>clock_timestamp() or t.valid_until<=clock_timestamp()
  or session_user<>t.worker_role or system_user is distinct from 'scram-sha-256:'||session_user
  or pg_backend_pid()<>t.worker_pid or current_setting('role') not in ('none',session_user::text)
  or private.continuous_live_sessions(t) is not true then return;end if;
 -- The protected actual release pins all domain/host/session evidence, but
 -- cold DATA preparation is deliberately not a live-resident heartbeat.
 release_sha:=private.current_continuous_host_release(p_world,p_registration,false);
 if release_sha is null then return;end if;
 ticket_sha:=encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex');
 select * into strict b from private.season1_runtime_clock_binding where world_id=p_world and registration_ref=p_registration;
 if b.registration_sha256<>ticket_sha or b.worker_id<>t.worker_id or b.seed_fingerprint<>t.seed_fingerprint
  or b.admission_ref<>t.admission_ref or b.opening_batch_id<>t.opening_batch_id or b.candidate_sha256<>t.host_candidate_sha256 then return;end if;
 select * into strict l from world_v2.world_writer_lease where world_id=p_world;
 if l.holder_id<>t.worker_id or l.fencing_token<>1 or l.lease_expires_at_real<=clock_timestamp() then return;end if;
 if world_v2.continuous_opening_authority(p_world,t.admission_ref,t.preopen_capacity_sha256,false) is not true then return;end if;
 select * into c from private.season1_continuous_control where world_id=p_world;
 if not found then
  pred:=world_v2.inspect_continuous_preopen_predecessor(p_world,t.preopen_ref,false);
  if pred->>'bindingSha256' is distinct from t.preopen_binding_sha256
   or pred->'ticket'->>'batch_id' is distinct from t.opening_batch_id
   or pred->'ticket'->>'admission_ref' is distinct from t.admission_ref
   or pred->'ticket'->>'capacity_binding_sha256' is distinct from t.preopen_capacity_sha256
   or pred->'ticket'->>'holder_id' is distinct from t.worker_id
   or (pred->'ticket'->>'login_oid')::oid is distinct from t.writer_oid
   or (pred->'ticket'->>'session_pid')::int is distinct from t.writer_pid
   or (pred->'ticket'->>'backend_start')::timestamptz is distinct from t.writer_backend_start
   or (pred->'ticket'->>'server_start')::timestamptz is distinct from t.server_start
   or (pred->'ticket'->>'valid_until')::timestamptz<t.valid_until then return;end if;
  mode:='PREOPEN';
 else
  a:=world_v2.season1_continuous_execution_authority(p_world,p_registration,'READ_CLOCK',false);
  if a is null or a->>'mode' is distinct from 'RUNNING' or c.revoked_at is not null then return;end if;
  mode:='RUNNING';
 end if;
 bytes:=world_v2.canonical_json(jsonb_build_object('schemaVersion','world-continuous-preparation-identity-v1',
  'classification','DATA_ONLY_NOT_EXECUTION_AUTHORITY','mode',mode,'worldId',p_world,'workerId',p_worker,
  'registrationRef',p_registration,'seedId',t.seed_id,'seedFingerprint',t.seed_fingerprint,
  'admissionRef',t.admission_ref,'consumerRole',t.worker_role::text,'clockSourceRef',t.clock_source_ref,
  'releaseSha256',release_sha));
 return query select bytes,encode(sha256(convert_to(bytes,'UTF8')),'hex');
exception when no_data_found or check_violation then return;
end $fn$;
revoke all on function world_v2.read_continuous_preparation_identity(text,text,text) from public,anon,authenticated,service_role;
commit;
