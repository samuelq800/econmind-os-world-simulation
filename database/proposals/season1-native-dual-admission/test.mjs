import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const root=resolve(import.meta.dirname,'../../..');
const {PGlite}=await import('@electric-sql/pglite');
const db=new PGlite();
const admin={query:(sql,args)=>args?db.query(sql,args):db.exec(sql).then(a=>a.at(-1))};
const sha=s=>createHash('sha256').update(s).digest('hex');
const sid='WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const seedid='SEED_POSTWAR_GCU_OPENING_20261029_V1';
const fp='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const canonical='{"replayBinding":{"modelVersion":"fixture"}}';
const raw=Array.from({length:70},(_,i)=>['countryAllocationAndSeats','facilityOperations','mineralExtraction','waterRights','gridAndPower','employmentAndWages','publicServiceAssets'].map(c=>JSON.stringify({recordId:'COUNTRY_'+String(i+1).padStart(2,'0')+':'+c}))).flat().join('\n')+'\n';
const uid1='11111111-1111-4111-8111-111111111111',uid2='22222222-2222-4222-8222-222222222222',uid3='33333333-3333-4333-8333-333333333333';
try{
 await admin.query("create role anon nologin;create role authenticated nologin;create role service_role nologin;create role authenticator login noinherit;grant authenticated to authenticator;create schema auth;create schema private;create schema storage;create table storage.objects(bucket_id text);alter table storage.objects enable row level security");
 for(const m of JSON.parse(await readFile(join(root,'database/migrations/manifest.json'),'utf8')).migrations) await admin.query(await readFile(join(root,m.path),'utf8'));
 for(const file of ['runtime-read-binding-storage.sql','runtime-admission-publication.sql','finance-budget-custody.sql','finance-budget-capacity-source.sql','social-operating-custody.sql','world-command-execution-registration.sql']) await admin.query(await readFile(join(root,'database/proposals',file),'utf8'));
 await admin.query(`
 create table public.profiles(dummy text);create table private.superme_platform_admins(dummy text);
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create function private.can_control_season1_world_launch(uuid)returns boolean language sql stable as $$select $1 in ('${uid1}'::uuid,'${uid2}'::uuid)$$;
 create function public.get_season1_world_launch_access()returns boolean language sql stable as $$select private.can_control_season1_world_launch(auth.uid())$$;
 alter table world_v2.runtime_opening_admission add constraint season1_block_admission_until_review check(world_id <> '${sid}');
 create table world_v2.opening_seed_simulation_source(world_id text primary key,seed_fingerprint text,authorization_reference text,
 release_manifest_sha256 text,authorization_manifest_sha256 text,target_sha256 text,native_run_id bigint,
 approval_actor_id bigint,reviewed_os_commit text,rows_jsonl text,written_at timestamptz default now());
 insert into world_v2.world_head(world_id,world_version,event_sequence)values('${sid}',0,0);
 `);
 await admin.query("insert into world_v2.opening_seed(world_id,seed_id,opening_world_version,replay_binding,canonical_payload,seed_fingerprint,bootstrapped_at_real)values($1,$2,0,'{\"modelVersion\":\"fixture\"}',$3,$4,now())",[sid,seedid,canonical,fp]);
 const target='e'.repeat(64);
 await admin.query("insert into world_v2.opening_seed_simulation_source(world_id,seed_fingerprint,authorization_reference,release_manifest_sha256,authorization_manifest_sha256,target_sha256,native_run_id,approval_actor_id,reviewed_os_commit,rows_jsonl)values($1,$2,'DUALADMIN_'||repeat('A',64),repeat('a',64),repeat('a',64),$3,1,258837680,repeat('b',40),$4)",[sid,fp,target,raw]);
 // Only isolated fixture changes data pins and accepts the owned Unix socket.
 // Production SQL was NOT modified, and no real authorization is claimed.
 const original=await readFile(join(import.meta.dirname,'install.sql'),'utf8');
 const fixture=original.replaceAll('fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',sha(canonical)).replaceAll('8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',sha(raw)).replace(/SELECT encode\(sha256\(convert_to\(jsonb_build_array\(system_identifier::text,current_database\(\),[\s\S]*?inet_server_addr\(\) IS NOT NULL;/, "SELECT repeat('e',64) INTO target;");
 await admin.query(fixture);console.log('INSTALL PASS (PGlite isolated fixture)');
 await assert.rejects(admin.query("select public.get_season1_opening_review()"),/ACTUAL_ADMIN_SESSION_REQUIRED/);
 await assert.rejects(admin.query("select world_v2.publish_season1_native_dual_admission()"),/TWO_ACTUAL_ADMIN_REVIEWS_REQUIRED/);
 const c=admin; await admin.query('set session authorization authenticator');
 try {
   await c.query('set role authenticated'); await c.query("select set_config('request.jwt.claim.sub',$1,false)",[uid3]);
   await assert.rejects(c.query('select public.get_season1_opening_review()'),/ACTUAL_ADMIN_SESSION_REQUIRED/);
   await c.query("select set_config('request.jwt.claim.sub',$1,false)",[uid1]);
   const e=(await c.query('select public.get_season1_opening_review() e')).rows[0].e;
   assert.equal(e.evidence.records.length,490);
   await assert.rejects(c.query("select public.confirm_season1_opening_review($1)",['0'.repeat(64)]),/REVIEW_DIGEST_CHANGED/);
   await c.query("select public.confirm_season1_opening_review($1)",[e.evidenceSha256]);
   await c.query("select public.confirm_season1_opening_review($1)",[e.evidenceSha256]);
   await admin.query('reset role'); await admin.query('set session authorization postgres'); await assert.rejects(admin.query('select world_v2.publish_season1_native_dual_admission()'),/TWO_ACTUAL_ADMIN_REVIEWS_REQUIRED/); await admin.query('set session authorization authenticator'); await admin.query('set role authenticated');
   await c.query("select set_config('request.jwt.claim.sub',$1,false)",[uid2]);
   await c.query("select public.confirm_season1_opening_review($1)",[e.evidenceSha256]);
   await admin.query('reset role'); await admin.query('set session authorization postgres'); const ref=(await admin.query('select world_v2.publish_season1_native_dual_admission() ref')).rows[0].ref;
   assert.match(ref,/^ADMISSION_[A-F0-9]{64}$/);
   const {rows}=await admin.query("select a.authorization_kind,p.authorization_kind permit_kind,p.signature_base64url,p.caller_session_role,(select count(*)::int from world_v2.season1_admission_operator_review) reviews,(select count(*)::int from world_v2.command_submission) commands,(select count(*)::int from world_v2.world_writer_lease) leases from world_v2.runtime_opening_admission a join world_v2.runtime_admission_publication_permit p on a.admission_ref='ADMISSION_'||upper(p.authorization_sha256)");
   assert.deepEqual(rows,[{authorization_kind:'DUAL_ADMIN_NATIVE',permit_kind:'DUAL_ADMIN_NATIVE',signature_base64url:null,caller_session_role:null,reviews:2,commands:0,leases:0}]);
   await assert.rejects(admin.query('select world_v2.publish_season1_native_dual_admission()'),/RECONCILE/);
   console.log('NATIVE DUAL ADMISSION PASS: actual DB role separation, bad digest denial, one reviewer denial, exact two distinct fixture reviewers, typed permit, no commands or lease, duplicate deny');
 } finally{await admin.query('reset role'); await admin.query('set session authorization postgres')}
}finally{await db.close()}
