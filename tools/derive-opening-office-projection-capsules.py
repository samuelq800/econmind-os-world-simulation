#!/usr/bin/env python3
"""Source-only offline projection capsule derivation from reviewed canonical seed bytes.
No database, admission, deployment, or authorization. PostgreSQL computes the final JSONB document/page hashes.
"""
import json, hashlib, decimal, collections, sys, os, resource
from pathlib import Path
import argparse, re, stat
parser=argparse.ArgumentParser(allow_abbrev=False)
parser.add_argument('--seed',required=True,type=Path)
parser.add_argument('--raw-sha256',required=True)
parser.add_argument('--canonical-sha256',required=True)
parser.add_argument('--fingerprint',required=True)
parser.add_argument('--reviewed-publisher-body-sha256',required=True)
parser.add_argument('--output-dir',required=True,type=Path)
args=parser.parse_args()
SEED=args.seed
RAW_SHA=args.raw_sha256
CANONICAL_SHA=args.canonical_sha256
FINGERPRINT=args.fingerprint
if not all(re.fullmatch('[a-f0-9]{64}',x) for x in (RAW_SHA,CANONICAL_SHA,args.reviewed_publisher_body_sha256)) or not re.fullmatch('sha256:[a-f0-9]{64}',FINGERPRINT):
    raise ValueError('EXACT_REVIEWED_PINS_REQUIRED')
COUNTRIES=[f'COUNTRY_{n:02d}' for n in range(1,71)]
def require(v, label):
    if not v: raise ValueError(label)
def unique(seq,pred,label):
    selected=[x for x in seq if pred(x)]
    require(len(selected)==1,label)
    return selected[0]
def no_duplicates(pairs):
    out=dict(pairs)
    require(len(out)==len(pairs),'DUPLICATE_JSON_KEYS')
    return out
def load(s): return json.loads(s,parse_float=decimal.Decimal,object_pairs_hook=no_duplicates)
def encode(v):
    # Exact JSON value bytes for hashable offline carrier. Final document hashes
    # are calculated from PostgreSQL JSONB text, not this serializer.
    if isinstance(v,decimal.Decimal): return str(v)
    if isinstance(v,list): return '['+','.join(encode(x) for x in v)+']'
    if isinstance(v,dict): return '{'+','.join(json.dumps(k,ensure_ascii=False)+':'+encode(v[k]) for k in sorted(v))+'}'
    return json.dumps(v,ensure_ascii=False,separators=(',',':'),allow_nan=False)
def hexhash(b): return hashlib.sha256(b).hexdigest()
with SEED.open('rb') as f:
    before=os.fstat(f.fileno())
    require(stat.S_ISREG(before.st_mode) and 0<before.st_size<=268435456,'EXACT_SEED_BYTE_LIMIT')
    raw=f.read()
    after=os.fstat(f.fileno())
    require((before.st_ino,before.st_size,before.st_mtime_ns,before.st_ctime_ns)==(after.st_ino,after.st_size,after.st_mtime_ns,after.st_ctime_ns),'SEED_CHANGED_DURING_READ')
require(hexhash(raw)==RAW_SHA,'RAW_RELEASE_MISMATCH')
root=load(raw)
require(root['fingerprint']==FINGERPRINT,'FINGERPRINT_HEADER')
intent=dict(root); del intent['fingerprint']
canonical=encode(intent).encode('utf-8')
require(hexhash(canonical)==CANONICAL_SHA and 'sha256:'+hexhash(b'SHA-256\n'+canonical)==FINGERPRINT,'CANONICAL_BYTES_MISMATCH')
del canonical,intent,raw
decoded=[(s,load(s['canonicalPayload'])) for s in root['sources']]
op_source,op=unique(decoded,lambda p:p[1].get('schemaVersion')=='postwar-operating-genesis-seed-source-v1','OPERATING_SOURCE_NOT_UNIQUE')
fin_source,fin=unique(decoded,lambda p:p[1].get('schemaVersion')=='adopted-financial-opening-source-v2','FINANCIAL_SOURCE_NOT_UNIQUE')
carrier=op['carrier']
fin_doc=unique(carrier['documents'],lambda d:d['documentId']=='POSTWAR_FINANCIAL_OFFICE_ORIGINALS','FINANCIAL_ORIGINAL_NOT_UNIQUE')
require(hexhash(fin_doc['bytes'].encode())==fin_doc['sha256'],'FINANCIAL_ORIGINAL_BYTES_MISMATCH')
financial=load(fin_doc['bytes'])
region_map=load(carrier['selectedSource']['regionMappingBytes'])['mappings']
regions=load(carrier['selectedSource']['regionsBytes'])
facts_regions=carrier['facts']['regions']
fact_services=carrier['facts']['services']
source_hash={s['sourceId']:s['payloadHash'] for s in root['sources']}
require(len(source_hash)==len(root['sources']),'DUPLICATE_SOURCE_ID')
adopted_inventory=collections.defaultdict(list)
for item in root['inventoryEntries']:
    c=item['account']['countryId']
    if item['sourceId']==fin_source['sourceId']:adopted_inventory[c].append(item)
legs_by_country=collections.defaultdict(list)
for batch in root['financialBatches']:
    for leg in batch['legs']:
        legs_by_country[leg['account']['countryId']].append({'batchId':batch['batchId'],'sourceId':batch['sourceId'],'leg':leg})
def project(c):
    country=unique(carrier['socialEmployment']['countries'],lambda x:x['countryId']==c,'COUNTRY_SOCIAL_NOT_UNIQUE')
    contract=unique(financial['contract']['countries'],lambda x:x['countryId']==c,'COUNTRY_FINANCIAL_NOT_UNIQUE')
    roster=unique(fin['assembly']['countries'],lambda x:x['countryId']==c,'FINANCIAL_ROSTER_NOT_UNIQUE')['roster']
    common={'sourceId':op_source['sourceId'],'sourcePayloadHash':op_source['payloadHash'],'decode':'sources[].canonicalPayload','countryId':c}
    def capsule(office,dataset,items,pointer):
        require(isinstance(items,list),'DATASET_REQUIRED')
        return {'countryId':c,'officeId':office,'dataset':dataset,'canonicalSeedSha256':CANONICAL_SHA,'seedFingerprint':FINGERPRINT,'sourceRevision':op_source['sourceVersion'],'sourceId':op_source['sourceId'],'sourcePayloadHash':op_source['payloadHash'],'sourcePointer':common|pointer,'items':items}
    result=[]
    social=[('positions',country['state']['labour']['positions'],'state.labour.positions'),('service-pools',country['state']['servicePools'],'state.servicePools'),('offers',country['offers'],'offers'),('minimum-wage',[country['minimumWage']],'minimumWage')]
    for dataset,items,path in social:
        result.append(capsule('SOCIAL',dataset,items,{'path':'carrier.socialEmployment.countries[countryId].'+path}))
    for office in ['FINANCE','CENTRAL_BANK']:
        datasets={'currency-fx':[{'countryId':c,'localCurrency':contract['localCurrency'],'openingFx':contract['openingFx']}]}
        if office=='CENTRAL_BANK': datasets.update({'cb-categories':contract['cbRegister']['categories'],'cb-holdings':contract['cbRegister']['holdings'],'bank-loans':contract['bankLoans']})
        for dataset,items in datasets.items():
            result.append(capsule(office,dataset,items,{'path':'carrier.documents[POSTWAR_FINANCIAL_OFFICE_ORIGINALS].bytes::json.contract.countries[countryId]','dataset':dataset}))
        owners={roster['government']} if office=='FINANCE' else {roster['centralBank'],roster['bank']}
        items=sorted((x for x in legs_by_country[c] if x['leg']['account']['ownerId'] in owners),key=lambda x:(x['batchId'],x['leg']['legId']))
        result.append(capsule(office,'opening-financial-legs',items,{'path':'seed.financialBatches[].legs[account.countryId;actualOfficeRosterOwner]','financialSourceId':fin_source['sourceId'],'financialSourcePayloadHash':fin_source['payloadHash'],'dataset':'opening-financial-legs'}))
    items=sorted(adopted_inventory[c],key=lambda x:x['entryId'])
    pointer={'path':'seed.inventoryEntries[account.countryId;sourceId=originalAdoptedFinancialSource]'}
    for office in ['INDUSTRY','TRADE']: result.append(capsule(office,'opening-inventory-entries',items,pointer))
    selected=[]
    for m in region_map:
        if m['coreCountryId']!=c: continue
        r=unique(regions,lambda r:r['id']==m['sourceRegionId'],'REGION_MAPPING_NOT_UNIQUE')
        selected.append({'countryId':c,'locationId':m['normalizedRegionId'],'sourceRegionId':r['id'],'sourceInitial':r['initial'],'sourceStatus':'PINNED_SOURCE_CAPACITY_NOT_CURRENT_DELIVERY'})
    selected.sort(key=lambda x:x['locationId'])
    for office in ['INDUSTRY','CAPTAIN']:
        result.append(capsule(office,'regional-source-capacity',selected,{'path':'carrier.selectedSource.regionsBytes::json.initial','mapping':'carrier.selectedSource.regionMappingBytes::json.mappings'}))
    region_ids={r['regionId'] for r in facts_regions if r['countryId']==c}
    svc=sorted((x for x in fact_services if x['regionId'] in region_ids),key=lambda x:(x['regionId'],x['serviceId']))
    # SQL ->> values are text, not source JSON value types. None becomes SQL NULL.
    def pgtext(v): return None if v is None else v if isinstance(v,str) else encode(v)
    fields=['regionId','kind','demandCount','capacityCount','allocatedCount','unallocatedCount']
    result.append(capsule('CAPTAIN','public-service-summary',[{k:pgtext(x[k]) for k in fields} for x in svc],{'path':'carrier.facts.services[region.countryId].publicSummary'}))
    return result
# New private directory only. Raw derived capsule hashes bind the transport
# artifact; they must never be substituted for native JSONB document hashes.
out=args.output_dir
out.mkdir(mode=0o700,parents=False,exist_ok=False)
expected=[]; h=hashlib.sha256(); seen=set(); nrows=0
with (out/'capsules.jsonl').open('x',encoding='utf8',newline='\n') as f:
    for c in COUNTRIES:
        for x in sorted(project(c),key=lambda y:(y['officeId'],y['dataset'])):
            scope=(c,x['officeId'],x['dataset'])
            require(scope not in seen,'DUPLICATE_CAPSULE');seen.add(scope)
            text=encode(x);b=text.encode('utf8')
            require(0<len(b)<=48000,'CAPSULE_BYTE_LIMIT')
            expected.append([*scope,len(b),hashlib.sha256(b).hexdigest()])
            h.update(b+b'\n');f.write(text+'\n');nrows+=len(x['items'])
    f.flush();os.fsync(f.fileno())
require(len(expected)==1120,'INCOMPLETE_OFFICE_DATASET_ROSTER')
payload=encode({'schemaVersion':'office-projection-capsules-v1','kind':'OFFICE_PROJECTION_CAPSULES','worldId':root['worldId'],'canonicalSha256':CANONICAL_SHA,'livePublisherBodySha256':args.reviewed_publisher_body_sha256,'expectedRows':expected})
m={'kind':'OFFICE_PROJECTION_CAPSULES','canonicalSha256':CANONICAL_SHA,'derivativeSha256':hashlib.sha256(payload.encode()).hexdigest(),'recordCount':len(expected),'derivativePayload':payload,'expectedRows':expected,'capsuleJsonlSha256':h.hexdigest(),'liveProjectionBodySha256':args.reviewed_publisher_body_sha256}
with (out/'manifest.json').open('x',encoding='utf8') as f:
    json.dump(m,f,separators=(',',':'));f.flush();os.fsync(f.fileno())
os.chmod(out/'capsules.jsonl',0o600);os.chmod(out/'manifest.json',0o600)
print('OFFLINE_PROJECTION_CAPSULES_DERIVED',len(expected),nrows)
