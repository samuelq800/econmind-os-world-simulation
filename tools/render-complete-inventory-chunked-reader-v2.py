#!/usr/bin/env python3
"""Render the review-only exact H0 reader adapter from immutable repository SQL."""
import hashlib, re, pathlib, sys
BASE=pathlib.Path(__file__).resolve().parents[1]
def extract(p, name):
 s=p.read_text(encoding='utf-8')
 matches=re.findall(r'create function world_v2\.'+name+r'\([^\n]+\).*?as \$\$(.*?)\$\$;',s,re.S|re.I)
 assert len(matches)==1
 return matches[0]
def h(s): return hashlib.sha256(s.encode()).hexdigest()
base=extract(BASE/'database/proposals/postwar-office-derived-read.sql','read_postwar_office_projection_page')
wrapper=extract(BASE/'database/proposals/postwar-social-current-prefix-read.sql','read_postwar_office_projection_page')
assert h(base)=='ce4477def490cd613dd615cc7c53668fecce08077bdbaf707bd53b2140cc7303'
assert h(wrapper)=='bf9ce4a4426542b200119fcf6b2b5917d4974b8fe7c8987844447a5311616a45'
caps=(BASE/'database/proposals/postwar-complete-inventory-chunked-capsule-v2.sql').read_text(encoding='utf-8')
helper=re.search(r'CREATE FUNCTION world_v2.read_complete_inventory_v2\([^\n]+\).*? AS \$\$(.*?)\$\$;',caps,re.S)[1]
marker=" if p_expected_version is not null and p_expected_version<>d.source_version then"
assert base.count(marker)==1
branch=""" if p_office in('INDUSTRY','TRADE') and p_dataset='opening-inventory-entries' then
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
"""
old_decl='selected jsonb;returned integer;begin'
assert base.count(old_decl)==1
new=base.replace(old_decl,'selected jsonb;returned integer;inventory_items jsonb;inventory_total integer;inventory_hash text;inventory_version text;begin').replace(marker,branch+marker)
sql=f"""-- REVIEW ONLY. Requires separately approved #336 capsule source, all 70 published
-- at H0 and independently verified. No new reader grants or client route.
BEGIN;
DO $review_only$ BEGIN RAISE EXCEPTION 'COMPLETE_INVENTORY_V2_READER_REVIEW_ONLY_UNBOUND'; END $review_only$;
DO $adapt$
DECLARE f record; checkp record; afterp record; replacement text;
BEGIN
 SELECT p.*,pg_get_functiondef(p.oid) AS definition INTO STRICT f FROM pg_proc p WHERE p.oid=to_regprocedure('world_v2.read_postwar_office_projection_v1_page(text,text,text,integer,integer,text)');
 IF pg_get_userbyid(f.proowner)<>'world_v2_postwar_projection_owner' OR NOT f.prosecdef OR f.provolatile<>'v'
  OR f.proconfig IS DISTINCT FROM ARRAY['search_path=pg_catalog']::text[]
  OR f.proacl::text IS DISTINCT FROM '{{world_v2_postwar_projection_owner=X/world_v2_postwar_projection_owner}}'
  OR encode(sha256(convert_to(f.prosrc,'UTF8')),'hex')<>'{h(base)}'
 THEN RAISE EXCEPTION 'COMPLETE_V2_READER_EXACT_V1_REQUIRED'; END IF;
 FOR checkp IN SELECT * FROM (VALUES
 ('world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text)','{h(wrapper)}'),
 ('world_v2.read_postwar_office_projection_seats(text)','f238b24e0d5bc3df057a494e555dfbaf920e8cb91581c3dac3e6fe0357fa6722'),
 ('world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text)','77865c79434dd35079312fb7213368016929a2fdbd71737f18988ccbcaade1ca'),
 ('world_v2.read_complete_inventory_v2(text,text,text)','{h(helper)}')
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
  AND p.proacl::text='{{world_v2_postwar_projection_owner=X/world_v2_postwar_projection_owner}}')
 OR EXISTS(SELECT FROM pg_roles r CROSS JOIN pg_roles o
  WHERE o.rolname='world_v2_postwar_projection_owner' AND r.oid<>o.oid AND NOT r.rolsuper
  AND (pg_has_role(r.oid,o.oid,'USAGE') OR pg_has_role(r.oid,o.oid,'SET')))
 THEN RAISE EXCEPTION 'COMPLETE_V2_READER_PRIVATE_HELPER_ACL_OR_ROLE_GRAPH'; END IF;
 -- Preserve exact OID, ACL, security definer, owner and config. Existing seat and
 -- immutable parent check run before the new branch; noninventory code untouched.
 replacement:=$newbody${new}$newbody$;
 EXECUTE replace(f.definition,f.prosrc,replacement);
 SELECT * INTO STRICT afterp FROM pg_proc WHERE oid=f.oid;
 IF afterp.proowner IS DISTINCT FROM f.proowner OR afterp.proacl IS DISTINCT FROM f.proacl
 OR afterp.proconfig IS DISTINCT FROM f.proconfig OR afterp.prosecdef IS DISTINCT FROM f.prosecdef
 OR afterp.provolatile IS DISTINCT FROM f.provolatile OR afterp.prorettype IS DISTINCT FROM f.prorettype
 OR encode(sha256(convert_to(afterp.prosrc,'UTF8')),'hex')<>'{h(new)}'
 THEN RAISE EXCEPTION 'COMPLETE_V2_READER_NEW_BODY_OR_ACL_MISMATCH'; END IF;
END $adapt$;
COMMIT;
"""
out=BASE/'database/proposals/postwar-complete-inventory-chunked-reader-v2.sql'
if len(sys.argv)==2 and sys.argv[1]=='--check':
 assert out.read_text(encoding='utf-8')==sql
elif len(sys.argv)==2 and sys.argv[1]=='--write':
 out.write_text(sql,encoding='utf-8',newline='\n')
else:
 with out.open('x',encoding='utf-8',newline='\n') as f:f.write(sql)
print('READ_ONLY_REVIEW old',h(base),'new',h(new),'helper',h(helper))
