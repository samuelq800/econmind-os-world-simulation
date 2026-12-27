/** Reviewed exact source patch: a due event at the current checkpoint is
 * staged before further clock advancement. Original economic rules retained. */
import { createHash } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
const one = (s, a, b) => {
  if (s.split(a).length !== 2)
    throw Error('DUE_BEFORE_CLOCK_EXACT_ANCHOR_REQUIRED');
  return s.replace(a, () => b);
};
function extract(s, n, ns = 'world_v2') {
  const m = s.match(
    new RegExp(
      'create function ' + ns + '\\.' + n + '\\([\\s\\S]*?\\nend \\$fn\\$;',
      'iu',
    ),
  );
  if (!m) throw Error('DUE_BEFORE_CLOCK_EXACT_FUNCTION_REQUIRED');
  return m[0].replace(/create function/i, 'CREATE OR REPLACE FUNCTION');
}
export function renderContinuousDueBeforeClockReview(clock, capture, drain) {
  if (
    H(clock) !==
      'a7824c5932ba3001e7bb6b4682c628a943be273bcc8e74961a97d4a6c73279f6' ||
    H(capture) !==
      '9622e6be4c140c57eeae50f99d49c8b59dec324b2ba8de286f6c6032c762aaf1' ||
    H(drain) !==
      'ccfba488133628a402da093c8ff7435732c61eabf55895e3e13826bacb67009e'
  )
    throw Error('DUE_BEFORE_CLOCK_EXACT_ORIGINAL_BYTES_REQUIRED');
  let advance = extract(clock, 'advance_season1_runtime_clock');
  advance = one(
    advance,
    '  elapsed:=floor(extract(epoch from observed-previous)*1000)::bigint;',
    `  -- No clock tick can outrun already-due work. The owner/lease and
  -- checkpoint are still checked above; host processes the exact current item.
  IF jsonb_typeof((h->>'schedulerBytes')::jsonb->'scheduledEvents') IS DISTINCT FROM 'array'
   OR EXISTS(SELECT FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
       WHERE coalesce(x->>'status','') NOT IN ('PENDING','COMPLETED') OR coalesce(x->>'dueSimTime','')!~'^(0|[1-9][0-9]{0,18})$')
   THEN RAISE EXCEPTION 'CONTINUOUS_DUE_BEFORE_CLOCK_SCHEDULER_INVALID';END IF;
  IF EXISTS(SELECT FROM jsonb_array_elements((h->>'schedulerBytes')::jsonb->'scheduledEvents')x
       WHERE x->>'status'='PENDING' AND (x->>'dueSimTime')::numeric<=(h->>'simTime')::numeric)
   THEN RETURN h;END IF;
  elapsed:=floor(extract(epoch from observed-previous)*1000)::bigint;`,
  );
  let cap = extract(
    capture,
    'capture_continuous_social_match_day_zero',
    'private',
  );
  cap = one(
    cap,
    'src IS NULL OR sim<c.sim_time OR sim>=86400000',
    'src IS NULL OR sim<>c.sim_time OR sim>=86400000',
  );
  let source = extract(
    drain,
    'continuous_social_match_day_zero_due_source',
    'private',
  );
  source = one(
    source,
    "d<(src->>'planSimTime')::bigint",
    "d<>(src->>'planSimTime')::bigint",
  );
  const sql =
    "BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_DUE_BEFORE_CLOCK_REVIEW_ONLY_UNBOUND'; END $review_only$;\n" +
    advance +
    '\n' +
    cap +
    '\n' +
    source +
    '\nCOMMIT;';
  if (/\bGRANT\b|CREATE TRIGGER|ALTER ROLE/i.test(sql))
    throw Error('DUE_BEFORE_CLOCK_NO_GRANTS_OR_TRIGGER');
  return { classification: 'REVIEW_ONLY_NOT_EXECUTABLE', sql, sha256: H(sql) };
}
