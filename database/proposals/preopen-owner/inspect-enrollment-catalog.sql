-- Source-only, read-only PREOPEN enrollment inventory. This does not provision
-- logins, set passwords, issue tickets, grant, start, renew, or attest readiness.
-- The separately authorized owner must review and execute actual enrollment.
WITH expected(role_name, signature) AS (VALUES
 ('world_v2_preopen_release','world_v2.register_preopen(text,text)'),
 ('world_v2_preopen_release','world_v2.revoke_preopen(text,text,text)'),
 ('world_v2_preopen_writer','world_v2.extend_preopen_held(text,text,text,bigint,bigint,timestamptz,timestamptz,timestamptz)'),
 ('world_v2_preopen_fact','world_v2.read_preopen_fact(text)'),
 ('world_v2_preopen_state','world_v2.read_preopen_current(text)')
), fixed AS (
 SELECT DISTINCT role_name FROM expected
), owner_role AS (
 SELECT oid,rolcanlogin,rolinherit,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication
 FROM pg_catalog.pg_roles WHERE rolname='world_v2_preopen_owner'
), role_inventory AS (
 SELECT f.role_name,r.oid,r.rolcanlogin,
  coalesce(not(r.rolinherit or r.rolsuper or r.rolbypassrls or r.rolcreaterole or r.rolcreatedb or r.rolreplication),false) AS attributes_safe,
  coalesce(pg_catalog.has_schema_privilege(r.oid,'world_v2','USAGE')
   AND NOT pg_catalog.has_schema_privilege(r.oid,'world_v2','CREATE'),false) AS schema_safe,
  NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m WHERE m.member=r.oid) AS no_parent_roles,
  (SELECT count(*) FROM pg_catalog.pg_auth_members m WHERE m.roleid=r.oid) = 1
   AND EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members m
    JOIN pg_catalog.pg_roles grantee ON grantee.oid=m.member
    JOIN pg_catalog.pg_roles grantor ON grantor.oid=m.grantor
    WHERE m.roleid=r.oid AND grantee.rolname='postgres' AND grantor.rolname='supabase_admin'
      AND m.admin_option AND NOT m.inherit_option AND NOT m.set_option) AS original_admin_only,
  NOT EXISTS (SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='world_v2' AND c.relkind IN ('r','p','v','m','f')
    AND (pg_catalog.has_table_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
     OR pg_catalog.has_any_column_privilege(r.oid,c.oid,'SELECT,INSERT,UPDATE,REFERENCES'))) AS no_direct_world_data,
  CASE WHEN f.role_name IN ('world_v2_preopen_fact','world_v2_preopen_state') THEN
    EXISTS(SELECT FROM pg_catalog.pg_db_role_setting s WHERE s.setrole=r.oid AND s.setdatabase=0
      AND s.setconfig=ARRAY['default_transaction_read_only=on'])
    AND NOT EXISTS (SELECT FROM pg_catalog.pg_db_role_setting s WHERE s.setrole=r.oid AND s.setdatabase<>0)
   ELSE NOT EXISTS(SELECT FROM pg_catalog.pg_db_role_setting s WHERE s.setrole=r.oid) END AS transaction_defaults_safe
 FROM fixed f LEFT JOIN pg_catalog.pg_roles r ON r.rolname=f.role_name
), proc_inventory AS (
 SELECT e.role_name,e.signature,
  coalesce(p.prosecdef AND p.proowner=(SELECT oid FROM owner_role)
   AND (SELECT count(*) FROM pg_catalog.aclexplode(p.proacl))=2
   AND EXISTS(SELECT FROM pg_catalog.aclexplode(p.proacl) a
     WHERE a.grantee=r.oid AND a.grantor=p.proowner AND a.privilege_type='EXECUTE' AND NOT a.is_grantable)
   AND EXISTS(SELECT FROM pg_catalog.aclexplode(p.proacl) a
     WHERE a.grantee=p.proowner AND a.grantor=p.proowner AND a.privilege_type='EXECUTE')
   AND NOT EXISTS(SELECT FROM fixed f2 JOIN pg_catalog.pg_roles r2 ON r2.rolname=f2.role_name
     WHERE f2.role_name<>e.role_name AND pg_catalog.has_function_privilege(r2.oid,p.oid,'EXECUTE')),false) AS exact_acl
 FROM expected e LEFT JOIN pg_catalog.pg_roles r ON r.rolname=e.role_name
 LEFT JOIN pg_catalog.pg_proc p ON p.oid=pg_catalog.to_regprocedure(e.signature)
), owner_inventory AS (
 SELECT coalesce((SELECT NOT (rolcanlogin OR rolinherit OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)
  AND NOT EXISTS(SELECT FROM pg_catalog.pg_auth_members m WHERE m.member=owner_role.oid OR m.roleid=owner_role.oid)
  AND NOT pg_catalog.has_schema_privilege(owner_role.oid,'world_v2','CREATE') FROM owner_role),false) AS isolated
)
SELECT jsonb_build_object(
 'purpose','PREOPEN_ENROLLMENT_CATALOG_REVIEW_ONLY',
 'ownerIsolated',(SELECT isolated FROM owner_inventory),
 'fixedRoles',(SELECT jsonb_agg(to_jsonb(x) ORDER BY role_name) FROM
    (SELECT role_name,oid IS NOT NULL AS exists,rolcanlogin,attributes_safe,schema_safe,no_parent_roles,
     original_admin_only,no_direct_world_data,transaction_defaults_safe FROM role_inventory)x),
 'entrypointAcl',(SELECT jsonb_agg(to_jsonb(x) ORDER BY signature) FROM proc_inventory x),
 'beforeEnrollmentCatalogMatches', (SELECT isolated FROM owner_inventory)
   AND (SELECT count(*)=4 AND bool_and(oid IS NOT NULL AND NOT rolcanlogin AND attributes_safe AND schema_safe
    AND no_parent_roles AND original_admin_only AND no_direct_world_data AND transaction_defaults_safe) FROM role_inventory)
   AND (SELECT count(*)=5 AND bool_and(exact_acl) FROM proc_inventory),
 'afterEnrollmentCatalogMatches', (SELECT isolated FROM owner_inventory)
   AND (SELECT count(*)=4 AND bool_and(oid IS NOT NULL AND rolcanlogin AND attributes_safe AND schema_safe
    AND no_parent_roles AND original_admin_only AND no_direct_world_data AND transaction_defaults_safe) FROM role_inventory)
   AND (SELECT count(*)=5 AND bool_and(exact_acl) FROM proc_inventory),
 'runtimeReady',false
) AS enrollment_inventory;
