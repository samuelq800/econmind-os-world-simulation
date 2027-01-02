-- SOURCE REVIEW ONLY. Install after the exact #410 host revocation fence and
-- original world_v2 source revocation fence, before protected release.
-- The protected installer must independently pin the returned catalog digest
-- for its reviewed source coverage. No runtime grant, ticket, host release,
-- START, economic write, or TypeScript isolation relaxation is included.
BEGIN ISOLATION LEVEL READ COMMITTED;
DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_RR_REVOCATION_PROOF_REVIEW_ONLY_UNBOUND'; END $review_only$;
SET LOCAL search_path=pg_catalog,pg_temp;
DO $guard$
BEGIN
 IF session_user<>'postgres' OR current_user<>session_user OR current_setting('role')<>'none'
 OR to_regprocedure('private.current_continuous_host_release(text,text,boolean)') IS NULL
 OR to_regprocedure('world_v2.lock_postwar_source_revocation_fences(text)') IS NULL
 OR EXISTS(SELECT FROM private.season1_continuous_host_release)
 OR EXISTS(SELECT FROM private.season1_continuous_host_pulse)
 OR EXISTS(SELECT FROM private.season1_continuous_host_revoke)
 OR EXISTS(SELECT FROM private.season1_continuous_control)
 OR EXISTS(SELECT FROM private.season1_runtime_clock_start)
 THEN RAISE EXCEPTION 'CONTINUOUS_RR_REVOCATION_PROOF_EXACT_UNRELEASED_BASELINE_REQUIRED'; END IF;
END $guard$;

-- Owner-only catalog pin. Definition bodies are the actual reviewed #410
-- and original source-fence bytes, not caller-supplied or placeholder hashes.
-- Conditional source-table coverage is explicit in the output digest; newly
-- present tables without their exact triggers deny, and removal or addition
-- requires a new protected manifest pin.
CREATE FUNCTION private.continuous_rr_revocation_catalog_sha256()
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $proof$
DECLARE s record; f regprocedure; rel regclass; source_owner oid; pg_owner oid;
 coverage jsonb:='[]'::jsonb; args bytea; expected_kind integer;
BEGIN
 pg_owner:=to_regrole('postgres')::oid;
 source_owner:=to_regrole('world_v2_revocation_fence_owner')::oid;
 IF pg_owner IS NULL OR source_owner IS NULL
 OR NOT EXISTS(SELECT FROM pg_roles r WHERE r.oid=source_owner
   AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
 OR EXISTS(SELECT FROM pg_auth_members m WHERE m.member=source_owner
   OR (m.roleid=source_owner AND (m.member<>pg_owner OR m.inherit_option OR m.set_option)))
 OR has_schema_privilege(source_owner,'world_v2','CREATE')
 THEN RETURN NULL; END IF;
 FOR s IN SELECT * FROM (VALUES
  ('private.current_continuous_host_release(text,text,boolean)',pg_owner,'text','5a184a3708ddd90321d7d794d34982519ae6cd1bea8d08c38b7e16eff34c8041',ARRAY['datestyle=iso, ymd','search_path=pg_catalog, pg_temp','timezone=utc']::text[],false),
  ('private.initialize_continuous_host_revocation_fence()',pg_owner,'trigger','708e5a10b45efe7d196776e71d5f60110a73a9c917380736fbcf292848865370',ARRAY['search_path=pg_catalog, pg_temp']::text[],false),
  ('private.advance_continuous_host_revocation_fence()',pg_owner,'trigger','75c706221015193ada0ae1b2e31fd906202866e3730d754a528d47a634bad49c',ARRAY['search_path=pg_catalog, pg_temp']::text[],false),
  ('world_v2.initialize_postwar_revocation_fence()',source_owner,'trigger','8ef6ef9c11e886f164e9b92d8cadf59b9b0a2687dcb61b1687b7ebdd5c8c526a',ARRAY['search_path=pg_catalog']::text[],false),
  ('world_v2.advance_postwar_revocation_fence()',source_owner,'trigger','9fc34cd1fee3056ce646ec6330d2141b57b51521c36bf6f5aec554c111f25af2',ARRAY['search_path=pg_catalog']::text[],false),
  ('world_v2.lock_postwar_source_revocation_fences(text)',source_owner,'void','5794cbf34e76865a634aedd04fd1df14108f0bd2bd14b78d1a2aff4a65461d09',ARRAY['search_path=pg_catalog']::text[],true)
 ) v(sig,owner_oid,rettype,body_sha,cfg,shared_lock) LOOP
  f:=to_regprocedure(s.sig);
  IF f IS NULL OR NOT EXISTS(SELECT FROM pg_proc p JOIN pg_language l ON l.oid=p.prolang
   WHERE p.oid=f::oid AND p.proowner=s.owner_oid AND p.prosecdef AND p.prokind='f'
    AND NOT(p.proretset OR p.proleakproof OR p.proisstrict) AND p.provolatile='v' AND p.proparallel='u'
    AND p.prorettype=to_regtype(s.rettype) AND p.pronargdefaults=0 AND p.provariadic=0
    AND l.lanname='plpgsql' AND ARRAY(SELECT lower(x) FROM unnest(p.proconfig) x ORDER BY lower(x) COLLATE "C")=s.cfg
    AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=s.body_sha)
  OR EXISTS(SELECT FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    LEFT JOIN pg_roles u ON u.oid=a.grantee
    WHERE p.oid=f::oid AND a.grantee<>p.proowner
      AND (NOT s.shared_lock OR a.is_grantable OR u.rolname IS NULL OR u.rolname NOT IN
       ('postgres','world_v2_social_source_reader','world_v2_finance_budget_source_reader',
        'world_v2_day_one_fx_source_reader','world_v2_captain_source_reader','world_v2_cb_omo_source_reader',
        'world_v2_postwar_narrow_trade_source','world_v2_industry_source_reader','world_v2_postwar_projection_publisher',
        'world_v2_social_source_publisher','world_v2_industry_source_publisher',
        'world_v2_postwar_projection_owner','world_v2_social_source_owner','world_v2_industry_source_owner')))
  THEN RETURN NULL; END IF;
 END LOOP;
 FOR s IN SELECT * FROM (VALUES
   ('private.season1_continuous_host_revocation_fence',pg_owner,false,'smallint','private.season1_continuous_host_release','CHECK ((revision = ANY (ARRAY[0, 1])))',false),
   ('world_v2.postwar_source_revocation_fence',source_owner,true,'bigint','world_v2.world_head','CHECK ((revision >= 0))',true)
 ) v(relation_name,owner_oid,force_rls,revision_type,parent_relation,check_clause,has_default) LOOP
  rel:=to_regclass(s.relation_name);
  IF rel IS NULL OR NOT EXISTS(SELECT FROM pg_class c WHERE c.oid=rel::oid AND c.relkind='r'
       AND c.relpersistence='p' AND c.relowner=s.owner_oid AND c.relrowsecurity AND c.relforcerowsecurity=s.force_rls)
   OR EXISTS(SELECT FROM pg_class c CROSS JOIN LATERAL aclexplode(coalesce(c.relacl,acldefault('r',c.relowner))) a
       WHERE c.oid=rel::oid AND a.grantee<>c.relowner)
   OR EXISTS(SELECT FROM pg_attribute a CROSS JOIN LATERAL aclexplode(a.attacl) x
       WHERE a.attrelid=rel::oid AND x.grantee<>s.owner_oid)
   OR (SELECT count(*) FROM pg_attribute WHERE attrelid=rel::oid AND attnum>0 AND NOT attisdropped)<>2
   OR NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid=rel::oid AND attnum=1 AND attname='world_id'
       AND atttypid='text'::regtype AND attnotnull AND NOT attisdropped)
   OR NOT EXISTS(SELECT FROM pg_attribute WHERE attrelid=rel::oid AND attnum=2 AND attname='revision'
       AND atttypid=to_regtype(s.revision_type) AND attnotnull AND NOT attisdropped)
   OR (SELECT count(*) FROM pg_constraint WHERE conrelid=rel::oid)<>3
   OR NOT EXISTS(SELECT FROM pg_constraint WHERE conrelid=rel::oid AND contype='p' AND conkey=ARRAY[1]::smallint[] AND convalidated AND NOT condeferrable)
   OR NOT EXISTS(SELECT FROM pg_constraint c WHERE c.conrelid=rel::oid AND c.contype='f'
       AND c.conkey=ARRAY[1]::smallint[] AND c.confrelid=to_regclass(s.parent_relation)
       AND c.convalidated AND NOT c.condeferrable AND c.confdeltype='a' AND c.confupdtype='a'
       AND pg_get_constraintdef(c.oid)=('FOREIGN KEY (world_id) REFERENCES '||s.parent_relation||'(world_id)'))
   OR NOT EXISTS(SELECT FROM pg_constraint c WHERE c.conrelid=rel::oid AND c.contype='c' AND c.convalidated
       AND c.conkey=ARRAY[2]::smallint[] AND pg_get_constraintdef(c.oid)=s.check_clause)
   OR (SELECT count(*) FROM pg_attrdef d WHERE d.adrelid=rel::oid)<>(CASE WHEN s.has_default THEN 1 ELSE 0 END)
   OR (s.has_default AND NOT EXISTS(SELECT FROM pg_attrdef d WHERE d.adrelid=rel::oid AND d.adnum=2 AND pg_get_expr(d.adbin,d.adrelid)='0'))
  THEN RETURN NULL; END IF;
 END LOOP;
 IF EXISTS(SELECT FROM pg_policy WHERE polrelid='private.season1_continuous_host_revocation_fence'::regclass)
 OR (SELECT count(*) FROM pg_policy WHERE polrelid='world_v2.postwar_source_revocation_fence'::regclass)<>1
 OR NOT EXISTS(SELECT FROM pg_policy p WHERE p.polrelid='world_v2.postwar_source_revocation_fence'::regclass
   AND p.polname='revocation_fence_owner_scope' AND p.polcmd='*' AND p.polpermissive
   AND p.polroles=ARRAY[source_owner]::oid[]
   AND pg_get_expr(p.polqual,p.polrelid)=pg_get_expr(p.polwithcheck,p.polrelid)
   AND pg_get_expr(p.polqual,p.polrelid)='((CURRENT_USER = ''world_v2_revocation_fence_owner''::name) AND (world_id = current_setting(''econmind.revocation_fence_world''::text, true)))')
 THEN RETURN NULL; END IF;

 -- Verify both exact host triggers and the actual world-head initialization.
 FOR s IN SELECT * FROM (VALUES
  ('private.season1_continuous_host_release','continuous_host_release_fence_initialize','private.initialize_continuous_host_revocation_fence()',5),
  ('private.season1_continuous_host_revoke','continuous_host_revocation_fence_advance','private.advance_continuous_host_revocation_fence()',7),
  ('world_v2.world_head','postwar_new_world_revocation_fence','world_v2.initialize_postwar_revocation_fence()',5)
 ) v(relation_name,trigger_name,proc_sig,kind) LOOP
  rel:=to_regclass(s.relation_name);
  IF rel IS NULL OR NOT EXISTS(SELECT FROM pg_trigger t WHERE t.tgrelid=rel::oid AND t.tgname=s.trigger_name
      AND t.tgfoid=to_regprocedure(s.proc_sig)::oid AND t.tgtype=s.kind AND t.tgenabled='O'
      AND NOT t.tgisinternal AND t.tgnargs=0 AND t.tgqual IS NULL AND t.tgconstraint=0
      AND t.tgattr::text='' AND t.tgoldtable IS NULL AND t.tgnewtable IS NULL)
  THEN RETURN NULL; END IF;
 END LOOP;

 -- Original V1 trigger contracts. Mandatory continuous-rent/admission/current
 -- capability originals cannot be absent even before the later family gate.
 -- Optional installed source domains are all included in the digest.
 FOR s IN SELECT * FROM (VALUES
 ('runtime_admission_publication_revocation','runtime_admission_publication_permit','authorization_id','authorization_id',true,false),
 ('social_operating_source_revocation','social_operating_source_registration','registration_ref','registration_ref',false,false),
 ('social_operating_match_publisher_revocation','social_operating_match_publisher','grant_ref','grant_ref',false,false),
 ('finance_budget_policy_revocation','finance_budget_policy_original','policy_ref','policy_ref',false,false),
 ('finance_budget_capacity_revocation','finance_budget_capacity_original','capacity_ref','capacity_ref',false,false),
 ('captain_operating_source_revocation','captain_operating_source_adoption','adoption_ref','adoption_ref',false,false),
 ('central_bank_omo_revocation','central_bank_omo_adoption','adoption_ref','adoption_ref',false,false),
 ('postwar_narrow_trade_rights_revocation','postwar_narrow_trade_rights_admission','admission_ref','admission_ref',false,false),
 ('postwar_day_one_fx_source_revocation','DIRECT','','',false,false),
 ('postwar_day_one_fx_quote_revocation','DIRECT','','',false,false),
 ('postwar_beneficial_rent_revocation','DIRECT','','',true,false),
 ('postwar_beneficial_rent_publication_revocation','DIRECT','','',true,false),
 ('postwar_industry_original_revocation','DIRECT','','',false,false),
 ('postwar_industry_first_day_source_revocation','DIRECT','','',false,false),
 ('world_command_execution_revocation','DIRECT','','',false,false),
 ('world_actor_binding_revocation','DIRECT','','',false,false),
 ('world_actor_reader_scope_revocation','DIRECT','','',false,false),
 ('postwar_office_projection_revocation','DIRECT','','',false,false),
 ('postwar_paged_current_revocation','DIRECT','','',false,false),
 ('current_commit_authorization','DIRECT','','',true,true),
 ('runtime_read_seat','DIRECT','','',true,true),
 ('projection_entitlement','DIRECT','','',true,true)
 ) v(child,parent,parent_ref,child_ref,required,mutable) ORDER BY child COLLATE "C" LOOP
  rel:=to_regclass('world_v2.'||s.child);
  IF rel IS NULL THEN IF s.required THEN RETURN NULL; END IF; CONTINUE; END IF;
  IF s.parent<>'DIRECT' AND to_regclass('world_v2.'||s.parent) IS NULL THEN RETURN NULL; END IF;
  args:=convert_to(s.parent,'UTF8')||decode('00','hex')||convert_to(s.parent_ref,'UTF8')||decode('00','hex')||convert_to(s.child_ref,'UTF8')||decode('00','hex');
  expected_kind:=CASE WHEN s.mutable THEN 31 ELSE 7 END;
  IF NOT EXISTS(SELECT FROM pg_trigger t WHERE t.tgrelid=rel::oid AND t.tgname='a00_postwar_revocation_fence'
      AND t.tgfoid='world_v2.advance_postwar_revocation_fence()'::regprocedure
      AND t.tgtype=expected_kind AND t.tgenabled='O' AND NOT t.tgisinternal
      AND t.tgnargs=3 AND t.tgargs=args AND t.tgqual IS NULL AND t.tgconstraint=0
      AND t.tgattr::text='' AND t.tgoldtable IS NULL AND t.tgnewtable IS NULL)
  THEN RETURN NULL; END IF;
  coverage:=coverage||jsonb_build_array(jsonb_build_array(s.child,s.parent,s.parent_ref,s.child_ref,expected_kind));
 END LOOP;
 RETURN encode(sha256(convert_to(jsonb_build_array('CONTINUOUS_RR_REVOCATION_CATALOG_V1',
   '5a184a3708ddd90321d7d794d34982519ae6cd1bea8d08c38b7e16eff34c8041',
   '8ef6ef9c11e886f164e9b92d8cadf59b9b0a2687dcb61b1687b7ebdd5c8c526a',
   '9fc34cd1fee3056ce646ec6330d2141b57b51521c36bf6f5aec554c111f25af2',
   '5794cbf34e76865a634aedd04fd1df14108f0bd2bd14b78d1a2aff4a65461d09',
   coverage)::text,'UTF8')),'hex');
END $proof$;

-- Runtime proof companion. A future protected owner adapter must call this
-- within the same registered writable RR/serializable transaction as its
-- actual paged reads, using the protected manifest's exact catalog pin.
-- Never call it recursively from a due-family verifier or host authority.
-- A successful result proves both revocation locks are held for this
-- transaction only, not an issued command, full-family registration or START.
CREATE FUNCTION private.lock_continuous_rr_revocation_proof(p_world text,p_registration text,p_expected_sha256 text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $proof$
DECLARE t private.season1_continuous_ticket; pin text; host_sha text;
BEGIN
 IF current_setting('transaction_isolation') NOT IN ('repeatable read','serializable')
 OR current_setting('transaction_read_only')<>'off'
 OR p_expected_sha256 IS NULL OR p_expected_sha256!~'^[a-f0-9]{64}$'
 THEN RETURN NULL; END IF;
 pin:=private.continuous_rr_revocation_catalog_sha256();
 IF pin IS NULL OR pin IS DISTINCT FROM p_expected_sha256 THEN RETURN NULL; END IF;
 SELECT * INTO t FROM private.season1_continuous_ticket WHERE world_id=p_world AND registration_ref=p_registration;
 IF NOT FOUND OR session_user<>t.worker_role OR system_user IS DISTINCT FROM 'scram-sha-256:'||session_user
 OR pg_backend_pid()<>t.worker_pid OR current_setting('role') NOT IN ('none',session_user::text)
 THEN RETURN NULL; END IF;
 -- Preserve the existing registered authority then source-fence lock order.
 -- Source lock's effective-role check sees the actual SCRAM session;
 -- do not add a new owner grant. Missing preexisting bounded EXEC denies.
 host_sha:=private.current_continuous_host_release(p_world,p_registration,true);
 IF host_sha IS NULL OR NOT has_function_privilege(current_user,'world_v2.lock_postwar_source_revocation_fences(text)','EXECUTE')
 THEN RETURN NULL; END IF;
 PERFORM world_v2.lock_postwar_source_revocation_fences(p_world);
 IF private.continuous_rr_revocation_catalog_sha256() IS DISTINCT FROM pin THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('classification','RR_REVOCATION_FENCES_HELD_NOT_EXECUTION_AUTHORITY',
   'worldId',p_world,'registrationRef',p_registration,'catalogSha256',pin,'hostReleaseSha256',host_sha);
END $proof$;
REVOKE ALL ON FUNCTION private.continuous_rr_revocation_catalog_sha256(),private.lock_continuous_rr_revocation_proof(text,text,text)
 FROM PUBLIC,anon,authenticated,service_role;
-- Catalog proof must be genuine at installation; no live ticket/release required.
DO $check$
BEGIN
 IF private.continuous_rr_revocation_catalog_sha256() IS NULL
 THEN RAISE EXCEPTION 'CONTINUOUS_RR_REVOCATION_CATALOG_PROOF_REQUIRED'; END IF;
END $check$;
COMMIT;
