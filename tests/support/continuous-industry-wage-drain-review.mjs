/** Disposable composition test. Reuse exact tested source and capture
 * fixture, with synthetic registration/clock identity only. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderWageDrainReview } from '../../database/proposals/helpers/render-continuous-wage-drain-review.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const captureUrl = new URL(
  './industry-wage-schedule-capture-review.mjs',
  import.meta.url,
);
const capture = readFileSync(captureUrl, 'utf8');
assert.equal(
  sha(capture),
  'adc9e3b238697f018464f8b6715ca2249faa2e8a0ebc501cff26185418c21a54',
);
const dir = new URL(
  '../../database/proposals/continuous-owner/',
  import.meta.url,
);
const schedule = readFileSync(
    new URL('industry-schedule-registration.sql', dir),
    'utf8',
  ),
  link = readFileSync(
    new URL('industry-due-publication-link.sql', dir),
    'utf8',
  );
const review = renderWageDrainReview(schedule, link);
assert.equal(
  review.sha256,
  'ffdc790176d2c264bbe8444c56c0141302cda43b82b76680f344337c77453187',
);
assert.equal(
  review.sql,
  readFileSync(new URL('industry-wage-drain-review.sql', dir), 'utf8'),
);
assert.throws(
  () => renderWageDrainReview(schedule + ' ', link),
  /EXACT_ORIGINAL_BYTES/,
);
const get = (s, n) =>
  s.match(
    new RegExp(
      'create function world_v2\\.' + n + '\\([\\s\\S]*?\\nend \\$fn\\$;',
      'iu',
    ),
  )[0];
const originalFuncs =
  get(schedule, 'register_next_continuous_industry_schedule') +
  '\n' +
  get(link, 'stage_continuous_due_intent');
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_WAGE_DRAIN_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(review.sql.split(sentinel).length, 2);
const originalCaptureMarker =
  " console.log('CONTINUOUS_WAGE_CAPTURE_ATOMIC_INTENT_FIXTURE_PASS',native?'PG17':'PGLITE');";
assert.equal(capture.split(originalCaptureMarker).length, 2);
const fixtureSetup = `
CREATE TABLE private.season1_runtime_schedule_fact(world_id text,revision bigint,start_receipt_id text,predecessor_sha256 text,observed_at timestamptz,sim_time bigint,scheduler_sha256 text,schedule_command_id text,fact_original text,fact_sha256 text,PRIMARY KEY(world_id,revision),UNIQUE(world_id,schedule_command_id));
CREATE TABLE private.season1_runtime_clock_head(world_id text PRIMARY KEY,start_receipt_id text,revision bigint,observed_at timestamptz,sim_time bigint,scheduler_bytes text,scheduler_sha256 text,fact_sha256 text);
CREATE TABLE world_v2.postwar_industry_work_publication(world_id text,schedule_command_id text,command_id text,source_ref text,rule_version text,command_fingerprint text);
CREATE FUNCTION private.continuous_industry_due_source(text,jsonb) RETURNS jsonb LANGUAGE sql AS $$SELECT NULL::jsonb$$;
CREATE OR REPLACE FUNCTION private.season1_continuous_owner(text,text,text,boolean) RETURNS jsonb LANGUAGE sql AS $$SELECT CASE WHEN current_setting('fixture.owner_ok',true)='yes' THEN jsonb_build_object('mode','RUNNING','startReceiptId','START_1') ELSE NULL END$$;
CREATE OR REPLACE FUNCTION private.season1_runtime_clock_current(text) RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('startReceiptId',start_receipt_id,'revision',revision::text,'observedAt',to_char(observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'simTime',sim_time::text,'schedulerBytes',scheduler_bytes,'schedulerSha256',scheduler_sha256,'factSha256',fact_sha256) from private.season1_runtime_clock_head WHERE world_id=$1$$;
`;
const testCode = `
 await db.exec(${JSON.stringify(fixtureSetup)});
 await db.query("INSERT INTO private.season1_continuous_control VALUES ($1,'REG_1','START_1',NULL)",[w]);
 const scheduler='{"scheduledEvents":[]}';const fact='e'.repeat(64);
 await db.query("INSERT INTO private.season1_runtime_clock_head VALUES ($1,'START_1',0,'2026-01-01T00:01Z',60000,$2,$3,$4)",[w,scheduler,H(scheduler),fact]);
 await reset();await receipt();assert.equal(await count(),1);
 await db.exec(${JSON.stringify(originalFuncs)});
 await assert.rejects(db.exec(${JSON.stringify(review.sql)}),/CONTINUOUS_WAGE_DRAIN_REVIEW_ONLY_UNBOUND/);await db.exec('ROLLBACK');
 await db.exec(${JSON.stringify(review.sql.replace(sentinel, ''))});
 const call=async(rev='0',f=fact)=>(await db.query("select world_v2.register_next_continuous_industry_schedule($1,'REG_1',$2::bigint,$3) r",[w,rev,f])).rows[0].r;
 await assert.rejects(call('1'),/CONTINUOUS_SCHEDULE_CHECKPOINT_CHANGED/);
 await db.exec("UPDATE private.season1_runtime_schedule_intent SET event_original=jsonb_set(event_original,'{dueSimTime}','\\"59999\\"'::jsonb)");
 await assert.rejects(call(),/CONTINUOUS_SCHEDULE_RECEIPT_ORIGINAL_REQUIRED|CONTINUOUS_SCHEDULE_LATE_OR_CONFLICT/);
 await db.query("UPDATE private.season1_runtime_schedule_intent SET event_original=$1::jsonb",[JSON.stringify(event)]);
 const result=await call();assert.equal(result.state,'REGISTERED');assert.deepEqual(result.event,event);
 assert.equal(result.checkpoint.revision,'1');assert.equal(result.checkpoint.simTime,'60000');assert.equal(result.checkpoint.startReceiptId,'START_1');assert.equal(result.checkpoint.observedAt,'2026-01-01T00:01:00.000Z');assert.deepEqual(JSON.parse(result.checkpoint.schedulerBytes).scheduledEvents,[event]);assert.equal(result.checkpoint.schedulerSha256,H(result.checkpoint.schedulerBytes));
 assert.equal((await call('1',result.checkpoint.factSha256)).state,'CURRENT');
 const fresh=(await db.query("select world_v2.read_continuous_industry_wage_due_source($1,'REG_1',1,$2) s",[w,result.checkpoint.factSha256])).rows[0].s;assert.equal(fresh.expectedCommandId,command);
 const due=(await db.query("select encode(sha256(convert_to(jsonb_build_array('season1-due-v1',$1::text,'START_1',$2::jsonb-'status')::text,'UTF8')),'hex') k",[w,JSON.stringify(event)])).rows[0].k;
 const stage=async(k)=>(await db.query("select world_v2.stage_continuous_due_intent($1,'REG_1',$2,$3::jsonb,'START_1') s",[w,k,JSON.stringify(event)])).rows[0].s;
 assert.deepEqual(await stage(due),{dueKey:due,commandId:command,commandFingerprint:wageFP});
 await assert.rejects(stage('0'.repeat(64)),/INDUSTRY_DUE_CURRENT_OWNER_REQUIRED/);
 assert.equal(Number((await db.query("select count(*) n from private.season1_runtime_schedule_fact")).rows[0].n),1);
 assert.equal(Number((await db.query("select count(*) n from world_v2.postwar_industry_wage_publication")).rows[0].n),1);
 console.log('CONTINUOUS_WAGE_DRAIN_EXACT_RECEIPT_CURRENT_TIME_LINK_FIXTURE_PASS',native?'PG17':'PGLITE');
`;
const escaped = testCode
  .replaceAll('\\', '\\\\')
  .replaceAll('`', '\\`')
  .replaceAll('${', '\\${');
const transformed = capture.replace(
  originalCaptureMarker,
  () => originalCaptureMarker + '\n' + escaped,
);
const tmp = new URL(
  './industry-wage-drain-wrapper-disposable-fixture.mjs',
  import.meta.url,
);
writeFileSync(tmp, transformed, { flag: 'wx', mode: 0o600 });
try {
  const out = execFileSync(process.execPath, [fileURLToPath(tmp)], {
    encoding: 'utf8',
    env: process.env,
    timeout: 90000,
  });
  assert.match(
    out,
    /CONTINUOUS_WAGE_DRAIN_EXACT_RECEIPT_CURRENT_TIME_LINK_FIXTURE_PASS/,
  );
  console.log(out);
} finally {
  unlinkSync(tmp);
}
