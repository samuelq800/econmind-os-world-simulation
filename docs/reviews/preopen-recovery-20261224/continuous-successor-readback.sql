-- Run as the existing protected catalog observer after foundation installation.
-- Single SELECT. No invocation of owner, stage, pulse or clock routines.
-- Observed digests are for comparison only, never authorization or release pins.
-- Empty/hidden ticket or domain rows cannot yield an affirmative comparison.
WITH target AS (
 SELECT 'WORLD_POSTWAR_GCU_OPENING_20261029_V1'::text AS world_id
), ticket AS (
 SELECT t.*, EXISTS (
  SELECT FROM pg_catalog.pg_stat_activity a JOIN pg_catalog.pg_roles r ON r.oid=a.usesysid
  WHERE a.pid=t.worker_pid AND a.backend_start=t.worker_backend_start
   AND a.datname=current_database() AND a.backend_type='client backend'
   AND a.usesysid=t.worker_oid AND a.usename=t.worker_role AND r.rolname=t.worker_role
   AND r.rolcanlogin AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
   AND t.server_start=pg_postmaster_start_time()
   AND statement_timestamp()>=t.valid_from AND statement_timestamp()<t.valid_until
 ) AS current_worker
 FROM private.season1_continuous_ticket t JOIN target USING(world_id)
), required(component,signature,return_type,returns_set,access_kind) AS (
 SELECT family,'world_v2.assert_continuous_'||lower(family COLLATE "C")||'_registration(text,text,text,boolean)',
        'boolean'::regtype,false,'owner'
 FROM unnest(ARRAY['DAILY_SETTLEMENT','INDUSTRY_WORK','INDUSTRY_WAGE','SOCIAL_MATCH','BENEFICIAL_RENT','TRADE_DELIVERY']) family
 UNION ALL VALUES
 ('STAGE','world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)','jsonb'::regtype,false,'internal'),
 ('OWNER','world_v2.assert_continuous_due_consumer_ownership(text,text,text,boolean)','boolean'::regtype,false,'internal'),
 ('CLOCK','world_v2.read_season1_runtime_clock(text,text)','record'::regtype,true,'worker'),
 ('CHECKPOINT','world_v2.read_season1_runtime_clock_checkpoint(text,text)','jsonb'::regtype,false,'worker'),
 ('PULSE','world_v2.observe_continuous_host_pulse(text,text,bigint)','jsonb'::regtype,false,'worker'),
 ('DUE','world_v2.process_continuous_due_head(text,text,bigint,text)','jsonb'::regtype,false,'worker')
), catalog AS (
 SELECT q.*, p.oid AS proc_oid,
  p.proowner=(SELECT oid FROM pg_catalog.pg_roles WHERE rolname='postgres') AND p.prosecdef AND p.prokind='f'
   AND p.prorettype=q.return_type AND p.proretset=q.returns_set AS exact_contract,
  CASE WHEN p.prokind='f' THEN encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') END AS observed_sha256,
  EXISTS(SELECT FROM unnest(ARRAY['anon','authenticated','service_role']) role_name
         WHERE has_function_privilege(role_name,p.oid,'EXECUTE')) AS client_execute
 FROM required q LEFT JOIN pg_catalog.pg_proc p ON p.oid=to_regprocedure(q.signature)
)
SELECT c.component, c.signature, c.observed_sha256,
 CASE WHEN c.proc_oid IS NULL THEN 'MISSING'
      WHEN c.exact_contract IS NOT TRUE THEN 'OWNER_OR_SIGNATURE_MISMATCH'
      WHEN c.client_execute THEN 'UNEXPECTED_CLIENT_EXECUTE'
      ELSE 'CATALOG_ONLY' END AS definition_check,
 CASE WHEN c.access_kind='owner' THEN
  CASE WHEN f.family_id IS NULL THEN 'NO_VISIBLE_FAMILY'
       WHEN t.world_id IS NULL OR f.registration_ref IS DISTINCT FROM t.registration_ref
        OR f.due_adapter_sha256 IS DISTINCT FROM t.due_adapter_sha256
        OR f.verifier_sha256 IS DISTINCT FROM c.observed_sha256 THEN 'PIN_MISMATCH'
       ELSE 'PIN_MATCH_ONLY' END
 WHEN c.access_kind='worker' THEN
  CASE WHEN t.world_id IS NULL THEN 'NO_VISIBLE_TICKET'
       WHEN t.current_worker IS NOT TRUE THEN 'WORKER_NOT_CURRENT'
       WHEN c.proc_oid IS NULL THEN 'MISSING'
       WHEN has_schema_privilege(t.worker_oid,'world_v2','USAGE') IS NOT TRUE THEN 'NO_SCHEMA_USAGE'
       WHEN has_function_privilege(t.worker_oid,c.proc_oid,'EXECUTE') IS NOT TRUE THEN 'NO_WORKER_EXECUTE'
       ELSE 'WORKER_ACL_ONLY' END
 END AS binding_check
FROM catalog c CROSS JOIN target x LEFT JOIN ticket t USING(world_id)
LEFT JOIN private.season1_continuous_domain_family f ON f.world_id=x.world_id AND f.family_id=c.component
ORDER BY c.component COLLATE "C";
