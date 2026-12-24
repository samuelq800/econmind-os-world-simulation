/** Review-only exact composition, no execution or trigger attachment.
 * Original WORK scheduler and due-link programs are pinned by bytes. */
import { createHash } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
const one = (s, a, b) => {
  if (s.split(a).length !== 2) throw Error('WAGE_DRAIN_EXACT_ANCHOR_REQUIRED');
  return s.replace(a, () => b);
};
function extract(s, name) {
  const re = new RegExp(
      'create function world_v2\\.' + name + '\\([\\s\\S]*?\\nend \\$fn\\$;',
      'iu',
    ),
    m = s.match(re);
  if (!m) throw Error('WAGE_DRAIN_EXACT_FUNCTION_REQUIRED');
  return m[0].replace('create function', 'create or replace function');
}
export function renderWageDrainReview(schedule, link) {
  if (
    H(schedule) !==
      '713b0154156fe09d7d02059b1043eadc08cda98e917e259b18b3ede1f014518d' ||
    H(link) !==
      '2615bcd40c8435a8c4b03eb4a61ff58a5a925efca4da70b1bcfa5b1611034cd7'
  )
    throw Error('WAGE_DRAIN_EXACT_ORIGINAL_BYTES');
  let reg = extract(schedule, 'register_next_continuous_industry_schedule');
  reg = one(
    reg,
    'or private.continuous_industry_due_source(p_world,event) is null',
    "or not(case event->>'eventType' when 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' then private.continuous_industry_due_source(p_world,event) is not null when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then private.continuous_industry_wage_due_source(p_world,event) is not null else false end)",
  );
  reg = one(
    reg,
    "if (event->>'dueSimTime')::numeric<=sim or jsonb_typeof(events) is distinct from 'array' or",
    "if (case event->>'eventType' when 'INDUSTRY_FIRST_DAY_WORK_DUE_V1' then (event->>'dueSimTime')::numeric<=sim when 'INDUSTRY_OPERATING_WAGE_DUE_V1' then (event->>'dueSimTime')::numeric<>sim else true end) or jsonb_typeof(events) is distinct from 'array' or",
  );
  let stage = extract(link, 'stage_continuous_due_intent');
  stage = one(
    stage,
    'declare a jsonb;src jsonb;c world_v2.command_submission;pub world_v2.postwar_industry_work_publication;',
    'declare a jsonb;src jsonb;c world_v2.command_submission;pub world_v2.postwar_industry_work_publication;wage jsonb;',
  );
  stage = one(
    stage,
    ' src:=private.continuous_industry_due_source(p_world,p_event);',
    " IF p_event->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' THEN\n  wage:=private.continuous_industry_wage_due_publication(p_world,p_event);\n  IF wage IS NULL THEN RETURN NULL;END IF;\n  RETURN jsonb_build_object('dueKey',p_key,'commandId',wage->>'commandId','commandFingerprint',wage->>'commandFingerprint');\n END IF;\n src:=private.continuous_industry_due_source(p_world,p_event);",
  );
  const read = `CREATE FUNCTION world_v2.read_continuous_industry_wage_due_source(p_world text,p_registration text,p_revision bigint,p_fact text)
 RETURNS jsonb LANGUAGE plpgsql volatile security definer set search_path=pg_catalog,pg_temp AS $fn$
 DECLARE a jsonb;h jsonb;e jsonb;
 BEGIN
 a:=private.season1_continuous_owner(p_world,p_registration,'CONSUME',false);
 h:=private.season1_runtime_clock_current(p_world);
 IF a IS NULL OR a->>'mode' IS DISTINCT FROM 'RUNNING' OR h IS NULL OR a->>'startReceiptId' IS DISTINCT FROM h->>'startReceiptId' OR (h->>'revision')::bigint IS DISTINCT FROM p_revision OR h->>'factSha256' IS DISTINCT FROM p_fact
 THEN RAISE EXCEPTION 'CONTINUOUS_WAGE_DUE_CURRENT_OWNER_REQUIRED' USING ERRCODE='42501';END IF;
 SELECT x INTO e FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x WHERE x->>'status'='PENDING' AND (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric ORDER BY (x->>'dueSimTime')::numeric,(x->>'priorityId') COLLATE "C",(x->>'scheduledEventId') COLLATE "C" LIMIT 1;
 IF NOT FOUND OR e->>'eventType' IS DISTINCT FROM 'INDUSTRY_OPERATING_WAGE_DUE_V1' THEN RETURN NULL;END IF;
 RETURN private.continuous_industry_wage_due_source(p_world,e);
 END $fn$;
 REVOKE ALL ON FUNCTION world_v2.read_continuous_industry_wage_due_source(text,text,bigint,text) FROM PUBLIC,anon,authenticated,service_role;`;
  const sql =
    "BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WAGE_DRAIN_REVIEW_ONLY_UNBOUND'; END $review_only$;\n" +
    reg +
    '\n' +
    stage +
    '\n' +
    read +
    '\nCOMMIT;';
  if (/\bGRANT\b|CREATE TRIGGER|ALTER ROLE/i.test(sql))
    throw Error('WAGE_DRAIN_NO_GRANTS_OR_CAPTURE_ATTACHMENT');
  return { classification: 'REVIEW_ONLY_NOT_EXECUTABLE', sql, sha256: H(sql) };
}
