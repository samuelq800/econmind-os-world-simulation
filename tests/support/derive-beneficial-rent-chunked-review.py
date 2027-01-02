"""Review-only opening-source evidence; never a runtime lease or publication."""
import argparse,zipfile,json,hashlib,os
from pathlib import Path
from season1_opening_obligations import OPERATING, review_business_originals, review_plans
H=lambda x:hashlib.sha256(x if isinstance(x,bytes) else x.encode()).hexdigest()
C=lambda x:json.dumps(x,ensure_ascii=False,sort_keys=True,separators=(',',':'))
parser=argparse.ArgumentParser(description='Derive review-only beneficial rent source scope from exact official archive. No DB or runtime action.')
parser.add_argument('--archive',type=Path,required=True)
parser.add_argument('--output',type=Path,required=True)
parser.add_argument('--bundle-output',type=Path)
parser.add_argument('--manifest-output',type=Path)
args=parser.parse_args()
if bool(args.bundle_output)!=bool(args.manifest_output): parser.error('request both bundle and manifest outputs or neither')
if not __debug__: raise RuntimeError('Integrity assertions must not be disabled')
p=args.archive
assert H(p.read_bytes())=='2101f72431484957742d087070dd434b8c78c09ff994e723ca7e61e6ec52ad72'
with zipfile.ZipFile(p) as z:
 unsigned_plans = review_plans(z)
 assert all(z.namelist().count(x)==1 for x in ['child/candidate-seed.json','parent/final-seed.json','child/receipts.json'])
 child=z.read('child/candidate-seed.json');parent=z.read('parent/final-seed.json');raw=z.read('child/receipts.json')
assert H(parent)=='ee2f777126e9050ce7139e2d9d9e24d2ec7305de95b8380d3e4c35fc4edb314f' and H(raw)=='7d37e721da1021b290d8a1464e4fec096046efe623c2a5d12ee719a28fba5ae6'
assert H(child)=='835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f'
a=json.loads(child);p=json.loads(parent);rs=json.loads(raw)
assert len(p['sources'])==4 and len(rs)==70 and len(parent)==124697345 and len(raw)==644672
assert sorted(r['countryId'] for r in rs)==[f'COUNTRY_{i:02}' for i in range(1,71)]
assert a['worldId']==p['worldId'] and a['seedId']==p['seedId']
for seed in [p,a]:
 fp=seed['fingerprint']; assert fp=='sha256:'+H('SHA-256\n'+C({k:v for k,v in seed.items() if k!='fingerprint'}))
ps={x['sourceId']:x for x in p['sources']};ss={x['sourceId']:x for x in a['sources']}; pb={x['batchId']:x for x in p['financialBatches']};sb={x['batchId']:x for x in a['financialBatches']}
assert len(ps)==len(p['sources']) and len(ss)==len(a['sources']) and len(pb)==len(p['financialBatches']) and len(sb)==len(a['financialBatches'])
assert all(ss[k]==v for k,v in ps.items()) and all(sb[k]==v for k,v in pb.items())
assert len(ss)-len(ps)==len(sb)-len(pb)==70
opening_scope = review_business_originals(p, ps[OPERATING], rs, unsigned_plans)
out=[]
# Core canonical source and financial batch order: binary sourceId/batchId.
# Preencode original components once; stream exact per-country child intent.
parent_fields={k:C(v).encode() for k,v in p.items() if k not in ('fingerprint','sources','financialBatches')}
source_bytes={k:C(v).encode() for k,v in ss.items()}
batch_bytes={k:C(v).encode() for k,v in sb.items()}
def country_child_fingerprint(sid,bid):
 h=hashlib.sha256(b'SHA-256\n{')
 for i,k in enumerate(sorted(set(parent_fields)|{'sources','financialBatches'})):
  if i:h.update(b',')
  h.update(C(k).encode()+b':')
  if k in parent_fields:h.update(parent_fields[k])
  else:
   ids=sorted(set(ps)|{sid}) if k=='sources' else sorted(set(pb)|{bid})
   b=source_bytes if k=='sources' else batch_bytes
   h.update(b'[')
   for j,ident in enumerate(ids):
    if j:h.update(b',')
    h.update(b[ident])
   h.update(b']')
 h.update(b'}')
 return 'sha256:'+h.hexdigest()
for r in sorted(rs,key=lambda x:x['countryId']):
 assert r['worldId']==a['worldId'] and r['seedId']==a['seedId'] and r['parentSeedFingerprint']==p['fingerprint']
 assert r['rentPaidAtOpening']=='0' and r['rentAccruedAtOpening']=='0' and r['newLegalClaims'] is False
 assert r['fingerprint']=='sha256:'+H('SHA-256\n'+C({k:v for k,v in r.items() if k!='fingerprint'}))
 s=ss[r['supplementalSourceId']];o=json.loads(s['canonicalPayload']);b=sb[r['reclassificationBatchId']]
 assert s['sourceVersion']=='POSTWAR_BENEFICIAL_HOUSING_V1' and s['payloadHash']=='sha256:'+H('SHA-256\n{"payload":'+s['canonicalPayload']+'}')
 assert o['parentSeedFingerprint']==p['fingerprint'] and o['countryId']==r['countryId'] and all(o[k]==r[k] for k in ['leases','groups','subaccounts']) and b['sourceId']==s['sourceId']
 assert s['sourceId'] not in ps and b['batchId'] not in pb
 assert r['childSeedFingerprint']==country_child_fingerprint(s['sourceId'],b['batchId'])
 out.append([r['countryId'],r['fingerprint'],s['sourceId'],s['payloadHash'],b['batchId'],H(C(r))])
assert len({x[2] for x in out})==len({x[4] for x in out})==70
bundle=C({'schemaVersion':'postwar-beneficial-housing-rent-source-v1','worldId':a['worldId'],'seedId':a['seedId'],'seedFingerprint':a['fingerprint'],'parentSeedFingerprint':p['fingerprint'],'receipts':sorted(rs,key=lambda x:x['countryId'])})
assert H(bundle)=='2bb1999d9c2f67277d0252237887a73227fc60909d2883d2eb642e6811c7bf02' and H(C(out))=='03ca2ac49c6021837159fb4fb8a01e26f61e1b24babf623e78cf70a64c26e14a'
assert len(bundle.encode())==645032 and sum(len(r['leases']) for r in rs)==244 and sum(len(r['groups']) for r in rs)==sum(len(r['subaccounts']) for r in rs)==488
print(json.dumps({'openingOriginals':opening_scope,'parentFileBytes':len(parent),'parentFileSha256':H(parent),'parentFingerprint':p['fingerprint'],'childFileSha256':H(child),'receiptFileBytes':len(raw),'receiptFileSha256':H(raw),'countries':len(out),'uniqueSupplementalSources':len({x[2] for x in out}),'actualReclassificationBatches':len({x[4] for x in out}),'leases':sum(len(r['leases']) for r in rs),'groupCount':sum(len(r['groups']) for r in rs),'subaccounts':sum(len(r['subaccounts']) for r in rs),'bundleBytes':len(bundle.encode()),'bundleSha256':H(bundle),'scopeTupleSha256':H(C(out)),'maxReceiptCanonicalBytes':max(len(C(r).encode()) for r in rs),'zeroOpeningRentAll':True},indent=2))
payload=C({'classification':'REVIEW_ONLY_NOT_EXECUTABLE','scopeTuples':out,'scopeTupleSha256':H(C(out)),'bundleSha256':H(bundle),'bundleBytes':len(bundle.encode())}).encode()
fd=os.open(args.output,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
with os.fdopen(fd,'wb') as file:file.write(payload)

# Optional local/native disposable test inputs. The protected publisher may
# separately review the one-row 27 KiB manifest; this script never connects
# to a DB or treats the archived receipt bundle as operational authorization.
if args.manifest_output is not None:
 m=dict(world_id=a['worldId'],seed_id=a['seedId'],seed_fingerprint=a['fingerprint'],parent_seed_fingerprint=p['fingerprint'],canonical_seed_sha256=H(C({k:v for k,v in a.items() if k!='fingerprint'})),source_native_run_id=51081383307,source_authorization_sha256='4577973b3cfcaf9b1337a0ff935418d4aaaffbc07707fab71356d40a235c7a0f',source_release_sha256='175fb405e6c05953dae9859b301db8efa047a179c2660cf005ab5f0a984c05bd',archive_sha256='2101f72431484957742d087070dd434b8c78c09ff994e723ca7e61e6ec52ad72',bundle_sha256=H(bundle),bundle_bytes=len(bundle.encode()),scope_tuple_sha256=H(C(out)),scope_tuples=out)
 m['manifest_sha256']=H(C(m))
 assert m['manifest_sha256']=='b2c983dc57e81f06cb554bf728e807e3852b59b4cc3278def8842ee28863faf5' and len(C(m).encode())==27377
 for dest,data in [(args.bundle_output,bundle),(args.manifest_output,C(m))]:
  fd=os.open(dest,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
  with os.fdopen(fd,'wb') as file:file.write(data.encode())
 print(json.dumps(dict(compactManifestBytes=len(C(m).encode()),compactManifestSha256=m['manifest_sha256']),indent=2))
