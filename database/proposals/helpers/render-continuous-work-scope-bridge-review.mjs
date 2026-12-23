/** Review-only exact #290 work verifier owner-scope bridge; no raw source grant,
 * no activation or enrollment. */
import { createHash } from 'node:crypto';
const H = (x) => createHash('sha256').update(x).digest('hex');
const own = 'world_v2_industry_source_owner',
  pub = 'world_v2_industry_source_publisher',
  rd = 'world_v2_industry_source_reader';
const sig =
  'world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)';
const vf =
  'world_v2.assert_continuous_industry_work_registration(text,text,text,boolean)';
const sourceTables = [
  'postwar_industry_first_day_source',
  'postwar_industry_first_day_source_revocation',
  'postwar_industry_original_revocation',
];
const noRaw = sourceTables
  .map(
    (t) =>
      "NOT has_table_privilege('postgres','world_v2." +
      t +
      "','SELECT') AND NOT has_any_column_privilege('postgres','world_v2." +
      t +
      "','SELECT')",
  )
  .join(' AND ');
const rights = sourceTables
  .map(
    (t) => "has_table_privilege('" + own + "','world_v2." + t + "','SELECT')",
  )
  .join(' AND ');
const graph = `(SELECT count(*) FROM pg_auth_members WHERE roleid='${own}'::regrole)=1 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member='${own}'::regrole) AND EXISTS(SELECT FROM pg_auth_members WHERE roleid='${own}'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option) AND NOT pg_has_role('postgres','${own}','SET') AND NOT pg_has_role('postgres','${own}','USAGE')`;
const acl = `NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='${sig}'::regprocedure AND (a.grantee NOT IN(p.proowner,'postgres'::regrole::oid) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable)) AND has_function_privilege('postgres','${sig}','EXECUTE')`;
const h0 =
  "EXISTS(SELECT FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0) AND NOT EXISTS(SELECT FROM world_v2.world_writer_lease) AND NOT EXISTS(SELECT FROM world_v2.command_submission) AND NOT EXISTS(SELECT FROM world_v2.authoritative_event) AND NOT EXISTS(SELECT FROM world_v2.runtime_read_seat)";
const one = (s, a, b) => {
  if (s.split(a).length !== 2) throw Error('WORK_SCOPE_BRIDGE_EXACT_ANCHOR');
  return s.replace(a, () => b);
};
export function renderWorkScopeBridgeReview(raw) {
  if (
    H(raw) !==
    '84ad9ed72028e94e6a4dd6647fd96ff88c0efe329023f9d5d8f1a8e287f47335'
  )
    throw Error('WORK_SCOPE_BRIDGE_EXACT_290_BYTES');
  const old = raw.match(
    /create function world_v2\.assert_continuous_industry_work_registration\([\s\S]*?\nend \$fn\$;/u,
  )?.[0];
  if (!old) throw Error('WORK_SCOPE_BRIDGE_EXACT_ORIGINAL_FUNCTION');
  const body = old.match(/as \$fn\$([\s\S]*)\$fn\$;/u)?.[1];
  if (!body) throw Error('WORK_SCOPE_BRIDGE_EXACT_ORIGINAL_BODY');
  let revised = old.replace('create function', 'create or replace function');
  revised = one(
    revised,
    'grant_proc regprocedure;source_count integer;actual_scope text;s record;source_row record;',
    'grant_proc regprocedure;scope_proc regprocedure;source_count integer;actual_scope text;s record;',
  );
  const oldLoop = revised.match(
    / {2}if p_lock then\n {3}select x\.source_text[\s\S]*? {4}then return false;end if;\n end loop;/u,
  )?.[0];
  if (!oldLoop) throw Error('WORK_SCOPE_BRIDGE_EXACT_RAW_LOOP');
  revised = one(
    revised,
    oldLoop,
    '  IF world_v2.assert_continuous_industry_work_scope_source(p_world,s.country_id,s.facility_id,s.source_ref,s.source_sha256,t.seed_id,t.seed_fingerprint,t.admission_ref,p_lock) IS NOT TRUE THEN RETURN false;END IF;\n end loop;',
  );
  const loop =
    ' for s in select * from private.season1_continuous_industry_work_scope';
  revised = one(
    revised,
    loop,
    ` scope_proc:=to_regprocedure('${sig}');
 IF scope_proc IS NULL OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=scope_proc::oid AND p.prosecdef AND p.proowner='${own}'::regrole)
  OR b.scope_helper_sql_sha256<>encode(sha256(convert_to(pg_get_functiondef(scope_proc::oid),'UTF8')),'hex') OR NOT(${acl}) OR NOT(${noRaw})
  THEN RETURN false;END IF;\n` + loop,
  );
  const helper = `CREATE FUNCTION world_v2.assert_continuous_industry_work_scope_source(p_world text,p_country text,p_facility text,p_source text,p_sha text,p_seed text,p_fp text,p_admission text,p_lock boolean)
 RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $scope$
 DECLARE row_source record;scope_prev text;ok boolean;
 BEGIN
 scope_prev:=current_setting('econmind.industry_source_world',true);
 PERFORM set_config('econmind.industry_source_world',p_world,true);
 IF p_lock THEN SELECT x.source_text,x.source_sha256,x.registration_ref INTO row_source FROM world_v2.postwar_industry_first_day_source x WHERE x.world_id=p_world AND x.country_id=p_country AND x.facility_id=p_facility AND x.source_ref=p_source AND x.source_sha256=p_sha AND x.seed_id=p_seed AND x.seed_fingerprint=p_fp AND x.admission_ref=p_admission FOR SHARE;
 ELSE SELECT x.source_text,x.source_sha256,x.registration_ref INTO row_source FROM world_v2.postwar_industry_first_day_source x WHERE x.world_id=p_world AND x.country_id=p_country AND x.facility_id=p_facility AND x.source_ref=p_source AND x.source_sha256=p_sha AND x.seed_id=p_seed AND x.seed_fingerprint=p_fp AND x.admission_ref=p_admission;END IF;
 IF NOT FOUND THEN ok:=false;
 ELSE ok:=row_source.source_sha256=encode(sha256(convert_to(row_source.source_text,'UTF8')),'hex') AND NOT EXISTS(SELECT FROM world_v2.postwar_industry_first_day_source_revocation WHERE world_id=p_world AND source_ref=p_source) AND NOT EXISTS(SELECT FROM world_v2.postwar_industry_original_revocation WHERE world_id=p_world AND registration_ref=row_source.registration_ref);END IF;
 PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true);
 RETURN ok IS TRUE;
 EXCEPTION WHEN OTHERS THEN PERFORM set_config('econmind.industry_source_world',coalesce(scope_prev,''),true);RAISE;
 END $scope$;`;
  const base = `DO $bridge_base$ BEGIN IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none' OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper) OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper)
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='${own}' AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR NOT(${graph}) OR NOT(${rights}) OR NOT(${noRaw}) OR has_schema_privilege('${own}','private','USAGE') OR has_schema_privilege('${own}','private','CREATE') OR has_schema_privilege('${own}','world_v2','CREATE')
 OR NOT(${h0}) OR EXISTS(SELECT FROM private.season1_continuous_industry_work_custody)
 OR to_regprocedure('${sig}') IS NOT NULL
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid=to_regprocedure('${vf}') AND proowner='postgres'::regrole AND prosecdef AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='${H(body)}')
 THEN RAISE EXCEPTION 'WORK_SCOPE_BRIDGE_EXACT_BASELINE';END IF;END $bridge_base$;\n`;
  const after = `DO $bridge_after$ BEGIN IF NOT(${graph}) OR NOT(${noRaw}) OR has_schema_privilege('${own}','private','USAGE') OR has_schema_privilege('${own}','private','CREATE') OR has_schema_privilege('${own}','world_v2','CREATE')
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid='${sig}'::regprocedure AND proowner='${own}'::regrole AND prosecdef)
 OR NOT(${acl}) OR NOT(${h0}) OR EXISTS(SELECT FROM private.season1_continuous_industry_work_custody) THEN RAISE EXCEPTION 'WORK_SCOPE_BRIDGE_EXACT_SCOPE_RESTORE';END IF;END $bridge_after$;\n`;
  const sql =
    "BEGIN ISOLATION LEVEL READ COMMITTED;\nDO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WORK_SCOPE_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;\nSET LOCAL search_path=pg_catalog,pg_temp;\n" +
    base +
    "ALTER TABLE private.season1_continuous_industry_work_custody ADD COLUMN scope_helper_sql_sha256 text NOT NULL CHECK(scope_helper_sql_sha256~'^[a-f0-9]{64}$');\n" +
    'GRANT ' +
    own +
    ' TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;\nGRANT CREATE ON SCHEMA world_v2 TO ' +
    own +
    ';\n' +
    helper +
    '\nALTER FUNCTION ' +
    sig +
    ' OWNER TO ' +
    own +
    ';\nSET LOCAL ROLE ' +
    own +
    ';\nREVOKE ALL ON FUNCTION ' +
    sig +
    ' FROM PUBLIC,anon,authenticated,service_role,' +
    pub +
    ',' +
    rd +
    ';\nGRANT EXECUTE ON FUNCTION ' +
    sig +
    ' TO postgres;\nRESET ROLE;\nREVOKE CREATE ON SCHEMA world_v2 FROM ' +
    own +
    ';\nREVOKE ' +
    own +
    ' FROM postgres GRANTED BY postgres;\n' +
    revised +
    '\n' +
    after +
    'COMMIT;';
  return {
    classification: 'REVIEW_ONLY_NOT_EXECUTABLE',
    sql,
    sha256: H(sql),
    originalBodySha256: H(body),
  };
}

