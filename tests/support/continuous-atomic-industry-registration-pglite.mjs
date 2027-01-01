// Disposable PGlite transaction proof. The verifier fixtures are deliberately
// synthetic; this does not prove native role/session, production source or deployment.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
const sql = (name) =>
  readFile('database/proposals/continuous-owner/' + name + '.sql', 'utf8');
const coverage = await sql('registered-domain-coverage');
const wage = await sql('industry-wage-coverage-verifier-review');
const wrapper = await sql('atomic-industry-family-registration-review');
const guard =
  "DO $review_only$ BEGIN RAISE EXCEPTION 'CONTINUOUS_ATOMIC_INDUSTRY_REGISTRATION_REVIEW_ONLY_UNBOUND'; END $review_only$;";
const families = [
  'DAILY_SETTLEMENT',
  'INDUSTRY_WORK',
  'INDUSTRY_WAGE',
  'SOCIAL_MATCH',
  'BENEFICIAL_RENT',
  'TRADE_DELIVERY',
];
const hash = (s) => createHash('sha256').update(s).digest('hex');
const stage = 'world_v2.stage_continuous_due_intent(text,text,text,jsonb,text)';
const fn =
  'private.register_continuous_industry_and_families(text,text,text,oid,integer,timestamptz,jsonb,integer,text,text,text,jsonb,text,jsonb)';
const digest = async (name) =>
  (
    await db.query(
      "select encode(sha256(convert_to(pg_get_functiondef($1::regprocedure),'UTF8')),'hex') as digest",
      [name],
    )
  ).rows[0].digest;
const count = async () =>
  (
    await db.query(`select
 (select count(*) from private.season1_continuous_industry_work_custody)::int work,
 (select count(*) from private.season1_continuous_industry_work_scope)::int scope,
 (select count(*) from private.season1_continuous_industry_wage_custody)::int wage,
 (select count(*) from private.season1_continuous_domain_family)::int families`)
  ).rows[0];
const empty = { work: 0, scope: 0, wage: 0, families: 0 };
try {
  await db.exec(`
 create schema private;
 create schema world_v2;
 create role anon; create role authenticated; create role service_role;
 create table private.season1_continuous_ticket(world_id text primary key,registration_ref text,
 due_adapter_sha256 text,valid_from timestamptz,valid_until timestamptz,
 worker_oid oid,worker_pid int,writer_oid oid,writer_pid int,server_start timestamptz);
 create table private.season1_runtime_clock_start(world_id text);
 create table private.season1_continuous_host_release(world_id text);
 create table private.season1_continuous_control(world_id text);
 create function private.continuous_live_sessions(private.season1_continuous_ticket)
 returns boolean language sql as 'select current_setting(''fixture.live'')::boolean';
 set timezone='UTC';set datestyle='ISO, YMD';set fixture.live='true';set fixture.sources='true';
 insert into private.season1_continuous_ticket values('fixture','ref',repeat('a',64),now()-interval '1 second',now()+interval '10 minutes',101,201,102,202,now());
 ${coverage.slice(coverage.indexOf('create table private.season1_continuous_domain_family'), coverage.indexOf('alter table private.season1_continuous_domain_family'))}
 alter table private.season1_continuous_industry_work_custody add column scope_helper_sql_sha256 text not null;
 ${wage.slice(wage.indexOf('CREATE TABLE private.season1_continuous_industry_wage_custody'), wage.indexOf('ALTER TABLE private.season1_continuous_industry_wage_custody'))}
 ${coverage.slice(coverage.indexOf('create function world_v2.assert_continuous_due_consumer_ownership'), coverage.indexOf('revoke all on function world_v2.assert_continuous_due_consumer_ownership'))}
 create function ${stage} returns jsonb language sql security definer as 'select null::jsonb';
 revoke all on function ${stage} from public;
 `);
  await db.exec(await sql('register-domain-families-review'));
  assert.equal(wrapper.split(guard).length, 2);
  await assert.rejects(db.exec(wrapper), /REVIEW_ONLY_UNBOUND/);
  await db.exec('rollback');
  await db.exec(wrapper.replace(guard, ''));
  const permit = await db.query(
    "select has_function_privilege('authenticated',$1,'EXECUTE') allowed",
    [fn],
  );
  assert.equal(permit.rows[0].allowed, false);
  const stageSha = await digest(stage);
  const verifiers = {};
  for (const family of families) {
    const name =
      'world_v2.assert_continuous_' +
      family.toLowerCase() +
      '_registration(text,text,text,boolean)';
    const predicate =
      family === 'INDUSTRY_WORK'
        ? "$4 AND current_setting('fixture.sources')::boolean AND (SELECT count(*) FROM private.season1_continuous_industry_work_scope WHERE world_id=$1)=2"
        : family === 'INDUSTRY_WAGE'
          ? "$4 AND current_setting('fixture.sources')::boolean AND EXISTS(SELECT FROM private.season1_continuous_industry_wage_custody WHERE world_id=$1)"
          : "$4 AND current_setting('fixture.live')::boolean";
    await db.exec(
      `create function ${name} returns boolean language sql security definer as $$select ${predicate}$$;`,
    );
    verifiers[family] = await digest(name);
  }
  const ticketSha = (
    await db.query(
      "select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') digest from private.season1_continuous_ticket t",
    )
  ).rows[0].digest;
  const scope = ['b', 'c'].map((k, i) => ({
    countryId: 'COUNTRY_0' + (i + 1),
    facilityId: 'FAC_' + i,
    sourceRef: 'INDUSTRY_FIRST_DAY_' + k.toUpperCase().repeat(64),
    sourceSha256: k.repeat(64),
  }));
  const scopeSha = hash(
    scope
      .map((x) =>
        [x.countryId, x.facilityId, x.sourceRef, x.sourceSha256].join(':'),
      )
      .join('\n'),
  );
  const wagePins = Object.fromEntries(
    [
      'publisher',
      'cutoff',
      'source',
      'link',
      'ownerSource',
      'ownerLink',
      'capture',
      'drain',
      'stage',
      'reader',
    ].map((k) => [k, k === 'stage' ? stageSha : 'd'.repeat(64)]),
  );
  const args = [
    'fixture',
    'ref',
    ticketSha,
    103,
    203,
    new Date(Date.now() - 1000).toISOString(),
    scope,
    2,
    scopeSha,
    'e'.repeat(64),
    'f'.repeat(64),
    wagePins,
    stageSha,
    verifiers,
  ];
  const call = (over = {}, client = db) => {
    const a = args.map((v, i) => (Object.hasOwn(over, i) ? over[i] : v));
    for (const i of [6, 11, 13]) a[i] = JSON.stringify(a[i]);
    return client.query(
      'select private.register_continuous_industry_and_families($1,$2,$3,$4::oid,$5,$6::timestamptz,$7::jsonb,$8,$9,$10,$11,$12::jsonb,$13,$14::jsonb)',
      a,
    );
  };
  const reject = async (over, pattern) => {
    await assert.rejects(call(over), pattern);
    assert.deepEqual(await count(), empty);
  };
  await reject({ 2: '0'.repeat(64) }, /CURRENT_UNRELEASED/);
  await reject({ 3: 101 }, /DISTINCT_PUBLISHER/);
  await reject({ 6: [] }, /EXACT_SCOPE/);
  await reject({ 6: [scope[0], scope[0]] }, /SCOPE_DIGEST/);
  await reject(
    { 6: [{ ...scope[0], sourceRef: 'FAKE' }, scope[1]] },
    /EXACT_SCOPE/,
  );
  await reject({ 6: [scope[0]], 7: 1 }, /SCOPE_DIGEST/);
  await reject({ 11: { ...wagePins, stage: '0'.repeat(64) } }, /FUNCTION_PINS/);
  await reject({ 11: { ...wagePins, other: 'd'.repeat(64) } }, /FUNCTION_PINS/);
  await db.exec("set fixture.sources='false'");
  await reject({}, /LIVE_CUSTODY/);
  await db.exec("set fixture.sources='true'");
  await reject(
    { 13: { ...verifiers, TRADE_DELIVERY: 'd'.repeat(64) } },
    /LIVE_FAMILY/,
  );
  // The outer successor ticket and all custody writes roll back together.
  await assert.rejects(
    db.transaction(async (tx) => {
      await tx.exec(
        "insert into private.season1_continuous_ticket select 'rollback','ref2',due_adapter_sha256,valid_from,valid_until,worker_oid,worker_pid,writer_oid,writer_pid,server_start from private.season1_continuous_ticket where world_id='fixture'",
      );
      const d = (
        await tx.query(
          "select encode(sha256(convert_to(to_jsonb(t)::text,'UTF8')),'hex') digest from private.season1_continuous_ticket t where world_id='rollback'",
        )
      ).rows[0].digest;
      await call(
        {
          0: 'rollback',
          1: 'ref2',
          2: d,
          13: { ...verifiers, TRADE_DELIVERY: 'd'.repeat(64) },
        },
        tx,
      );
    }),
    /LIVE_FAMILY/,
  );
  assert.equal(
    (
      await db.query(
        'select count(*)::int n from private.season1_continuous_ticket',
      )
    ).rows[0].n,
    1,
  );
  assert.deepEqual(await count(), empty);
  await db.exec(
    'drop function world_v2.assert_continuous_trade_delivery_registration(text,text,text,boolean)',
  );
  await reject({}, /LIVE_FAMILY/);
  await db.exec(
    "create function world_v2.assert_continuous_trade_delivery_registration(text,text,text,boolean) returns boolean language sql security definer as $$select $4 AND current_setting('fixture.live')::boolean$$;",
  );
  for (const table of [
    'season1_runtime_clock_start',
    'season1_continuous_host_release',
    'season1_continuous_control',
  ]) {
    await db.exec(`insert into private.${table} values('fixture')`);
    await reject({}, /CURRENT_UNRELEASED/);
    await db.exec(`truncate private.${table}`);
  }
  // This success is only proof that actual wrapper + aggregator commit together
  // when fixture verifiers return true, not genuine source or release evidence.
  await call();
  assert.deepEqual(await count(), { work: 1, scope: 2, wage: 1, families: 6 });
  await assert.rejects(call(), /duplicate key/);
  assert.deepEqual(await count(), { work: 1, scope: 2, wage: 1, families: 6 });
  console.log('CONTINUOUS_ATOMIC_INDUSTRY_REGISTRATION_FIXTURE_ONLY_PASS');
} finally {
  await db.close();
}
