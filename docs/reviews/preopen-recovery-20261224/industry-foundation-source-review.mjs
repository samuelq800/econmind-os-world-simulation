import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
export const pins = Object.freeze({
  firstday: 'cb45c39d0f8ff968a0f28ece812a2695e938a4d60f6a7e5d03e5003d67c0efb8',
  custody: '5ffc9df211ec9ba5c247882618451517b97f825d01e78836109c639d75cfaa06',
  publication:
    '59727badfc27c22ee7aa114cc325a1f82ad2511abb83cc66ef1a42246d6117ff',
  fence: '1433102fba63a62ad2713f0c9a5195860b77551439682568eb60af5a7bd66ac6',
});
const seq = Object.freeze(['firstday', 'custody', 'publication', 'fence']);
const literal = (s) => "'" + s.replaceAll("'", "''") + "'";
const arr = (a) => 'array[' + a.map(literal).join(',') + ']';
export function reviewIndustryFoundation(sources) {
  if (Object.keys(sources).sort().join() !== Object.keys(pins).sort().join())
    throw Error('EXACT_SOURCE_SET_REQUIRED');
  for (const k of seq)
    if (typeof sources[k] !== 'string' || sha(sources[k]) !== pins[k])
      throw Error('EXACT_SOURCE_DIGEST_REQUIRED: ' + k);
  const sql = seq.map((k) => sources[k]).join('\n');
  const tables = [
    ...new Set(
      [...sql.matchAll(/^create table (world_v2\.\w+)\s*\(/gim)].map(
        (x) => x[1],
      ),
    ),
  ].sort();
  const funcs = [
    ...new Set(
      [...sql.matchAll(/^create function (world_v2\.\w+)\s*\(/gim)].map(
        (x) => x[1],
      ),
    ),
  ].sort();
  if (tables.length !== 4 || funcs.length !== 12)
    throw Error(
      'EXPECTED_INDUSTRY_CATALOG_MISMATCH ' +
        tables.length +
        '/' +
        funcs.length,
    );
  const prerequisites = [
    'world_v2.postwar_industry_original',
    'world_v2.postwar_industry_original_revocation',
    'world_v2.runtime_opening_admission',
    'world_v2.world_head',
    'world_v2.world_writer_lease',
    'world_v2.command_submission',
    'world_v2.command_queue',
    'world_v2.command_receipt',
  ];
  const prerequisiteFunctions = ['world_v2.industry_source_admission(text)'];
  const expectedRoles = [
    'world_v2_industry_source_owner',
    'world_v2_industry_source_publisher',
    'world_v2_industry_source_reader',
  ];
  const preflight = `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT jsonb_build_object(
 'read_only',current_setting('transaction_read_only')='on',
 'h0',EXISTS(SELECT 1 FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0),
 'prerequisite_tables',(SELECT jsonb_object_agg(t,to_regclass(t) IS NOT NULL) FROM unnest(${arr(prerequisites)}) t),
 'prerequisite_functions',(SELECT jsonb_object_agg(t,to_regprocedure(t) IS NOT NULL) FROM unnest(${arr(prerequisiteFunctions)}) t),
 'industry_admission_function_exact_type',EXISTS(SELECT FROM pg_proc p JOIN pg_roles r ON r.oid=p.proowner WHERE p.oid=to_regprocedure('world_v2.industry_source_admission(text)') AND p.prokind='f' AND p.prorettype=to_regtype('world_v2.runtime_opening_admission') AND p.prosecdef AND r.rolname='world_v2_industry_source_owner' AND p.proconfig=ARRAY['search_path=pg_catalog'] AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')='d25097c18f137eee6a11454b9a1ea12350b113ff88ae66aa8bd0c7d6d8eb2381' AND NOT EXISTS(SELECT FROM aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee<>p.proowner AND a.privilege_type='EXECUTE')),
 'target_tables_absent',NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE (n.nspname||'.'||c.relname)=ANY(${arr(tables)})),
 'target_functions_absent',NOT EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (n.nspname||'.'||p.proname)=ANY(${arr(funcs)})),
 'fixed_roles',(SELECT jsonb_object_agg(t,COALESCE(NOT(r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication),false)) FROM unnest(${arr(expectedRoles)}) t LEFT JOIN pg_roles r ON r.rolname=t),
 'fence_owner_exists',EXISTS(SELECT FROM pg_roles WHERE rolname='world_v2_revocation_fence_owner'),
 'fence_owner_safe',COALESCE((SELECT NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication) FROM pg_roles WHERE rolname='world_v2_revocation_fence_owner'),false),
 'owner_can_create',CASE WHEN to_regrole('world_v2_industry_source_owner') IS NULL THEN NULL ELSE has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE') END
 ) AS industry_foundation_preflight;
ROLLBACK;\n`;
  return Object.freeze({
    sourcePins: pins,
    sequence: seq,
    tables: Object.freeze(tables),
    functions: Object.freeze(funcs),
    prerequisites: Object.freeze(prerequisites),
    prerequisiteFunctions: Object.freeze(prerequisiteFunctions),
    preflight,
    canInstall: false,
    canPublish: false,
    canCreateRole: false,
    canStart: false,
    scope: 'INDUSTRY_SOURCE_ONLY_CATALOG_REVIEW',
    requiresFreshExplicitProtectedApproval: true,
    notes: Object.freeze([
      'Do not replay existing production-source custody or original publications.',
      'Install revocation fence last, after all approved source-revocation domains.',
      'Fence may create a fixed NOLOGIN role; independently approved role/ACL scope is required.',
      'Industry work candidate declares narrow owner command-table edges; never treat these as already authorized or assign login/membership.',
      'Source-only plan, not native deployment or business action evidence.',
    ]),
  });
}
