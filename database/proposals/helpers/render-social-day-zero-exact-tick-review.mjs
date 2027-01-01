/** Review-only correction to align the captured tick with the already fixed
 * DAY_ZERO publisher's original PLAN tick. No new day/authority/route. */
import { createHash } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
const original = {
  capture: '01561374ba4994da8bb2e705594f5bc2070ea00def84913387564b2267390025',
  drain: 'ccfba488133628a402da093c8ff7435732c61eabf55895e3e13826bacb67009e',
};
function one(s, a, b) {
  if (s.split(a).length !== 2) throw Error('SOCIAL_EXACT_TICK_ANCHOR');
  return s.replace(a, () => b);
}
function extract(s, name) {
  const start = 'CREATE FUNCTION ' + name;
  if (s.split(start).length !== 2) throw Error('SOCIAL_EXACT_TICK_FUNCTION');
  const body = s.slice(s.indexOf(start));
  const end = '\nEND $fn$;';
  if (!body.includes(end)) throw Error('SOCIAL_EXACT_TICK_FUNCTION_END');
  return body.slice(0, body.indexOf(end) + end.length);
}
function sourceHash(s) {
  const sections = s.split('$fn$');
  if (sections.length !== 3) throw Error('SOCIAL_EXACT_TICK_BODY');
  return H(sections[1]);
}
export function renderSocialDayZeroExactTickReview(capture, drain) {
  if (H(capture) !== original.capture || H(drain) !== original.drain)
    throw Error('SOCIAL_EXACT_TICK_ORIGINAL_BYTES_REQUIRED');
  const captureName = 'private.capture_continuous_social_match_day_zero()';
  const drainName =
    'private.continuous_social_match_day_zero_due_source(text,jsonb)';
  const c = extract(
    capture,
    'private.capture_continuous_social_match_day_zero()',
  );
  const d = extract(
    drain,
    'private.continuous_social_match_day_zero_due_source(p_world text,p_event jsonb)',
  );
  const c2 = one(
    one(c, 'CREATE FUNCTION ', 'CREATE OR REPLACE FUNCTION '),
    'src IS NULL OR sim<c.sim_time OR sim>=86400000',
    'src IS NULL OR sim IS DISTINCT FROM c.sim_time OR sim>=86400000',
  );
  const d2 = one(
    one(d, 'CREATE FUNCTION ', 'CREATE OR REPLACE FUNCTION '),
    "IF d<(src->>'planSimTime')::bigint OR d>=86400000",
    "IF d IS DISTINCT FROM (src->>'planSimTime')::bigint OR d>=86400000",
  );
  const guard =
    "DO $tick_guard$ BEGIN IF NOT EXISTS(select from pg_proc p where p.oid=to_regprocedure('" +
    captureName +
    "') and p.proowner=(select oid from pg_roles where rolname=current_user) and p.prosecdef and p.prokind='f' and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='" +
    sourceHash(c) +
    "') OR NOT EXISTS(select from pg_proc p where p.oid=to_regprocedure('" +
    drainName +
    "') and p.proowner=(select oid from pg_roles where rolname=current_user) and p.prosecdef and p.prokind='f' and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='" +
    sourceHash(d) +
    "') THEN RAISE EXCEPTION 'SOCIAL_EXACT_TICK_ORIGINAL_FUNCTIONS_REQUIRED'; END IF; END $tick_guard$;";
  const sentinel =
    "DO $review_only$ BEGIN RAISE EXCEPTION 'SOCIAL_DAY_ZERO_EXACT_TICK_REVIEW_ONLY_UNBOUND'; END $review_only$;";
  const sql = [
    'BEGIN ISOLATION LEVEL READ COMMITTED;',
    sentinel,
    guard,
    c2,
    d2,
    'COMMIT;',
  ].join('\n');
  if (/\bGRANT\b|CREATE TRIGGER|ALTER ROLE/i.test(sql))
    throw Error('SOCIAL_EXACT_TICK_NO_GRANTS_OR_TRIGGER');
  return Object.freeze({
    classification: 'REVIEW_ONLY_NOT_EXECUTABLE',
    sql,
    sha256: H(sql),
    sentinel,
  });
}
