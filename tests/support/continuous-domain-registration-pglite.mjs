// Isolated transaction semantics only. No network, external DB or release evidence.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const sql = (name) =>
  readFile('database/proposals/continuous-owner/' + name + '.sql', 'utf8');
const coverage = await sql('registered-domain-coverage');
const families = [
  'daily_settlement',
  'industry_work',
  'industry_wage',
  'social_match',
  'beneficial_rent',
  'trade_delivery',
];
const signature =
  'world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)';
const hash = (expr) => 'encode(sha256(convert_to(' + expr + ",'UTF8')),'hex')";
const digest = async (name) =>
  (
    await db.query(
      'select ' + hash('pg_get_functiondef($1::regprocedure)') + ' as digest',
      [name],
    )
  ).rows[0].digest;
const gate = coverage.indexOf(
  'create function world_v2.assert_continuous_due_consumer_ownership',
);
try {
  await db.exec(`
    create schema private;
    create schema world_v2;
    create role anon;
    create role authenticated;
    create role service_role;
    create table private.season1_continuous_ticket(world_id text primary key, registration_ref text,
      due_adapter_sha256 text, valid_from timestamptz, valid_until timestamptz);
    create table private.season1_runtime_clock_start(world_id text);
    create table private.season1_continuous_host_release(world_id text);
    create function private.continuous_live_sessions(private.season1_continuous_ticket)
      returns boolean language sql as 'select current_setting(''fixture.live'')::boolean';
    set fixture.live='true';
    insert into private.season1_continuous_ticket values('fixture','ref',repeat('a',64),now(),now()+interval '1 minute');
    ${coverage.slice(coverage.indexOf('create table private.season1_continuous_domain_family'), coverage.indexOf('create table private.season1_continuous_industry_work_custody'))}
    ${coverage.slice(gate, coverage.indexOf('revoke all on function world_v2.assert_continuous_due_consumer_ownership', gate))}
  `);
  await db.exec(await sql('register-domain-families-review'));
  const ticket = (
    await db.query(
      'select ' +
        hash('to_jsonb(t)::text') +
        ' as digest from private.season1_continuous_ticket t',
    )
  ).rows[0].digest;
  const pins = {};
  let stage = 'b'.repeat(64);
  const call = (map = pins, sha = ticket) =>
    db.query(
      "select private.register_continuous_domain_families('fixture','ref',$1,$2,$3)",
      [sha, stage, JSON.stringify(map)],
    );
  const count = async () =>
    (await db.query('select * from private.season1_continuous_domain_family'))
      .rows.length;
  await assert.rejects(call({}, stage), /CURRENT_TICKET/);
  await assert.rejects(call(), /REVIEWED_STAGE/);
  await db.exec(`create function ${signature} returns jsonb language sql security definer as 'select null::jsonb';
    revoke all on function ${signature} from public;`);
  await assert.rejects(call(), /REVIEWED_STAGE/);
  stage = await digest(signature);
  await assert.rejects(call(), /EXACT_FAMILY/);
  for (const family of families) {
    const name =
      'world_v2.assert_continuous_' +
      family +
      '_registration(text,text,text,boolean)';
    pins[family.toUpperCase()] = 'c'.repeat(64);
    if (family === 'trade_delivery')
      await assert.rejects(call(), /LIVE_FAMILY/);
    await db.exec(
      `create function ${name} returns boolean language sql security definer as 'select $4 and current_setting(''fixture.live'')::boolean';`,
    );
    pins[family.toUpperCase()] = await digest(name);
  }
  await assert.rejects(call({ ...pins, OTHER: stage }), /EXACT_FAMILY/);
  await assert.rejects(call({ ...pins, SOCIAL_MATCH: stage }), /LIVE_FAMILY/);
  await db.exec("set fixture.live='false'");
  await assert.rejects(call(), /LIVE_FAMILY/);
  await db.exec("set fixture.live='true'");
  await db.exec(`grant execute on function ${signature} to authenticated`);
  await assert.rejects(call(), /REVIEWED_STAGE/);
  await db.exec(`revoke execute on function ${signature} from authenticated`);
  for (const table of [
    'season1_runtime_clock_start',
    'season1_continuous_host_release',
  ]) {
    await db.exec(`insert into private.${table} values('fixture')`);
    await assert.rejects(call(), /CURRENT_TICKET/);
    await db.exec(`truncate private.${table}`);
  }
  assert.equal(await count(), 0);
  await call();
  await assert.rejects(call(), /duplicate key/);
  assert.equal(await count(), 6);
  console.log('PASS isolated domain registration and rollback');
} finally {
  await db.close();
}
