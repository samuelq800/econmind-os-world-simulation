import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderContinuousDueBeforeClockReview } from '../../database/proposals/helpers/render-continuous-due-before-clock-review.mjs';
const H = (x) => createHash('sha256').update(x).digest('hex'),
  dir = new URL('../../database/proposals/', import.meta.url);
const clock = readFileSync(
  new URL('season1-runtime-clock-continuous.sql', dir),
  'utf8',
);
const capture = readFileSync(
  new URL('continuous-owner/social-match-day-zero-capture-review.sql', dir),
  'utf8',
);
const drain = readFileSync(
  new URL('continuous-owner/social-match-day-zero-drain-review.sql', dir),
  'utf8',
);
const p = renderContinuousDueBeforeClockReview(clock, capture, drain);
assert.equal(
  p.sha256,
  '2bd37233723a5d9d28f2ea5d482848fdc2683965023cbe192cf0d6d0f9f16b63',
);
assert.equal(
  p.sql,
  readFileSync(
    new URL('continuous-owner/continuous-due-before-clock-review.sql', dir),
    'utf8',
  ),
);
assert.throws(
  () => renderContinuousDueBeforeClockReview(clock + ' ', capture, drain),
  /EXACT_ORIGINAL_BYTES_REQUIRED/,
);
const old = clock.match(
  /create function world_v2\.advance_season1_runtime_clock\([\s\S]*?\nend \$fn\$;/iu,
)?.[0];
const source = drain.match(
  /CREATE FUNCTION private\.continuous_social_match_day_zero_due_source\([\s\S]*?\nEND \$fn\$;/u,
)?.[0];
assert.ok(old && source);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_DUE_BEFORE_CLOCK_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(p.sql.split(sentinel).length, 2);
const capPath = new URL(
    './test-social-match-day-zero-capture-review.mjs',
    import.meta.url,
  ),
  fixture = readFileSync(capPath, 'utf8');
assert.equal(
  H(fixture),
  '1e0194f85d3212226c5f1f6f026bbfb5dc39f3f19515f18f7cd4a63a967e6448',
);
const marker = '} finally {\n  await db.close();';
assert.equal(fixture.split(marker).length, 2);
const setup = `
CREATE TABLE private.season1_runtime_clock_start(world_id text,receipt_id text);
CREATE TABLE private.season1_runtime_clock_head(world_id text PRIMARY KEY,start_receipt_id text,revision bigint,observed_at timestamptz,sim_time bigint,scheduler_bytes text,scheduler_sha256 text,fact_sha256 text);
CREATE TABLE private.season1_runtime_clock_advance_fact(world_id text,revision bigint,start_receipt_id text,predecessor_sha256 text,observed_at timestamptz,elapsed bigint,sim_time bigint,scheduler_sha256 text,fact_original text,fact_sha256 text);
CREATE TABLE world_v2.world_writer_lease(world_id text,holder_id text,fencing_token bigint,lease_expires_at_real timestamptz);
`;
const body = `
await db.exec(${JSON.stringify(setup)});await db.exec(${JSON.stringify(old)});await db.exec(${JSON.stringify(source)});
await assert.rejects(db.exec(${JSON.stringify(p.sql)}),/CONTINUOUS_DUE_BEFORE_CLOCK_REVIEW_ONLY_UNBOUND/);await db.exec('ROLLBACK');await db.exec(${JSON.stringify(p.sql.replace(sentinel, ''))});
await db.query("UPDATE private.fixture_clock SET state=$1::jsonb",[JSON.stringify({startReceiptId:"START",simTime:"60001"})]);
const stale=await plan('PLAN_STALE');await assert.rejects(stale(),/EXACT_DAY_ZERO_PLAN_REQUIRED/);assert.equal((await rows("select count(*) n from world_v2.command_receipt where command_id='PLAN_STALE'"))[0].n.toString(),'0');
const e=(await rows('select event_original from private.season1_runtime_schedule_intent'))[0].event_original;
const key='e'.repeat(64),scheduler=await encode({clock:{simTime:'60000'},scheduledEvents:[e]});
await db.query("insert into private.season1_runtime_clock_start values($1,'START')",[world]);
await db.query("insert into private.season1_runtime_clock_head values($1,'START',0,date_trunc('milliseconds',clock_timestamp()-interval '1 second'),60000,$2,$3,$4)",[world,scheduler,hash(scheduler),key]);
await db.query("insert into world_v2.world_writer_lease values($1,'WORKER',1,clock_timestamp()+interval '5 minutes')",[world]);
await db.exec("update private.fixture_clock set owner_state=jsonb_build_object('mode','RUNNING','startReceiptId','START','activeFrom',clock_timestamp()-interval '10 minutes','validUntil',clock_timestamp()+interval '5 minutes','holderId','WORKER','fencingToken','1','controlRevision','1')");
await db.exec(${JSON.stringify(`CREATE OR REPLACE FUNCTION private.season1_runtime_clock_current(p_world text) RETURNS jsonb LANGUAGE sql VOLATILE AS $$SELECT jsonb_build_object('startReceiptId',start_receipt_id,'revision',revision::text,'observedAt',to_char(observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'simTime',sim_time::text,'schedulerBytes',scheduler_bytes,'schedulerSha256',scheduler_sha256,'factSha256',fact_sha256) from private.season1_runtime_clock_head WHERE world_id=p_world$$`)});
const advance=async(rev='0',fact=key)=>(await db.query("select world_v2.advance_season1_runtime_clock($1,'REG',$2::bigint,$3) h",[world,rev,fact])).rows[0].h;
const before=(await rows("select private.season1_runtime_clock_current('WORLD_FIXTURE') h"))[0].h;
assert.deepEqual(await advance(),before);assert.equal((await rows('select count(*) n from private.season1_runtime_clock_advance_fact'))[0].n.toString(),'0');
await assert.rejects(advance('1'),/CLOCK_PREDECESSOR_CHANGED/);
const completed=await encode({clock:{simTime:'60000'},scheduledEvents:[{...e,status:'COMPLETED'}]});
await db.query('update private.season1_runtime_clock_head set scheduler_bytes=$1,scheduler_sha256=$2',[completed,hash(completed)]);
const after=await advance();assert.equal(after.revision,'1');assert.ok(BigInt(after.simTime)>60000n);
assert.equal((await rows('select count(*) n from private.season1_runtime_clock_advance_fact'))[0].n.toString(),'1');
console.log('CONTINUOUS_DUE_BEFORE_CLOCK_EXACT_SOCIAL_CUTOFF_AND_SQL_BARRIER_PASS',native?'PG17':'PGLITE');
`;
const tmp = new URL(
  './continuous-due-before-clock-disposable-fixture.mjs',
  import.meta.url,
);
writeFileSync(
  tmp,
  fixture.replace(marker, () => body + '\n' + marker),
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
    /CONTINUOUS_DUE_BEFORE_CLOCK_EXACT_SOCIAL_CUTOFF_AND_SQL_BARRIER_PASS/,
  );
  console.log(out);
} finally {
  unlinkSync(tmp);
}
