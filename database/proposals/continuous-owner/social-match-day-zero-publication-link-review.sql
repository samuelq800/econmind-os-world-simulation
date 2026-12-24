BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_PUBLICATION_LINK_REVIEW_ONLY_UNBOUND'; END $review_only$;
create or replace function world_v2.stage_continuous_due_intent(p_world text,p_registration text,p_key text,p_event jsonb,p_start text)
returns jsonb language plpgsql volatile security definer set search_path=pg_catalog,pg_temp as $fn$
declare a jsonb;src jsonb;c world_v2.command_submission;pub world_v2.postwar_industry_work_publication;wage jsonb;social jsonb;
begin
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',true);
 if a is null or a->>'mode' is distinct from 'RUNNING' or a->>'startReceiptId' is distinct from p_start
  or p_key is distinct from encode(sha256(convert_to(jsonb_build_array('season1-due-v1',p_world,p_start,p_event-'status')::text,'UTF8')),'hex')
  then raise exception 'INDUSTRY_DUE_CURRENT_OWNER_REQUIRED' using errcode='42501';end if;
 IF p_event->>'eventType'='SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' THEN
  src:=private.continuous_social_match_day_zero_due_source(p_world,p_event);
  IF src IS NULL OR src->>'startReceiptId' IS DISTINCT FROM p_start THEN RETURN NULL;END IF;
  social:=world_v2.read_continuous_social_match_day_zero_publication(p_world,src->>'countryId',src->>'planCommandId',src->>'planFingerprint');
  IF social IS NULL THEN RETURN NULL;END IF;
  IF coalesce(social->>'commandId','')!~'^COMMAND_SOCIAL_MATCH_[A-F0-9]{64}$' OR coalesce(social->>'commandFingerprint','')!~'^sha256:[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_LINK_PUBLICATION_SCOPE_INVALID';END IF;
  RETURN jsonb_build_object('dueKey',p_key,'commandId',social->>'commandId','commandFingerprint',social->>'commandFingerprint');
 END IF;
 IF p_event->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' THEN
  wage:=private.continuous_industry_wage_due_publication(p_world,p_event);
  IF wage IS NULL THEN RETURN NULL;END IF;
  RETURN jsonb_build_object('dueKey',p_key,'commandId',wage->>'commandId','commandFingerprint',wage->>'commandFingerprint');
 END IF;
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
COMMIT;