-- Review-only. Exact separate publisher session and immutable real actor
-- binding must be provisioned by an independently reviewed protected release.
-- Neither a ticket nor an actor nor a role grant is created by this proposal.
-- Old TEST_ONLY publisher remains unchanged.
begin;
create table private.season1_continuous_beneficial_rent_custody(
 world_id text primary key references private.season1_continuous_ticket(world_id),
 registration_ref text not null,
 adapter_sha256 text not null check(adapter_sha256~'^[a-f0-9]{64}$' and adapter_sha256!~'^0+$'),
 publisher_oid oid not null,publisher_pid integer not null,publisher_backend_start timestamptz not null,
 server_start timestamptz not null,
 publisher_sql_sha256 text not null check(publisher_sql_sha256~'^[a-f0-9]{64}$'),
 actor_binding_ref text not null,actor_original_sha256 text not null check(actor_original_sha256~'^[a-f0-9]{64}$')
);
alter table private.season1_continuous_beneficial_rent_custody enable row level security;
revoke all on private.season1_continuous_beneficial_rent_custody from public,anon,authenticated,service_role;
create trigger continuous_rent_custody_immutable before update or delete or truncate
 on private.season1_continuous_beneficial_rent_custody for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Used by the protected activation verifier and by the issuer. The actual
-- issuer must separately prove its own direct SCRAM session below.
create function private.assert_continuous_beneficial_rent_publisher(
 p_world text,p_registration text,p_adapter text,p_lock boolean
) returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare t private.season1_continuous_ticket; b private.season1_continuous_beneficial_rent_custody;
 ro oid; oo oid; rr oid; proc oid;
begin
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or t.due_adapter_sha256 is distinct from p_adapter or private.continuous_live_sessions(t) is not true then return false;end if;
 if p_lock then
  select * into b from private.season1_continuous_beneficial_rent_custody where world_id=p_world for share;
 else
  select * into b from private.season1_continuous_beneficial_rent_custody where world_id=p_world;
 end if;
 if not found or b.registration_ref is distinct from p_registration or b.adapter_sha256 is distinct from p_adapter
  or b.server_start is distinct from t.server_start or b.publisher_pid in(t.worker_pid,t.writer_pid) or b.publisher_oid in(t.worker_oid,t.writer_oid)
  then return false;end if;
 ro:=to_regrole('world_v2_beneficial_rent_source_publisher');
 oo:=to_regrole('world_v2_beneficial_rent_source_owner');
 rr:=to_regrole('world_v2_beneficial_rent_source_reader');
 proc:=to_regprocedure('world_v2.publish_continuous_beneficial_rent_due(text,text,bigint,text,bigint)');
 if ro is null or oo is null or rr is null or proc is null then return false;end if;
 if not exists(select 1 from pg_roles x where x.oid=ro and not(x.rolcanlogin or x.rolsuper or x.rolbypassrls or x.rolcreaterole or x.rolcreatedb or x.rolreplication))
  or not exists(select 1 from pg_stat_activity x join pg_roles r on r.oid=x.usesysid where x.pid=b.publisher_pid
    and x.backend_start=b.publisher_backend_start and x.usesysid=b.publisher_oid and x.datname=current_database()
    and x.backend_type='client backend' and r.rolcanlogin and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
  or pg_has_role(b.publisher_oid,ro,'SET') is not true or pg_has_role(b.publisher_oid,oo,'MEMBER')
  or pg_has_role(b.publisher_oid,rr,'MEMBER') or pg_has_role(b.publisher_oid,t.worker_oid,'MEMBER') or pg_has_role(b.publisher_oid,t.writer_oid,'MEMBER')
  or pg_has_role(t.worker_oid,ro,'MEMBER') or pg_has_role(t.worker_oid,oo,'MEMBER') or pg_has_role(t.worker_oid,b.publisher_oid,'MEMBER')
  or pg_has_role(t.worker_oid,rr,'MEMBER') is not true
  or has_schema_privilege(b.publisher_oid,'world_v2','CREATE') or has_schema_privilege(t.worker_oid,'world_v2','CREATE')
  or not exists(select 1 from pg_proc x where x.oid=proc and x.prosecdef and x.proowner='postgres'::regrole)
  or b.publisher_sql_sha256 is distinct from encode(sha256(convert_to(pg_get_functiondef(proc),'UTF8')),'hex')
  or not has_function_privilege(ro,proc,'EXECUTE') or has_function_privilege(t.worker_oid,proc,'EXECUTE')
  then return false;end if;
 if not exists(select 1 from world_v2.world_actor_binding x where x.world_id=p_world and x.binding_ref=b.actor_binding_ref
  and x.original_sha256=b.actor_original_sha256 and x.actor_id~'^ACTOR_BENEFICIAL_RENT_[A-Z0-9_]+$'
  and not exists(select 1 from world_v2.world_actor_binding_revocation y where y.world_id=x.world_id and y.binding_ref=x.binding_ref))
 then return false;end if;
 return true;
end $fn$;
revoke all on function private.assert_continuous_beneficial_rent_publisher(text,text,text,boolean) from public,anon,authenticated,service_role;

-- A single exact earliest event; caller cannot choose country, period, actor,
-- command, clock or payload. The worker's expected checkpoint is CAS only.
-- Existing revocation fence, current control/lease and true paid history
-- are held/revalidated in this same writable RR transaction.
create function world_v2.publish_continuous_beneficial_rent_due(
 p_world text,p_registration text,p_revision bigint,p_fact text,p_expected_version bigint
) returns world_v2.command_submission language plpgsql volatile security definer
set search_path=pg_catalog,pg_temp set timezone='UTC' as $fn$
declare t private.season1_continuous_ticket; b private.season1_continuous_beneficial_rent_custody;
 cb private.season1_runtime_clock_binding; ctl private.season1_continuous_control; f private.season1_continuous_lease_fact; lease world_v2.world_writer_lease;
 a world_v2.world_actor_binding; h jsonb; e jsonb; m world_v2.opening_beneficial_rent_manifest;
 selected record; src world_v2.postwar_beneficial_rent_source; c world_v2.command_submission; pub world_v2.postwar_beneficial_rent_publication;
 q world_v2.command_queue; v bigint; n text; key text; id text; payload text; fp text; at_real timestamptz; expiry timestamptz;
begin
 if current_setting('transaction_isolation') not in ('repeatable read','serializable')
  or current_setting('transaction_read_only')<>'off' then raise exception 'RENT_FORMAL_HELD_SNAPSHOT_REQUIRED' using errcode='25001';end if;
 if current_setting('role') is distinct from 'world_v2_beneficial_rent_source_publisher'
  or system_user is distinct from 'scram-sha-256:'||session_user or p_world like 'WORLD_TEST_ONLY_%'
  then raise exception 'RENT_FORMAL_SEPARATE_SCRAM_PUBLISHER_REQUIRED' using errcode='42501';end if;
 -- Same ordering as the resident: clock binding first, then ticket.
 select * into strict cb from private.season1_runtime_clock_binding where world_id=p_world and registration_ref=p_registration for update;
 select * into strict t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration for share;
 if cb.registration_sha256 is distinct from encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex')
  or cb.worker_id is distinct from t.worker_id or cb.seed_fingerprint is distinct from t.seed_fingerprint
  or cb.admission_ref is distinct from t.admission_ref or cb.opening_batch_id is distinct from t.opening_batch_id
  or cb.candidate_sha256 is distinct from t.host_candidate_sha256 or cb.fence<>1
  then raise exception 'RENT_FORMAL_CLOCK_BINDING_REQUIRED' using errcode='42501';end if;
 select * into strict b from private.season1_continuous_beneficial_rent_custody where world_id=p_world for share;
 if b.publisher_pid<>pg_backend_pid() or b.publisher_oid<>session_user::regrole::oid
  or private.assert_continuous_beneficial_rent_publisher(p_world,p_registration,t.due_adapter_sha256,true) is not true
  then raise exception 'RENT_FORMAL_EXACT_PUBLISHER_BINDING_REQUIRED' using errcode='42501';end if;
 if world_v2.assert_continuous_registered_host(p_world,p_registration,t.host_candidate_sha256,t.due_adapter_sha256,true) is not true
  then raise exception 'RENT_FORMAL_ACTUAL_HOST_REQUIRED' using errcode='42501';end if;
 select * into strict ctl from private.season1_continuous_control where world_id=p_world and registration_ref=p_registration for update;
 if ctl.revoked_at is not null or ctl.anchor_real>clock_timestamp() or t.clock_source_ref like 'TEST_ONLY_%'
  or t.valid_from>clock_timestamp() or t.valid_until<=clock_timestamp()
  then raise exception 'RENT_FORMAL_RUNNING_OWNER_REQUIRED' using errcode='42501';end if;
 if not exists(select 1 from private.season1_runtime_clock_start x where x.world_id=p_world and x.receipt_id=ctl.start_receipt_id and x.anchor_real=ctl.anchor_real)
  then raise exception 'RENT_FORMAL_ACTUAL_START_RECEIPT_REQUIRED' using errcode='42501';end if;
 select * into strict lease from world_v2.world_writer_lease where world_id=p_world for share;
 select * into strict f from private.season1_continuous_lease_fact where world_id=p_world order by ordinal desc limit 1;
 if lease.holder_id is distinct from t.worker_id or lease.fencing_token<>1 or lease.lease_expires_at_real<=clock_timestamp()
  or (f.registration_ref,f.start_receipt_id,f.holder_id,f.fencing_token,f.acquired_at_real,f.renewed_at_real,f.lease_expires_at_real)
   is distinct from (p_registration,ctl.start_receipt_id,lease.holder_id,lease.fencing_token,lease.acquired_at_real,lease.renewed_at_real,lease.lease_expires_at_real)
  then raise exception 'RENT_FORMAL_CURRENT_LEASE_REQUIRED' using errcode='42501';end if;
 foreach n in array array['runtime_admission_publication_revocation','postwar_beneficial_rent_revocation','postwar_beneficial_rent_publication_revocation','world_actor_binding_revocation'] loop
  if not exists(select 1 from pg_trigger x where x.tgrelid=to_regclass('world_v2.'||n)
   and x.tgname='a00_postwar_revocation_fence' and x.tgfoid=to_regprocedure('world_v2.advance_postwar_revocation_fence()') and x.tgenabled='O' and not x.tgisinternal)
   then raise exception 'RENT_FORMAL_REVOCATION_FENCE_REQUIRED' using errcode='55000';end if;
 end loop;
 perform 1 from world_v2.postwar_source_revocation_fence x where x.world_id=p_world for share;
 if not found or world_v2.continuous_opening_authority(p_world,t.admission_ref,t.preopen_capacity_sha256,true) is not true
  then raise exception 'RENT_FORMAL_CURRENT_ADMISSION_REQUIRED' using errcode='55000';end if;
 if private.assert_continuous_beneficial_rent_publisher(p_world,p_registration,t.due_adapter_sha256,true) is not true then raise exception 'RENT_FORMAL_EXACT_PUBLISHER_BINDING_REQUIRED' using errcode='42501';end if;
 select * into strict a from world_v2.world_actor_binding where world_id=p_world and binding_ref=b.actor_binding_ref and original_sha256=b.actor_original_sha256;
 h:=private.season1_runtime_clock_current(p_world);
 if h is null or h->>'startReceiptId' is distinct from ctl.start_receipt_id or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact
  then raise exception 'RENT_FORMAL_CLOCK_CHECKPOINT_CHANGED' using errcode='40001';end if;
 select world_version into strict v from world_v2.world_head where world_id=p_world for share;
 if v is distinct from p_expected_version then raise exception 'RENT_FORMAL_HEAD_CHANGED' using errcode='40001';end if;
 select x into e from jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
 where x->>'status'='PENDING' and (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric
 order by (x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C" limit 1;
 if not found or e->>'eventType' is distinct from 'BENEFICIAL_HOUSING_RENT_DUE_V1' or e->>'priorityId' is distinct from 'ORDER_PRIORITY_000'
  or e->>'scheduledEventId' is distinct from e->>'idempotencyKey'
  or coalesce(e->>'idempotencyKey','')!~'^BENEFICIAL_RENT_[A-F0-9]{48}$' then raise exception 'RENT_FORMAL_FIRST_EVENT_REQUIRED' using errcode='55000';end if;
 key:=e->>'idempotencyKey';id:='COMMAND_'||key;
 select * into strict m from world_v2.opening_beneficial_rent_manifest where world_id=p_world and seed_id=t.seed_id;
 select l.country_id,l.lease_id,l.receipt_fingerprint,p.paid_period_count into strict selected
 from world_v2.read_beneficial_rent_paid_frontier(p_world,m.manifest_sha256,(h->>'simTime')::bigint,v)p
 join world_v2.opening_beneficial_rent_lease_index l on l.world_id=p_world and l.country_id=p.country_id and l.lease_id=p.lease_id and l.receipt_fingerprint=p.genesis_receipt_fingerprint
 where l.start_tick::numeric+(p.paid_period_count::numeric+1)*l.period_ticks::numeric=(e->>'dueSimTime')::numeric
  and (e->>'dueSimTime')::numeric<=l.end_tick and key='BENEFICIAL_RENT_'||upper(substr(encode(sha256(convert_to('SHA-256'||chr(10)||
  world_v2.canonical_json(jsonb_build_object('leaseId',l.lease_id,'periodIndex',p.paid_period_count::text,'receipt',l.receipt_fingerprint)),'UTF8')),'hex'),1,48));
 select * into strict src from world_v2.postwar_beneficial_rent_source s where s.world_id=p_world and s.country_id=selected.country_id
  and s.seed_id=t.seed_id and s.seed_fingerprint=t.seed_fingerprint and s.admission_ref=t.admission_ref and s.receipt_fingerprint=selected.receipt_fingerprint;
 if not exists(select 1 from world_v2.opening_beneficial_rent_country_index x where x.world_id=p_world and x.country_id=src.country_id
  and x.source_id=src.source_id and x.source_payload_hash=src.source_payload_hash and x.receipt_fingerprint=src.receipt_fingerprint)
  or exists(select 1 from world_v2.postwar_beneficial_rent_revocation x where x.world_id=p_world and x.registration_ref=src.registration_ref)
  then raise exception 'RENT_FORMAL_EXACT_ORIGINAL_REQUIRED' using errcode='55000';end if;
 payload:=world_v2.canonical_json(jsonb_build_object('schemaVersion','beneficial-housing-rent-command.v1','genesisReceiptFingerprint',src.receipt_fingerprint,
  'leaseId',selected.lease_id,'periodIndex',selected.paid_period_count::text));
 fp:='sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||world_v2.canonical_json(jsonb_build_object(
  'actorId',a.actor_id,'authSubject',a.auth_subject::text,'commandId',id,'commandType','POSTWAR_BENEFICIAL_HOUSING_RENT_V1','countryId',src.country_id,
  'expectedWorldVersion',v::text,'idempotencyKey',key,'officeId',null,'canonicalPayload',payload,'schemaVersion','command-v1','simTime',h->>'simTime','worldId',p_world)),'UTF8')),'hex');
 at_real:=date_trunc('milliseconds',clock_timestamp());expiry:=least(t.valid_until,lease.lease_expires_at_real);
 if at_real<ctl.anchor_real or expiry<=at_real then raise exception 'RENT_FORMAL_EXPIRED_BEFORE_PUBLICATION';end if;
 -- An existing exact publication is a readback, not another enqueue.
 select * into c from world_v2.command_submission x where x.world_id=p_world and x.idempotency_key=key;
 if not found then
  insert into world_v2.command_submission(world_id,command_id,idempotency_key,command_type,schema_version,canonical_payload,payload_sha256,command_fingerprint,
   auth_subject,actor_id,country_id,office_id,expected_world_version,sim_time,correlation_id,submitted_at_real)
  values(p_world,id,key,'POSTWAR_BENEFICIAL_HOUSING_RENT_V1','command-v1',payload,'sha256:'||encode(sha256(convert_to('SHA-256'||chr(10)||payload,'UTF8')),'hex'),fp,
   a.auth_subject,a.actor_id,src.country_id,null,v,(h->>'simTime')::bigint,id,at_real) returning * into c;
  insert into world_v2.postwar_beneficial_rent_publication(world_id,country_id,publication_ref,registration_ref,command_id,command_fingerprint,worker_id,clock_binding_ref,clock_sim_time,valid_from_real,valid_until_real)
  values(p_world,src.country_id,'RENT_PUBLICATION_'||upper(encode(sha256(convert_to(fp,'UTF8')),'hex')),src.registration_ref,id,fp,t.worker_id,t.clock_source_ref,h->>'simTime',at_real,expiry);
  insert into world_v2.command_queue(world_id,command_id,authority_kind,available_at_sim_time)values(p_world,id,'VERSIONED_AUTOMATIC',(h->>'simTime')::bigint);
 end if;
 select * into strict pub from world_v2.postwar_beneficial_rent_publication x where x.world_id=p_world and x.command_id=id;
 select * into strict q from world_v2.command_queue x where x.world_id=p_world and x.command_id=id;
 if c.command_id is distinct from id or c.command_fingerprint is distinct from fp
  or (pub.registration_ref,pub.command_fingerprint,pub.worker_id,pub.clock_binding_ref,pub.clock_sim_time) is distinct from (src.registration_ref,fp,t.worker_id,t.clock_source_ref,h->>'simTime')
  or pub.valid_from_real>at_real or pub.valid_until_real<=at_real or pub.valid_until_real>expiry
  or q.authority_kind is distinct from 'VERSIONED_AUTOMATIC' or q.queue_state is distinct from 'PENDING' or q.priority_rank<>0 or q.available_at_sim_time is distinct from (h->>'simTime')::bigint
  or exists(select 1 from world_v2.postwar_beneficial_rent_publication_revocation x where x.world_id=p_world and x.publication_ref=pub.publication_ref)
  then raise exception 'RENT_FORMAL_EXISTING_PUBLICATION_CONFLICT' using errcode='23514';end if;
 return c;
end $fn$;
revoke all on function world_v2.publish_continuous_beneficial_rent_due(text,text,bigint,text,bigint) from public,anon,authenticated,service_role;
-- Deliberately no EXECUTE enrollment. Protected release must attest and grant
-- the exact fixed publisher function to the existing isolated publisher role.
commit;
