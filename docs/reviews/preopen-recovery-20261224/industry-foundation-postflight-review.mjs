import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const pins = Object.freeze({
  firstday: 'cb45c39d0f8ff968a0f28ece812a2695e938a4d60f6a7e5d03e5003d67c0efb8',
  custody: '5ffc9df211ec9ba5c247882618451517b97f825d01e78836109c639d75cfaa06',
  publication:
    '59727badfc27c22ee7aa114cc325a1f82ad2511abb83cc66ef1a42246d6117ff',
  fence: '1433102fba63a62ad2713f0c9a5195860b77551439682568eb60af5a7bd66ac6',
});
const lit = (s) => "'" + s.replaceAll("'", "''") + "'";
const arr = (a) => 'array[' + a.map(lit).join(',') + ']::text[]';
const iOwner = 'world_v2_industry_source_owner',
  fOwner = 'world_v2_revocation_fence_owner';
const fenceGrant = [
  'world_v2_social_source_reader',
  'world_v2_finance_budget_source_reader',
  'world_v2_day_one_fx_source_reader',
  'world_v2_captain_source_reader',
  'world_v2_cb_omo_source_reader',
  'world_v2_postwar_narrow_trade_source',
  'world_v2_industry_source_reader',
  'world_v2_postwar_projection_publisher',
  'world_v2_social_source_publisher',
  'world_v2_industry_source_publisher',
  'world_v2_postwar_projection_owner',
  'world_v2_social_source_owner',
  'world_v2_industry_source_owner',
];
const fenceDomains = [
  'runtime_admission_publication_revocation',
  'social_operating_source_revocation',
  'social_operating_match_publisher_revocation',
  'finance_budget_policy_revocation',
  'finance_budget_capacity_revocation',
  'captain_operating_source_revocation',
  'central_bank_omo_revocation',
  'postwar_narrow_trade_rights_revocation',
  'postwar_day_one_fx_source_revocation',
  'postwar_day_one_fx_quote_revocation',
  'postwar_beneficial_rent_revocation',
  'postwar_beneficial_rent_publication_revocation',
  'postwar_industry_original_revocation',
  'postwar_industry_first_day_source_revocation',
  'world_command_execution_revocation',
  'world_actor_binding_revocation',
  'world_actor_reader_scope_revocation',
  'postwar_office_projection_revocation',
  'postwar_paged_current_revocation',
  'current_commit_authorization',
  'runtime_read_seat',
  'projection_entitlement',
];
export function reviewIndustryFoundationPostflight(sources) {
  if (Object.keys(sources).sort().join() !== Object.keys(pins).sort().join())
    throw Error('EXACT_SOURCE_SET_REQUIRED');
  for (const [k, v] of Object.entries(pins))
    if (typeof sources[k] !== 'string' || sha(sources[k]) !== v)
      throw Error('EXACT_SOURCE_DIGEST_REQUIRED: ' + k);
  const funcs = [],
    grants = new Map();
  for (const [k, sql] of Object.entries(sources)) {
    for (const g of sql.matchAll(
      /^grant execute on function (world_v2\.\w+\([^)]*\))\s*to (\w+);/gim,
    ))
      grants.set(g[1].replace(/\s/g, ''), [g[2]]);
    for (const m of sql.matchAll(
      /^create function (world_v2\.\w+)\s*\(([^)]*)\)\s*returns[\s\S]*?\blanguage\s+\w+\s+security\s+(definer|invoker)[\s\S]*?\bas\s+\$\$([\s\S]*?)\$\$/gim,
    )) {
      const args = m[2].trim()
        ? m[2]
            .split(',')
            .map((a) => {
              const v = a.trim().match(/^\w+\s+(\w+)$/);
              if (!v) throw Error('UNKNOWN_ARGUMENT');
              return v[1];
            })
            .join(',')
        : '';
      funcs.push({
        sig: m[1] + '(' + args + ')',
        owner: k === 'fence' ? fOwner : iOwner,
        definer: m[3] === 'definer',
        hash: sha(m[4]),
      });
    }
  }
  if (funcs.length !== 12 || grants.size !== 8)
    throw Error(
      'EXACT_FUNCTION_CATALOG_REQUIRED ' + funcs.length + '/' + grants.size,
    );
  grants.set(
    'world_v2.lock_postwar_source_revocation_fences(text)',
    fenceGrant,
  );
  const vals = funcs
    .map(
      (f) =>
        '(' +
        [
          lit(f.sig),
          lit(f.owner),
          f.definer,
          lit(f.hash),
          arr(grants.get(f.sig) || []),
        ].join(',') +
        ')',
    )
    .join(',\n');
  const tableOwners = [
    ['postwar_industry_first_day_source', iOwner],
    ['postwar_industry_first_day_source_revocation', iOwner],
    ['postwar_industry_work_publication', iOwner],
    ['postwar_source_revocation_fence', fOwner],
  ];
  return Object.freeze({
    canInstall: false,
    canPublish: false,
    canStart: false,
    sourcePins: pins,
    functions: Object.freeze(funcs),
    scope: 'EXACT_INDUSTRY_POST_INSTALL_CATALOG_ONLY_NO_AUTHORITY',
    postflight: `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH expected_fn(sig,owner,definer,sha,allowed) AS (VALUES ${vals}),
expected_table(name,owner) AS (VALUES ${tableOwners.map(([t, o]) => '(' + lit(t) + ',' + lit(o) + ')').join(',')}),
actual_fn AS (SELECT e.*,p.oid,p.proowner,p.prosecdef,p.prosrc,p.proacl FROM expected_fn e LEFT JOIN pg_proc p ON p.oid=to_regprocedure(e.sig))
SELECT jsonb_build_object(
'read_only',current_setting('transaction_read_only')='on',
'h0',EXISTS(SELECT 1 FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0),
'function_exact_count',(SELECT count(*) FROM actual_fn f JOIN pg_roles own ON own.oid=f.proowner WHERE own.rolname=f.owner AND f.prosecdef=f.definer AND encode(sha256(convert_to(f.prosrc,'UTF8')),'hex')=f.sha),
'function_acl_count',(SELECT count(*) FROM actual_fn f WHERE f.oid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(f.proacl,acldefault('f',f.proowner))) a LEFT JOIN pg_roles r ON r.oid=a.grantee WHERE a.grantee<>f.proowner AND (a.grantee=0 OR NOT COALESCE(r.rolname=ANY(f.allowed),false) OR a.privilege_type<>'EXECUTE' OR a.is_grantable)) AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname=ANY(f.allowed) AND NOT EXISTS(SELECT 1 FROM aclexplode(f.proacl) a WHERE a.grantee=r.oid AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)) AND NOT EXISTS(SELECT 1 FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role') AND has_function_privilege(r.oid,f.oid,'EXECUTE'))),
'table_exact_count',(SELECT count(*) FROM expected_table e JOIN pg_class c ON c.oid=to_regclass('world_v2.'||e.name) JOIN pg_roles r ON r.oid=c.relowner WHERE r.rolname=e.owner AND c.relrowsecurity AND c.relforcerowsecurity AND NOT EXISTS(SELECT 1 FROM aclexplode(COALESCE(c.relacl,acldefault('r',c.relowner))) a WHERE a.grantee=0) AND NOT EXISTS(SELECT 1 FROM pg_roles ar WHERE ar.rolname IN ('anon','authenticated','service_role','world_v2_industry_source_reader','world_v2_industry_source_publisher') AND (has_table_privilege(ar.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') OR has_any_column_privilege(ar.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))),
'fixed_roles_safe',(SELECT count(*)=4 AND bool_and(NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication)) FROM pg_roles WHERE rolname IN ('world_v2_industry_source_owner','world_v2_industry_source_reader','world_v2_industry_source_publisher','world_v2_revocation_fence_owner')),
'owner_create_revoked',NOT has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE') AND NOT has_schema_privilege('world_v2_revocation_fence_owner','world_v2','CREATE'),
'new_business_tables_empty',NOT EXISTS(SELECT FROM world_v2.postwar_industry_first_day_source) AND NOT EXISTS(SELECT FROM world_v2.postwar_industry_first_day_source_revocation) AND NOT EXISTS(SELECT FROM world_v2.postwar_industry_work_publication),
'fence_seed_exact',NOT EXISTS(SELECT world_id FROM world_v2.world_head EXCEPT SELECT world_id FROM world_v2.postwar_source_revocation_fence) AND NOT EXISTS(SELECT world_id FROM world_v2.postwar_source_revocation_fence EXCEPT SELECT world_id FROM world_v2.world_head) AND NOT EXISTS(SELECT FROM world_v2.postwar_source_revocation_fence WHERE revision<>0),
'fence_trigger_coverage',NOT EXISTS(SELECT FROM unnest(${arr(fenceDomains)}) t(name) WHERE to_regclass('world_v2.'||t.name) IS NOT NULL AND NOT EXISTS(SELECT FROM pg_trigger g WHERE g.tgrelid=to_regclass('world_v2.'||t.name) AND g.tgname='a00_postwar_revocation_fence' AND g.tgfoid=to_regprocedure('world_v2.advance_postwar_revocation_fence()') AND g.tgenabled='O' AND NOT g.tgisinternal))
) AS industry_foundation_postflight;
ROLLBACK;\n`,
  });
}
