import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderSocialMatchDayZeroDrainReview } from '../../database/proposals/helpers/render-social-match-day-zero-drain-review.mjs';
const H = (x) => createHash('sha256').update(x).digest('hex');
const sourceUrl = new URL(
  './test-social-match-day-zero-capture-review.mjs',
  import.meta.url,
);
const dir = new URL(
  '../../database/proposals/continuous-owner/',
  import.meta.url,
);
const source = readFileSync(sourceUrl, 'utf8');
assert.equal(
  H(source),
  '1f36bf75751bef1e6318a423593240894aa1990fb4718dcb0ec2fd09b849da4f',
);
const wage = readFileSync(
  new URL('industry-wage-drain-review.sql', dir),
  'utf8',
);
const capture = readFileSync(
  new URL('social-match-day-zero-capture-review.sql', dir),
  'utf8',
);
const review = renderSocialMatchDayZeroDrainReview(wage, capture);
assert.equal(
  review.sha256,
  'ccfba488133628a402da093c8ff7435732c61eabf55895e3e13826bacb67009e',
);
assert.equal(
  review.sql,
  readFileSync(new URL('social-match-day-zero-drain-review.sql', dir), 'utf8'),
);
assert.throws(
  () => renderSocialMatchDayZeroDrainReview(wage + ' ', capture),
  /EXACT_ORIGINAL_BYTES_REQUIRED/,
);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_DRAIN_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(review.sql.split(sentinel).length, 2);
const marker = '} finally {\n  await db.close();';
assert.equal(source.split(marker).length, 2);
const setup = `
CREATE TABLE private.season1_runtime_schedule_fact(world_id text,revision bigint,start_receipt_id text,predecessor_sha256 text,observed_at timestamptz,sim_time bigint,scheduler_sha256 text,schedule_command_id text,fact_original text,fact_sha256 text,PRIMARY KEY(world_id,revision),UNIQUE(world_id,schedule_command_id));
CREATE TABLE private.season1_runtime_clock_head(world_id text PRIMARY KEY,start_receipt_id text,revision bigint,observed_at timestamptz,sim_time bigint,scheduler_bytes text,scheduler_sha256 text,fact_sha256 text);
CREATE FUNCTION private.continuous_industry_due_source(text,jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT NULL::jsonb$$;
CREATE FUNCTION private.continuous_industry_wage_due_source(text,jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT NULL::jsonb$$;
CREATE OR REPLACE FUNCTION private.season1_runtime_clock_current(p_world text) RETURNS jsonb LANGUAGE sql VOLATILE AS $$SELECT jsonb_build_object('startReceiptId',start_receipt_id,'revision',revision::text,'observedAt',to_char(observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'simTime',sim_time::text,'schedulerBytes',scheduler_bytes,'schedulerSha256',scheduler_sha256,'factSha256',fact_sha256) from private.season1_runtime_clock_head WHERE world_id=$1$$;
`;
const oldReg = wage.match(
  /create or replace function world_v2\.register_next_continuous_industry_schedule\([\s\S]*?\nend \$fn\$;/iu,
)?.[0];
assert.ok(oldReg);
const body = `
await db.exec(${JSON.stringify(setup)});
const scheduler='{"scheduledEvents":[]}';const fact='e'.repeat(64);
await db.query("insert into private.season1_runtime_clock_head values($1,'START',0,'2026-01-01T00:01Z',60000,$2,$3,$4)",[world,scheduler,hash(scheduler),fact]);
await db.exec(${JSON.stringify(oldReg)});
await assert.rejects(db.exec(${JSON.stringify(review.sql)}),/CONTINUOUS_SOCIAL_DAY_ZERO_DRAIN_REVIEW_ONLY_UNBOUND/);await db.exec('ROLLBACK');
await db.exec(${JSON.stringify(review.sql.replace(sentinel, ''))});
const drain=async(rev='0',f=fact)=>(await db.query("select world_v2.register_next_continuous_industry_schedule($1,'REG',$2::bigint,$3) r",[world,rev,f])).rows[0].r;
const due=async(rev,f)=>(await db.query("select world_v2.read_continuous_social_match_day_zero_due_source($1,'REG',$2::bigint,$3) r",[world,rev,f])).rows[0].r;
await assert.rejects(drain('1'),/CONTINUOUS_SCHEDULE_CHECKPOINT_CHANGED/);
const intent=(await rows("select event_original from private.season1_runtime_schedule_intent"))[0].event_original;
await db.exec("UPDATE private.season1_runtime_schedule_intent SET event_original=jsonb_set(event_original,'{dueSimTime}','59999'::jsonb)");
await assert.rejects(drain(),/CONTINUOUS_SCHEDULE_RECEIPT_ORIGINAL_REQUIRED|CONTINUOUS_SCHEDULE_LATE_OR_CONFLICT/);
await db.query("UPDATE private.season1_runtime_schedule_intent SET event_original=$1::jsonb",[JSON.stringify(intent)]);
const result=await drain();assert.equal(result.state,'REGISTERED');assert.deepEqual(result.event,intent);assert.equal(result.checkpoint.revision,'1');assert.equal(result.checkpoint.simTime,'60000');assert.equal(result.checkpoint.startReceiptId,'START');assert.equal(result.checkpoint.schedulerSha256,hash(result.checkpoint.schedulerBytes));assert.deepEqual(JSON.parse(result.checkpoint.schedulerBytes).scheduledEvents,[intent]);
assert.equal((await drain('1',result.checkpoint.factSha256)).state,'CURRENT');
let readback=await due('1',result.checkpoint.factSha256);assert.equal(readback.planCommandId,'PLAN_A');assert.equal(readback.dueSimTime,'60000');
await assert.rejects(due('1','0'.repeat(64)),/CURRENT_OWNER_REQUIRED/);
await db.exec("UPDATE private.season1_runtime_clock_head SET sim_time=86400000");
await assert.rejects(due('1',result.checkpoint.factSha256),/DUE_PLAN_SCOPE_CHANGED/);
assert.equal((await rows('select count(*) n from private.season1_runtime_schedule_fact'))[0].n.toString(),'1');
assert.equal((await rows("select has_function_privilege('authenticated','world_v2.read_continuous_social_match_day_zero_due_source(text,text,bigint,text)','EXECUTE') ok"))[0].ok,false);
console.log('CONTINUOUS_SOCIAL_DAY_ZERO_DRAIN_EXACT_RECEIPT_CAS_READBACK_PASS',native?'PG17':'PGLITE');
`;
const tmp = new URL(
  './social-match-day-zero-drain-disposable-fixture.mjs',
  import.meta.url,
);
writeFileSync(
  tmp,
  source.replace(marker, () => body + '\n' + marker),
  { flag: 'wx', mode: 0o600 },
);
try {
  const out = execFileSync(process.execPath, [fileURLToPath(tmp)], {
    encoding: 'utf8',
    env: process.env,
    timeout: 90000,
  });
  assert.match(
    out,
    /CONTINUOUS_SOCIAL_DAY_ZERO_DRAIN_EXACT_RECEIPT_CAS_READBACK_PASS/,
  );
  console.log(out);
} finally {
  unlinkSync(tmp);
}
