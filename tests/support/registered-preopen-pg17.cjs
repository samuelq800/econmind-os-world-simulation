const {Client}=require('../../apps/world-api/node_modules/pg')
const fs=require('node:fs')
const cp=require('node:child_process')
const assert=require('node:assert/strict')
const path=require('node:path')
const root=path.resolve(__dirname,'../..')
const world='WORLD_POSTWAR_GCU_OPENING_20261029_V1',seed='SEED_POSTWAR_GCU_OPENING_20261029_V1',fp='sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a'
const data=fs.readFileSync(process.env.PREOPEN_FIXTURE_JSONL,'utf8')
const host='127.0.0.1',port=Number(process.env.FIXTURE_PORT)
const password='isolated-fixture-password-lease-only'
const c=(user)=>new Client({host,port,database:'postgres',user,password,statement_timeout:10000})
const src=(id)=>fs.readFileSync(path.join(root,'database/migrations/artifacts',id),'utf8')
const qq=(s)=>"'"+s.replaceAll("'","''")+"'"
const hex='a'.repeat(64),auth='b'.repeat(64),batch='DUALADMIN_'+auth.toUpperCase(),admission='ADMISSION_'+hex.toUpperCase()
const conf={w:'world_v2_preopen_writer',r:'world_v2_preopen_release',f:'world_v2_preopen_fact',s:'world_v2_preopen_state'}
const migration=fs.readFileSync(path.join(root,'database/proposals/preopen-owner/registered-preopen.sql'),'utf8')
;(async()=>{
  const superuser=c('postgres');await superuser.connect()
  const check=(await superuser.query("select current_setting('cluster_name') as cluster, current_database() as db, inet_server_addr()::text as host")).rows[0];
  if(check.cluster!=='econmind_preopen_disposable_fixture' || check.db!=='postgres' || check.host!=='127.0.0.1'){await superuser.end();throw Error('DISPOSABLE_PREOPEN_FIXTURE_REQUIRED');}
  let all=[superuser],admin=superuser;
  if(process.env.NON_SUPER_INSTALLER==='1') {
    await superuser.query("create role fixture_installer login createrole bypassrls password '"+password+"'; grant create on database postgres to fixture_installer; grant pg_read_all_stats to fixture_installer; grant execute on function pg_control_system() to fixture_installer")
    admin=c('fixture_installer');await admin.connect();all.push(admin)
  }
  try{
    assert.match((await admin.query('select version()')).rows[0].version,/PostgreSQL 17\./)
    await admin.query(`
create schema world_v2;
create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable' using errcode='55000'; end$$;
create table world_v2.runtime_read_seat(world_id text);
create table world_v2.command_submission(world_id text);
create table world_v2.authoritative_event(world_id text);
create table world_v2.world_command_execution_registration(world_id text);
create table world_v2.opening_seed(world_id text,seed_fingerprint text,seed_id text,opening_world_version bigint);
create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_reference text,release_manifest_sha256 text,authorization_manifest_sha256 text,target_sha256 text,native_run_id bigint,approval_actor_id bigint,rows_jsonl text);
create table world_v2.runtime_opening_admission(world_id text,admission_ref text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
create table world_v2.runtime_admission_publication_revocation(authorization_id text);
create table world_v2.finance_budget_capacity_original(world_id text,country_id text,capacity_ref text,seed_fingerprint text,admission_ref text,source_sha256 text);
create table world_v2.finance_budget_capacity_revocation(capacity_ref text);
${src('0005_world_v2_writer_lease_fencing.sql')}
${src('0006_world_v2_writer_lease_lineage_guard.sql')}
insert into world_v2.world_head values(${qq(world)},0,0);
insert into world_v2.opening_seed values(${qq(world)},${qq(fp)},${qq(seed)},0);
insert into world_v2.runtime_opening_admission values(${qq(world)},${qq(admission)},${qq(seed)},${qq(fp)},'MODEL_FIXTURE','REPLAY_FIXTURE',clock_timestamp());
insert into world_v2.runtime_admission_publication_permit values('TEST_ONLY_ID',${qq(hex)},${qq(world)},${qq(seed)},${qq(fp)},'MODEL_FIXTURE','REPLAY_FIXTURE',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour');
insert into world_v2.finance_budget_capacity_original select ${qq(world)},'COUNTRY_'||lpad(i::text,2,'0'),'TEST_CAPACITY_'||i,${qq(fp)},${qq(admission)},encode(sha256(convert_to(i::text,'UTF8')),'hex') from generate_series(1,70) i;
`)
    const t=(await admin.query(`select encode(sha256(convert_to(jsonb_build_array(system_identifier::text,current_database(),(select oid::text from pg_database where datname=current_database()))::text,'UTF8')),'hex') target from pg_control_system()`)).rows[0].target
    await admin.query('insert into world_v2.opening_seed_simulation_source values ($1,$2,$3,$4,$5,$6,1001,258837680,$7)',[world,fp,batch,hex,auth,t,data])
    await admin.query(migration)
    for(const n of Object.values(conf)) await superuser.query('alter role '+n+' login password '+qq(password))
    const writer=c(conf.w),release=c(conf.r),fact=c(conf.f),state=c(conf.s);all.push(writer,release,fact,state)
    await Promise.all([writer,release,fact,state].map(x=>x.connect()))
    const ident=(await writer.query("select pg_backend_pid() pid,pg_postmaster_start_time()::text started,backend_start::text backend,usesysid::text oid,system_user auth from pg_stat_activity where pid=pg_backend_pid()")).rows[0]
    assert.equal(ident.auth,'scram-sha-256:'+conf.w)
    const witness=(await admin.query(`select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(line::json->>'recordId',encode(sha256(convert_to(line,'UTF8')),'hex')) order by n)::text,'UTF8')),'hex') digest from world_v2.opening_seed_simulation_source s cross join lateral string_to_table(left(s.rows_jsonl,-1),E'\\n') with ordinality as records(line,n)`)).rows[0].digest
    const cap=(await admin.query(`select encode(sha256(convert_to(jsonb_agg(jsonb_build_array(country_id,source_sha256) order by country_id)::text,'UTF8')),'hex') digest from world_v2.finance_budget_capacity_original`)).rows[0].digest
    const params=[world,'TEST_ONLY_REG','TEST_HOLDER',batch,admission,cap,t,hex,witness,hex,ident.oid,ident.pid,ident.started,ident.backend]
    await admin.query(`insert into world_v2.preopen_ticket (world_id,registration_ref,holder_id,batch_id,admission_ref,capacity_binding_sha256,target_sha256,release_sha256,witness_sha256,instance_sha256,login_oid,session_pid,server_start,backend_start,revision,ttl_ms,valid_from,valid_until) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,7,30000,clock_timestamp()-interval '1 min',clock_timestamp()+interval '1 hour')`,params)
    await assert.rejects(writer.query('select * from world_v2.preopen_ticket'),{code:'42501'})
    await assert.rejects(writer.query('select world_v2.register_preopen($1,$2)',[world,'TEST_ONLY_REG']),{code:'42501'})
    await release.query('select world_v2.register_preopen($1,$2)',[world,'TEST_ONLY_REG'])
    const queryf='select * from world_v2.read_preopen_fact($1)',querys='select * from world_v2.read_preopen_current($1)'
    const read=async()=>[(await fact.query(queryf,[world])).rows[0],(await state.query(querys,[world])).rows[0]]
    let [f,s]=await read();assert.equal(f.ordinal,'1');assert.equal(s.revoked,false);assert.equal(f.expiry,s.expiry)
    await new Promise(r=>setTimeout(r,50))
    const extend='select world_v2.extend_preopen_held($1,$2,$3,$4,$5,$6,$7,$8)'
    const args=[world,f.holder_id,f.registration_ref,f.revision,'2',f.acquired,f.renewed,f.expiry]
    await writer.query(extend,args)
    let [next,snext]=await read();assert.equal(next.ordinal,'2');assert.equal(next.expiry,snext.expiry);assert(Date.parse(next.expiry)>Date.parse(f.expiry));assert.equal(next.acquired,f.acquired)
    await assert.rejects(writer.query(extend,args),{code:'55000'})
    await assert.rejects(release.query('select world_v2.register_preopen($1,$2)',[world,'TEST_ONLY_REG']),{code:'23505'})
    await release.query('select world_v2.revoke_preopen($1,$2,$3)',[world,'TEST_ONLY_REG','TEST_ONLY'])
    const [fr,sr]=await read();assert.equal(sr.revoked,true);assert.equal(fr.ordinal,'2')
    await assert.rejects(writer.query(extend,[world,next.holder_id,next.registration_ref,next.revision,'3',next.acquired,next.renewed,next.expiry]),{code:'42501'})
    const head=(await admin.query('select world_version,event_sequence from world_v2.world_head')).rows[0];assert.deepEqual(head,{world_version:'0',event_sequence:'0'})
    const role=(await admin.query("select count(*)::int n from pg_auth_members where roleid='world_v2_preopen_owner'::regrole or member='world_v2_preopen_owner'::regrole")).rows[0];assert.equal(role.n,0)
    console.log('PASS: PG17 SCRAM roles, admission/capacity joined, real 490 JSONL, first lease, independent readers, renew same holder/fence, replay refused, revoke stopped renew, H0 unchanged, no owner memberships')
  }finally{await Promise.allSettled(all.map(x=>x.end()))}
})().catch(e=>{console.error(e.message,e.code,e.where,e.position);process.exitCode=1})
