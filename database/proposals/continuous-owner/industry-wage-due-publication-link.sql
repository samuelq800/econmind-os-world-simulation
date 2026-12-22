-- Review-only companion. Work receipt -> exact existing wage publisher; no
-- command/queue insertion, activation grant, clock start or new source owner.
begin;
create function private.continuous_industry_wage_due_source(p_world text,p_event jsonb)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare e world_v2.authoritative_event;c world_v2.command_submission;r world_v2.command_receipt;a world_v2.runtime_opening_admission;s world_v2.postwar_industry_first_day_source;body jsonb;key text;
begin
 if p_event->>'eventType' is distinct from 'INDUSTRY_OPERATING_WAGE_DUE_V1' or p_event->>'priorityId' is distinct from 'ORDER_PRIORITY_000'
  or p_event->>'status' is distinct from 'PENDING' then return null;end if;
 select * into e from world_v2.authoritative_event x where x.world_id=p_world and x.event_id=p_event->>'scheduledEventId'
  and x.event_type='INDUSTRY_FIRST_DAY_WORK_COMPLETED_V1' and x.corrects_event_id is null;
 if not found or p_event->>'dueSimTime' is distinct from e.sim_time::text
  or e.payload_sha256 is distinct from 'sha256:'||world_v2.authoritative_sha256(E'SHA-256\n'||e.canonical_payload) then return null;end if;
 select * into c from world_v2.command_submission x where x.world_id=p_world and x.command_id=e.causation_command_id
  and x.command_type='CORE_INDUSTRY_FIRST_DAY_WORK_V1' and x.office_id is null;
 if not found then return null;end if;
 select * into r from world_v2.command_receipt x where x.world_id=p_world and x.command_id=c.command_id and x.command_fingerprint=c.command_fingerprint
  and x.outcome='COMMITTED' and x.world_version_after=e.world_version and x.event_ids=jsonb_build_array(e.event_id);
 if not found or exists(select 1 from world_v2.financial_posting_batch x where x.world_id=p_world and x.causation_command_id=c.command_id)
  or exists(select 1 from world_v2.inventory_posting x where x.world_id=p_world and x.causation_command_id=c.command_id) then return null;end if;
 select * into a from world_v2.runtime_opening_admission x where x.world_id=p_world;
 if not found then return null;end if;
 body:=e.canonical_payload::jsonb;
 if body->>'schemaVersion' is distinct from 'postwar-industry-completed-work-v1' or body->>'seedId' is distinct from a.seed_id
  or body->>'seedFingerprint' is distinct from a.seed_fingerprint or body->>'admissionRef' is distinct from a.admission_ref
  or body->>'worldId' is distinct from p_world or body->>'countryId' is distinct from c.country_id or e.sim_time<0 or e.sim_time>=86400000 then return null;end if;
 select * into s from world_v2.postwar_industry_first_day_source x where x.world_id=p_world and x.country_id=c.country_id
  and x.facility_id=body->>'facilityId' and x.source_ref=body->'policy'->>'sourceRef'
  and x.source_sha256=body->'policy'->>'sourceRawSha256' and x.seed_id=a.seed_id and x.seed_fingerprint=a.seed_fingerprint and x.admission_ref=a.admission_ref;
 if not found or s.source_sha256<>encode(sha256(convert_to(s.source_text,'UTF8')),'hex')
  or exists(select 1 from world_v2.postwar_industry_first_day_source_revocation x where x.world_id=p_world and x.source_ref=s.source_ref)
  or exists(select 1 from world_v2.postwar_industry_original_revocation x where x.world_id=p_world and x.registration_ref=s.registration_ref)
  then return null;end if;
 key:='INDUSTRY_WAGE_'||upper(encode(sha256(convert_to(world_v2.canonical_json(jsonb_build_array(p_world,a.seed_fingerprint,e.event_fingerprint,'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2')),'UTF8')),'hex'));
 if p_event->>'idempotencyKey' is distinct from key or coalesce(body->>'runId','')='' then return null;end if;
 return jsonb_build_object('countryId',c.country_id,'facilityId',body->>'facilityId','runId',body->>'runId',
  'workEventId',e.event_id,'workEventFingerprint',e.event_fingerprint,'sourceRef',s.source_ref,'seedFingerprint',a.seed_fingerprint,'admissionRef',a.admission_ref,'expectedCommandId','COMMAND_'||key);
end $fn$;
revoke all on function private.continuous_industry_wage_due_source(text,jsonb) from public,anon,authenticated,service_role;
create function private.continuous_industry_wage_publication_link(p_world text,p_event jsonb,p_due_key text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare src jsonb;c world_v2.command_submission;pub world_v2.postwar_industry_wage_publication;
begin
 src:=private.continuous_industry_wage_due_source(p_world,p_event);
 if src is null then return null;end if;
 select * into pub from world_v2.postwar_industry_wage_publication x where x.world_id=p_world and x.work_event_id=src->>'workEventId'
  and x.policy_version='INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2';
 if not found then return null;end if;
 if pub.command_id is distinct from src->>'expectedCommandId' or pub.work_event_fingerprint is distinct from src->>'workEventFingerprint'
  or pub.country_id is distinct from src->>'countryId' or pub.facility_id is distinct from src->>'facilityId' or pub.run_id is distinct from src->>'runId'
  or pub.source_ref is distinct from src->>'sourceRef' or pub.seed_fingerprint is distinct from src->>'seedFingerprint' or pub.admission_ref is distinct from src->>'admissionRef'
  then raise exception 'WAGE_DUE_PUBLICATION_SCOPE_INVALID';end if;
 select * into strict c from world_v2.command_submission x where x.world_id=p_world and x.command_id=pub.command_id and x.command_fingerprint=pub.command_fingerprint;
 if c.command_type<>'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1' or c.office_id is not null or c.country_id is distinct from src->>'countryId'
  or c.idempotency_key is distinct from p_event->>'idempotencyKey' or c.canonical_payload::jsonb->>'workEventId' is distinct from src->>'workEventId'
  or c.canonical_payload::jsonb->>'workEventFingerprint' is distinct from src->>'workEventFingerprint'
  or c.canonical_payload::jsonb->>'policyVersion' is distinct from pub.policy_version
  or c.sim_time<(p_event->>'dueSimTime')::bigint or c.sim_time>=86400000 then raise exception 'WAGE_DUE_COMMAND_SCOPE_INVALID';end if;
 return jsonb_build_object('dueKey',p_due_key,'commandId',c.command_id,'commandFingerprint',c.command_fingerprint);
end $fn$;
revoke all on function private.continuous_industry_wage_publication_link(text,jsonb,text) from public,anon,authenticated,service_role;
-- No grants or generic router substitution. Same-tick registration and
-- deterministic completion prefix require complete independent composition.
commit;
