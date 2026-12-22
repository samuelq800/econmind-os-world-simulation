-- Review-only companion to continuous clock, not a production migration.
-- The existing Social owner is the sole issuer: derive its exact original
-- command id, recognize only its immutable publication and never insert a queue.
-- Caller still needs the full registered continuous owner and schedule journal.
begin;
create function private.continuous_social_match_due_source(p_world text,p_event jsonb)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare c world_v2.command_submission;r world_v2.command_receipt;g world_v2.social_operating_match_publisher;expected text;
begin
 if p_event->>'eventType' is distinct from 'SOCIAL_JOB_MATCH_DUE_V1' or p_event->>'priorityId' is distinct from 'ORDER_PRIORITY_000'
  or p_event->>'status' is distinct from 'PENDING' then return null;end if;
 select * into c from world_v2.command_submission x where x.world_id=p_world and x.command_id=p_event->>'scheduledEventId'
  and x.command_type='CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1' and x.office_id='SOCIAL';
 if not found or c.canonical_payload::jsonb->>'dueDayIndex' is distinct from '0'
  or c.sim_time<0 or c.sim_time>=86400000 or p_event->>'dueSimTime' is distinct from c.sim_time::text then return null;end if;
 select * into r from world_v2.command_receipt x where x.world_id=p_world and x.command_id=c.command_id and x.command_fingerprint=c.command_fingerprint and x.outcome='COMMITTED';
 if not found or not exists(select 1 from world_v2.authoritative_event x where x.world_id=p_world and x.causation_command_id=c.command_id
  and x.world_version=r.world_version_after and x.event_type='SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1' and x.sim_time=c.sim_time
  and x.event_id in(select jsonb_array_elements_text(r.event_ids))) then return null;end if;
 select * into g from world_v2.social_operating_match_publisher x where x.world_id=p_world and x.country_id=c.country_id;
 if not found or g.rule_version<>'SOCIAL_JOB_MATCH_RULE_V1'
  or exists(select 1 from world_v2.social_operating_match_publisher_revocation x where x.grant_ref=g.grant_ref)
  or exists(select 1 from world_v2.social_operating_source_revocation x where x.registration_ref=g.registration_ref)
  then return null;end if;
 -- Match the existing SQL publisher byte-for-byte: PG jsonb array text (not
 -- canonical_json) is deliberately its established idempotency contract.
 expected:='COMMAND_SOCIAL_MATCH_'||upper(encode(sha256(convert_to(jsonb_build_array(g.grant_ref,c.command_fingerprint,g.rule_version)::text,'UTF8')),'hex'));
 if p_event->>'idempotencyKey' is distinct from expected then return null;end if;
 return jsonb_build_object('countryId',c.country_id,'planCommandId',c.command_id,'planFingerprint',c.command_fingerprint,
  'grantRef',g.grant_ref,'expectedCommandId',expected);
end $fn$;
revoke all on function private.continuous_social_match_due_source(text,jsonb) from public,anon,authenticated,service_role;

create function private.continuous_social_match_publication_link(p_world text,p_event jsonb,p_due_key text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare src jsonb;c world_v2.command_submission;pub world_v2.social_operating_match_publication;
begin
 src:=private.continuous_social_match_due_source(p_world,p_event);
 if src is null then return null;end if;
 select * into pub from world_v2.social_operating_match_publication x where x.world_id=p_world and x.plan_command_id=src->>'planCommandId' and x.rule_version='SOCIAL_JOB_MATCH_RULE_V1';
 if not found then return null;end if;
 if pub.grant_ref is distinct from src->>'grantRef' or pub.command_id is distinct from src->>'expectedCommandId'
  then raise exception 'SOCIAL_DUE_PUBLICATION_SCOPE_INVALID';end if;
 select * into strict c from world_v2.command_submission x where x.world_id=p_world and x.command_id=pub.command_id and x.command_fingerprint=pub.command_fingerprint;
 if c.command_type<>'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1' or c.office_id is not null or c.country_id is distinct from src->>'countryId'
  or c.idempotency_key is distinct from pub.command_id or c.canonical_payload::jsonb->>'planCommandId' is distinct from src->>'planCommandId'
  or c.canonical_payload::jsonb->>'planFingerprint' is distinct from src->>'planFingerprint'
  or c.canonical_payload::jsonb->>'ruleVersion' is distinct from pub.rule_version
  or c.canonical_payload::jsonb->>'dueDayIndex' is distinct from '0'
  or c.sim_time::text is distinct from p_event->>'dueSimTime' then raise exception 'SOCIAL_DUE_COMMAND_SCOPE_INVALID';end if;
 return jsonb_build_object('dueKey',p_due_key,'commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
end $fn$;
revoke all on function private.continuous_social_match_publication_link(text,jsonb,text) from public,anon,authenticated,service_role;
-- No grants, no enrollment, no generic router substitution or auto-start.
commit;
