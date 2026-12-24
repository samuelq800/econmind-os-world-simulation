/** Exact source-only stage patch. Existing WORK/WAGE mapping retained.
 * Social's new narrow function returns only the actual fixed publication. */
import { createHash } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
export function renderSocialDayZeroPublicationLinkReview(wage, owner, drain) {
  if (
    H(wage) !==
      'ffdc790176d2c264bbe8444c56c0141302cda43b82b76680f344337c77453187' ||
    H(owner) !==
      '17ad759c152cd245cc977a82e2fc7ff5ad430d69cb21c20e102ce056324521fa' ||
    H(drain) !==
      'ccfba488133628a402da093c8ff7435732c61eabf55895e3e13826bacb67009e'
  )
    throw Error('SOCIAL_LINK_EXACT_ORIGINAL_BYTES_REQUIRED');
  let stage = wage.match(
    /create or replace function world_v2\.stage_continuous_due_intent\([\s\S]*?\nend \$fn\$;/iu,
  )?.[0];
  if (!stage) throw Error('SOCIAL_LINK_EXACT_STAGE_REQUIRED');
  const one = (a, b) => {
    if (stage.split(a).length !== 2)
      throw Error('SOCIAL_LINK_EXACT_ANCHOR_REQUIRED');
    stage = stage.replace(a, () => b);
  };
  one(
    'pub world_v2.postwar_industry_work_publication;wage jsonb;',
    'pub world_v2.postwar_industry_work_publication;wage jsonb;social jsonb;',
  );
  one(
    " IF p_event->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' THEN",
    ` IF p_event->>'eventType'='SOCIAL_JOB_MATCH_DAY_ZERO_DUE_V1' THEN
  src:=private.continuous_social_match_day_zero_due_source(p_world,p_event);
  IF src IS NULL OR src->>'startReceiptId' IS DISTINCT FROM p_start THEN RETURN NULL;END IF;
  social:=world_v2.read_continuous_social_match_day_zero_publication(p_world,src->>'countryId',src->>'planCommandId',src->>'planFingerprint');
  IF social IS NULL THEN RETURN NULL;END IF;
  IF coalesce(social->>'commandId','')!~'^COMMAND_SOCIAL_MATCH_[A-F0-9]{64}$' OR coalesce(social->>'commandFingerprint','')!~'^sha256:[a-f0-9]{64}$'
  THEN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_LINK_PUBLICATION_SCOPE_INVALID';END IF;
  RETURN jsonb_build_object('dueKey',p_key,'commandId',social->>'commandId','commandFingerprint',social->>'commandFingerprint');
 END IF;
 IF p_event->>'eventType'='INDUSTRY_OPERATING_WAGE_DUE_V1' THEN`,
  );
  const sql =
    "BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_PUBLICATION_LINK_REVIEW_ONLY_UNBOUND'; END $review_only$;\n" +
    stage +
    '\nCOMMIT;';
  if (/\bGRANT\b|CREATE TRIGGER|ALTER ROLE/i.test(sql))
    throw Error('SOCIAL_LINK_NO_GRANTS_OR_TRIGGER');
  return { classification: 'REVIEW_ONLY_NOT_EXECUTABLE', sql, sha256: H(sql) };
}
