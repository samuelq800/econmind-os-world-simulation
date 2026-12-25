#!/usr/bin/env python3
"""Append an isolated test of the exact reader/authorization bodies to #336's fixture."""
import argparse, hashlib, re
from pathlib import Path
def h(s):return hashlib.sha256(s.encode()).hexdigest()
def definition(path,name,expected,rename=None):
 s=path.read_text(encoding='utf-8')
 m=re.search(r'(create (?:or replace )?function world_v2\.'+name+r'\(.*?as \$\$(.*?)\$\$;)',s,re.I|re.S)
 assert m and h(m[2])==expected,(name,h(m[2]) if m else None)
 return m[1].replace('world_v2.'+name+'(', 'world_v2.'+(rename or name)+'(',1)
def main():
 p=argparse.ArgumentParser(allow_abbrev=False)
 p.add_argument('--base-fixture',type=Path,required=True);p.add_argument('--output',type=Path,required=True)
 a=p.parse_args()
 base=Path(__file__).resolve().parents[2]/'database/proposals'
 orig=base/'postwar-office-derived-read.sql'
 v1=definition(orig,'read_postwar_office_projection_page','ce4477def490cd613dd615cc7c53668fecce08077bdbaf707bd53b2140cc7303','read_postwar_office_projection_v1_page')
 seat=definition(base/'postwar-office-seat-admission-once.sql','read_postwar_office_projection_seats','f238b24e0d5bc3df057a494e555dfbaf920e8cb91581c3dac3e6fe0357fa6722')
 doc=definition(orig,'postwar_projection_document_readable','77865c79434dd35079312fb7213368016929a2fdbd71737f18988ccbcaade1ca')
 allowed=definition(orig,'postwar_projection_reader_allowed','a9da1b04a880ba0301370d10f2a559f0edb77a9500451c2cc42fa5262a3fccfb')
 wrapper=definition(base/'postwar-social-current-prefix-read.sql','read_postwar_office_projection_page','bf9ce4a4426542b200119fcf6b2b5917d4974b8fe7c8987844447a5311616a45')
 adapter=(base/'postwar-complete-inventory-chunked-reader-v2.sql').read_text(encoding='utf8')
 sentinel="DO $review_only$ BEGIN RAISE EXCEPTION 'COMPLETE_INVENTORY_V2_READER_REVIEW_ONLY_UNBOUND'; END $review_only$;\n"
 assert adapter.count(sentinel)==1
 setup="""
-- Fixture-only infrastructure and fake identities; exact reader function bodies.
CREATE ROLE fixture_reader LOGIN; GRANT world_v2_postwar_projection_reader TO fixture_reader;
ALTER TABLE world_v2.runtime_opening_admission ADD COLUMN model_version text DEFAULT 'fixture-model',ADD COLUMN replay_binding text DEFAULT 'fixture',ADD COLUMN source_bundle_sha256 text DEFAULT 'fixture-bundle';
ALTER TABLE world_v2.postwar_office_projection_document ADD COLUMN source_version text DEFAULT 'sha256:legacy-fixture',ADD COLUMN source_revision text DEFAULT 'fixture',ADD COLUMN seed_id text DEFAULT 'SEED_POSTWAR_GCU_OPENING_20261029_V1',ADD COLUMN model_version text DEFAULT 'fixture-model',ADD COLUMN replay_binding text DEFAULT 'fixture',ADD COLUMN source_bundle_sha256 text DEFAULT 'fixture-bundle',ADD COLUMN source_pointer jsonb DEFAULT '{}';
CREATE TABLE world_v2.current_commit_authorization(world_id text,auth_subject text,country_id text,office_id text,team_id text,authorization_version text,capability text,active boolean);
CREATE TABLE world_v2.runtime_read_seat(world_id text,auth_subject text,country_id text,office_id text,team_id text,authorization_revision text,seat_ref text);
CREATE TABLE world_v2.projection_entitlement(world_id text,auth_subject text,authorization_version text,classification text,scope_key text,active boolean,revoked_at timestamptz);
-- Social-only row types never used in non-Social branch (no fabricated Social data).
CREATE TABLE world_v2.postwar_social_prefix_document(dummy int);
CREATE TABLE world_v2.postwar_social_current_coverage(dummy int);
CREATE TABLE world_v2.postwar_social_prefix_page(dummy int);
GRANT SELECT ON world_v2.current_commit_authorization,world_v2.runtime_read_seat,world_v2.projection_entitlement TO world_v2_postwar_projection_owner;
CREATE TRIGGER a00_postwar_revocation_fence BEFORE INSERT OR UPDATE OR DELETE ON world_v2.current_commit_authorization FOR EACH ROW EXECUTE FUNCTION world_v2.advance_postwar_revocation_fence('DIRECT','','');
CREATE TRIGGER a00_postwar_revocation_fence BEFORE INSERT OR UPDATE OR DELETE ON world_v2.runtime_read_seat FOR EACH ROW EXECUTE FUNCTION world_v2.advance_postwar_revocation_fence('DIRECT','','');
CREATE TRIGGER a00_postwar_revocation_fence BEFORE INSERT OR UPDATE OR DELETE ON world_v2.projection_entitlement FOR EACH ROW EXECUTE FUNCTION world_v2.advance_postwar_revocation_fence('DIRECT','','');
INSERT INTO world_v2.current_commit_authorization SELECT world_id,country_id,country_id,office_id,country_id,'1',CASE office_id WHEN 'INDUSTRY' THEN 'INDUSTRY_PRODUCTION' ELSE 'TRADE_POLICY' END,true FROM world_v2.postwar_office_projection_document;
INSERT INTO world_v2.runtime_read_seat SELECT world_id,country_id,country_id,office_id,country_id,'1',country_id||office_id FROM world_v2.postwar_office_projection_document;
INSERT INTO world_v2.projection_entitlement SELECT world_id,country_id,'1','OFFICE_PRIVATE','OFFICE_'||upper(encode(convert_to(country_id,'UTF8'),'hex'))||'_'||upper(encode(convert_to(office_id,'UTF8'),'hex')),true,NULL FROM world_v2.postwar_office_projection_document;
CREATE TABLE fixture_read_expected AS SELECT country,jsonb_array_length(full_rows) AS n,encode(sha256(convert_to(full_rows::text,'UTF8')),'hex') AS sha,full_rows FROM fixture_inventory;
GRANT SELECT ON fixture_read_expected TO fixture_reader;
"""
 grants="""
ALTER FUNCTION world_v2.postwar_projection_reader_allowed() OWNER TO world_v2_postwar_projection_owner;
ALTER FUNCTION world_v2.read_postwar_office_projection_seats(text) OWNER TO world_v2_postwar_projection_owner;
ALTER FUNCTION world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text) OWNER TO world_v2_postwar_projection_owner;
ALTER FUNCTION world_v2.read_postwar_office_projection_v1_page(text,text,text,integer,integer,text) OWNER TO world_v2_postwar_projection_owner;
ALTER FUNCTION world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text) OWNER TO world_v2_postwar_projection_owner;
REVOKE ALL ON FUNCTION world_v2.read_postwar_office_projection_v1_page(text,text,text,integer,integer,text),world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text),world_v2.read_postwar_office_projection_seats(text),world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text),world_v2.postwar_projection_reader_allowed() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION world_v2.read_postwar_office_projection_page(text,text,text,integer,integer,text),world_v2.read_postwar_office_projection_seats(text),world_v2.postwar_projection_document_readable(text,text,text,text,text,text,text) TO world_v2_postwar_projection_reader;
"""
 checks="""
SET SESSION AUTHORIZATION fixture_reader;
BEGIN READ ONLY;
DO $$ DECLARE exp record; r record; page record; o text; v text; n int:=0; BEGIN
 FOR exp IN SELECT * FROM fixture_read_expected ORDER BY country LOOP
  PERFORM set_config('request.jwt.claim.sub',exp.country,true);
  FOREACH o IN ARRAY ARRAY['INDUSTRY','TRADE'] LOOP
   SELECT * INTO STRICT r FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',0,100,NULL);
   IF r.status<>'PAGE' OR r.scope_json->>'countryId'<>exp.country OR r.rows_text::jsonb IS DISTINCT FROM exp.full_rows OR (r.page_json->>'total')::int<>exp.n OR r.source_json->>'pageHash'<>exp.sha THEN RAISE EXCEPTION 'READER_EXACT_FULL_MISMATCH'; END IF;
   IF r.source_json#>>'{sourcePointer,schemaVersion}' IS DISTINCT FROM 'postwar-inventory-source-pointer-v2'
    OR r.source_json#>>'{sourcePointer,sourceRole}' IS DISTINCT FROM 'MULTIPLE_DIRECT_ROW_SOURCES'
    OR r.source_json#>>'{sourcePointer,countryId}' IS DISTINCT FROM exp.country
    OR r.source_json#>>'{sourcePointer,sourceId}' IS DISTINCT FROM 'SOURCE_POSTWAR_FINANCIAL_V1'
    OR r.source_json#>>'{sourcePointer,sourcePayloadHash}' IS DISTINCT FROM 'sha256:3e2c610a5884857e3075db8214848b8405176f6e5e9b6234f15c7a8b96db332e'
    OR r.source_json#>>'{sourcePointer,adoptionContextSourceRole}' IS DISTINCT FROM 'OPERATING_ADOPTION_CONTEXT'
    OR r.source_json#>>'{sourcePointer,adoptionContextSourceId}' IS DISTINCT FROM 'SOURCE_POSTWAR_OPERATING_V1'
    OR r.source_json#>>'{sourcePointer,adoptionContextSourcePayloadHash}' IS DISTINCT FROM 'sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc'
    OR r.source_json#>>'{sourcePointer,legacySourceVersion}' IS DISTINCT FROM 'sha256:legacy-fixture'
    OR r.source_json#>>'{sourcePointer,legacyDocumentRef}' IS DISTINCT FROM exp.country||o
    OR r.source_json#>>'{sourcePointer,decode}' IS DISTINCT FROM 'seed.inventoryEntries[]'
    OR jsonb_array_length(r.source_json#>'{sourcePointer,inventorySources}') IS DISTINCT FROM 2
    OR NOT EXISTS(SELECT FROM jsonb_array_elements(r.source_json#>'{sourcePointer,inventorySources}') x WHERE x->>'sourceId'='POSTWAR_SUPPLY_SOURCE_02C3D68F539B5E945DFA99AA9BC4536FC4ACAD34' AND x->>'sourcePayloadHash'='sha256:3df2e5ffc29cf305fd6dd735551cf37caa87e4fddcad619fdbf17beaa208a799')
    OR NOT EXISTS(SELECT FROM jsonb_array_elements(r.source_json#>'{sourcePointer,inventorySources}') x WHERE x->>'sourceId'='SOURCE_POSTWAR_FINANCIAL_V1' AND x->>'sourcePayloadHash'='sha256:3e2c610a5884857e3075db8214848b8405176f6e5e9b6234f15c7a8b96db332e')
    OR EXISTS(SELECT FROM jsonb_array_elements(r.rows_text::jsonb) x WHERE x->'account'->>'countryId' IS DISTINCT FROM exp.country OR x->>'sourceId' IS NULL OR x->>'sourceId' NOT IN ('SOURCE_POSTWAR_FINANCIAL_V1','POSTWAR_SUPPLY_SOURCE_02C3D68F539B5E945DFA99AA9BC4536FC4ACAD34'))
    THEN RAISE EXCEPTION 'READER_SOURCE_POINTER_MISMATCH'; END IF;
   v:=r.source_json->>'sourceVersion';
   SELECT * INTO STRICT page FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',1,2,v);
   IF page.status<>'PAGE' OR page.rows_text::jsonb IS DISTINCT FROM jsonb_build_array(exp.full_rows->1,exp.full_rows->2) THEN RAISE EXCEPTION 'READER_PAGINATION'; END IF;
   SELECT * INTO STRICT page FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',0,3,'sha256:legacy-fixture');
   IF page.status<>'STALE' THEN RAISE EXCEPTION 'READER_OLD_VERSION'; END IF;
   SELECT * INTO STRICT page FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',o,'opening-inventory-entries',exp.n,2,v);
   IF page.status<>'EMPTY' OR page.rows_text<>'[]' THEN RAISE EXCEPTION 'READER_EMPTY'; END IF;
   n:=n+1;
  END LOOP;
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','no-fixture-seat',true);
 SELECT * INTO STRICT r FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','opening-inventory-entries',0,100,NULL);
 IF r.status<>'DENIED' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'READER_UNAUTHORISED'; END IF;
 IF n<>140 THEN RAISE EXCEPTION 'READER_ROSTER'; END IF;
END $$;
COMMIT;
RESET SESSION AUTHORIZATION;
BEGIN;
INSERT INTO world_v2.postwar_office_projection_revocation VALUES('COUNTRY_01TRADE','WORLD_POSTWAR_GCU_OPENING_20261029_V1');
SET SESSION AUTHORIZATION fixture_reader;
DO $$ DECLARE r record;BEGIN
 PERFORM set_config('request.jwt.claim.sub','COUNTRY_01',true);
 SELECT * INTO STRICT r FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','opening-inventory-entries',0,100,NULL);
 IF r.status<>'UNAVAILABLE' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'READER_PEER_REVOKED'; END IF;
END $$;
RESET SESSION AUTHORIZATION;
ROLLBACK;
BEGIN;
UPDATE world_v2.world_head SET world_version=1;
SET SESSION AUTHORIZATION fixture_reader;
DO $$ DECLARE r record;BEGIN
 PERFORM set_config('request.jwt.claim.sub','COUNTRY_01',true);
 SELECT * INTO STRICT r FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','opening-inventory-entries',0,100,NULL);
 IF r.status<>'STALE' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'READER_NON_H0'; END IF;
END $$;
RESET SESSION AUTHORIZATION;
ROLLBACK;
SELECT 'COMPLETE_V2_H0_EXISTING_READER_NATIVE_PASS 140 exact authorized office reads, pagination, stale version, empty, no seat denied, unchanged ACL';
"""
 missing="BEGIN READ ONLY;\n-- Genuine empty capsule prior to isolated publication, no destructive reset.\nSET SESSION AUTHORIZATION fixture_reader;\nDO $$ DECLARE r record;BEGIN\n PERFORM set_config('request.jwt.claim.sub','COUNTRY_01',true);\n SELECT * INTO STRICT r FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','opening-inventory-entries',0,100,NULL);\n IF r.status<>'UNAVAILABLE' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'READER_LEGACY_FALLBACK'; END IF;\n SELECT * INTO STRICT r FROM world_v2.read_postwar_office_projection_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','regional-source-capacity',0,100,NULL);\n IF r.status<>'UNAVAILABLE' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'READER_UNRELATED_SCOPE'; END IF;\nEND $$;\nRESET SESSION AUTHORIZATION;\nROLLBACK;\n"
 # Only synthetic grants on the disposable database; exact adapter must
 # reject them rather than allow direct helper access around seat authorization.
 adapt=adapter.replace(sentinel,'')
 assert adapt.count('BEGIN;')==1 and adapt.count('COMMIT;')==1
 body=adapt[adapt.index('DO $adapt$'):adapt.rindex('COMMIT;')]
 reject="""DO $acltest$ BEGIN
  BEGIN EXECUTE $candidate$"""+body+"""$candidate$; RAISE EXCEPTION 'UNEXPECTED_ADAPTER_ALLOW';
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'COMPLETE_V2_READER_PRIVATE_HELPER_ACL_OR_ROLE_GRAPH' THEN RAISE; END IF;
  END;
 END $acltest$;\n"""
 negative=("BEGIN;\nGRANT EXECUTE ON FUNCTION world_v2.read_complete_inventory_v2(text,text,text) TO fixture_reader;\n"+reject+
 "REVOKE EXECUTE ON FUNCTION world_v2.read_complete_inventory_v2(text,text,text) FROM fixture_reader;\n"
 "GRANT world_v2_postwar_projection_owner TO fixture_reader WITH INHERIT FALSE, SET TRUE;\n"+reject+
 "REVOKE world_v2_postwar_projection_owner FROM fixture_reader;\n"
 "CREATE ROLE fixture_helper_bridge NOLOGIN;\n"
 "GRANT world_v2_postwar_projection_owner TO fixture_helper_bridge WITH INHERIT TRUE, SET FALSE;\n"
 "GRANT fixture_helper_bridge TO fixture_reader WITH INHERIT TRUE, SET FALSE;\n"+reject+
 "ROLLBACK;\nSELECT 'PRIVATE_HELPER_UNEXPECTED_EXECUTE_AND_SET_INHERIT_REJECTED';\n")
 fixture=a.base_fixture.read_text(encoding='utf8')
 marker='BEGIN ISOLATION LEVEL SERIALIZABLE;\n SET LOCAL ROLE fixture_publisher;'
 assert fixture.count(marker)==1
 before,after=fixture.split(marker)
 with a.output.open('x',encoding='utf8',newline='\n') as f:f.write(before+'\n'+setup+'\n'+ '\n'.join([allowed,seat,doc,v1,wrapper])+'\n'+grants+'\n'+negative+'\n'+adapter.replace(sentinel,'')+'\n'+missing+'\n'+marker+after+'\n'+checks)
if __name__=='__main__':main()
