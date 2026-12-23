-- Source-only proposal for the missing PREOPEN query service principal.
-- NOT a third human administrator. No LOGIN, secret, ticket, lease, World
-- activation, actor registry scope, or worker role. Separate authorization
-- is required for this proposed role creation and later real login enrollment.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'PREOPEN_QUERY_IDENTITY_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $baseline$
DECLARE group_role name:='world_v2_postwar_projection_reader';
 expected text[]:=ARRAY[
  'world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text)',
  'world_v2.postwar_projection_reader_allowed()',
  'world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text)',
  'world_v2.read_postwar_office_projection_seats(text)'];
BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='postgres' AND rolcreaterole AND rolbypassrls AND NOT rolsuper)
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname='supabase_admin' AND oid=10 AND rolsuper)
  OR to_regrole('world_v2_preopen_query') IS NOT NULL
  OR NOT EXISTS(SELECT FROM pg_roles WHERE rolname=group_role AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
  OR (SELECT count(*) FROM pg_auth_members WHERE roleid=group_role::regrole)<>1
  OR EXISTS(SELECT FROM pg_auth_members WHERE member=group_role::regrole)
  OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid=group_role::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
  OR pg_has_role('postgres',group_role,'SET') OR pg_has_role('postgres',group_role,'USAGE')
  OR NOT has_schema_privilege(group_role,'world_v2','USAGE') OR has_schema_privilege(group_role,'world_v2','CREATE')
 THEN RAISE EXCEPTION 'PREOPEN_QUERY_PROJECTION_ROLE_BASELINE' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='world_v2' AND c.relkind IN('r','p','v','m','f') AND
  (has_table_privilege(group_role,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(group_role,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 THEN RAISE EXCEPTION 'PREOPEN_QUERY_PROJECTION_RAW_ACL' USING ERRCODE='42501'; END IF;
 -- Actual observed current production footprint: four narrow SECURITY DEFINER
 -- read functions, no publisher or actor-registry grant. A changed footprint
 -- requires a new explicit review, not blanket access to future source roles.
 IF (SELECT array_agg(p.oid::regprocedure::text ORDER BY p.oid::regprocedure::text COLLATE "C") FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='world_v2' AND p.prosecdef AND has_function_privilege(group_role,p.oid,'EXECUTE')) IS DISTINCT FROM expected
 OR EXISTS(SELECT FROM pg_proc p WHERE p.oid IN(SELECT to_regprocedure(x) FROM unnest(expected)x)
  AND (p.proowner<>'world_v2_postwar_projection_owner'::regrole
   OR EXISTS(SELECT FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.grantee=0 AND a.privilege_type='EXECUTE')))
 THEN RAISE EXCEPTION 'PREOPEN_QUERY_EXACT_READ_FUNCTIONS_REQUIRED' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM world_v2.world_head WHERE world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1' AND world_version=0 AND event_sequence=0)
 OR EXISTS(SELECT FROM world_v2.preopen_ticket)
 OR EXISTS(SELECT FROM world_v2.preopen_registration)
 OR EXISTS(SELECT FROM world_v2.world_writer_lease)
 OR EXISTS(SELECT FROM world_v2.command_submission)
 OR EXISTS(SELECT FROM world_v2.authoritative_event)
 OR EXISTS(SELECT FROM world_v2.runtime_read_seat)
 THEN RAISE EXCEPTION 'PREOPEN_QUERY_H0_NO_EXISTING_LINEAGE_REQUIRED' USING ERRCODE='55000'; END IF;
END $baseline$;
SET LOCAL createrole_self_grant='';
CREATE ROLE world_v2_preopen_query NOLOGIN INHERIT NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB NOREPLICATION;
ALTER ROLE world_v2_preopen_query SET default_transaction_read_only=on;
-- The PREOPEN HTTP listener only mounts the existing projection and current
-- seat reads. Actor identity/publisher/worker membership does not belong here.
-- No SET/ADMIN edge; projection EXEC only via normal inherited usage.
GRANT world_v2_postwar_projection_reader TO world_v2_preopen_query
 WITH ADMIN FALSE,INHERIT TRUE,SET FALSE GRANTED BY postgres;
DO $readback$
DECLARE q name:='world_v2_preopen_query';
 g name:='world_v2_postwar_projection_reader';
BEGIN
 IF NOT EXISTS(SELECT FROM pg_roles WHERE rolname=q AND rolinherit AND NOT(rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication))
 OR (SELECT count(*) FROM pg_auth_members WHERE member=q::regrole)<>1
 OR NOT EXISTS(SELECT FROM pg_auth_members WHERE member=q::regrole AND roleid=g::regrole AND grantor='postgres'::regrole AND NOT admin_option AND inherit_option AND NOT set_option)
 OR (SELECT count(*) FROM pg_auth_members WHERE roleid=q::regrole)<>1
 OR NOT EXISTS(SELECT FROM pg_auth_members WHERE roleid=q::regrole AND member='postgres'::regrole AND grantor='supabase_admin'::regrole AND admin_option AND NOT inherit_option AND NOT set_option)
 OR pg_has_role(q,g,'SET') OR NOT pg_has_role(q,g,'USAGE')
 OR has_schema_privilege(q,'world_v2','CREATE') OR NOT has_schema_privilege(q,'world_v2','USAGE')
 OR NOT EXISTS(SELECT FROM pg_db_role_setting s WHERE s.setrole=q::regrole AND s.setdatabase=0 AND s.setconfig=ARRAY['default_transaction_read_only=on'])
 OR EXISTS(SELECT FROM pg_db_role_setting s WHERE s.setrole=q::regrole AND s.setdatabase<>0)
 OR EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='world_v2' AND c.relkind IN('r','p','v','m','f') AND
  (has_table_privilege(q,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(q,c.oid,'SELECT,INSERT,UPDATE,REFERENCES')))
 OR EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='world_v2' AND has_function_privilege(q,p.oid,'EXECUTE') IS DISTINCT FROM has_function_privilege(g,p.oid,'EXECUTE'))
 THEN RAISE EXCEPTION 'PREOPEN_QUERY_IDENTITY_EXACT_READBACK_REQUIRED' USING ERRCODE='42501'; END IF;
END $readback$;
COMMIT;
