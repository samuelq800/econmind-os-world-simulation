import {readFileSync} from 'node:fs';import test from 'node:test';import assert from 'node:assert/strict';
import {reviewIndustryFoundation} from './industry-foundation-source-review.mjs';
const names={firstday:'postwar-industry-first-day-source.sql',custody:'postwar-industry-work-custody.sql',publication:'postwar-industry-work-publication.sql',fence:'postwar-source-revocation-fence.sql'};
const root=new URL('../../../database/proposals/',import.meta.url);
const src=Object.fromEntries(Object.entries(names).map(([k,v])=>[k,readFileSync(new URL(v,root),'utf8')]));
test('exact original source, revocation fence last and no install/start authority',()=>{
 const p=reviewIndustryFoundation(src);
 assert.deepEqual(p.sequence,['firstday','custody','publication','fence']);assert.equal(p.tables.length,4);assert.equal(p.functions.length,12);
 for(const k of ['canInstall','canPublish','canCreateRole','canStart'])assert.equal(p[k],false);
 for(const k of Object.keys(src))assert.throws(()=>reviewIndustryFoundation({...src,[k]:src[k]+' '}),/EXACT_SOURCE_DIGEST/);
 assert.match(p.preflight,/READ ONLY/);assert.doesNotMatch(p.preflight,/CREATE ROLE|CREATE TABLE|INSERT INTO/i);
});
