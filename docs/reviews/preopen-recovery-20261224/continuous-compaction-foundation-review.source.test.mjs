import{readFileSync}from'node:fs';import test from'node:test';import assert from'node:assert/strict';
import{reviewCompactionFoundation}from'./continuous-compaction-foundation-review.mjs';
import{resolve}from'node:path';
const root=process.env.COMPACTION_FIXTURE_DIR;if(!root)throw Error('EXACT_REVIEW_FIXTURE_DIR_REQUIRED');
const read=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,readFileSync(resolve(root,v),'utf8')]));
const f=read({clock:'season1-runtime-clock-start.sql',owner:'registered-continuous-owner.sql',callback:'continuous-epoch-start-receipt-review.sql',clockHead:'season1-runtime-clock-continuous.sql',host:'registered-host-attestation.sql',due:'registered-due-receipt.sql',domain:'registered-domain-coverage.sql',schedule:'industry-schedule-registration.sql'});
const c=read({sql:'completed-schedule-compaction-review.sql',consumer:'registered-continuous-schedule-compaction-review.ts',clock:'registered-continuous-clock.ts'});
test('exact 17/27 foundation plus separate guarded compaction becomes 19/29, with two explicit replacements',()=>{
 const p=reviewCompactionFoundation(f,c);assert.equal(p.tables.length,19);assert.equal(Object.keys(p.functions).length,29);assert.deepEqual(p.replaced,['private.season1_runtime_clock_current(text)','world_v2.register_next_continuous_industry_schedule(text,text,bigint,text)']);assert.equal(p.canInstall,false);assert.equal(p.canStart,false);assert.equal(p.canCompact,false);
 for(const k of Object.keys(c))assert.throws(()=>reviewCompactionFoundation(f,{...c,[k]:c[k]+' '}),/EXACT_COMPACTION_SOURCE_REQUIRED/);assert.match(p.postflight,/READ ONLY/);assert.doesNotMatch(p.postflight,/CREATE TABLE|INSERT INTO/i);
});
