#!/usr/bin/env python3
"""Offline official source and disposable history reader test, never production."""
import argparse, json, hashlib, decimal
from pathlib import Path
from zipfile import ZipFile
p=argparse.ArgumentParser(allow_abbrev=False)
p.add_argument('--release',type=Path,required=True)
p.add_argument('--base-fixture',type=Path,required=True)
p.add_argument('--output',type=Path,required=True)
a=p.parse_args()
root=Path(__file__).resolve().parents[2]
def sha(b):return hashlib.sha256(b).hexdigest()
def load(s):return json.loads(s,parse_float=decimal.Decimal)
def encode(v):
    if isinstance(v,decimal.Decimal):return str(v)
    if isinstance(v,list):return '['+','.join(encode(x) for x in v)+']'
    if isinstance(v,dict):return '{'+','.join(json.dumps(k,ensure_ascii=False)+':'+encode(v[k]) for k in sorted(v))+'}'
    return json.dumps(v,ensure_ascii=False,separators=(',',':'),allow_nan=False)
assert sha(a.release.read_bytes())=='2101f72431484957742d087070dd434b8c78c09ff994e723ca7e61e6ec52ad72'
with ZipFile(a.release) as z:raw=z.read('child/candidate-seed.json')
assert sha(raw)=='835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f'
seed=load(raw)
assert seed['fingerprint']=='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
op=[(s,load(s['canonicalPayload'])) for s in seed['sources'] if s['sourceId']=='SOURCE_POSTWAR_OPERATING_V1']
assert len(op)==1
s,body=op[0];assert s['payloadHash']=='sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc'
carrier=body['carrier']
region_map=load(carrier['selectedSource']['regionMappingBytes'])['mappings'];regions=load(carrier['selectedSource']['regionsBytes'])
regions_by_id={r['id']:r for r in regions};facts_regions=carrier['facts']['regions'];facts_services=carrier['facts']['services']
def pgtext(v):return None if v is None else v if isinstance(v,str) else encode(v)
fields=['regionId','kind','demandCount','capacityCount','allocatedCount','unallocatedCount']
data=[]
for n in range(1,71):
 c=f'COUNTRY_{n:02d}'
 selected=[{'countryId':c,'locationId':m['normalizedRegionId'],'sourceRegionId':m['sourceRegionId'],'sourceInitial':regions_by_id[m['sourceRegionId']]['initial'],'sourceStatus':'PINNED_SOURCE_CAPACITY_NOT_CURRENT_DELIVERY'} for m in region_map if m['coreCountryId']==c]
 selected.sort(key=lambda x:x['locationId'])
 ids={r['regionId'] for r in facts_regions if r['countryId']==c}
 svc=sorted((x for x in facts_services if x['regionId'] in ids),key=lambda x:(x['regionId'],x['serviceId']))
 for office,dataset,rows,path in [('INDUSTRY','regional-source-capacity',selected,'carrier.selectedSource.regionsBytes::json.initial'),('CAPTAIN','regional-source-capacity',selected,'carrier.selectedSource.regionsBytes::json.initial'),('CAPTAIN','public-service-summary',[{k:pgtext(x[k]) for k in fields} for x in svc],'carrier.facts.services[region.countryId].publicSummary')]:
  data.append({'country':c,'office':office,'dataset':dataset,'rows':rows,'pointer':{'sourceId':s['sourceId'],'sourcePayloadHash':s['payloadHash'],'decode':'sources[].canonicalPayload','countryId':c,'path':path}})
assert len(data)==210 and sum(len(x['rows']) for x in data)==1708
assert {k:sum(len(x['rows']) for x in data if (x['office'],x['dataset'])==k) for k in [('CAPTAIN','regional-source-capacity'),('INDUSTRY','regional-source-capacity'),('CAPTAIN','public-service-summary')]}=={('CAPTAIN','regional-source-capacity'):122,('INDUSTRY','regional-source-capacity'):122,('CAPTAIN','public-service-summary'):1464}
assert max(len(x['rows']) for x in data)<=100
assert all(len(encode(x['rows']).encode())<=48000 for x in data)
raw=encode(data)
source=(root/'database/proposals/postwar-physical-historical-noninventory-v2.sql').read_text(encoding='utf8')
sentinel="DO $review_only$ BEGIN RAISE EXCEPTION 'PHYSICAL_HISTORY_REVIEW_ONLY_UNBOUND'; END $review_only$;"
assert source.count(sentinel)==1
guard=source[source.index('DO $guard$'):source.index('END $guard$;')+len('END $guard$;')]
def reject(sql, error):
 return f"""DO $reject$ BEGIN
 BEGIN EXECUTE $candidate$\n{sql}\n$candidate$; RAISE EXCEPTION 'UNEXPECTED_PHYSICAL_HISTORY_INSTALL';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'{error}' THEN RAISE; END IF;
 END;
END $reject$;\n"""
setup="""\n-- Disposable fixture only: synthetic copies from exact official source rows before isolated guard test.
BEGIN;
CREATE TABLE fixture_other_expected AS SELECT x->>'country' country,x->>'office' office,x->>'dataset' dataset,x->'rows' AS rows,x->'pointer' pointer FROM jsonb_array_elements($data$"""+raw+"""$data$::jsonb)x;
GRANT SELECT ON fixture_other_expected TO fixture_reader;
ALTER TABLE world_v2.postwar_office_projection_document DISABLE TRIGGER aa_chunked_projection_preactivation_guard;
INSERT INTO world_v2.postwar_office_projection_document(document_ref,world_id,country_id,office_id,dataset,projection_version,seed_fingerprint,canonical_seed_sha256,admission_ref,world_version,event_sequence,document_sha256,total_rows,page_count,source_version,source_revision,seed_id,model_version,replay_binding,source_bundle_sha256,source_pointer)
SELECT country||office||dataset,'WORLD_POSTWAR_GCU_OPENING_20261029_V1',country,office,dataset,'postwar-office-projection.v1','sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a','fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4','ADMISSION_FIXTURE',0,0,encode(sha256(convert_to(rows::text,'UTF8')),'hex'),jsonb_array_length(rows),1,'sha256:'||encode(sha256(convert_to(country||office||dataset||rows::text,'UTF8')),'hex'),'fixture','SEED_POSTWAR_GCU_OPENING_20261029_V1',(SELECT model_version FROM world_v2.runtime_opening_admission LIMIT 1),'fixture','fixture-bundle',pointer FROM fixture_other_expected;
ALTER TABLE world_v2.postwar_office_projection_document ENABLE TRIGGER aa_chunked_projection_preactivation_guard;
ALTER TABLE world_v2.postwar_office_projection_page ADD COLUMN world_id text,ADD COLUMN country_id text,ADD COLUMN office_id text;
UPDATE world_v2.postwar_office_projection_page p SET world_id=d.world_id,country_id=d.country_id,office_id=d.office_id FROM world_v2.postwar_office_projection_document d WHERE d.document_ref=p.document_ref;
INSERT INTO world_v2.postwar_office_projection_page(document_ref,page_index,row_offset,row_count,rows_text,page_sha256,world_id,country_id,office_id)
SELECT country||office||dataset,0,0,jsonb_array_length(rows),rows::text,encode(sha256(convert_to(rows::text,'UTF8')),'hex'),'WORLD_POSTWAR_GCU_OPENING_20261029_V1',country,office FROM fixture_other_expected;
INSERT INTO world_v2.current_commit_authorization SELECT DISTINCT world_id,country_id,country_id,office_id,country_id,'1','CAPTAIN_STRATEGY',true FROM world_v2.postwar_office_projection_document WHERE office_id='CAPTAIN';
INSERT INTO world_v2.runtime_read_seat SELECT DISTINCT world_id,country_id,country_id,office_id,country_id,'1',country_id||office_id FROM world_v2.postwar_office_projection_document WHERE office_id='CAPTAIN';
INSERT INTO world_v2.projection_entitlement SELECT DISTINCT world_id,country_id,'1','OFFICE_PRIVATE','OFFICE_'||upper(encode(convert_to(country_id,'UTF8'),'hex'))||'_'||upper(encode(convert_to(office_id,'UTF8'),'hex')),true,NULL::timestamptz FROM world_v2.postwar_office_projection_document WHERE office_id='CAPTAIN';
COMMIT;
"""
checks="""
UPDATE world_v2.world_head SET world_version=3,event_sequence=3;
SET SESSION AUTHORIZATION fixture_reader;
BEGIN READ ONLY;
DO $check$ DECLARE e record;r record;pg record;n int:=0;total int:=0; v text;BEGIN
 FOR e IN SELECT * FROM fixture_other_expected ORDER BY country,office,dataset LOOP
  PERFORM set_config('request.jwt.claim.sub',e.country,true);
  SELECT * INTO STRICT r FROM world_v2.read_postwar_physical_opening_facts_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',e.office,e.dataset,0,100,NULL);
  IF r.status<>(CASE WHEN jsonb_array_length(e.rows)=0 THEN 'EMPTY' ELSE 'PAGE' END) OR r.scope_json->>'countryId'<>e.country OR r.rows_text::jsonb IS DISTINCT FROM e.rows OR r.source_json->>'worldVersion'<>'0' OR r.source_json->>'eventSequence'<>'0' OR r.source_json->'sourcePointer' IS DISTINCT FROM e.pointer THEN RAISE EXCEPTION 'NONINVENTORY_FULL_MISMATCH:%:%:%:%',e.country,e.office,e.dataset,r.status; END IF;
  v:=r.source_json->>'sourceVersion';
  SELECT * INTO STRICT pg FROM world_v2.read_postwar_physical_opening_facts_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',e.office,e.dataset,1,2,v);
  IF pg.rows_text::jsonb IS DISTINCT FROM (SELECT coalesce(jsonb_agg(j ORDER BY ord),'[]'::jsonb) FROM jsonb_array_elements(e.rows) WITH ORDINALITY a(j,ord) WHERE ord BETWEEN 2 AND 3) THEN RAISE EXCEPTION 'NONINVENTORY_PAGINATION_MISMATCH'; END IF;
  SELECT * INTO STRICT pg FROM world_v2.read_postwar_physical_opening_facts_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1',e.office,e.dataset,0,100,'sha256:'||repeat('0',64));
  IF pg.status<>'STALE' OR pg.rows_text<>'[]' THEN RAISE EXCEPTION 'NONINVENTORY_STALE_VERSION'; END IF;
  n:=n+1;total:=total+jsonb_array_length(e.rows);
 END LOOP;
 PERFORM set_config('request.jwt.claim.sub','no-fixture-seat',true);
 SELECT * INTO STRICT r FROM world_v2.read_postwar_physical_opening_facts_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','CAPTAIN','public-service-summary',0,100,NULL);
 IF r.status<>'DENIED' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'NONINVENTORY_NO_SEAT'; END IF;
 BEGIN
  PERFORM * FROM world_v2.read_postwar_physical_opening_facts_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','INDUSTRY','opening-inventory-entries',0,100,NULL);
  RAISE EXCEPTION 'NONINVENTORY_LEGACY_FALLBACK';
 EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF n<>210 OR total<>1708 THEN RAISE EXCEPTION 'NONINVENTORY_ROSTER'; END IF;
END $check$;
COMMIT;
RESET SESSION AUTHORIZATION;
BEGIN;
INSERT INTO world_v2.postwar_office_projection_revocation VALUES('COUNTRY_01CAPTAINpublic-service-summary','WORLD_POSTWAR_GCU_OPENING_20261029_V1');
SET SESSION AUTHORIZATION fixture_reader;
DO $check$ DECLARE r record;BEGIN
 PERFORM set_config('request.jwt.claim.sub','COUNTRY_01',true);
 SELECT * INTO STRICT r FROM world_v2.read_postwar_physical_opening_facts_page('WORLD_POSTWAR_GCU_OPENING_20261029_V1','CAPTAIN','public-service-summary',0,100,NULL);
 IF r.status<>'UNAVAILABLE' OR r.rows_text<>'[]' THEN RAISE EXCEPTION 'NONINVENTORY_REVOKED'; END IF;
END $check$;
RESET SESSION AUTHORIZATION;
ROLLBACK;
SELECT 'HISTORICAL_3_OTHER_NATIVE_210_1708_PASS';
"""

with a.output.open('xb') as f:
 f.write(a.base_fixture.read_bytes())
 f.write((setup+reject(sentinel,'PHYSICAL_HISTORY_REVIEW_ONLY_UNBOUND')+'BEGIN;\nGRANT world_v2_postwar_projection_owner TO fixture_reader WITH SET TRUE, INHERIT FALSE;\n'+reject(guard,'PHYSICAL_HISTORY_ROLE_GRAPH_OR_USAGE')+'ROLLBACK;\n'+source.replace(sentinel,'-- fixture only sentinel omitted')+'\n'+reject(guard,'PHYSICAL_HISTORY_FRESH_PATH_REQUIRED')+checks).encode())
