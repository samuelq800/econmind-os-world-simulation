import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { renderSocialDayZeroExactTickReview } from '../../database/proposals/helpers/render-social-day-zero-exact-tick-review.mjs';
const H = (x) => createHash('sha256').update(x).digest('hex');
const source = readFileSync(
  new URL('./test-social-match-day-zero-capture-review.mjs', import.meta.url),
  'utf8',
);
assert.equal(
  H(source),
  '17decd6f70184306c1bcd3a2dae6ad3180b425812f5d32bd5c1fa41b21e32367',
);
const dir = new URL(
  '../../database/proposals/continuous-owner/',
  import.meta.url,
);
const capture = readFileSync(
  new URL('social-match-day-zero-capture-review.sql', dir),
  'utf8',
);
const drain = readFileSync(
  new URL('social-match-day-zero-drain-review.sql', dir),
  'utf8',
);
const review = renderSocialDayZeroExactTickReview(capture, drain);
assert.throws(
  () => renderSocialDayZeroExactTickReview(capture + ' ', drain),
  /ORIGINAL_BYTES_REQUIRED/,
);
assert.throws(
  () => renderSocialDayZeroExactTickReview(capture, drain + ' '),
  /ORIGINAL_BYTES_REQUIRED/,
);
assert.equal(review.sql.split(review.sentinel).length, 2);
const marker = '} finally {\n  await db.close();';
assert.equal(source.split(marker).length, 2);
const drainSentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_SOCIAL_DAY_ZERO_DRAIN_REVIEW_ONLY_UNBOUND'; END $review_only$;";
assert.equal(drain.split(drainSentinel).length, 2);
const body = `
await db.exec(${JSON.stringify(drain.replace(drainSentinel, ''))});
const clockAt = (tick) => db.query("UPDATE private.fixture_clock SET state=jsonb_set(state,'{simTime}',to_jsonb($1::text))",[tick]);
const sourceFor = async (event) => (await rows("select private.continuous_social_match_day_zero_due_source($1,$2::jsonb) s",[world,JSON.stringify(event)]))[0].s;
const intentFor = async (id) => (await rows("select event_original from private.season1_runtime_schedule_intent where schedule_command_id=$1",[id]))[0].event_original;
const meta = async () => rows("select p.oid::text,pg_get_userbyid(p.proowner) as owner,p.proacl::text as acl,p.prosecdef,p.proconfig from pg_proc p where p.oid in (to_regprocedure('private.capture_continuous_social_match_day_zero()'),to_regprocedure('private.continuous_social_match_day_zero_due_source(text,jsonb)')) order by p.oid");
await clockAt('60001');
await db.exec('BEGIN');
try {
  const stale = await plan('PLAN_STALE_OLD');
  await stale();
  const original = await intentFor('PLAN_STALE_OLD');
  const readback = await sourceFor(original);
  assert.equal(original.dueSimTime,'60001');
  assert.equal(readback.planSimTime,'60000');
  assert.equal(readback.dueSimTime,'60001');
  // The existing publisher parses only equal original PLAN and due ticks.
  assert.notEqual(readback.planSimTime,readback.dueSimTime);
} finally { await db.exec('ROLLBACK'); }
const baseline = await meta();
await assert.rejects(db.exec(${JSON.stringify(review.sql)}), /SOCIAL_DAY_ZERO_EXACT_TICK_REVIEW_ONLY_UNBOUND/);
await db.exec('ROLLBACK');
assert.deepEqual(await meta(), baseline);
await db.exec(${JSON.stringify(review.sql.replace(review.sentinel, ''))});
assert.deepEqual(await meta(), baseline);
for (const [id,tick] of [['PLAN_STALE_PATCH','60001'],['PLAN_FUTURE_PATCH','59999']]) {
  await clockAt(tick);
  await db.exec('BEGIN');
  try {
    const bad = await plan(id);
    await assert.rejects(bad(),/CONTINUOUS_SOCIAL_MATCH_EXACT_DAY_ZERO_PLAN_REQUIRED/);
  } finally { await db.exec('ROLLBACK'); }
  for (const [table,column] of [['world_v2.command_submission','command_id'],['world_v2.authoritative_event','causation_command_id'],['world_v2.command_receipt','command_id'],['private.season1_runtime_schedule_intent','schedule_command_id']]) {
    assert.equal(String((await rows('select count(*) n from '+table+' where '+column+'=$1',[id]))[0].n),'0');
  }
}
await clockAt('60000');
await db.exec('BEGIN');
try {
  const exact = await plan('PLAN_EXACT_PATCH');
  await exact();
  const event = await intentFor('PLAN_EXACT_PATCH');
  assert.equal(event.dueSimTime,'60000');
  const exactSource = await sourceFor(event);
  assert.equal(exactSource.planSimTime,exactSource.dueSimTime);
  const forged = {...event,dueSimTime:'60001'};
  // Even an exactly matching original fixture row must not authorize a late tick.
  await db.query("update private.season1_runtime_schedule_intent set event_original=$1::jsonb where schedule_command_id='PLAN_EXACT_PATCH'",[JSON.stringify(forged)]);
  assert.equal(await sourceFor(forged),null);
} finally { await db.exec('ROLLBACK'); }
await assert.rejects(db.exec(${JSON.stringify(review.sql.replace(review.sentinel, ''))}), /SOCIAL_EXACT_TICK_ORIGINAL_FUNCTIONS_REQUIRED/);
await db.exec('ROLLBACK');
console.log('SOCIAL_DAY_ZERO_EXACT_TICK_NATIVE_BOUNDARY_PASS',native?'PG17':'PGLITE');
`;
const tmp = new URL(
  './social-day-zero-exact-tick-fixture-' + randomUUID() + '.mjs',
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
  assert.match(out, /SOCIAL_DAY_ZERO_EXACT_TICK_NATIVE_BOUNDARY_PASS/);
  console.log(out);
} finally {
  unlinkSync(tmp);
}
