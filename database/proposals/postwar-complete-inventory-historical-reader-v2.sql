-- SOURCE REVIEW ONLY: independently authorize protected installation after #336/#337 and formal readback. No production execution or current-state semantics.
BEGIN;
DO $review_only$ BEGIN RAISE EXCEPTION 'HISTORICAL_INVENTORY_REVIEW_ONLY_UNBOUND'; END $review_only$;
DO $guard$
DECLARE f record;
BEGIN
 IF to_regprocedure('world_v2.read_postwar_inventory_provenance_v2_page(text,text,text,integer,integer,text)') IS NOT NULL
 OR to_regclass('world_v2.postwar_inventory_provenance_v2') IS NOT NULL THEN
  RAISE EXCEPTION 'HISTORICAL_INVENTORY_FRESH_PATH_REQUIRED';
 END IF;
 FOR f IN SELECT * FROM (VALUES
 ('world_v2.read_postwar_office_projection_v1_page(text,text,text,integer,integer,text)','85ffa7d644035c5767f4903d287ce912fe22c3d4408f301c1cf1baeb95f19d7e'),
 ('world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text)','bf9ce4a4426542b200119fcf6b2b5917d4974b8fe7c8987844447a5311616a45'),
 ('world_v2.read_postwar_office_projection_seats(text)','f238b24e0d5bc3df057a494e555dfbaf920e8cb91581c3dac3e6fe0357fa6722'),
 ('world_v2.read_complete_inventory_v2(text,text,text)','c214ae9a4d60895553f52eb4a9bb8f49c29cc9f242d36a1f39086f63c1ac9870')
 ) AS pins(signature,body_sha)
 LOOP
 IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(f.signature)
 AND pg_get_userbyid(p.proowner)='world_v2_postwar_projection_owner'
 AND p.prosecdef AND p.provolatile='v' AND p.proconfig=ARRAY['search_path=pg_catalog']::text[]
 AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=f.body_sha)
 THEN RAISE EXCEPTION 'HISTORICAL_INVENTORY_EXACT_DEPENDENCY_REQUIRED:%',f.signature; END IF;
 END LOOP;
 IF NOT EXISTS(SELECT FROM pg_roles r WHERE r.rolname='world_v2_postwar_projection_owner'
 AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
 OR NOT EXISTS(SELECT FROM pg_roles r WHERE r.rolname='world_v2_postwar_projection_reader'
 AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure('world_v2.read_complete_inventory_v2(text,text,text)')
 AND p.proacl::text='{world_v2_postwar_projection_owner=X/world_v2_postwar_projection_owner}')
 OR EXISTS(SELECT FROM pg_roles r CROSS JOIN pg_roles o
 WHERE o.rolname='world_v2_postwar_projection_owner' AND r.oid<>o.oid AND NOT r.rolsuper
 AND (pg_has_role(r.oid,o.oid,'USAGE') OR pg_has_role(r.oid,o.oid,'SET')))
 THEN RAISE EXCEPTION 'HISTORICAL_INVENTORY_PRIVATE_HELPER_ACL_OR_ROLE_GRAPH'; END IF;
END $guard$;
-- ISOLATED PROTOTYPE ONLY: no production applicability or execution claimed.
CREATE FUNCTION world_v2.read_postwar_inventory_provenance_v2_page(p_world text,p_office text,p_dataset text,p_offset integer,p_limit integer,p_expected_version text default null)
RETURNS TABLE(status text,scope_json jsonb,source_json jsonb,page_json jsonb,rows_text text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $historical$
declare s record;d world_v2.postwar_office_projection_document%rowtype;
 selected jsonb;returned integer;inventory_items jsonb;inventory_total integer;inventory_hash text;inventory_version text;
begin
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100
 or(p_offset>0 and p_expected_version is null)
 or(p_expected_version is not null and p_expected_version!~'^sha256:[0-9a-f]{64}$')then
  raise exception 'POSTWAR_INVALID_OPENING_PAGE'using errcode='22023';end if;
 if p_office is null or p_dataset is null or not(p_office in('INDUSTRY','TRADE')and p_dataset='opening-inventory-entries')then
  raise exception 'POSTWAR_PHYSICAL_OPENING_DATASET_DENIED'using errcode='42501';end if;
 -- This fixed function checks real role/subject, stable READ ONLY mode, current
 -- capability/seat/revision/entitlement and the immutable admission/permit.
 -- It returns the actual global head; historical data does not require H=0.
 select * into s from world_v2.read_postwar_office_projection_seats(p_world)x where x.office_id=p_office;
 if not found then return query select 'DENIED',null::jsonb,null::jsonb,null::jsonb,'[]';return;end if;
 select * into d from world_v2.postwar_office_projection_document x
 where x.world_id=p_world and x.country_id=s.country_id and x.office_id=p_office and x.dataset=p_dataset
 and x.projection_version='postwar-office-projection.v1'
 and x.world_version=0 and x.event_sequence=0
 and x.admission_ref=s.admission_ref and x.seed_id=s.seed_id and x.seed_fingerprint=s.seed_fingerprint
 and x.model_version=s.model_version and x.replay_binding=s.replay_binding
 and x.source_bundle_sha256=s.source_bundle_sha256;
 -- Inline the old readable helper's document revocation clause. Calling that
 -- helper would incorrectly impose its H0-current-head veto on history.
 if not found or exists(select 1 from world_v2.postwar_office_projection_revocation r where r.document_ref=d.document_ref and r.world_id=p_world)
 then return query select 'UNAVAILABLE',null::jsonb,null::jsonb,null::jsonb,'[]';return;end if;
  begin
   inventory_items:=world_v2.read_complete_inventory_v2(p_world,s.country_id,p_office);
  exception when no_data_found or raise_exception then
   return query select 'UNAVAILABLE',null::jsonb,null::jsonb,null::jsonb,'[]';return;
  end;
  inventory_total:=jsonb_array_length(inventory_items);
  inventory_hash:=encode(sha256(convert_to(inventory_items::text,'UTF8')),'hex');
  inventory_version:='sha256:'||encode(sha256(convert_to(jsonb_build_array('complete-opening-inventory-v2',d.source_version,inventory_hash)::text,'UTF8')),'hex');
  if p_expected_version is not null and p_expected_version<>inventory_version then return query select 'STALE',null::jsonb,null::jsonb,null::jsonb,'[]';return;end if;
  select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb) into selected from jsonb_array_elements(inventory_items) with ordinality where ordinality>p_offset and ordinality<=p_offset+p_limit;
  IF octet_length(selected::text)>48000 THEN RAISE EXCEPTION 'POSTWAR_HISTORICAL_INVENTORY_PAGE_TOO_LARGE' USING ERRCODE='54000'; END IF;
  returned:=jsonb_array_length(selected);
  return query select case when returned=0 then'EMPTY'else'PAGE'end,
  jsonb_build_object('worldId',s.world_id,'countryId',s.country_id,'officeId',s.office_id,'authSubject',s.auth_subject,'teamId',s.team_id,'authorizationVersion',s.authorization_revision,'scopeKey',s.scope_key,'seatRef',s.seat_ref),
  jsonb_build_object('dataNature','DERIVED_RAW_FROM_ADMITTED_H0_NOT_AUTHORITY','sourceVersion',inventory_version,'sourceRevision',d.source_revision,'seedId',d.seed_id,'seedFingerprint',d.seed_fingerprint,'admissionRef',d.admission_ref,'modelVersion',d.model_version,'replayBinding',d.replay_binding,'sourceBundleSha256',d.source_bundle_sha256,'canonicalSeedSha256',d.canonical_seed_sha256,'worldVersion','0','eventSequence','0','pageHash',inventory_hash,'returnedRowsHash',encode(sha256(convert_to(selected::text,'UTF8')),'hex'),'hashAlgorithm','POSTGRES_JSONB_TEXT_UTF8_SHA256','sourcePointer',jsonb_build_object('schemaVersion','postwar-inventory-source-pointer-v2','sourceRole','MULTIPLE_DIRECT_ROW_SOURCES','sourceId','SOURCE_POSTWAR_FINANCIAL_V1','sourcePayloadHash','sha256:3e2c610a5884857e3075db8214848b8405176f6e5e9b6234f15c7a8b96db332e','decode','seed.inventoryEntries[]','path','seed.inventoryEntries[account.countryId]','countryId',s.country_id,'adoptionContextSourceRole','OPERATING_ADOPTION_CONTEXT','adoptionContextSourceId','SOURCE_POSTWAR_OPERATING_V1','adoptionContextSourcePayloadHash','sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc','legacyDocumentRef',d.document_ref,'legacySourceVersion',d.source_version,'legacyPointerSemantics','LEGACY_ADOPTION_CONTEXT_POINTER_NOT_DIRECT_ROW_SOURCE','parentDocumentSha256',d.document_sha256,'inventorySources',jsonb_build_array(jsonb_build_object('sourceId','SOURCE_POSTWAR_FINANCIAL_V1','sourcePayloadHash','sha256:3e2c610a5884857e3075db8214848b8405176f6e5e9b6234f15c7a8b96db332e'),jsonb_build_object('sourceId','POSTWAR_SUPPLY_SOURCE_02C3D68F539B5E945DFA99AA9BC4536FC4ACAD34','sourcePayloadHash','sha256:3df2e5ffc29cf305fd6dd735551cf37caa87e4fddcad619fdbf17beaa208a799')))),
  jsonb_build_object('offset',p_offset,'limit',p_limit,'returned',returned,'total',inventory_total,'nextOffset',case when p_offset+returned<inventory_total then p_offset+returned else null end),selected::text;
  return;
end;$historical$;
ALTER FUNCTION world_v2.read_postwar_inventory_provenance_v2_page(text,text,text,integer,integer,text) OWNER TO world_v2_postwar_projection_owner;
REVOKE ALL ON FUNCTION world_v2.read_postwar_inventory_provenance_v2_page(text,text,text,integer,integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION world_v2.read_postwar_inventory_provenance_v2_page(text,text,text,integer,integer,text) TO world_v2_postwar_projection_reader;

DO $verify$
DECLARE p record;
BEGIN
 SELECT * INTO STRICT p FROM pg_proc WHERE oid=to_regprocedure('world_v2.read_postwar_inventory_provenance_v2_page(text,text,text,integer,integer,text)');
 IF pg_get_userbyid(p.proowner)<>'world_v2_postwar_projection_owner' OR NOT p.prosecdef OR p.provolatile<>'v'
 OR p.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
 OR encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')<>'fe387b89086f48a139cb9817e9ec386381478d2c43234910d31101caa8fac661'
 OR (SELECT count(*) FROM aclexplode(p.proacl))<>2
 OR EXISTS(SELECT FROM aclexplode(p.proacl) a WHERE a.grantor<>p.proowner OR a.privilege_type<>'EXECUTE' OR a.is_grantable OR a.grantee NOT IN(p.proowner,'world_v2_postwar_projection_reader'::regrole))
 THEN RAISE EXCEPTION 'HISTORICAL_INVENTORY_FUNCTION_ACL_NOT_EXACT'; END IF;
END $verify$;
COMMIT;
