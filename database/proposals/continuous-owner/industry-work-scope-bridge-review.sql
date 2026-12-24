BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WORK_SCOPE_BRIDGE_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $bridge_base$ BEGIN IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none' OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper) OR NOT EXISTS(SELECT FROM pg_roles WHERE oid=10 AND rolname='supabase_admin' AND rolsuper)
 OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='world_v2_industry_source_owner' AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR NOT((SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole)=1 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member='world_v2_industry_source_owner'::regrole) AND EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option) AND NOT pg_has_role('postgres','world_v2_industry_source_owner','SET') AND NOT pg_has_role('postgres','world_v2_industry_source_owner','USAGE')) OR NOT(has_table_privilege('world_v2_industry_source_owner','world_v2.postwar_industry_first_day_source','SELECT') AND has_table_privilege('world_v2_industry_source_owner','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND has_table_privilege('world_v2_industry_source_owner','world_v2.postwar_industry_original_revocation','SELECT')) OR NOT(NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT')) OR has_schema_privilege('world_v2_industry_source_owner','private','USAGE') OR has_schema_privilege('world_v2_industry_source_owner','private','CREATE') OR has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE')
 OR NOT(EXISTS(SELECT FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0) AND NOT EXISTS(SELECT FROM world_v2.world_writer_lease) AND NOT EXISTS(SELECT FROM world_v2.command_submission) AND NOT EXISTS(SELECT FROM world_v2.authoritative_event) AND NOT EXISTS(SELECT FROM world_v2.runtime_read_seat)) OR EXISTS(SELECT FROM private.season1_continuous_industry_work_custody)
 OR to_regprocedure('world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)') IS NOT NULL
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid=to_regprocedure('world_v2.assert_continuous_industry_work_registration(text,text,text,boolean)') AND proowner='postgres'::regrole AND prosecdef AND encode(sha256(convert_to(prosrc,'UTF8')),'hex')='bd9f5267c6a216e1fb5199377371ca2d57c10ca5552e6f12dd634fce3bdd5efc')
 THEN RAISE EXCEPTION 'WORK_SCOPE_BRIDGE_EXACT_BASELINE';END IF;END $bridge_base$;
ALTER TABLE private.season1_continuous_industry_work_custody ADD COLUMN scope_helper_sql_sha256 text NOT NULL CHECK(scope_helper_sql_sha256~'^[a-f0-9]{64}$');
GRANT world_v2_industry_source_owner TO postgres WITH ADMIN FALSE,INHERIT FALSE,SET TRUE GRANTED BY postgres;
GRANT CREATE ON SCHEMA world_v2 TO world_v2_industry_source_owner;
CREATE FUNCTION world_v2.assert_continuous_industry_work_scope_source(p_world text,p_country text,p_facility text,p_source text,p_sha text,p_seed text,p_fp text,p_admission text,p_lock boolean)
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
 END $scope$;
ALTER FUNCTION world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean) OWNER TO world_v2_industry_source_owner;
SET LOCAL ROLE world_v2_industry_source_owner;
REVOKE ALL ON FUNCTION world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role,world_v2_industry_source_publisher,world_v2_industry_source_reader;
GRANT EXECUTE ON FUNCTION world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean) TO postgres;
RESET ROLE;
REVOKE CREATE ON SCHEMA world_v2 FROM world_v2_industry_source_owner;
REVOKE world_v2_industry_source_owner FROM postgres GRANTED BY postgres;
create or replace function world_v2.assert_continuous_industry_work_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
returns boolean language plpgsql volatile security definer set search_path=pg_catalog,pg_temp set timezone='UTC' set datestyle='ISO,YMD' as $fn$
declare t private.season1_continuous_ticket;b private.season1_continuous_industry_work_custody;
 grant_proc regprocedure;scope_proc regprocedure;source_count integer;actual_scope text;s record;
begin
 select * into t from private.season1_continuous_ticket where world_id=p_world and registration_ref=p_registration;
 if not found or t.due_adapter_sha256 is distinct from p_adapter or private.continuous_live_sessions(t) is not true then return false;end if;
 if p_lock then select * into b from private.season1_continuous_industry_work_custody where world_id=p_world for update;
 else select * into b from private.season1_continuous_industry_work_custody where world_id=p_world;end if;
 if not found or b.registration_ref<>p_registration or b.server_start<>t.server_start or b.publisher_pid in(t.worker_pid,t.writer_pid)
  or b.publisher_oid in(t.worker_oid,t.writer_oid) then return false;end if;
 -- The source role is deliberately NOLOGIN. The protected custody row binds
 -- the real distinct login backend's OID/PID; that login may SET exactly the
 -- fixed source publisher role through its original reviewed membership, not
 -- inherit it or become the source owner/reader. This verifier grants nothing.
 if not exists(select 1 from pg_stat_activity a join pg_roles r on r.oid=a.usesysid where a.pid=b.publisher_pid
  and a.backend_start=b.publisher_backend_start and a.datname=current_database() and a.usesysid=b.publisher_oid
  and a.usename=r.rolname and a.backend_type='client backend' and r.rolcanlogin
  and not(r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication)) then return false;end if;
 if to_regrole('world_v2_industry_source_owner') is null or to_regrole('world_v2_industry_source_reader') is null
  or not exists(select 1 from pg_roles r where r.rolname='world_v2_industry_source_publisher' and not(r.rolcanlogin or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication))
  then return false;end if;
 if b.publisher_oid='world_v2_industry_source_publisher'::regrole::oid
  or (select count(*) from pg_auth_members m where m.member=b.publisher_oid)<>1
  or exists(select 1 from pg_auth_members m where m.member='world_v2_industry_source_publisher'::regrole)
  or has_schema_privilege('world_v2_industry_source_publisher','world_v2','CREATE')
  or not exists(select 1 from pg_auth_members m where m.roleid='world_v2_industry_source_publisher'::regrole and m.member=b.publisher_oid and m.set_option and not m.inherit_option and not m.admin_option)
  or not pg_has_role(b.publisher_oid,'world_v2_industry_source_publisher','SET')
  or pg_has_role(b.publisher_oid,'world_v2_industry_source_publisher','USAGE')
  or pg_has_role(t.worker_oid,'world_v2_industry_source_publisher','MEMBER')
  or pg_has_role(t.worker_oid,'world_v2_industry_source_reader','MEMBER') is not true
  or pg_has_role(t.worker_oid,'world_v2_industry_source_owner','MEMBER')
  or pg_has_role(t.worker_oid,b.publisher_oid,'MEMBER') or pg_has_role(b.publisher_oid,'world_v2_industry_source_owner','MEMBER')
  or pg_has_role(b.publisher_oid,'world_v2_industry_source_reader','MEMBER')
  or has_schema_privilege(t.worker_oid,'world_v2','CREATE') or has_schema_privilege(b.publisher_oid,'world_v2','CREATE')
  then return false;end if;
 grant_proc:=to_regprocedure('world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text)');
 if grant_proc is null or not exists(select 1 from pg_proc where oid=grant_proc::oid and prosecdef and proowner='world_v2_industry_source_owner'::regrole)
  or b.publisher_sql_sha256<>encode(sha256(convert_to(pg_get_functiondef(grant_proc::oid),'UTF8')),'hex')
  or not has_function_privilege('world_v2_industry_source_publisher',grant_proc::oid,'EXECUTE')
  or has_function_privilege(b.publisher_oid,grant_proc::oid,'EXECUTE')
  or has_function_privilege(t.worker_oid,grant_proc::oid,'EXECUTE')
  or to_regprocedure('world_v2.read_postwar_industry_work_publication_for_run(text,text,text,text)') is null
  or to_regprocedure('world_v2.read_continuous_industry_due_source(text,text,bigint,text)') is null
  or to_regprocedure('world_v2.register_next_continuous_industry_schedule(text,text,bigint,text)') is null
  or to_regprocedure('private.assert_continuous_schedule_registration_clear(text)') is null
  or not exists(select 1 from pg_trigger where tgrelid='world_v2.command_receipt'::regclass
    and tgname='capture_continuous_industry_schedule' and tgenabled in ('O','A')
    and tgfoid='private.capture_continuous_industry_schedule()'::regprocedure)
  then return false;end if;
 select count(*),encode(sha256(convert_to(string_agg(country_id||':'||facility_id||':'||source_ref||':'||source_sha256,E'\n' order by country_id collate "C",facility_id collate "C"),'UTF8')),'hex')
 into source_count,actual_scope from private.season1_continuous_industry_work_scope where world_id=p_world;
 if source_count<>b.count_sources or actual_scope is distinct from b.source_scope_sha256 then return false;end if;
 if to_regclass('world_v2.postwar_industry_first_day_source') is null or to_regclass('world_v2.postwar_industry_first_day_source_revocation') is null
  or to_regclass('world_v2.postwar_industry_original') is null or to_regclass('world_v2.postwar_industry_original_revocation') is null then return false;end if;
 if exists(select 1 from pg_class c cross join (values(b.publisher_oid),('world_v2_industry_source_publisher'::regrole::oid)) p(role_oid)
  where c.oid in('world_v2.postwar_industry_first_day_source'::regclass,'world_v2.postwar_industry_original'::regclass)
  and (has_table_privilege(p.role_oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') or has_any_column_privilege(p.role_oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) then return false;end if;
 scope_proc:=to_regprocedure('world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)');
 IF scope_proc IS NULL OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=scope_proc::oid AND p.prosecdef AND p.proowner='world_v2_industry_source_owner'::regrole)
  OR b.scope_helper_sql_sha256<>encode(sha256(convert_to(pg_get_functiondef(scope_proc::oid),'UTF8')),'hex') OR NOT(NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)'::regprocedure AND (a.grantee NOT IN(p.proowner,'postgres'::regrole::oid) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable)) AND has_function_privilege('postgres','world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)','EXECUTE')) OR NOT(NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT'))
  THEN RETURN false;END IF;
 for s in select * from private.season1_continuous_industry_work_scope where world_id=p_world order by country_id,facility_id loop
  IF world_v2.assert_continuous_industry_work_scope_source(p_world,s.country_id,s.facility_id,s.source_ref,s.source_sha256,t.seed_id,t.seed_fingerprint,t.admission_ref,p_lock) IS NOT TRUE THEN RETURN false;END IF;
 end loop;
 return true;
end $fn$;
DO $bridge_after$ BEGIN IF NOT((SELECT count(*) FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole)=1 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member='world_v2_industry_source_owner'::regrole) AND EXISTS(SELECT FROM pg_auth_members WHERE roleid='world_v2_industry_source_owner'::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option) AND NOT pg_has_role('postgres','world_v2_industry_source_owner','SET') AND NOT pg_has_role('postgres','world_v2_industry_source_owner','USAGE')) OR NOT(NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_first_day_source_revocation','SELECT') AND NOT has_table_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT') AND NOT has_any_column_privilege('postgres','world_v2.postwar_industry_original_revocation','SELECT')) OR has_schema_privilege('world_v2_industry_source_owner','private','USAGE') OR has_schema_privilege('world_v2_industry_source_owner','private','CREATE') OR has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE')
 OR NOT EXISTS(SELECT FROM pg_proc WHERE oid='world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)'::regprocedure AND proowner='world_v2_industry_source_owner'::regrole AND prosecdef)
 OR NOT(NOT EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid='world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)'::regprocedure AND (a.grantee NOT IN(p.proowner,'postgres'::regrole::oid) OR a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable)) AND has_function_privilege('postgres','world_v2.assert_continuous_industry_work_scope_source(text,text,text,text,text,text,text,text,boolean)','EXECUTE')) OR NOT(EXISTS(SELECT FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0) AND NOT EXISTS(SELECT FROM world_v2.world_writer_lease) AND NOT EXISTS(SELECT FROM world_v2.command_submission) AND NOT EXISTS(SELECT FROM world_v2.authoritative_event) AND NOT EXISTS(SELECT FROM world_v2.runtime_read_seat)) OR EXISTS(SELECT FROM private.season1_continuous_industry_work_custody) THEN RAISE EXCEPTION 'WORK_SCOPE_BRIDGE_EXACT_SCOPE_RESTORE';END IF;END $bridge_after$;
COMMIT;