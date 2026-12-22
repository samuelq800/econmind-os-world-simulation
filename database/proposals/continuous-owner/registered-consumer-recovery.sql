-- Review-only durable boundary around the one genuine resident consumer.
-- No ticket, login, new grant, queue injection, command execution or clock start.
begin;
do $guard$
begin
 if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
 or to_regprocedure('private.season1_continuous_owner(text,text,text,boolean)') is null
 or to_regprocedure('private.season1_runtime_clock_current(text)') is null
 then raise exception 'CONTINUOUS_RECOVERY_INSTALL_SCOPE';end if;
end $guard$;
create table private.season1_consumer_turn_begin(
 world_id text not null, ordinal bigint not null check(ordinal>0),
 registration_ref text not null, start_receipt_id text not null,
 clock_revision bigint not null check(clock_revision>=0), clock_fact_sha256 text not null check(clock_fact_sha256 ~ '^[a-f0-9]{64}$'),
 command_id text not null, command_fingerprint text not null check(command_fingerprint ~ '^sha256:[a-f0-9]{64}$'),
 begun_at timestamptz not null default clock_timestamp(),
 primary key(world_id,ordinal),unique(world_id,command_id)
);
create table private.season1_consumer_turn_end(
 world_id text not null, ordinal bigint not null,
 receipt_sha256 text not null check(receipt_sha256 ~ '^[a-f0-9]{64}$'),
 result_sha256 text not null check(result_sha256 ~ '^[a-f0-9]{64}$'),
 ended_at timestamptz not null default clock_timestamp(),
 primary key(world_id,ordinal),
 foreign key(world_id,ordinal) references private.season1_consumer_turn_begin(world_id,ordinal)
);
alter table private.season1_consumer_turn_begin enable row level security;
alter table private.season1_consumer_turn_end enable row level security;
revoke all on private.season1_consumer_turn_begin,private.season1_consumer_turn_end from public,anon,authenticated,service_role;
create trigger continuous_consume_begin_immutable before update or delete or truncate on private.season1_consumer_turn_begin
 for each statement execute function world_v2.reject_authoritative_history_mutation();
create trigger continuous_consume_end_immutable before update or delete or truncate on private.season1_consumer_turn_end
 for each statement execute function world_v2.reject_authoritative_history_mutation();

-- Read only the latest ordered custody fact. A crash after a BEGIN and before
-- receipt/publication acknowledgement cannot be converted into CLEAR.
create function private.continuous_consumer_clear(p_world text)
returns boolean language sql stable security definer set search_path=pg_catalog,pg_temp as $fn$
 select not exists(select 1 from world_v2.command_queue where world_id=p_world and queue_state='CLAIMED')
 and not exists(select 1 from (
   select ordinal from private.season1_consumer_turn_begin where world_id=p_world order by ordinal desc limit 1
 ) b where not exists(select 1 from private.season1_consumer_turn_end e where e.world_id=p_world and e.ordinal=b.ordinal))
$fn$;
revoke all on function private.continuous_consumer_clear(text) from public,anon,authenticated,service_role;

create function world_v2.read_continuous_consumer_recovery(p_world text,p_registration text)
returns text language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'READ_CLOCK',false);
 if a is null or a->>'mode' not in ('PREOPEN','RUNNING') then raise exception 'CONTINUOUS_RECOVERY_READ_AUTHORITY' using errcode='42501';end if;
 return case when private.continuous_consumer_clear(p_world) is true then 'CLEAR' else 'REQUIRED' end;
end $fn$;

create function world_v2.begin_continuous_consumer_turn(p_world text,p_registration text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb; h jsonb; q record; n bigint; fp text;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 if not found then raise exception 'CONTINUOUS_RECOVERY_CLOCK_BINDING_REQUIRED';end if;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or h->>'startReceiptId' is distinct from a->>'startReceiptId'
 then raise exception 'CONTINUOUS_RECOVERY_BEGIN_AUTHORITY' using errcode='42501';end if;
 if private.continuous_consumer_clear(p_world) is not true then raise exception 'CONTINUOUS_CONSUMER_REQUIRES_RECOVERY' using errcode='55000';end if;
 select v.command_id,v.queue_state into q from world_v2.command_queue v
  where v.world_id=p_world and v.queue_state in ('PENDING','CLAIMED') and v.available_at_sim_time<=(h->>'simTime')::bigint
  order by v.available_at_sim_time,v.priority_rank,v.command_id limit 1;
 if not found then return jsonb_build_object('status','IDLE');end if;
 if q.queue_state<>'PENDING' then raise exception 'CONTINUOUS_CONSUMER_REQUIRES_RECOVERY';end if;
 select command_fingerprint into strict fp from world_v2.command_submission where world_id=p_world and command_id=q.command_id;
 select coalesce(max(ordinal),0)+1 into n from private.season1_consumer_turn_begin where world_id=p_world;
 insert into private.season1_consumer_turn_begin(world_id,ordinal,registration_ref,start_receipt_id,clock_revision,clock_fact_sha256,command_id,command_fingerprint)
 values(p_world,n,p_registration,h->>'startReceiptId',(h->>'revision')::bigint,h->>'factSha256',q.command_id,fp);
 return jsonb_build_object('status','BEGUN','ordinal',n::text,'commandId',q.command_id);
end $fn$;

-- No automatic recovery, re-claim or skip. A trusted actual publisher returns
-- its acknowledgement only AFTER persisted publication; the database verifies
-- the canonical FINAL, exact current head and an actual non-revoked document.
-- Unknown/missing publication proof leaves the BEGIN permanently unresolved.
create function world_v2.finish_continuous_consumer_turn(p_world text,p_registration text,p_ordinal bigint,p_command text,p_result jsonb)
returns text language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb; h jsonb; b private.season1_consumer_turn_begin; r world_v2.command_receipt; w world_v2.world_head;
 country text; ack jsonb;
begin
 perform 1 from private.season1_runtime_clock_binding where world_id=p_world for update;
 if not found then raise exception 'CONTINUOUS_RECOVERY_CLOCK_BINDING_REQUIRED';end if;
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or h->>'startReceiptId' is distinct from a->>'startReceiptId'
 then raise exception 'CONTINUOUS_RECOVERY_FINISH_AUTHORITY' using errcode='42501';end if;
 select * into strict b from private.season1_consumer_turn_begin where world_id=p_world order by ordinal desc limit 1;
 if b.ordinal is distinct from p_ordinal or b.registration_ref is distinct from p_registration or b.command_id is distinct from p_command
 or b.start_receipt_id is distinct from h->>'startReceiptId' or b.clock_revision is distinct from (h->>'revision')::bigint
 or b.clock_fact_sha256 is distinct from h->>'factSha256'
 or exists(select 1 from private.season1_consumer_turn_end where world_id=p_world and ordinal=p_ordinal)
 or jsonb_typeof(p_result) is distinct from 'object' or p_result->>'status' is distinct from 'PROCESSED'
 or p_result->>'commandId' is distinct from p_command or octet_length(p_result::text)>16384
 then raise exception 'CONTINUOUS_RECOVERY_EXACT_TURN_REQUIRED' using errcode='55000';end if;
 select * into strict r from world_v2.command_receipt where world_id=p_world and command_id=p_command;
 if r.command_fingerprint is distinct from b.command_fingerprint or not exists(
 select 1 from world_v2.command_queue where world_id=p_world and command_id=p_command and queue_state='FINALIZED')
 or exists(select 1 from world_v2.command_queue where world_id=p_world and queue_state='CLAIMED')
 then raise exception 'CONTINUOUS_RECOVERY_FINAL_REQUIRED';end if;
 ack:=p_result->'derivedPublication';
 if r.outcome='COMMITTED' then
   select country_id into strict country from world_v2.command_submission where world_id=p_world and command_id=p_command;
   select * into strict w from world_v2.world_head where world_id=p_world;
   if r.world_version_after is distinct from w.world_version
   or ack->>'status' is distinct from 'PUBLISHED' or ack->>'commandId' is distinct from p_command
   or ack->>'countryId' is distinct from country or ack->'head'->>'worldId' is distinct from p_world
   or ack->'head'->>'worldVersion' is distinct from w.world_version::text
   or ack->'head'->>'eventSequence' is distinct from w.event_sequence::text
   or jsonb_typeof(ack->'documentCount') is distinct from 'number' or (ack->>'documentCount')::numeric<=0
   then raise exception 'CONTINUOUS_RECOVERY_DERIVED_ACK_REQUIRED';end if;
   if not exists(select 1 from world_v2.postwar_paged_current_document d where d.world_id=p_world and d.country_id=country
      and d.world_version=w.world_version and d.event_sequence=w.event_sequence
      and not exists(select 1 from world_v2.postwar_paged_current_revocation v where v.document_ref=d.document_ref))
   then raise exception 'CONTINUOUS_RECOVERY_DERIVED_PERSISTENCE_REQUIRED';end if;
 elsif r.outcome not in ('REJECTED','AUTHORIZATION_REVOKED') or ack is not null then
   raise exception 'CONTINUOUS_RECOVERY_FINAL_OUTCOME_REQUIRED';
 end if;
 insert into private.season1_consumer_turn_end(world_id,ordinal,receipt_sha256,result_sha256)
 values(p_world,b.ordinal,encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex'),encode(sha256(convert_to(p_result::text,'UTF8')),'hex'));
 return 'COMPLETED';
end $fn$;
revoke all on function world_v2.read_continuous_consumer_recovery(text,text),world_v2.begin_continuous_consumer_turn(text,text),world_v2.finish_continuous_consumer_turn(text,text,bigint,text,jsonb)
 from public,anon,authenticated,service_role;
-- Protected enrollment must bind only the existing direct, attested worker role.
commit;
