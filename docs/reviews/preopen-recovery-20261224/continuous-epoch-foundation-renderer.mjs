import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  renderContinuousEpochReview,
  readPinnedSources,
} from './continuous-epoch-owner-renderer.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const supplemental = Object.freeze([
  [
    'clock',
    'database/proposals/season1-runtime-clock-continuous.sql',
    'a7824c5932ba3001e7bb6b4682c628a943be273bcc8e74961a97d4a6c73279f6',
  ],
  [
    'host',
    'database/proposals/continuous-owner/registered-host-attestation.sql',
    '0769c5f4526612b49a39a5d9e5e850e9714b5c20c5180a2465f81c1a1a233015',
  ],
  [
    'due',
    'database/proposals/continuous-owner/registered-due-receipt.sql',
    '166bb277376403601b4f2589f3cf6e869aaa24bb40360ff4acfd51c53f06beb6',
  ],
  [
    'domain',
    'database/proposals/continuous-owner/registered-domain-coverage.sql',
    '84ad9ed72028e94e6a4dd6647fd96ff88c0efe329023f9d5d8f1a8e287f47335',
  ],
  [
    'schedule',
    'database/proposals/continuous-owner/industry-schedule-registration.sql',
    '713b0154156fe09d7d02059b1043eadc08cda98e917e259b18b3ede1f014518d',
  ],
]);
const quote = (s) => "'" + s.replaceAll("'", "''") + "'";
function unwrap(s) {
  if (s.split('begin;\n').length !== 2 || s.split('commit;\n').length !== 2)
    throw Error('EXACT_TRANSACTION_FRAME_REQUIRED');
  return s.replace('begin;\n', '').replace('commit;\n', '');
}
export const reviewEnvelope =
  "begin;\ndo $review$ begin raise exception 'CONTINUOUS_EPOCH_FOUNDATION_REVIEW_ONLY'; end $review$;\n";
const oldEnvelope =
  "begin;\ndo $review$ begin raise exception 'CONTINUOUS_EPOCH_REVIEW_ONLY'; end $review$;\n";
export function readFoundationSources(root) {
  return {
    base: readPinnedSources(root),
    parts: Object.fromEntries(
      supplemental.map(([k, p]) => [k, readFileSync(resolve(root, p), 'utf8')]),
    ),
  };
}
export function renderContinuousEpochFoundationReview({ base, parts }) {
  const original = renderContinuousEpochReview(base);
  if (
    original.sql.split(oldEnvelope).length !== 2 ||
    !original.sql.endsWith('\nrollback;\n')
  )
    throw Error('BASE_REVIEW_FRAME_REQUIRED');
  const core = original.sql
    .split(oldEnvelope)[1]
    .slice(0, -'\nrollback;\n'.length);
  const bodies = supplemental.map(([k, , pin]) => {
    if (sha(parts[k]) !== pin)
      throw Error('EXACT_FOUNDATION_SOURCE_REQUIRED: ' + k);
    return unwrap(parts[k]);
  });
  const body = [core, ...bodies].join('\n');
  // Exact target names, including public RPCs; never replace an existing
  // continuous binding or live readiness interface.  V1 bridge objects are not
  // targeted by this plan and are deliberately left intact.
  const tables = [
    ...new Set(
      [...body.matchAll(/^\s*create table (\w+\.\w+)\s*\(/gim)].map(
        (m) => m[1],
      ),
    ),
  ];
  const functions = [
    ...new Set(
      [
        ...body.matchAll(
          /^\s*create (?:or replace )?function (\w+\.\w+)\s*\(/gim,
        ),
      ].map((m) => m[1]),
    ),
  ];
  if (tables.length < 12 || functions.length < 20)
    throw Error('FOUNDATION_CATALOG_INCOMPLETE');
  const arr = (xs) => 'array[' + xs.map(quote).join(',') + ']';
  const guard = `do $fresh$
begin
  if session_user<>'postgres' or current_user<>session_user or current_setting('role')<>'none'
    or exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname||'.'||c.relname=any(${arr(tables)}))
    or exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname||'.'||p.proname=any(${arr(functions)}))
    then raise exception 'CONTINUOUS_FOUNDATION_FRESH_CATALOG_REQUIRED'; end if;
end $fresh$;\n`;
  return Object.freeze({
    tables: Object.freeze(tables),
    functions: Object.freeze(functions),
    sourcePins: Object.freeze(
      Object.fromEntries(supplemental.map(([k, , pin]) => [k, pin])),
    ),
    canInstall: false,
    canStart: false,
    permitsHostBinding: false,
    permitsDuePublication: false,
    missingPrerequisites: Object.freeze([
      'world_v2.postwar_industry_first_day_source',
      'world_v2.lock_postwar_source_revocation_fences',
      'world_v2.postwar_industry_work_publication',
      'world_v2.publish_postwar_industry_work_due',
    ]),
    sql:
      '-- REVIEW ONLY: full fresh foundation candidate. No activation or ticket authority.\n' +
      reviewEnvelope +
      guard +
      body +
      '\nrollback;\n',
  });
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.stdout.write(
    renderContinuousEpochFoundationReview(
      readFoundationSources(
        fileURLToPath(new URL('../../../', import.meta.url)),
      ),
    ).sql,
  );
}
