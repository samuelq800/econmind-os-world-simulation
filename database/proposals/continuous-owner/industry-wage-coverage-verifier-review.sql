-- REVIEW ONLY. Real registered wage capability, never a fabricated family
-- enrollment. Requires the exact approved work-owner proof, narrow source
-- owner bridge, durable trigger, scheduler drain and real publisher/cutoff.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_WAGE_COVERAGE_REVIEW_ONLY_UNBOUND'; END $review_only$;

CREATE TABLE private.season1_continuous_industry_wage_custody (
 world_id text PRIMARY KEY REFERENCES private.season1_continuous_ticket,
 registration_ref text NOT NULL,
 publisher_oid oid NOT NULL,publisher_pid integer NOT NULL,publisher_backend_start timestamptz NOT NULL,
 server_start timestamptz NOT NULL,
 work_scope_sha256 text NOT NULL CHECK(work_scope_sha256~'^[a-f0-9]{64}$'),
 publisher_sql_sha256 text NOT NULL CHECK(publisher_sql_sha256~'^[a-f0-9]{64}$'),
 cutoff_sql_sha256 text NOT NULL CHECK(cutoff_sql_sha256~'^[a-f0-9]{64}$'),
 wage_source_sql_sha256 text NOT NULL CHECK(wage_source_sql_sha256~'^[a-f0-9]{64}$'),
 wage_link_sql_sha256 text NOT NULL CHECK(wage_link_sql_sha256~'^[a-f0-9]{64}$'),
 wage_owner_source_sql_sha256 text NOT NULL CHECK(wage_owner_source_sql_sha256~'^[a-f0-9]{64}$'),
 wage_owner_link_sql_sha256 text NOT NULL CHECK(wage_owner_link_sql_sha256~'^[a-f0-9]{64}$'),
 capture_sql_sha256 text NOT NULL CHECK(capture_sql_sha256~'^[a-f0-9]{64}$'),
 drain_sql_sha256 text NOT NULL CHECK(drain_sql_sha256~'^[a-f0-9]{64}$'),
 stage_sql_sha256 text NOT NULL CHECK(stage_sql_sha256~'^[a-f0-9]{64}$'),
 reader_sql_sha256 text NOT NULL CHECK(reader_sql_sha256~'^[a-f0-9]{64}$')
);
ALTER TABLE private.season1_continuous_industry_wage_custody ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.season1_continuous_industry_wage_custody FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER continuous_industry_wage_custody_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON private.season1_continuous_industry_wage_custody FOR EACH STATEMENT EXECUTE FUNCTION world_v2.reject_authoritative_history_mutation();

CREATE FUNCTION world_v2.assert_continuous_industry_wage_registration(p_world text,p_registration text,p_adapter text,p_lock boolean)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='UTC' SET datestyle='ISO,YMD' AS $fn$
DECLARE t private.season1_continuous_ticket;w private.season1_continuous_industry_work_custody;
 b private.season1_continuous_industry_wage_custody;proc regprocedure;checkrow record;
 pub regprocedure;cutoff regprocedure;reader regprocedure;drain regprocedure;stage regprocedure;wage_table regclass;
BEGIN
 SELECT * INTO t FROM private.season1_continuous_ticket WHERE world_id=p_world AND registration_ref=p_registration;
 IF NOT FOUND OR t.due_adapter_sha256 IS DISTINCT FROM p_adapter OR private.continuous_live_sessions(t) IS NOT TRUE THEN RETURN false;END IF;
 -- The corrected existing work verifier is authoritative for current source
 -- scope, real separate LOGIN + SET-only publisher and the fixed worker.
 IF world_v2.assert_continuous_industry_work_registration(p_world,p_registration,p_adapter,p_lock) IS NOT TRUE THEN RETURN false;END IF;
 IF p_lock THEN
  SELECT * INTO w FROM private.season1_continuous_industry_work_custody WHERE world_id=p_world FOR UPDATE;
  SELECT * INTO b FROM private.season1_continuous_industry_wage_custody WHERE world_id=p_world FOR UPDATE;
 ELSE
  SELECT * INTO w FROM private.season1_continuous_industry_work_custody WHERE world_id=p_world;
  SELECT * INTO b FROM private.season1_continuous_industry_wage_custody WHERE world_id=p_world;
 END IF;
 IF b.world_id IS NULL OR w.world_id IS NULL OR b.registration_ref<>p_registration OR w.registration_ref<>p_registration
  OR (b.publisher_oid,b.publisher_pid,b.publisher_backend_start,b.server_start,b.work_scope_sha256)
  IS DISTINCT FROM (w.publisher_oid,w.publisher_pid,w.publisher_backend_start,w.server_start,w.source_scope_sha256)
  OR b.server_start<>t.server_start OR b.publisher_oid IN(t.worker_oid,t.writer_oid) OR b.publisher_pid IN(t.worker_pid,t.writer_pid)
  THEN RETURN false;END IF;
 -- Exact fixed function definitions and owner/SECURITY DEFINER. Existing
 -- review-only INVOKER helpers do not qualify until a separate approved narrow
 -- source-owner bridge is actually installed; do not grant raw private reads.
 FOR checkrow IN SELECT * FROM (VALUES
 ('world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text)','world_v2_industry_source_owner',b.publisher_sql_sha256),
 ('world_v2.lock_postwar_industry_wage_publication(text,text,text)','world_v2_industry_source_owner',b.cutoff_sql_sha256),
 ('private.continuous_industry_wage_due_source(text,jsonb)','postgres',b.wage_source_sql_sha256),
 ('private.continuous_industry_wage_due_publication(text,jsonb)','postgres',b.wage_link_sql_sha256),
 ('world_v2.read_continuous_industry_wage_source_owner(text,jsonb)','world_v2_industry_source_owner',b.wage_owner_source_sql_sha256),
 ('world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)','world_v2_industry_source_owner',b.wage_owner_link_sql_sha256),
 ('private.capture_continuous_industry_wage_schedule()','postgres',b.capture_sql_sha256),
 ('world_v2.register_next_continuous_industry_schedule(text,text,bigint,text)','postgres',b.drain_sql_sha256),
 ('world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)','postgres',b.stage_sql_sha256),
 ('world_v2.read_continuous_industry_wage_due_source(text,text,bigint,text)','postgres',b.reader_sql_sha256)
 ) f(signature,owner_name,body_sha) LOOP
  proc:=to_regprocedure(checkrow.signature);
  IF proc IS NULL OR to_regrole(checkrow.owner_name) IS NULL
   OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=proc::oid AND p.prosecdef AND p.proowner=to_regrole(checkrow.owner_name)::oid)
   OR checkrow.body_sha<>encode(sha256(convert_to(pg_get_functiondef(proc::oid),'UTF8')),'hex')
   OR EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE p.oid=proc::oid AND acl.grantee=0 AND acl.privilege_type='EXECUTE')
   OR has_function_privilege('anon',proc::oid,'EXECUTE') OR has_function_privilege('authenticated',proc::oid,'EXECUTE') OR has_function_privilege('service_role',proc::oid,'EXECUTE')
   THEN RETURN false;END IF;
  -- The two bounded world_v2 source-owner bridges may be executed by
  -- postgres (clock owner) or isolated owner only; private schema remains closed.
  IF checkrow.signature IN('world_v2.read_continuous_industry_wage_source_owner(text,jsonb)','world_v2.read_continuous_industry_wage_publication_owner(text,jsonb)')
   AND (NOT has_function_privilege('postgres',proc::oid,'EXECUTE')
    OR EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE p.oid=proc::oid AND (acl.grantee NOT IN(p.proowner,'postgres'::regrole::oid) OR acl.is_grantable)))
   THEN RETURN false;END IF;
  IF checkrow.signature IN('private.continuous_industry_wage_due_source(text,jsonb)','private.continuous_industry_wage_due_publication(text,jsonb)')
   AND EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) acl WHERE p.oid=proc::oid AND (acl.grantee<>p.proowner OR acl.is_grantable)) THEN RETURN false;END IF;
 END LOOP;
 pub:=to_regprocedure('world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text)');
 cutoff:=to_regprocedure('world_v2.lock_postwar_industry_wage_publication(text,text,text)');
 reader:=to_regprocedure('world_v2.read_continuous_industry_wage_due_source(text,text,bigint,text)');
 drain:=to_regprocedure('world_v2.register_next_continuous_industry_schedule(text,text,bigint,text)');
 stage:=to_regprocedure('world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)');
 IF NOT has_function_privilege('world_v2_industry_source_publisher',pub::oid,'EXECUTE')
  OR has_function_privilege(b.publisher_oid,pub::oid,'EXECUTE') OR has_function_privilege(t.worker_oid,pub::oid,'EXECUTE')
  OR NOT pg_has_role(t.worker_oid,'world_v2_industry_source_reader','SET')
  OR NOT has_function_privilege('world_v2_industry_source_reader',cutoff::oid,'EXECUTE')
  OR has_function_privilege('world_v2_industry_source_publisher',cutoff::oid,'EXECUTE') OR has_function_privilege(t.worker_oid,cutoff::oid,'EXECUTE')
  OR NOT has_function_privilege(t.worker_oid,reader::oid,'EXECUTE') OR NOT has_function_privilege(t.worker_oid,drain::oid,'EXECUTE')
  OR has_function_privilege(b.publisher_oid,reader::oid,'EXECUTE') OR has_function_privilege(b.publisher_oid,drain::oid,'EXECUTE')
  OR has_function_privilege(t.worker_oid,stage::oid,'EXECUTE') OR has_function_privilege(b.publisher_oid,stage::oid,'EXECUTE')
  THEN RETURN false;END IF;
 wage_table:=to_regclass('world_v2.postwar_industry_wage_publication');
 IF wage_table IS NULL OR has_schema_privilege('world_v2_industry_source_owner','private','USAGE') OR has_schema_privilege('world_v2_industry_source_owner','private','CREATE') OR has_schema_privilege('world_v2_industry_source_owner','world_v2','CREATE') THEN RETURN false;END IF;
 IF NOT EXISTS(SELECT FROM pg_class c
  WHERE c.oid=wage_table AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity AND c.relowner='world_v2_industry_source_owner'::regrole)
  OR EXISTS(SELECT FROM (VALUES(t.worker_oid),(b.publisher_oid),('world_v2_industry_source_reader'::regrole::oid),('world_v2_industry_source_publisher'::regrole::oid))p(role_oid)
   WHERE has_table_privilege(p.role_oid,wage_table,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(p.role_oid,wage_table,'SELECT,INSERT,UPDATE,REFERENCES'))
  OR (
    -- Exactly one ordinary, unconditional receipt hook. A WHEN filter can
    -- silently suppress capture even with a matching function definition.
    SELECT count(*)=1 AND bool_and(
      x.tgname='capture_continuous_industry_wage_schedule'
      AND x.tgenabled IN('O','A') AND x.tgtype=5
      AND NOT x.tgisinternal AND x.tgconstraint=0 AND x.tgparentid=0
      AND x.tgqual IS NULL AND x.tgnargs=0
      AND x.tgoldtable IS NULL AND x.tgnewtable IS NULL)
    FROM pg_catalog.pg_trigger x
    WHERE x.tgrelid='world_v2.command_receipt'::regclass
      AND x.tgfoid='private.capture_continuous_industry_wage_schedule()'::regprocedure
  ) IS NOT TRUE
  THEN RETURN false;END IF;
 RETURN true;
END $fn$;
REVOKE ALL ON FUNCTION world_v2.assert_continuous_industry_wage_registration(text,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
-- No INSERT into family or custody, no trigger attachment, no role/EXEC
-- enrollment, no runtime authorization. Actual protected install must bind
-- the genuine live worker, publisher and exact complete family evidence.
COMMIT;
