import { createHash } from 'node:crypto';
import { renderContinuousEpochReview } from './continuous-epoch-owner-renderer.mjs';
const sha = (v) => createHash('sha256').update(v).digest('hex');
export const corePins = Object.freeze({
  clock: '1805249e6a3abe0aa06849d2a5e02e3d121b890c4eeb3fc6d74eeac1003ac477',
  owner: '2acd0ac53399e3cf5eb274bad70e925e8461db0586d88e32316af1f76fa5d19d',
  callback: '3a11dba2a903a47db80e575514c58aa4941f663dac2f60a40af11d12643b2155',
  clockHead: 'a7824c5932ba3001e7bb6b4682c628a943be273bcc8e74961a97d4a6c73279f6',
  host: '0769c5f4526612b49a39a5d9e5e850e9714b5c20c5180a2465f81c1a1a233015',
  due: '166bb277376403601b4f2589f3cf6e869aaa24bb40360ff4acfd51c53f06beb6',
  domain: '84ad9ed72028e94e6a4dd6647fd96ff88c0efe329023f9d5d8f1a8e287f47335',
});
const lit = (s) => "'" + s.replaceAll("'", "''") + "'";
const wrap = (s) =>
  'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n' + s + '\nROLLBACK;\n';
const h0 =
  "EXISTS(SELECT 1 FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0)";
/** Catalog only. This neither renders executable installation SQL nor accepts a source-selected authorization. */
export function reviewFreshContinuousCore(sources) {
  return reviewCatalog(sources, false);
}
export function reviewFreshContinuousFoundationCatalog(sources) {
  return reviewCatalog(sources, true);
}
function reviewCatalog(sources, fullFoundation) {
  const pins = fullFoundation
    ? Object.freeze({
        ...corePins,
        schedule:
          '713b0154156fe09d7d02059b1043eadc08cda98e917e259b18b3ede1f014518d',
      })
    : corePins;
  if (Object.keys(sources).sort().join() !== Object.keys(pins).sort().join())
    throw Error('EXACT_SOURCE_SET_REQUIRED');
  for (const [key, pin] of Object.entries(pins))
    if (typeof sources[key] !== 'string' || sha(sources[key]) !== pin)
      throw Error('EXACT_SOURCE_DIGEST_REQUIRED: ' + key);
  const rendered = renderContinuousEpochReview({
    owner: sources.owner,
    clock: sources.clock,
    callback: sources.callback,
  });
  if (
    rendered.canInstall !== false ||
    rendered.canStart !== false ||
    !rendered.sql.includes('CONTINUOUS_EPOCH_REVIEW_ONLY') ||
    !rendered.sql.endsWith('rollback;\n')
  )
    throw Error('REVIEW_GUARD_REQUIRED');
  // Source ordering for the catalogue: clock head function is replaced by its exact due-receipt implementation.
  const order = [
    rendered.sql,
    sources.clockHead,
    sources.host,
    sources.due,
    sources.domain,
    ...(fullFoundation ? [sources.schedule] : []),
  ];
  const tableSet = new Set(),
    functionMap = new Map(),
    grantMap = new Map();
  for (const source of order) {
    for (const g of source.matchAll(
      /^grant execute on function ((?:private|world_v2|public)\.\w+\([^)]*\)) to ([a-z_][a-z0-9_]*);/gim,
    )) {
      const sig = g[1].replace(/\s+/g, '');
      if (grantMap.has(sig)) throw Error('DUPLICATE_GRANT_DECLARATION');
      grantMap.set(sig, g[2]);
    }
    for (const m of source.matchAll(/^create table (private\.\w+)\s*\(/gm))
      tableSet.add(m[1]);
    for (const m of source.matchAll(
      /^create\s+(?:or replace\s+)?function\s+((?:private|world_v2|public)\.\w+)\s*\(([\s\S]*?)\)\s*returns[\s\S]*?\bas\s+(\$[a-zA-Z_0-9]*\$)([\s\S]*?)\3/gim,
    )) {
      const args = m[2].trim()
        ? m[2]
            .split(',')
            .map((a) => {
              const v = a
                .trim()
                .match(
                  /^\w+\s+([a-z][a-z0-9_.]*(?:\[\])?)(?:\s+default\s+[^\n]+)?$/i,
                );
              if (!v) throw Error('ARGUMENT_SIGNATURE_UNRECOGNIZED');
              return v[1];
            })
            .join(',')
        : '';
      const sig = m[1] + '(' + args + ')';
      functionMap.set(sig, sha(m[4]));
    }
  }
  const tables = [...tableSet].sort(),
    funcs = [...functionMap].sort(([a], [b]) => a.localeCompare(b));
  if (
    tables.length !== (fullFoundation ? 17 : 15) ||
    funcs.length !== (fullFoundation ? 27 : 24)
  )
    throw Error('INCOMPLETE_CATALOG ' + tables.length + '/' + funcs.length);
  const tvals = tables.map((t) => '(' + lit(t) + ')').join(',\n');
  if (
    grantMap.size !== 6 ||
    [...grantMap.keys()].some((k) => !functionMap.has(k))
  )
    throw Error('UNRECOGNIZED_EXECUTE_GRANT');
  const fvals = funcs
    .map(
      ([s, h]) =>
        '(' + lit(s) + ',' + lit(h) + ',' + lit(grantMap.get(s) || '') + ')',
    )
    .join(',\n');
  const preflight =
    wrap(`WITH t(name) AS (VALUES ${tvals}), f(sig,hash,expected_grantee) AS (VALUES ${fvals})
SELECT jsonb_build_object('read_only',current_setting('transaction_read_only')='on','h0',${h0},'tables_absent',(SELECT bool_and(to_regclass(name) IS NULL) FROM t),'functions_absent',(SELECT bool_and(to_regprocedure(sig) IS NULL) FROM f),'epoch_bridge_present',to_regprocedure('world_v2.inspect_continuous_preopen_epoch_predecessor(text,text,bigint,boolean)') IS NOT NULL AND to_regprocedure('world_v2.consume_continuous_preopen_epoch_predecessor(text,text,bigint,text,text)') IS NOT NULL) AS fresh_core_preflight;`);
  const postflight =
    wrap(`WITH t(name) AS (VALUES ${tvals}), f(sig,hash,expected_grantee) AS (VALUES ${fvals})
SELECT jsonb_build_object('read_only',current_setting('transaction_read_only')='on','h0',${h0},'tables_count',(SELECT count(*) FROM t JOIN pg_class c ON c.oid=to_regclass(name) WHERE c.relrowsecurity),'function_bodies_count',(SELECT count(*) FROM f JOIN pg_proc p ON p.oid=to_regprocedure(sig) WHERE encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=f.hash),'function_acl_owner_and_definer_count',(SELECT count(*) FROM f JOIN pg_proc p ON p.oid=to_regprocedure(sig) JOIN pg_roles owner ON owner.oid=p.proowner WHERE owner.rolname='postgres' AND p.prosecdef AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) acl LEFT JOIN pg_roles grantee ON grantee.oid=acl.grantee WHERE acl.grantee<>p.proowner AND (acl.grantee=0 OR grantee.rolname IS DISTINCT FROM f.expected_grantee OR acl.privilege_type<>'EXECUTE' OR acl.is_grantable)) AND (f.expected_grantee='' OR EXISTS(SELECT 1 FROM aclexplode(p.proacl) acl JOIN pg_roles grantee ON grantee.oid=acl.grantee WHERE grantee.rolname=f.expected_grantee AND acl.privilege_type='EXECUTE' AND NOT acl.is_grantable)) AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role') AND r.rolname<>f.expected_grantee AND has_function_privilege(r.oid,p.oid,'EXECUTE'))),'tables_rls_and_raw_acl',(SELECT bool_and(COALESCE(c.relrowsecurity,false) AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE a.grantee=0 OR r.rolname IN ('anon','authenticated','service_role')) AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role') AND (has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) AND NOT EXISTS(SELECT 1 FROM pg_attribute col CROSS JOIN LATERAL aclexplode(col.attacl) a WHERE col.attrelid=c.oid AND col.attnum>0 AND NOT col.attisdropped AND a.grantee=0)) FROM t LEFT JOIN pg_class c ON c.oid=to_regclass(name)),'all_empty',${tables.map((t) => 'NOT EXISTS(SELECT 1 FROM ' + t + ')').join(' AND ')}) AS fresh_core_postflight;`);
  return Object.freeze({
    sourcePins: pins,
    tables: Object.freeze(tables),
    functions: Object.freeze(Object.fromEntries(funcs)),
    preflight,
    postflight,
    canInstall: false,
    canStart: false,
    scope: fullFoundation
      ? 'FRESH_CONTINUOUS_FOUNDATION_CATALOG_ONLY_NOT_HOST_OR_DUE_AUTHORITY'
      : 'FRESH_CONTINUOUS_CORE_CATALOG_ONLY_NOT_HOST_OR_DUE_AUTHORITY',
  });
}
