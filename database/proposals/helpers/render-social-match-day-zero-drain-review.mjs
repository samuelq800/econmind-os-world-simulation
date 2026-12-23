/** Exact source-only composition. Preserve existing WORK/WAGE rules, add the
 * committed Social day-zero intent. No trigger attachment or new grants. */
import { createHash } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
const one = (s, a, b) => {
  if (s.split(a).length !== 2)
    throw Error('SOCIAL_DRAIN_EXACT_ANCHOR_REQUIRED');
  return s.replace(a, () => b);
};
export function renderSocialMatchDayZeroDrainReview(wage, capture) {
  if (
    H(wage) !==
      'ffdc790176d2c264bbe8444c56c0141302cda43b82b76680f344337c77453187' ||
    H(capture) !==
      '9622e6be4c140c57eeae50f99d49c8b59dec324b2ba8de286f6c6032c762aaf1'
  )
    throw Error('SOCIAL_DRAIN_EXACT_ORIGINAL_BYTES_REQUIRED');
  let reg = wage.match(
    /create or replace function world_v2\.register_next_continuous_industry_schedule\([\s\S]*?\nend \$fn\$;/iu,
  )?.[0];
  if (!reg) throw Error('SOCIAL_DRAIN_EXACT_FUNCTION_REQUIRED');
  reg = one(
    reg,
    "when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then private.continuous_industry_wage_due_source(p_world,event) is not null else false end",
    "when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then private.continuous_industry_wage_due_source(p_world,event) is not null when 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' then private.continuous_social_match_day_zero_due_source(p_world,event) is not null else false end",
  );
  reg = one(
    reg,
    "when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then (event->>'dueSimTime')::numeric<>sim else true end",
    "when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then (event->>'dueSimTime')::numeric<>sim when 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' then (event->>'dueSimTime')::numeric<>sim else true end",
  );
  const src = `CREATE FUNCTION private.continuous_social_match_day_zero_due_source(p_world text,p_event jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE src jsonb;i private.season1_runtime_schedule_intent;r world_v2.command_receipt;d bigint;
BEGIN
 IF p_event->>'eventType' IS DISTINCT FROM 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' OR p_event->>'priorityId' IS DISTINCT FROM 'ORDER_PRIORITY_000'
  OR p_event->>'status' IS DISTINCT FROM 'PENDING' OR coalesce(p_event->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,7})$' THEN RETURN NULL;END IF;
 src:=private.continuous_social_match_day_zero_plan(p_world,p_event->>'scheduledEventId');
 IF src IS NULL OR p_event->>'idempotencyKey' IS DISTINCT FROM src->>'schedulerKey' THEN RETURN NULL;END IF;
 d:=(p_event->>'dueSimTime')::bigint;
 IF d<(src->>'planSimTime')::bigint OR d>=86400000 THEN RETURN NULL;END IF;
 SELECT * INTO i FROM private.season1_runtime_schedule_intent x WHERE x.world_id=p_world AND x.schedule_command_id=src->>'planCommandId';
 IF NOT FOUND OR i.event_original IS DISTINCT FROM p_event OR i.command_fingerprint IS DISTINCT FROM src->>'planFingerprint' THEN RETURN NULL;END IF;
 SELECT * INTO r FROM world_v2.command_receipt x WHERE x.world_id=p_world AND x.command_id=i.schedule_command_id AND x.command_fingerprint=i.command_fingerprint AND x.outcome='COMMITTED';
 IF NOT FOUND OR i.receipt_sha256 IS DISTINCT FROM encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') THEN RETURN NULL;END IF;
 RETURN src||jsonb_build_object('dueSimTime',d::text,'startReceiptId',i.start_receipt_id);
END $fn$;
REVOKE ALL ON FUNCTION private.continuous_social_match_day_zero_due_source(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;`;
  const read = `CREATE FUNCTION world_v2.read_continuous_social_match_day_zero_due_source(p_world text,p_registration text,p_revision bigint,p_fact text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $fn$
DECLARE a jsonb;h jsonb;e jsonb;s jsonb;
BEGIN
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',false);
 h:=private.season1_runtime_clock_current(p_world);
 IF a IS NULL OR a->>'mode' IS DISTINCT FROM 'RUNNING' OR h IS NULL OR a->>'startReceiptId' IS DISTINCT FROM h->>'startReceiptId'
  OR (h->>'revision')::bigint IS DISTINCT FROM p_revision OR h->>'factSha256' IS DISTINCT FROM p_fact
 THEN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DUE_CURRENT_OWNER_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT x INTO e FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x WHERE x->>'status'='PENDING'
 AND (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric
 ORDER BY (x->>'dueSimTime')::numeric,(x->>'priorityId') COLLATE "C",(x->>'scheduledEventId') COLLATE "C" LIMIT 1;
 IF NOT FOUND OR e->>'eventType' IS DISTINCT FROM 'SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' THEN RETURN NULL;END IF;
 s:=private.continuous_social_match_day_zero_due_source(p_world,e);
 IF s IS NULL OR s->>'startReceiptId' IS DISTINCT FROM h->>'startReceiptId' OR (h->>'simTime')::numeric>=86400000 THEN
  RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DUE_PLAN_SCOPE_CHANGED' USING ERRCODE='55000';END IF;
 RETURN s;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.read_continuous_social_match_day_zero_due_source(text,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;`;
  const sql =
    "BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_DRAIN_REVIEW_ONLY_UNBOUND'; END $review_only$;\n" +
    src +
    '\n' +
    reg +
    '\n' +
    read +
    '\nCOMMIT;';
  if (/\bGRANT\b|CREATE TRIGGER|ALTER ROLE/i.test(sql))
    throw Error('SOCIAL_DRAIN_NO_GRANTS_OR_TRIGGER');
  return { classification: 'REVIEW_ONLY_NOT_EXECUTABLE', sql, sha256: H(sql) };
}
