/** Review-only source-owner bridge. Existing scoped source rights only;
 * postgres receives two exact bounded EXECUTE edges, never raw source rights.
 * Existing private schema remains closed to the source owner. */
import { createHash } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
const owner = 'world_v2_industry_source_owner',
  pub = 'world_v2_industry_source_publisher',
  reader = 'world_v2_industry_source_reader';
const sourceOwner =
  'world_v2.read_continuous_industry_wage_source_owner(text,jsonb)';
const pubOwner =
  'world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)';
const sourcePrivate = 'private.continuous_industry_wage_due_source(text,jsonb)';
const pubPrivate =
  'private.continuous_industry_wage_due_publication(text,jsonb)';
const one = (s, a, b) => {
  if (s.split(a).length !== 2) throw Error('WAGE_OWNER_BRIDGE_EXACT_ANCHOR');
  return s.replace(a, () => b);
};
const graph = `(SELECT count(*) FROM pg_auth_members WHERE roleid='${owner}'::regrole)=1 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member='${owner}'::regrole) AND EXISTS(SELECT FROM pg_auth_members WHERE roleid='${owner}'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option) AND NOT pg_has_role('postgres','${owner}','SET') AND NOT pg_has_role('postgres','${owner}','USAGE')`;
const tables = [
  'command_submission',
  'command_receipt',
  'authoritative_event',
  'runtime_opening_admission',
  'runtime_admission_publication_permit',
  'runtime_admission_publication_revocation',
  'financial_posting_batch',
  'inventory_posting',
  'postwar_industry_first_day_source',
  'postwar_industry_first_day_source_revocation',
  'postwar_industry_original_revocation',
  'postwar_industry_wage_publication',
];
const required = tables
  .map(
    (t) =>
      "to_regclass('world_v2." +
      t +
      "') IS NOT NULL AND has_table_privilege('" +
      owner +
      "','world_v2." +
      t +
      "','SELECT')",
  )
  .join(' AND ');
const privateSourceTables = [
  'postwar_industry_first_day_source',
  'postwar_industry_first_day_source_revocation',
  'postwar_industry_original_revocation',
  'postwar_industry_wage_publication',
];
const noRaw = privateSourceTables
  .map(
    (t) =>
      "NOT has_table_privilege('postgres','world_v2." +
      t +
      "','SELECT') AND NOT has_any_column_privilege('postgres','world_v2." +
      t +
      "','SELECT')",
  )
  .join(' AND ');
const ownerAcl = (x) =>
  `NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='${x}'::regprocedure AND (a.grantee NOT IN(p.proowner,'postgres'::regrole::oid) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable)) AND has_function_privilege('postgres','${x}','EXECUTE') AND NOT has_function_privilege('${pub}','${x}','EXECUTE') AND NOT has_function_privilege('${reader}','${x}','EXECUTE')`;
export function renderWageOwnerBridgeReview(source) {
  if (
    H(source) !==
    '9747d59825cbe654d0772faf900d4b55f335c3bdb08c8619e44148eb9a16ae70'
  )
    throw Error('WAGE_OWNER_BRIDGE_EXACT_SOURCE');
  const extract = (n) => {
    const m = source.match(
      new RegExp(
        'CREATE FUNCTION private\\.' + n + '\\([\\s\\S]*?\\nEND \\$fn\\$;',
        'u',
      ),
    );
    if (!m) throw Error('WAGE_OWNER_BRIDGE_EXACT_SOURCE_FUNCTION');
    return m[0];
  };
  const wrap = (old, name) => {
    let f = one(
      old,
      'SECURITY INVOKER SET search_path=pg_catalog,pg_temp',
      'SECURITY DEFINER SET search_path=pg_catalog,pg_temp',
    );
    f = one(f, 'DECLARE ', 'DECLARE scope_prev text;');
    const restore =
      "PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true); ";
    f = one(
      f,
      '\nBEGIN\n',
      "\nBEGIN\n scope_prev:=current_setting('econmind.industry_source_world',true);PERFORM set_config('econmind.industry_source_world',p_world,true);\n",
    );
    f = f
      .replaceAll('RETURN NULL;', restore + 'RETURN NULL;')
      .replaceAll(
        'RETURN jsonb_build_object',
        restore + 'RETURN jsonb_build_object',
      );
    f = one(
      f,
      '\nEND $fn$;',
      '\nEXCEPTION WHEN OTHERS THEN ' + restore + 'RAISE;\nEND $fn$;',
    );
    return f.replace(
      /CREATE FUNCTION private\.[a-z_]+\(/,
      'CREATE FUNCTION world_v2.' + name + '(',
    );
  };
  const a = wrap(
    extract('continuous_industry_wage_due_source'),
    'read_continuous_industry_wage_source_owner',
  );
  let b = wrap(
    extract('continuous_industry_wage_due_publication'),
    'read_continuous_industry_wage_publication_owner',
  );
  b = one(
    b,
    'src:=private.continuous_industry_wage_due_source(p_world,p_event);',
    'src:=world_v2.read_continuous_industry_wage_source_owner(p_world,p_event);',
  );
  const baseline = `DO $bridge_base$ BEGIN IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper)
 OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper)
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='${owner}' AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR NOT(${graph}) OR NOT(${required}) OR NOT(${noRaw})
 OR has_schema_privilege('${owner}','private','USAGE') OR has_schema_privilege('${owner}','private','CREATE') OR has_schema_privilege('${owner}','world_v2','CREATE')
 OR to_regprocedure('${sourceOwner}') IS NOT NULL OR to_regprocedure('${pubOwner}') IS NOT NULL
 OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN(to_regprocedure('${sourcePrivate}'),to_regprocedure('${pubPrivate}')) AND p.proowner='postgres'::regrole AND NOT p.prosecdef)<>2
 THEN RAISE EXCEPTION 'WAGE_OWNER_BRIDGE_EXACT_BASELINE';END IF;END $bridge_base$;\n`;
  const after = `DO $bridge_after$ BEGIN IF NOT(${graph}) OR NOT(${noRaw}) OR has_schema_privilege('${owner}','private','USAGE') OR has_schema_privilege('${owner}','private','CREATE') OR has_schema_privilege('${owner}','world_v2','CREATE')
 OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN('${sourceOwner}'::regprocedure,'${pubOwner}'::regprocedure) AND p.proowner='${owner}'::regrole AND p.prosecdef)<>2
 OR (SELECT count(*) FROM pg_proc p WHERE p.oid IN('${sourcePrivate}'::regprocedure,'${pubPrivate}'::regprocedure) AND p.proowner='postgres'::regrole AND p.prosecdef)<>2
 OR NOT(${ownerAcl(sourceOwner)} AND ${ownerAcl(pubOwner)}) THEN RAISE EXCEPTION 'WAGE_OWNER_BRIDGE_EXACT_SCOPE_RESTORE';END IF;END $bridge_after$;\n`;
  const sql =
    "BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WAGE_OWNER_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;\nSET LOCAL search_path=pg_catalog,pg_temp;\n" +
    baseline +
    'GRANT ' +
    owner +
    ' TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;\nGRANT CREATE ON SCHEMA world_v2 TO ' +
    owner +
    ';\n' +
    a +
    '\n' +
    b +
    '\nALTER FUNCTION ' +
    sourceOwner +
    ' OWNER TO ' +
    owner +
    ';\nALTER FUNCTION ' +
    pubOwner +
    ' OWNER TO ' +
    owner +
    ';\nSET LOCAL ROLE ' +
    owner +
    ';\nREVOKE ALL ON FUNCTION ' +
    sourceOwner +
    ',' +
    pubOwner +
    ' FROM PUBLIC,anon,authenticated,service_role,' +
    pub +
    ',' +
    reader +
    ';\nGRANT EXECUTE ON FUNCTION ' +
    sourceOwner +
    ',' +
    pubOwner +
    ' TO postgres;\nRESET ROLE;\nREVOKE CREATE ON SCHEMA world_v2 FROM ' +
    owner +
    ';\nREVOKE ' +
    owner +
    ' FROM postgres GRANTED BY postgres;\n' +
    'CREATE OR REPLACE FUNCTION private.continuous_industry_wage_due_source(p_world text,p_event jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $bridge$SELECT world_v2.read_continuous_industry_wage_source_owner(p_world,p_event)$bridge$;\n' +
    'CREATE OR REPLACE FUNCTION private.continuous_industry_wage_due_publication(p_world text,p_event jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $bridge$SELECT world_v2.read_continuous_industry_wage_publication_owner(p_world,p_event)$bridge$;\n' +
    'REVOKE ALL ON FUNCTION ' +
    sourcePrivate +
    ',' +
    pubPrivate +
    ' FROM PUBLIC,anon,authenticated,service_role;\n' +
    after +
    'COMMIT;';
  return { classification: 'REVIEW_ONLY_NOT_EXECUTABLE', sql, sha256: H(sql) };
}
