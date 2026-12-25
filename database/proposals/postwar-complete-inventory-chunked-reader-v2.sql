-- REVIEW ONLY. Requires separately approved #336 capsule source, all 70 published
-- at H0 and independently verified. No new reader grants or client route.
BEGIN;
DO $review_only$ BEGIN RAISE EXCEPTION 'COMPLETE_INVENTORY_V2_READER_REVIEW_ONLY_UNBOUND'; END $review_only$;
DO $adapt$
DECLARE f record; checkp record; afterp record; replacement text;
BEGIN
 SELECT p.*,pg_get_functiondef(p.oid) AS definition INTO STRICT f FROM pg_proc p WHERE p.oid=to_regprocedure('world_v2.read_postwar_office_projection_v1_page(text,text,text,integer,integer,text)');
 IF pg_get_userbyid(f.proowner)<>'world_v2_postwar_projection_owner' OR NOT f.prosecdef OR f.provolatile<>'v'
  OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
  OR f.proacl::text IS DISTINCT FROM '{world_v2_postwar_projection_owner=X/world_v2_postwar_projection_owner}'
  OR encode(sha256(convert_to(f.prosrc,'UTF8')),'hex')<>'ce4477def490cd613dd615cc7c53668fecce08077bdbaf707bd53b2140cc7303'
 THEN RAISE EXCEPTION 'COMPLETE_V2_READER_EXACT_V1_REQUIRED'; END IF;
 FOR checkp IN SELECT * FROM (VALUES
 ('world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text)','bf9ce4a4426542b200119fcf6b2b5917d4974b8fe7c8987844447a5311616a45'),
 ('world_v2.read_postwar_office_projection_seats(text)','f238b24e0d5bc3df057a494e555dfbaf920e8cb91581c3dac3e6fe0357fa6722'),
 ('world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text)','77865c79434dd35079312fb7213368016929a2fdbd71737f18988ccbcaade1ca'),
 ('world_v2.read_complete_inventory_v2(text,text,text)','c214ae9a4d60895553f52eb4a9bb8f49c29cc9f242d36a1f39086f63c1ac9870')
 ) v(signature,body_sha)
 LOOP
  IF NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure(checkp.signature)
   AND pg_get_userbyid(p.proowner)='world_v2_postwar_projection_owner' AND p.prosecdef
   AND p.provolatile='v' AND p.proconfig=ARRAY['search_path=pg_catalog']::text[]
   AND encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=checkp.body_sha)
  THEN RAISE EXCEPTION 'COMPLETE_V2_READER_EXACT_DEPENDENCY_REQUIRED:%',checkp.signature; END IF;
 END LOOP;
 -- Private helper must be owner-only including effective inherited or SET role
 -- access. Built-in superusers are outside the application ACL boundary.
 IF NOT EXISTS(SELECT FROM pg_roles r WHERE r.rolname='world_v2_postwar_projection_owner'
  AND NOT(r.rolcanlogin OR r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication))
 OR NOT EXISTS(SELECT FROM pg_proc p WHERE p.oid=to_regprocedure('world_v2.read_complete_inventory_v2(text,text,text)')
  AND p.proacl::text='{world_v2_postwar_projection_owner=X/world_v2_postwar_projection_owner}')
 OR EXISTS(SELECT FROM pg_roles r CROSS JOIN pg_roles o
  WHERE o.rolname='world_v2_postwar_projection_owner' AND r.oid<>o.oid AND NOT r.rolsuper
  AND (pg_has_role(r.oid,o.oid,'USAGE') OR pg_has_role(r.oid,o.oid,'SET')))
 THEN RAISE EXCEPTION 'COMPLETE_V2_READER_PRIVATE_HELPER_ACL_OR_ROLE_GRAPH'; END IF;
 -- Preserve exact OID, ACL, security definer, owner and config. Existing seat and
 -- immutable parent check run before the new branch; noninventory code untouched.
 replacement:=$newbody$
declare s record;d world_v2.postwar_office_projection_document%rowtype;p world_v2.postwar_office_projection_page%rowtype;selected jsonb;returned integer;inventory_items jsonb;inventory_total integer;inventory_hash text;inventory_version text;begin
 if p_offset is null or p_limit is null or p_offset<0 or p_offset>100000 or p_limit<1 or p_limit>100 then raise exception 'POSTWAR_INVALID_PAGE'using errcode='22023';end if;
 select * into s from world_v2.read_postwar_office_projection_seats(p_world)x where x.office_id=p_office and(p_office<>'SOCIAL'or exists(select 1 from world_v2.current_commit_authorization a where a.world_id=x.world_id and a.auth_subject::text=x.auth_subject and a.country_id=x.country_id and a.office_id='SOCIAL'and a.team_id=x.team_id and a.authorization_version=x.authorization_revision and a.capability='SOCIAL_LABOUR'and a.active));
 if not found then return query select 'DENIED',null::jsonb,null::jsonb,null::jsonb,'[]';return;end if;
 if s.world_version<>'0'or s.event_sequence<>'0'then return query select 'STALE',null::jsonb,null::jsonb,null::jsonb,'[]';return;end if;
 select * into d from world_v2.postwar_office_projection_document x where x.world_id=p_world and x.country_id=s.country_id and x.office_id=p_office and x.dataset=p_dataset and x.projection_version='postwar-office-projection.v1'and x.admission_ref=s.admission_ref and x.seed_fingerprint=s.seed_fingerprint and x.source_bundle_sha256=s.source_bundle_sha256;
 if not found or not world_v2.postwar_projection_document_readable(d.document_ref,d.world_id,d.country_id,d.office_id,d.admission_ref,d.seed_fingerprint,d.source_bundle_sha256) then return query select 'UNAVAILABLE',null::jsonb,null::jsonb,null::jsonb,'[]';return;end if;
 if p_office in('INDUSTRY','TRADE') and p_dataset='opening-inventory-entries' then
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
  returned:=jsonb_array_length(selected);
  return query select case when returned=0 then'EMPTY'else'PAGE'end,
  jsonb_build_object('worldId',s.world_id,'countryId',s.country_id,'officeId',s.office_id,'authSubject',s.auth_subject,'teamId',s.team_id,'authorizationVersion',s.authorization_revision,'scopeKey',s.scope_key,'seatRef',s.seat_ref),
  jsonb_build_object('dataNature','DERIVED_RAW_FROM_ADMITTED_H0_NOT_AUTHORITY','sourceVersion',inventory_version,'sourceRevision',d.source_revision,'seedId',d.seed_id,'seedFingerprint',d.seed_fingerprint,'admissionRef',d.admission_ref,'modelVersion',d.model_version,'replayBinding',d.replay_binding,'sourceBundleSha256',d.source_bundle_sha256,'canonicalSeedSha256',d.canonical_seed_sha256,'worldVersion','0','eventSequence','0','pageHash',inventory_hash,'returnedRowsHash',encode(sha256(convert_to(selected::text,'UTF8')),'hex'),'hashAlgorithm','POSTGRES_JSONB_TEXT_UTF8_SHA256','sourcePointer',jsonb_build_object('schemaVersion','postwar-inventory-source-pointer-v2','sourceRole','MULTIPLE_DIRECT_ROW_SOURCES','sourceId','SOURCE_POSTWAR_FINANCIAL_V1','sourcePayloadHash','sha256:3e2c610a5884857e3075db8214848b8405176f6e5e9b6234f15c7a8b96db332e','decode','seed.inventoryEntries[]','path','seed.inventoryEntries[account.countryId]','countryId',s.country_id,'adoptionContextSourceRole','OPERATING_ADOPTION_CONTEXT','adoptionContextSourceId','SOURCE_POSTWAR_OPERATING_V1','adoptionContextSourcePayloadHash','sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc','legacyDocumentRef',d.document_ref,'legacySourceVersion',d.source_version,'legacyPointerSemantics','LEGACY_ADOPTION_CONTEXT_POINTER_NOT_DIRECT_ROW_SOURCE','parentDocumentSha256',d.document_sha256,'inventorySources',jsonb_build_array(jsonb_build_object('sourceId','SOURCE_POSTWAR_FINANCIAL_V1','sourcePayloadHash','sha256:3e2c610a5884857e3075db8214848b8405176f6e5e9b6234f15c7a8b96db332e'),jsonb_build_object('sourceId','POSTWAR_SUPPLY_SOURCE_02C3D68F539B5E945DFA99AA9BC4536FC4ACAD34','sourcePayloadHash','sha256:3df2e5ffc29cf305fd6dd735551cf37caa87e4fddcad619fdbf17beaa208a799')))),
  jsonb_build_object('offset',p_offset,'limit',p_limit,'returned',returned,'total',inventory_total,'nextOffset',case when p_offset+returned<inventory_total then p_offset+returned else null end),selected::text;
  return;
 end if;
 if p_expected_version is not null and p_expected_version<>d.source_version then return query select 'STALE',null::jsonb,null::jsonb,null::jsonb,'[]';return;end if;
 select * into p from world_v2.postwar_office_projection_page x where x.document_ref=d.document_ref and x.row_offset<=p_offset and (p_offset<x.row_offset+x.row_count or d.total_rows=0)order by x.page_index desc limit 1;
 if p_offset>=d.total_rows then selected:='[]'::jsonb;else
  if p.document_ref is null then raise exception 'POSTWAR_PROJECTION_PAGE_MISSING'using errcode='23514';end if;
  select coalesce(jsonb_agg(value order by ordinality),'[]'::jsonb)into selected from jsonb_array_elements(p.rows_text::jsonb)with ordinality where ordinality>p_offset-p.row_offset and ordinality<=p_offset-p.row_offset+p_limit;
 end if;returned:=jsonb_array_length(selected);
 return query select case when returned=0 then'EMPTY'else'PAGE'end,
 jsonb_build_object('worldId',s.world_id,'countryId',s.country_id,'officeId',s.office_id,'authSubject',s.auth_subject,'teamId',s.team_id,'authorizationVersion',s.authorization_revision,'scopeKey',s.scope_key,'seatRef',s.seat_ref),
 jsonb_build_object('dataNature','DERIVED_RAW_FROM_ADMITTED_H0_NOT_AUTHORITY','sourceVersion',d.source_version,'sourceRevision',d.source_revision,'seedId',d.seed_id,'seedFingerprint',d.seed_fingerprint,'admissionRef',d.admission_ref,'modelVersion',d.model_version,'replayBinding',d.replay_binding,'sourceBundleSha256',d.source_bundle_sha256,'canonicalSeedSha256',d.canonical_seed_sha256,'worldVersion','0','eventSequence','0','pageHash',coalesce(p.page_sha256,encode(sha256(convert_to('[]','UTF8')),'hex')),'returnedRowsHash',encode(sha256(convert_to(selected::text,'UTF8')),'hex'),'hashAlgorithm','POSTGRES_JSONB_TEXT_UTF8_SHA256','sourcePointer',d.source_pointer),
 jsonb_build_object('offset',p_offset,'limit',p_limit,'returned',returned,'total',d.total_rows,'nextOffset',case when p_offset+returned<d.total_rows then p_offset+returned else null end),selected::text;
end;$newbody$;
 EXECUTE replace(f.definition,f.prosrc,replacement);
 SELECT * INTO STRICT afterp FROM pg_proc WHERE oid=f.oid;
 IF afterp.proowner IS DISTINCT FROM f.proowner OR afterp.proacl IS DISTINCT FROM f.proacl
 OR afterp.proconfig IS DISTINCT FROM f.proconfig OR afterp.prosecdef IS DISTINCT FROM f.prosecdef
 OR afterp.provolatile IS DISTINCT FROM f.provolatile OR afterp.prorettype IS DISTINCT FROM f.prorettype
 OR encode(sha256(convert_to(afterp.prosrc,'UTF8')),'hex')<>'85ffa7d644035c5767f4903d287ce912fe22c3d4408f301c1cf1baeb95f19d7e'
 THEN RAISE EXCEPTION 'COMPLETE_V2_READER_NEW_BODY_OR_ACL_MISMATCH'; END IF;
END $adapt$;
COMMIT;
