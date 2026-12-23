#!/usr/bin/env python3
"""Offline deterministic extraction from the pinned official Release child data;
never connects to a DB, and does not grant admission or publish capacity.
"""
import argparse, hashlib, json, zipfile
from pathlib import Path

WORLD='WORLD_POSTWAR_GCU_OPENING_20261029_V1'
SEED='SEED_POSTWAR_GCU_OPENING_20261029_V1'
FP='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
ARCHIVE_SHA='2101f72431484957742d087070dd434b8c78c09ff994e723ca7e61e6ec52ad72'
RAW_SEED_SHA='835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f'
SEED_SHA='fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4'
ROSTER=tuple('COUNTRY_%02d'%i for i in range(1,71))
def sha(x: bytes):return hashlib.sha256(x).hexdigest()
def canon(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'),sort_keys=True,allow_nan=False)
def exact(xs,name):
 xs=list(xs)
 if len(xs)!=1: raise ValueError(name+' expected exactly one')
 return xs[0]
def require(cond,label):
 if not cond:raise ValueError(label)
def build(path):
 with open(path,'rb') as f:require(hashlib.file_digest(f,'sha256').hexdigest()==ARCHIVE_SHA,'archive')
 with zipfile.ZipFile(path) as z:raw=z.read('child/candidate-seed.json')
 require(sha(raw)==RAW_SEED_SHA,'raw seed')
 root=json.loads(raw);require(root.pop('fingerprint')==FP and root['worldId']==WORLD and root['seedId']==SEED,'identity')
 del raw
 encoded=canon(root).encode('utf-8')
 require(sha(encoded)==SEED_SHA and 'sha256:'+sha(b'SHA-256\n'+encoded)==FP,'canonical seed'); del encoded
 # Find precisely the two adopted immutable source documents; compare exact
 # source payload hashes with the signed-in source algorithm used in SQL.
 fs=[]; os=[]
 for src in root['sources']:
  payload=src['canonicalPayload']
  # avoid parsing unrelated source objects repeatedly
  if 'adopted-financial-opening-source-v2' in payload or 'postwar-operating-genesis-seed-source-v1' in payload:
   obj=json.loads(payload)
   if obj['schemaVersion']=='adopted-financial-opening-source-v2': fs.append((src,obj))
   elif obj['schemaVersion']=='postwar-operating-genesis-seed-source-v1': os.append((src,obj))
 f,financial=exact(fs,'financial source');o,operating=exact(os,'operating source')
 for src in (f,o):
  require(src['payloadHash']=='sha256:'+sha(('SHA-256\n{"payload":'+src['canonicalPayload']+'}').encode()),'adopted source hash')
 doc=exact((x for x in operating['carrier']['documents'] if x['documentId']=='POSTWAR_FINANCIAL_OFFICE_ORIGINALS'),'financial originals')
 require(doc['sha256']==sha(doc['bytes'].encode()),'original hash')
 original=json.loads(doc['bytes'])
 require(original['financialSourceId']==f['sourceId'] and original['financialSourcePayloadHash']==f['payloadHash'] and original['worldId']==WORLD and original['seedId']==SEED,'original provenance')
 require(sorted(x['countryId'] for x in financial['assembly']['countries'])==list(ROSTER),'financial roster')
 require(sorted(x['countryId'] for x in original['contract']['countries'])==list(ROSTER),'original roster')
 legs=[l for b in root['financialBatches'] if b['sourceId']==f['sourceId'] for l in b['legs']]
 funding_all=operating['carrier']['facts']['funding']
 capsule={}
 from decimal import Decimal
 for country in ROSTER:
  r=exact((x['roster'] for x in financial['assembly']['countries'] if x['countryId']==country),'roster')
  c=exact((x for x in original['contract']['countries'] if x['countryId']==country),'country')
  gov,bank,currency=r['government'],r['centralBank'],c['localCurrency']
  a=exact((l for l in legs if l['direction']=='DEBIT' and l['account'].get('worldId')==WORLD and l['account'].get('countryId')==country and l['account'].get('ownerId')==gov and l['account'].get('counterpartyEntityId')==bank and l['account'].get('accountClass')=='ASSET' and l['account'].get('currency')==currency and l['account'].get('claimId') is not None),'asset leg')
  m=exact((l for l in legs if l['legId']==a['counterpartLegId'] and l['counterpartLegId']==a['legId'] and l['direction']=='CREDIT' and l['account'].get('worldId')==WORLD and l['account'].get('countryId')==country and l['account'].get('ownerId')==bank and l['account'].get('counterpartyEntityId')==gov and l['account'].get('accountClass')=='LIABILITY' and l['account'].get('currency')==currency and l['account'].get('claimId')==a['account']['claimId'] and l['amount']['amount']==a['amount']['amount']),'mirror leg')
  funding=[x for x in funding_all if x['accountId']==a['account']['accountId']]
  require(all(x['countryId']==country and x['payerEntityId']==gov and x['currency']==currency and Decimal(x['ceilingAmount'])>=0 for x in funding),'funding scope')
  require(sum((Decimal(x['ceilingAmount']) for x in funding),Decimal(0))<=Decimal(a['amount']['amount']),'funding overbooked')
  capsule[country]=canon({'schemaVersion':'season1-finance-capacity-capsule-v1','worldId':WORLD,'seedId':SEED,'countryId':country,'canonicalSeedSha256':SEED_SHA,'financialSourceId':f['sourceId'],'financialOriginalsSha256':doc['sha256'],'governmentEntityId':gov,'centralBankEntityId':bank,'currency':currency,'asset':a,'mirror':m,'funding':funding})
 return capsule
if __name__=='__main__':
 p=argparse.ArgumentParser();p.add_argument('archive');p.add_argument('output');args=p.parse_args(); data=build(Path(args.archive))
 Path(args.output).write_text(canon(data)+'\n',encoding='utf-8')
 print('capsules',len(data),'largest',max(len(v.encode()) for v in data.values()),'total',sum(len(v.encode()) for v in data.values()),flush=True)
