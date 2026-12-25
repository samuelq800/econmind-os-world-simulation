import { createHash } from 'node:crypto';
import { reviewFreshContinuousFoundationCatalog } from './continuous-fresh-core-catalog-review.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const pins = Object.freeze({
  sql: 'ee4db69d412c3305c9a6ad4f83ff4609458a4d4f682374a263febb1adb8e0799',
  consumer: 'a99d9e0bcfff90358e4dc3397b47898380ca3cd8855551a2041510d884aa8b57',
  clock: '5eeaccda4e6db2fdb5e7dfeb69c5a29da0a112331ba03913ee9495b5298c4776',
});
const lit = (s) => "'" + s.replaceAll("'", "''") + "'";
export function reviewCompactionFoundation(
  foundationSources,
  compactionSources,
) {
  if (
    Object.keys(compactionSources).sort().join() !==
    Object.keys(pins).sort().join()
  )
    throw Error('EXACT_COMPACTION_SET_REQUIRED');
  for (const [k, v] of Object.entries(pins))
    if (
      typeof compactionSources[k] !== 'string' ||
      sha(compactionSources[k]) !== v
    )
      throw Error('EXACT_COMPACTION_SOURCE_REQUIRED: ' + k);
  const foundation = reviewFreshContinuousFoundationCatalog(foundationSources),
    sql = compactionSources.sql;
  if (
    foundation.canInstall !== false ||
    foundation.canStart !== false ||
    !sql.includes(
      "RAISE EXCEPTION 'REVIEW_ONLY_NOT_AUTHORIZED_FOR_INSTALLATION'",
    ) ||
    !sql.trimEnd().endsWith('rollback;')
  )
    throw Error('REVIEW_GUARD_REQUIRED');
  const newTables = [...sql.matchAll(/^create table (private\.\w+)\s*\(/gm)]
    .map((x) => x[1])
    .sort();
  const newFunctions = {},
    replaced = [];
  for (const m of sql.matchAll(
    /^create\s+(or replace\s+)?function\s+((?:private|world_v2)\.\w+)\s*\(([^)]*)\)\s*returns[\s\S]*?\bas\s+\$fn\$([\s\S]*?)\$fn\$/gim,
  )) {
    const args = m[3].trim()
      ? m[3]
          .split(',')
          .map((a) => {
            const v = a.trim().match(/^\w+\s+(\w+)$/);
            if (!v) throw Error('ARGUMENT');
            return v[1];
          })
          .join(',')
      : '';
    const sig = m[2] + '(' + args + ')';
    if (Boolean(m[1]) !== Object.hasOwn(foundation.functions, sig))
      throw Error('UNEXPECTED_REPLACEMENT');
    if (m[1]) replaced.push(sig);
    newFunctions[sig] = sha(m[4]);
  }
  if (
    newTables.length !== 2 ||
    Object.keys(newFunctions).length !== 4 ||
    replaced.length !== 2 ||
    newTables.some((t) => foundation.tables.includes(t))
  )
    throw Error('EXACT_COMPACTION_CATALOG');
  const functions = Object.freeze({ ...foundation.functions, ...newFunctions }),
    tables = Object.freeze([...foundation.tables, ...newTables].sort());
  if (
    tables.length !== 19 ||
    Object.keys(functions).length !== 29 ||
    !sql.includes(
      "private.season1_continuous_owner(p_world,p_registration,'CONSUME',true)",
    ) ||
    !compactionSources.clock.includes('compactCompletedSchedule?:') ||
    !compactionSources.clock.includes(
      'CONTINUOUS_COMPACTION_REVIEW_READBACK_REQUIRED',
    )
  )
    throw Error('REVIEW_COMPATIBILITY_REQUIRED');
  const expected = Object.entries(newFunctions)
    .map(([f, h]) => '(' + lit(f) + ',' + lit(h) + ')')
    .join(',');
  const postflight = `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH f(sig,sha) AS (VALUES ${expected}),t(name) AS (VALUES ${newTables.map((t) => '(' + lit(t) + ')').join(',')})
SELECT jsonb_build_object('read_only',current_setting('transaction_read_only')='on',
 'h0',EXISTS(SELECT FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0),
 'exact_compaction_functions',(SELECT count(*) FROM f JOIN pg_proc p ON p.oid=to_regprocedure(f.sig) JOIN pg_roles owner ON owner.oid=p.proowner WHERE owner.rolname='postgres' AND p.prosecdef AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=f.sha AND NOT EXISTS(SELECT FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl WHERE acl.grantee<>p.proowner)),
 'exact_compaction_rls_tables',(SELECT count(*) FROM t JOIN pg_class c ON c.oid=to_regclass(t.name) JOIN pg_roles owner ON owner.oid=c.relowner WHERE owner.rolname='postgres' AND c.relrowsecurity AND NOT EXISTS(SELECT FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) acl WHERE acl.grantee<>c.relowner) AND NOT EXISTS(SELECT FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role') AND (has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))),
 'fresh_compaction_tables_empty',${newTables.map((t) => 'NOT EXISTS(SELECT FROM ' + t + ')').join(' AND ')}) AS compaction_postflight;
ROLLBACK;\n`;
  return Object.freeze({
    classification: 'CONTINUOUS_COMPACTION_COMPATIBILITY_REVIEW_ONLY',
    pins,
    tables,
    functions,
    replaced: Object.freeze(replaced),
    newTables: Object.freeze(newTables),
    postflight,
    canInstall: false,
    canStart: false,
    canCompact: false,
    notes: Object.freeze([
      '19/29 is source-only post-compaction target, while current fresh foundation remains 17/27.',
      'Independent separately protected installation and exact live authority required.',
      'Compaction consumer remains opt-in and readback verified; no authority inferred from this review.',
    ]),
  });
}
