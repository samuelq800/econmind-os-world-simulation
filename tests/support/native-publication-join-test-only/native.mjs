// TEST_ONLY. The original outer publisher and measured function body are exact.
// Only synthetic family providers, head and durable document rows live in this fresh cluster.
// No H145 worker, command receipt, official installer, production authority or capacity claim.
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,statSync} from 'node:fs';
import pg from 'pg';
import {stock,candidate,parseNotice,sha,facts} from './generate.mjs';
import {joinPublicationPhases} from './publication-boundary.mjs';

const work=process.cwd(), action=process.argv[2];
assert.equal(process.argv.length,3);
assert(['setup','publish','verify-restart'].includes(action));
assert(/^\/tmp\/world-join\.[a-zA-Z0-9]{8}$/.test(work) && process.env.HOME===work);
assert.equal(statSync(work).mode&0o777,0o700);
assert.equal(statSync(work).uid,process.getuid());
assert(process.getuid()!==0 && statSync('.s.PGSQL.5432').isSocket());
assert.equal(process.version,'v24.20.0');
assert.equal(sha(readFileSync('package-lock.json')),'f4821d45da8a4524a6fc615277fcb8519b9635a261dd9e90e3399352ccff7f2e');
const versions=Object.fromEntries(['pg','pg-protocol','pg-connection-string','pg-pool'].map(name=>
  [name,JSON.parse(readFileSync('node_modules/'+name+'/package.json','utf8')).version]));
assert.deepEqual(versions,{'pg':'8.16.3','pg-protocol':'1.16.0','pg-connection-string':'2.14.0','pg-pool':'3.14.0'});
assert.equal(facts.before,'aa761dfa492e2c37b0ce17faabdc2fdf0783b3c73e875d240ea3f7dc86303a46');
assert.equal(facts.after,'8ca0279049f2d95b0742d0bfb7595fe988b9d69f388e4b78b03bf593a76279ba');
const owner='world_v2_postwar_projection_owner',publisher='world_v2_postwar_projection_publisher';
const reader='world_v2_postwar_projection_reader', writer='synthetic_bundle_login';
const aliases=[['captain','CAPTAIN',1],['financial','FINANCIAL',10],['social','SOCIAL',2],['trade','TRADE',2],['industry_labour','INDUSTRY',1]];
const countries=['CP01','CP02','CP10'], id='B-H138-E412';
const data=countries.map(countryId=>({countryId,captain:'captain',financial:'financial',social:'social',trade:'trade',industry:'industry'}));
const reference=countries.flatMap(c=>aliases.flatMap(([,k,n])=>Array.from({length:n},(_,i)=>{
  const ref=c+':'+k+':'+(i+1);
  return {publication_kind:k,country_id:c,world_version:'138',event_sequence:'412',document_ref:ref,source_version:'sha256:'+sha(ref)};
})));
const expectedTrace=[['PREFIX',countries[0]],...countries.flatMap(c=>['LOCK',...aliases.map(x=>x[1])].map(stage=>[stage,c]))];
const canonical=xs=>sha(JSON.stringify(xs.map(x=>[x.publication_kind,x.country_id,x.world_version,x.event_sequence,x.document_ref,x.source_version])));
const bundle='select * from world_v2.publish_postwar_current_countries_bundle($1,$2::jsonb)';
const one=async(c,s,args=[])=>{const r=await c.query(s,args);assert.equal(r.rows.length,1);return r.rows[0];};
const emit=(k,obj)=>console.log(k,JSON.stringify(obj));
async function connect(user){
  const c=new pg.Client({host:work,port:5432,user,database:'postgres',ssl:false,connectionTimeoutMillis:3000});
  await c.connect();
  const g=await one(c,"select session_user as u, current_user as effective, current_setting('server_version_num') as v,current_setting('listen_addresses') as addr,inet_server_addr() is null and inet_client_addr() is null as local_only,current_setting('fsync') as fs,current_setting('synchronous_commit') as sync,current_setting('track_commit_timestamp') as track");
  assert.deepEqual(g,{u:user,effective:user,v:'160015',addr:'',local_only:true,fs:'on',sync:'on',track:'on'});
  return c;
}
async function setup(){
  const db=await connect('postgres');
  try{
    const fresh=await one(db,"select current_setting('data_directory') as d, to_regnamespace('world_v2') is null as empty");
    assert.deepEqual(fresh,{d:work+'/data',empty:true});
    const fields="publication_id text not null default 'B-H138-E412', tx text not null default pg_current_xact_id()::text, pid integer not null default pg_backend_pid(), ix bigint generated always as identity primary key";
    const name=n=>'publish_postwar_'+(n==='industry_labour'?'':'paged_')+n+'_current_from_verified';
    const providers=aliases.map(([f,k,n])=>[
      'create function world_v2.'+name(f)+'(text,text,text,world_v2.postwar_current_verified_prefix)',
      'returns table(world_version text,event_sequence text,document_ref text,source_version text)',
      'language plpgsql as $$begin',
      "if $3 is distinct from '"+k.toLowerCase()+"' then raise exception 'SYNTHETIC_ASSERTION_MISMATCH';end if;",
      "insert into world_v2.trace(stage,country) values('"+k+"',$2);",
      'return query insert into world_v2.doc as d(kind,country,v,e,ref,src)',
      "select '"+k+"',$2,$4.h,$4.e,r,'sha256:'||encode(sha256(convert_to(r,'UTF8')),'hex')",
      "from (select i,$2||':"+k+":'||i::text r from generate_series(1,"+n+") i) s order by i",
      'returning d.v,d.e,d.ref,d.src; end$$;'
    ].join('\n')).join('\n');
    const ddl=[
      'begin;',
      'revoke create,temporary on database postgres from public;',
      'create role '+owner+' nologin nosuperuser nobypassrls;',
      'create role '+publisher+' nologin nosuperuser nobypassrls;',
      'create role '+reader+' login nosuperuser noinherit nobypassrls;',
      'alter role '+reader+' set default_transaction_read_only=on;',
      'create role '+writer+' login nosuperuser noinherit nobypassrls in role '+publisher+';',
      'create schema world_v2 authorization '+owner+';',
      'set local role '+owner+';',
      'alter default privileges revoke execute on functions from public;',
      'grant usage on schema world_v2 to '+reader+','+publisher+';',
      'create table world_v2.trace('+fields+',stage text not null,country text not null);',
      'create table world_v2.doc('+fields+',kind text not null,country text not null,v text not null,e text not null,ref text unique not null,src text not null);',
      'grant select on world_v2.doc,world_v2.trace to '+reader+';',
      'create table world_v2.synth_head(w text primary key,h text not null,e text not null);',
      "insert into world_v2.synth_head values('LOCAL_SYNTH','138','412');",
      'create type world_v2.postwar_current_verified_prefix as(h text,e text);',
      'revoke all on type world_v2.postwar_current_verified_prefix from public;',
      'create function world_v2.postwar_paged_mixed_current_prefix(text,text) returns world_v2.postwar_current_verified_prefix',
      'language plpgsql as $$declare p world_v2.postwar_current_verified_prefix;begin',
      "insert into world_v2.trace(stage,country) values('PREFIX',$2);",
      'select h,e into strict p.h,p.e from world_v2.synth_head where w=$1 for share;return p;end$$;',
      'create function world_v2.lock_postwar_paged_current_publication(text,text) returns void language plpgsql as $$begin',
      "insert into world_v2.trace(stage,country) values('LOCK',$2);",
      "perform h from world_v2.synth_head where w=$1 for share; if not found then raise exception 'WRONG_SCOPE';end if;end$$;",
      providers,stock,
      'revoke all on function '+facts.function+' from public;',
      'grant execute on function '+facts.function+' to '+publisher+';'
    ].join('\n');
    await db.query(ddl);
    const inspect=async()=>one(db,"select to_jsonb(p)-'prosrc' as meta,prosrc from pg_proc p where oid=$1::regprocedure",[facts.function]);
    const before=await inspect();
    assert.equal(sha(before.prosrc),facts.before);
    // Only the component's diagnostic body is loaded, strictly in this empty synthetic namespace.
    await db.query(candidate);
    const after=await inspect();
    assert.equal(sha(after.prosrc),facts.after);
    assert.deepEqual(after.meta,before.meta);
    assert.equal(after.meta.prosecdef,true);
    await db.query('commit');
    emit('NATIVE_JOIN_SETUP',{scope:'SYNTHETIC_MAPPERS_ONLY',node:process.version,versions,pg:(await one(db,'show server_version')).server_version,
      before:facts.before,after:facts.after,metadataStable:true,unixOnly:true});
  }finally{await db.end();}
}

async function checkReader(c){
  const caps=await one(c,[
    "select current_setting('transaction_read_only') as ro,",
    "has_function_privilege(current_user,$1::regprocedure,'execute') as can_publish,",
    "pg_has_role(current_user,$2::name,'member') or pg_has_role(current_user,$3::name,'member') as mixed,",
    "has_schema_privilege('world_v2','create') as can_create,",
    "has_table_privilege('world_v2.doc','insert,update,delete,truncate') or",
    "has_table_privilege('world_v2.trace','insert,update,delete,truncate') as can_mutate,",
    "pg_postmaster_start_time()::text as boot, pg_backend_pid() as pid"
  ].join(' '),[facts.function,publisher,owner]);
  const {boot,pid,...privileges}=caps;
  assert.deepEqual(privileges,{ro:'on',can_publish:false,mixed:false,can_create:false,can_mutate:false});
  return {boot,pid};
}
async function empty(c){
  const x=await one(c,'select (select count(*)::int from world_v2.doc) as docs,(select count(*)::int from world_v2.trace) as calls');
  assert.deepEqual(x,{docs:0,calls:0});
  return x;
}
async function readback(c,tx,pid){
  await c.query('begin isolation level repeatable read read only');
  const {boot,pid:readerPid}=await checkReader(c);
  const meta='publication_id,tx,pid,xmin::text as xmin,pg_xact_commit_timestamp(xmin)::text as committed_at';
  const docs=(await c.query('select '+meta+',kind as publication_kind,country as country_id,v as world_version,e as event_sequence,ref as document_ref,src as source_version from world_v2.doc order by ix')).rows;
  const calls=(await c.query('select '+meta+',stage,country from world_v2.trace order by ix')).rows;
  assert.equal(docs.length,48);
  assert.equal(calls.length,19);
  assert.deepEqual(calls.map(x=>[x.stage,x.country]),expectedTrace);
  const commitUTC=docs[0].committed_at;
  assert(commitUTC && Number.isFinite(Date.parse(commitUTC)));
  const xmin=String(BigInt(tx)%4294967296n);
  for(const row of [...docs,...calls]){
    assert.equal(row.publication_id,id);assert.equal(row.tx,tx);assert.equal(row.pid,pid);
    assert.equal(row.xmin,xmin);assert.equal(row.committed_at,commitUTC);
  }
  assert.equal(canonical(docs),canonical(reference));
  await c.query('commit');
  return {boot,readerPid,record:{publication_id:id,tx,pid,commitUTC,docs:docs.length,
    calls:calls.length,docSha256:canonical(docs),traceSha256:sha(JSON.stringify(expectedTrace))}};
}
async function publish(){
  const w=await connect(writer), r=await connect(reader);
  try{
    const first=await checkReader(r);
    assert.notEqual(w.processID,first.pid);
    const initial=await empty(r);
    await w.query('begin isolation level repeatable read');
    await w.query('set local role '+publisher);
    const b=await one(w,[
      'select pg_current_xact_id()::text as tx,pg_backend_pid() as pid,',
      "current_setting('transaction_isolation') as isolation,session_user as login,current_user as effective,",
      "has_table_privilege('world_v2.doc','insert,update,delete,truncate') or",
      "has_table_privilege('world_v2.trace','insert,update,delete,truncate') as direct_write"
    ].join(' '));
    const {tx,pid,...cap}=b;
    assert.equal(pid,w.processID);
    assert.match(tx,/^[1-9][0-9]*$/);
    assert.deepEqual(cap,{isolation:'repeatable read',login:writer,effective:publisher,direct_write:false});
    // Narrow adapter for only the two genuine pg promises. No synthetic worker, IPC,
    // receipt, prior-head or settlement timestamps. Independent SQL proves persistence.
    const t={client:w}, ctx={head:138,pub:t}, tick=process.hrtime.bigint;
    const monitor=joinPublicationPhases({
      begin(stage){
        assert.equal(stage,t.sent===undefined?'bundle':'commit');
        if(stage==='bundle')t.sent=tick();else{assert(t.reply && !t.commit);t.commit=tick();}
        return [ctx,t,stage];
      },
      end(token,value,ok){
        const at=tick();
        if(!ok)return;
        assert.equal(token[1],t);
        if(token[2]==='bundle'){assert.equal(value.command,'SELECT');t.reply=at;}
        else{assert.equal(value.command,'COMMIT');t.ack=at;}
      }
    },parseNotice,tick);
    async function timed(stage,...args){
      const token=monitor.meter.begin(stage);
      let result;
      try{result=await w.query(...args);}
      catch(e){monitor.meter.end(token,undefined,false);throw e;}
      monitor.meter.end(token,result,true);
      return result;
    }
    const startUTC=new Date().toISOString();
    const selected=await timed('bundle',bundle,['LOCAL_SYNTH',JSON.stringify(data)]);
    assert.equal(selected.rowCount,48);assert.deepEqual(selected.rows,reference);
    // Deliberate cross-session probe. Its time is in the untimed result-to-COMMIT gap only.
    const beforeCommit=await empty(r);
    const command=await timed('commit','commit');
    const endUTC=new Date().toISOString();
    assert.equal(command.command,'COMMIT');
    const persisted=await readback(r,tx,pid);
    assert.equal(first.boot,persisted.boot);
    assert.equal(first.pid,persisted.readerPid);
    assert.equal(persisted.record.docSha256,canonical(selected.rows));
    // Existing meter transport layout, not an H145 run. Five unrelated columns remain null.
    const offsets=[t.sent,t.reply,t.commit,t.ack].map(v=>Number((v-t.sent)/1000n));
    const observed=monitor.report({scope:'TEST_ONLY_H145_COMMIT_VISIBILITY_NOT_CAPACITY',
      rows:[[ctx.head,null,null,null,null,null,...offsets]]});
    assert.equal(observed.status,'CORRELATED');
    assert.equal(observed.publications.length,1);
    const measured=observed.publications[0];
    assert.equal(measured.publication_id,persisted.record.publication_id);
    assert.equal(measured.server.familyCalls,15);
    assert.equal(measured.server.countries,3);
    assert.equal(measured.documents,48);
    writeFileSync('committed.json',JSON.stringify(persisted),{flag:'wx',mode:0o600});
    emit('NATIVE_JOIN_COMMITTED',{scope:'SINGLE_SYNTHETIC_DATABASE_PUBLICATION_NO_WORKER',startUTC,endUTC,
      observed:measured,initial,beforeCommit,afterCommit:persisted,independentReader:true,writerDirectDml:false,
      bundleCalls:1,publicationCommits:1,capacity:false});
  }finally{await Promise.all([w.end(),r.end()]);}
}
async function afterRestart(){
  const saved=JSON.parse(readFileSync('committed.json','utf8')), r=await connect(reader);
  try{
    const fresh=await readback(r,saved.record.tx,saved.record.pid);
    assert.notEqual(fresh.boot,saved.boot);
    assert.deepEqual(fresh.record,saved.record);
    emit('NATIVE_JOIN_RESTARTED',{...fresh,previousBoot:saved.boot,noRepublish:true,identical:true,
      commitsAfterRestart:0,notH145:true,capacity:false});
  }finally{await r.end();}
}
try{
  if(action==='setup')await setup();
  else if(action==='publish')await publish();
  else await afterRestart();
}catch(e){
  // No connection strings, raw data, SQL text, notices or credential material in logs.
  const at=String(e.stack).match(/native\.mjs:(\d+):(\d+)/);
  emit('NATIVE_JOIN_FAILED',{action,line:at?Number(at[1]):0,code:/^[0-9A-Z_]+$/.test(e.code||'')?e.code:'UNKNOWN'});
  process.exitCode=1;
}
