-- Review-only, exact freshly installed Industry catalog. No DDL, grant,
-- writes, credentials, or publication approval. Production use only through
-- the original protected release after independent target/approval validation.
-- The separate compact-reader grant must NOT exist at this phase.
DO $catalog$
DECLARE r record; id oid; o oid; acl jsonb; expected_acl jsonb; actual_triggers jsonb; exp_triggers jsonb;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('world_v2.register_postwar_industry_originals(text,text,text,jsonb)','world_v2_industry_source_owner',true,'v','428dc0156b77a17e707deedad5ca436a036819aba1c1496adfe54c040d1547d0','f156afc13bf2dac90d3d3f2965f5e4e3379aaa44d4dacc6ccd902462c63232e1',true),
 ('world_v2.read_industry_compact_opening_country(text,text,text,text,text)','postgres',true,'s','aef2b7db2be82558069203d0acf7b2a58d55e92c99f228eb464b2cf56f9acd10','dcce988ad33e7ed00a93452f1fc0d39aff8dab3806caa8738bf8d0b4246e2958',false),
 ('world_v2.guard_industry_compact_opening_manifest()','postgres',false,'v','dba50f2c4503fadd275de88faf75cd667c7870119e5dda7beb035ef699eff67e','dcce988ad33e7ed00a93452f1fc0d39aff8dab3806caa8738bf8d0b4246e2958',false),
 ('world_v2.guard_industry_compact_opening_country()','postgres',false,'v','07b3df4e58c48b0e2ee6201950bfd678f32ef6d73ab025c583791a1b8b1b8bcd','dcce988ad33e7ed00a93452f1fc0d39aff8dab3806caa8738bf8d0b4246e2958',false)
 ) f(signature,owner_name,definer,volatility,body_sha,config_sha,publisher_expected) LOOP
 id:=to_regprocedure(r.signature);o:=to_regrole(r.owner_name);
 IF id IS NULL OR o IS NULL OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=id AND p.proowner=o AND p.prosecdef=r.definer AND p.provolatile::text=r.volatility AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=r.body_sha AND encode(sha256(convert_to(coalesce(to_jsonb(p.proconfig)::text,'null'),'UTF8')),'hex')=r.config_sha)
 THEN RAISE EXCEPTION 'INDUSTRY_FRESH_EXACT_FUNCTION_MISMATCH: %',r.signature; END IF;
 SELECT jsonb_agg(jsonb_build_array(a.grantee::regrole::text,a.grantor::regrole::text,a.privilege_type,a.is_grantable) ORDER BY a.grantee::regrole::text COLLATE "C",a.grantor::regrole::text COLLATE "C",a.privilege_type COLLATE "C",a.is_grantable) INTO acl FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=id;
 expected_acl:=jsonb_build_array(jsonb_build_array(r.owner_name,r.owner_name,'EXECUTE',false));
 IF r.publisher_expected THEN expected_acl:=expected_acl||jsonb_build_array(jsonb_build_array('world_v2_industry_source_publisher',r.owner_name,'EXECUTE',false)); END IF;
 IF acl IS DISTINCT FROM expected_acl THEN RAISE EXCEPTION 'INDUSTRY_FRESH_EXACT_FUNCTION_ACL_MISMATCH: %',r.signature; END IF;
 END LOOP;
 FOR r IN SELECT * FROM (VALUES
 ('industry_compact_opening_manifest','postgres','industry_compact_manifest_guard','world_v2.guard_industry_compact_opening_manifest()','immutable_rows','no_truncate'),
 ('industry_compact_opening_country','postgres','industry_compact_country_guard','world_v2.guard_industry_compact_opening_country()','immutable_rows','no_truncate'),
 ('postwar_industry_original','world_v2_industry_source_owner',NULL,NULL,'postwar_industry_original_immutable','postwar_industry_original_no_truncate'),
 ('postwar_industry_deposit_original','world_v2_industry_source_owner',NULL,NULL,'postwar_industry_deposit_original_immutable','postwar_industry_deposit_original_no_truncate'),
 ('postwar_industry_original_revocation','world_v2_industry_source_owner',NULL,NULL,'postwar_industry_original_revocation_immutable','postwar_industry_original_revocation_no_truncate')
 ) t(tab,owner_name,insert_guard,guard_fn,immutable_trigger,truncate_trigger) LOOP
 id:=to_regclass('world_v2.'||r.tab);o:=to_regrole(r.owner_name);
 IF id IS NULL OR o IS NULL OR NOT EXISTS(SELECT FROM pg_class c WHERE c.oid=id AND c.relowner=o AND c.relkind='r' AND c.relrowsecurity AND c.relforcerowsecurity)
 OR EXISTS(SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a WHERE c.oid=id AND (a.grantee<>o OR a.grantor<>o OR a.is_grantable))
 OR EXISTS(SELECT FROM pg_attribute a WHERE a.attrelid=id AND a.attnum>0 AND NOT a.attisdropped AND a.attacl IS NOT NULL)
 THEN RAISE EXCEPTION 'INDUSTRY_FRESH_EXACT_TABLE_ACL_RLS_MISMATCH: %',r.tab; END IF;
 SELECT jsonb_agg(jsonb_build_array(t.tgname,t.tgtype,t.tgenabled,t.tgfoid::regprocedure::text) ORDER BY t.tgname COLLATE "C") INTO actual_triggers FROM pg_trigger t WHERE t.tgrelid=id AND NOT t.tgisinternal;
 exp_triggers:=jsonb_build_array(jsonb_build_array(r.immutable_trigger,27,'O','world_v2.reject_authoritative_history_mutation()'),jsonb_build_array(r.truncate_trigger,34,'O','world_v2.reject_authoritative_history_mutation()'));
 IF r.insert_guard IS NOT NULL THEN exp_triggers:=jsonb_build_array(exp_triggers->0,jsonb_build_array(r.insert_guard,7,'O',r.guard_fn),exp_triggers->1); END IF;
 IF actual_triggers IS DISTINCT FROM exp_triggers THEN RAISE EXCEPTION 'INDUSTRY_FRESH_EXACT_TRIGGER_MISMATCH: %',r.tab; END IF;
 IF r.owner_name='postgres' AND (
 (SELECT count(*) FROM pg_policy WHERE polrelid=id)<>1 OR NOT EXISTS(SELECT FROM pg_policy p WHERE p.polrelid=id AND p.polname='industry_compact_installer_only' AND p.polpermissive AND p.polcmd='*' AND p.polroles=ARRAY[o] AND pg_get_expr(p.polqual,p.polrelid)=pg_get_expr(p.polwithcheck,p.polrelid) AND pg_get_expr(p.polqual,p.polrelid) IN ('(CURRENT_USER = ''postgres''::name)','(CURRENT_USER = ''postgres''::text)'))
 ) THEN RAISE EXCEPTION 'INDUSTRY_FRESH_EXACT_COMPACT_POLICY_MISMATCH: %',r.tab;END IF;
 END LOOP;
END $catalog$;
