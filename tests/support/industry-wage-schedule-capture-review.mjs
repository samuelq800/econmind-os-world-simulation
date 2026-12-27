/** Isolated fixture only. Reuse exact already tested wage source and link.
 * Attach trigger only in disposable database; no production enablement. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const H = (x) => createHash('sha256').update(x).digest('hex');
const base = new URL('./industry-wage-due-source-review.mjs', import.meta.url);
const original = readFileSync(base, 'utf8');
assert.equal(
  H(original),
  'f0ae1b9b0073c595e67e1729217b9db58fd7647241611b43f3f98d23f5d51d2a',
);
const sql = readFileSync(
  new URL(
    '../../database/proposals/continuous-owner/industry-wage-schedule-capture-review.sql',
    import.meta.url,
  ),
  'utf8',
);
assert.equal(
  H(sql),
  '5a7b1bbe0246f0eb9b19e0997e934639b38f2d0e70668dca610791cd4b6ba531',
);
const sentinel =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_INDUSTRY_WAGE_CAPTURE_REVIEW_ONLY_UNBOUND'; END $review_only$;\n";
assert.equal(sql.split(sentinel).length, 2);
assert.ok(!/^CREATE TRIGGER /im.test(sql));
const setup = `
CREATE TABLE private.season1_continuous_control(world_id text primary key,registration_ref text,start_receipt_id text,revoked_at timestamptz);
CREATE TABLE private.season1_continuous_ticket(world_id text primary key,registration_ref text,seed_id text,seed_fingerprint text,admission_ref text);
CREATE TABLE private.season1_runtime_clock_binding(world_id text primary key);
CREATE TABLE private.season1_runtime_schedule_intent(world_id text,start_receipt_id text,schedule_command_id text,command_fingerprint text,receipt_sha256 text,event_original jsonb,primary key(world_id,schedule_command_id));
CREATE FUNCTION private.season1_continuous_owner(text,text,text,boolean) RETURNS jsonb LANGUAGE sql AS $$SELECT CASE WHEN current_setting('fixture.owner_ok',true)='yes' THEN jsonb_build_object('mode','RUNNING') ELSE NULL END$$;
CREATE FUNCTION private.season1_runtime_clock_current(text) RETURNS jsonb LANGUAGE sql AS $$SELECT jsonb_build_object('startReceiptId','START_1','simTime',current_setting('fixture.sim',true))$$;
`;
const inject = `
 await db.exec(${JSON.stringify(setup)});
 await db.query("INSERT INTO private.season1_continuous_control VALUES ($1,'REG_1','START_1',NULL)",[w]);
 await db.query("INSERT INTO private.season1_continuous_ticket VALUES ($1,'REG_1','SEED_FIXTURE',$2,$3)",[w,fp,admission]);
 await db.query("INSERT INTO private.season1_runtime_clock_binding VALUES ($1)",[w]);
 await db.exec("SELECT set_config('fixture.owner_ok','yes',false),set_config('fixture.sim','60000',false)");
 await assert.rejects(db.exec(${JSON.stringify(sql)}),/CONTINUOUS_INDUSTRY_WAGE_CAPTURE_REVIEW_ONLY_UNBOUND/);await db.exec('ROLLBACK');
 await db.exec(${JSON.stringify(sql.replace(sentinel, ''))});
 const before=(await db.query("select count(*) n from pg_trigger where tgrelid='world_v2.command_receipt'::regclass and tgname='capture_continuous_industry_wage_schedule'")).rows[0];assert.equal(Number(before.n),0);
 await db.exec("CREATE TRIGGER capture_continuous_industry_wage_schedule AFTER INSERT ON world_v2.command_receipt FOR EACH ROW EXECUTE FUNCTION private.capture_continuous_industry_wage_schedule()");
 const reset=()=>db.exec("DELETE FROM world_v2.command_receipt;DELETE FROM private.season1_runtime_schedule_intent");
 const receipt=()=>db.query("INSERT INTO world_v2.command_receipt VALUES ($1,'WORK_COMMAND',$2,'COMMITTED','[\\"WORK_EVENT\\"]'::jsonb,1)",[w,workFP]);
 const count=async()=>Number((await db.query("select count(*) n from private.season1_runtime_schedule_intent")).rows[0].n);
 await reset();await receipt();assert.equal(await count(),1);
 const intent=(await db.query("select * from private.season1_runtime_schedule_intent")).rows[0];
 assert.deepEqual(intent.event_original,event);assert.equal(intent.start_receipt_id,'START_1');assert.equal(intent.command_fingerprint,workFP);
 const digest=(await db.query("select encode(sha256(convert_to(to_jsonb(r)::text,'UTF8')),'hex') d from world_v2.command_receipt r")).rows[0].d;assert.equal(intent.receipt_sha256,digest);
 assert.equal((await source(intent.event_original)).expectedCommandId,command);
 await db.exec("DELETE FROM world_v2.command_receipt");await assert.rejects(receipt());assert.equal(await count(),1);
 assert.equal(Number((await db.query("select count(*) n from world_v2.command_receipt")).rows[0].n),0);
 async function deny(set,clear,pattern){await reset();await db.exec(set);await assert.rejects(receipt(),pattern);assert.equal(await count(),0);assert.equal(Number((await db.query("select count(*) n from world_v2.command_receipt")).rows[0].n),0);await db.exec(clear);}
 await deny("SELECT set_config('fixture.owner_ok','no',false)","SELECT set_config('fixture.owner_ok','yes',false)",/CONTINUOUS_WAGE_CAPTURE_OWNER_REQUIRED/);
 await deny("SELECT set_config('fixture.sim','86400000',false)","SELECT set_config('fixture.sim','60000',false)",/CONTINUOUS_WAGE_CAPTURE_FIRST_DAY_REQUIRED/);
 await deny("UPDATE world_v2.authoritative_event SET payload_sha256='bad'","UPDATE world_v2.authoritative_event SET payload_sha256='"+bodyHash+"'",/CONTINUOUS_WAGE_CAPTURE_EXACT_WORK_EVENT_REQUIRED/);
 await deny("INSERT INTO world_v2.financial_posting_batch VALUES ('WORLD_FIXTURE','WORK_COMMAND')","DELETE FROM world_v2.financial_posting_batch",/CONTINUOUS_WAGE_CAPTURE_UNPAID_WORK_REQUIRED/);
 await deny("UPDATE private.season1_continuous_ticket SET seed_fingerprint='bad'","UPDATE private.season1_continuous_ticket SET seed_fingerprint='"+fp+"'",/CONTINUOUS_WAGE_CAPTURE_WORK_SCOPE_REQUIRED/);
 await reset();await db.exec("DELETE FROM private.season1_continuous_control");await receipt();assert.equal(await count(),0);
 const f=(await db.query("select not has_function_privilege('anon','private.capture_continuous_industry_wage_schedule()','EXECUTE') ok")).rows[0];assert.equal(f.ok,true);
 console.log('CONTINUOUS_WAGE_CAPTURE_ATOMIC_INTENT_FIXTURE_PASS',native?'PG17':'PGLITE');
`;
const anchor = '} finally {\n  await db.close();';
assert.equal(original.split(anchor).length, 2);
const tmp = new URL(
  './industry-wage-schedule-capture-disposable-fixture.mjs',
  import.meta.url,
);
writeFileSync(
  tmp,
  original.replace(anchor, () => inject + anchor),
  { flag: 'wx', mode: 0o600 },
);
try {
  const out = execFileSync(process.execPath, [fileURLToPath(tmp)], {
    encoding: 'utf8',
    env: process.env,
    timeout: 60000,
  });
  assert.match(out, /CONTINUOUS_WAGE_CAPTURE_ATOMIC_INTENT_FIXTURE_PASS/);
  console.log(out);
} finally {
  unlinkSync(tmp);
}
