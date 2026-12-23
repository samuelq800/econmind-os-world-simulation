-- Review-only first actual domain mapping. Reuses the existing Industry
-- source-owner's immutable publication; no generic command INSERT/grant.
-- Does not enroll this family, issue an industry run or qualify a host.
begin;
create function private.continuous_industry_due_source(p_world text,p_event jsonb)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare c world_v2.command_submission;r world_v2.command_receipt; terms jsonb; key text;
begin
 if p_event->>'eventType' is distinct from 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' or p_event->>'priorityId' is distinct from 'ORDER_PRIORITY_000'
  or p_event->>'status' is distinct from 'PENDING' then return null;end if;
 select * into c from world_v2.command_submission x where x.world_id=p_world and x.command_id=p_event->>'scheduledEventId'
  and x.command_type='CORE_INDUSTRY_RUN_SCHEDULE_V1' and x.office_id='INDUSTRY';
 if not found then return null;end if;
 select * into r from world_v2.command_receipt x where x.world_id=p_world and x.command_id=c.command_id and x.command_fingerprint=c.command_fingerprint and x.outcome='COMMITTED';
 if not found or not exists(select 1 from world_v2.authoritative_event x where x.world_id=p_world and x.causation_command_id=c.command_id
   and x.world_version=r.world_version_after and x.event_type='INDUSTRY_FIRST_DAY_RUN_SCHEDULED_V1'
   and x.event_id in(select jsonb_array_elements_text(r.event_ids))) then return null;end if;
 terms:=c.canonical_payload::jsonb;
 key:='INDUSTRY_WORK_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(p_world,c.command_fingerprint,'INDUSTRY_FIRST_DAY_WORK_RULE_V1')),'UTF8')),'hex'));
 if p_event->>'idempotencyKey' is distinct from key or p_event->>'dueSimTime' is distinct from terms->>'endsAtSimTime'
  or coalesce(terms->>'facilityId','')='' or coalesce(terms->>'runId','')='' then return null;end if;
 return jsonb_build_object('countryId',c.country_id,'facilityId',terms->>'facilityId','runId',terms->>'runId','scheduleCommandId',c.command_id,
  'scheduleFingerprint',c.command_fingerprint,'sourceRef',terms->>'sourceRef','expectedCommandId','COMMAND_'||key);
end $fn$;
revoke all on function private.continuous_industry_due_source(text,jsonb) from public,anon,authenticated,service_role;

-- Trusted continuous worker asks only for the real earliest due original.
-- Publisher remains the existing separate source/publisher connection.
create function world_v2.read_continuous_industry_due_source(p_world text,p_registration text,p_revision bigint,p_fact text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;h jsonb;e jsonb;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',false);
 h:=private.season1_runtime_clock_current(p_world);
 if a is null or a->>'mode' is distinct from 'RUNNING' or h is null or a->>'startReceiptId' is distinct from h->>'startReceiptId'
   or (h->>'revision')::bigint is distinct from p_revision or h->>'factSha256' is distinct from p_fact then raise exception 'INDUSTRY_DUE_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 select x into e from jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x where x->>'status'='PENDING'
   and (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric
 order by (x->>'dueSimTime')::numeric,(x->>'priorityId') collate "C",(x->>'scheduledEventId') collate "C" limit 1;
 if not found then return null;end if;
 return private.continuous_industry_due_source(p_world,e);
end $fn$;
revoke all on function world_v2.read_continuous_industry_due_source(text,text,bigint,text) from public,anon,authenticated,service_role;

-- No enqueue/write here. Recover the exact real existing publication from its
-- source table, after registered publisher completed; a crash between publish
-- and link reuses the source's canonical ID, never republishes a new command.
create function world_v2.stage_continuous_due_intent(p_world text,p_registration text,p_key text,p_event jsonb,p_start text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;src jsonb;c world_v2.command_submission;pub world_v2.postwar_industry_work_publication;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode' is distinct from 'RUNNING' or a->>'startReceiptId' is distinct from p_start
  or p_key is distinct from encode(sha256(convert_to(jsonb_build_array('season1-due-v1',p_world,p_start,p_event-'status')::text,'UTF8')),'hex')
  then raise exception 'INDUSTRY_DUE_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 src:=private.continuous_industry_due_source(p_world,p_event);
 if src is null then return null;end if;
 select * into pub from world_v2.postwar_industry_work_publication x where x.world_id=p_world and x.schedule_command_id=src->>'scheduleCommandId';
 if not found then return null;end if;
 if pub.command_id is distinct from src->>'expectedCommandId' or pub.source_ref is distinct from src->>'sourceRef'
  or pub.rule_version is distinct from 'INDUSTRY_FIRST_DAY_WORK_RULE_V1' then raise exception 'INDUSTRY_DUE_PUBLICATION_SCOPE_INVALID';end if;
 select * into strict c from world_v2.command_submission x where x.world_id=p_world and x.command_id=pub.command_id and x.command_fingerprint=pub.command_fingerprint;
 if c.command_type<>'CORE_INDUSTRY_FIRST_DAY_WORK_V1' or c.office_id is not null or c.country_id is distinct from src->>'countryId'
  or c.idempotency_key is distinct from pub.command_id or c.canonical_payload::jsonb->>'runId' is distinct from src->>'runId'
  or c.canonical_payload::jsonb->>'scheduleCommandFingerprint' is distinct from src->>'scheduleFingerprint' then raise exception 'INDUSTRY_DUE_COMMAND_SCOPE_INVALID';end if;
 return jsonb_build_object('dueKey',p_key,'commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
end $fn$;
revoke all on function world_v2.stage_continuous_due_intent(text,text,text,jsonb,text) from public,anon,authenticated,service_role;
-- No worker grants; protected release must enroll actual source + consumer,
-- durable scheduling of committed runs, and ALL required due families.
-- This is not the missing assert_continuous_due_consumer_ownership verifier.
commit;
