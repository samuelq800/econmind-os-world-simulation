/** Review-only hardening of the exact installed-candidate fence source.
 * No database or dispatch authority; never execute the framed output. */
import { createHash } from 'node:crypto';
import { pins } from './industry-foundation-source-review.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const need = (x, c) => {
  if (!x) throw Error('INDUSTRY_FENCE_COVERAGE_REVIEW_' + c);
};
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'INDUSTRY_FENCE_COVERAGE_REVIEW_ONLY_UNBOUND'; END $review_only$;";
const replaceOnce = (s, a, b) => {
  need(s.split(a).length === 2, 'ANCHOR');
  return s.replace(a, b);
};
export function reviewExactIndustryFenceCoverage(source) {
  need(
    typeof source === 'string' && sha(source) === pins.fence,
    'EXACT_SOURCE_DIGEST',
  );
  const start = ' for s in select * from(values\n',
    end = ' )as v(child,parent,parent_ref,child_ref)loop';
  need(
    source.split(start).length === 2 && source.split(end).length === 2,
    'FIXED_MAP',
  );
  const map = source.split(start)[1].split(end)[0];
  need(map.split('\n').filter((x) => x.trim()).length === 19, 'MAP_LENGTH');
  const lockStart = source.indexOf(
    'create function world_v2.lock_postwar_source_revocation_fences(',
  );
  need(lockStart > 0, 'LOCK_FUNCTION');
  const prefix = source.slice(0, lockStart),
    lock = source.slice(lockStart);
  const oldStart =
      " foreach n in array array['runtime_admission_publication_revocation'",
    oldEnd =
      " perform set_config('econmind.revocation_fence_world',p_world,true);";
  need(
    lock.split(oldStart).length === 2 && lock.split(oldEnd).length === 2,
    'COVERAGE_ANCHOR',
  );
  const old = oldStart + lock.split(oldStart)[1].split(oldEnd)[0];
  const exact = `
 -- All existing domains must retain the exact unconditional row trigger.
 for s in select v.*,7 as expected_type from(values
${map}
 )as v(child,parent,parent_ref,child_ref)
 union all select v.*,'DIRECT','','',31 from unnest(array['current_commit_authorization','runtime_read_seat','projection_entitlement']) v(child)
 loop
  if to_regclass('world_v2.'||s.child)is not null and not exists(
   select 1 from pg_trigger t where t.tgrelid=to_regclass('world_v2.'||s.child)
    and t.tgname='a00_postwar_revocation_fence'
    and t.tgfoid='world_v2.advance_postwar_revocation_fence()'::regprocedure
    and t.tgenabled='O' and not t.tgisinternal and t.tgtype=s.expected_type
    and t.tgnargs=3 and t.tgargs=(convert_to(s.parent,'UTF8')||decode('00','hex')||convert_to(s.parent_ref,'UTF8')||decode('00','hex')||convert_to(s.child_ref,'UTF8')||decode('00','hex'))
    and t.tgqual is null and t.tgattr=''::int2vector and t.tgconstraint=0
    and t.tgoldtable is null and t.tgnewtable is null
  )then raise exception 'REVOCATION_FENCE_TRIGGER_COVERAGE_REQUIRED:%',s.child using errcode='55000';end if;
 end loop;
 if not exists(select 1 from pg_trigger t where t.tgrelid='world_v2.world_head'::regclass
    and t.tgname='postwar_new_world_revocation_fence' and t.tgfoid='world_v2.initialize_postwar_revocation_fence()'::regprocedure
    and t.tgenabled='O' and not t.tgisinternal and t.tgtype=5 and t.tgnargs=0
    and t.tgqual is null and t.tgattr=''::int2vector and t.tgconstraint=0
    and t.tgoldtable is null and t.tgnewtable is null
 )then raise exception 'REVOCATION_FENCE_TRIGGER_COVERAGE_REQUIRED:world_head' using errcode='55000';end if;
`;
  const candidate =
    prefix +
    replaceOnce(
      replaceOnce(
        lock,
        'allowed boolean:=false;n text;',
        'allowed boolean:=false;n text;s record;',
      ),
      old,
      exact,
    );
  const raw = replaceOnce(
    candidate,
    'begin;\n',
    'BEGIN;\n' + sentinel + '\n',
  ).replace(/commit;\s*$/, 'ROLLBACK;\n');
  need(raw.endsWith('ROLLBACK;\n'), 'ROLLBACK');
  return Object.freeze({
    classification: 'REVIEW_ONLY_UNBOUND_NOT_EXECUTABLE',
    originalSha256: pins.fence,
    reviewSqlSha256: sha(raw),
    sourceReviewSql: raw,
    domains: 22,
    includesInitialization: true,
    canInstall: false,
    canPublish: false,
    canStart: false,
  });
}
