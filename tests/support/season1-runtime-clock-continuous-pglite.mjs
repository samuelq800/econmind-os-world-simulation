// Explicit synthetic-only proof. No production connection or owner grant.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const fp =
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const store = new PGlite();
const one = async (q, args = []) => (await store.query(q, args)).rows[0]?.s;
const status = () => one('select public.get_world_season1_runtime_status() s');
const start = (v, k) =>
  one('select public.start_world_season1_runtime($1,$2) s', [v, k]);
const read = (ref = 'registration') =>
  one('select world_v2.read_season1_runtime_clock_checkpoint($1,$2) s', [
    world,
    ref,
  ]);
const advance = (h, ref = 'registration') =>
  one('select world_v2.advance_season1_runtime_clock($1,$2,$3,$4) s', [
    world,
    ref,
    h.revision,
    h.factSha256,
  ]);
try {
  await store.exec(`
create schema world_v2;create schema private;create schema auth;
create role authenticated;create role anon;create role service_role;
create table public.profiles(user_id uuid);create table private.superme_platform_admins(user_id uuid);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
grant usage on schema auth to authenticated;
create function public.require_season1_world_launch_admin() returns void language plpgsql security definer as $$begin if auth.uid() is null or auth.uid() not in('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') then raise exception 'not operator' using errcode='42501';end if;end$$;
revoke all on function public.require_season1_world_launch_admin() from public;
create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
create table world_v2.world_head(world_id text primary key,world_version int,event_sequence int);
create table world_v2.command_submission(world_id text);create table world_v2.authoritative_event(world_id text);create table world_v2.runtime_read_seat(world_id text);
create table world_v2.opening_seed_simulation_source(world_id text,seed_fingerprint text,authorization_reference text,rows_jsonl text);
create table world_v2.runtime_opening_admission(world_id text,admission_ref text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
create table world_v2.runtime_admission_publication_revocation(authorization_id text);
create table world_v2.world_command_execution_registration(world_id text,registration_ref text,registration_sha256 text,worker_id text,admission_ref text,seed_fingerprint text,registration_text text,consumer_role name,valid_from timestamptz,valid_until timestamptz);
create table world_v2.world_command_execution_revocation(registration_ref text);
create table world_v2.world_writer_lease(world_id text,holder_id text,fencing_token bigint,acquired_at_real timestamptz,renewed_at_real timestamptz,lease_expires_at_real timestamptz);
create table world_v2.finance_budget_capacity_original(world_id text,country_id text,seed_fingerprint text,admission_ref text,source_text text,source_sha256 text,capacity_ref text);
create table world_v2.finance_budget_capacity_revocation(capacity_ref text);
create table public.season1_world_launch_check(season_code text,world_id text,candidate_sha256 text,evidence_sha256 text,database_connected boolean,opening_verified boolean,runtime_authorized boolean,checked_at timestamptz);
`);
  await store.exec(`
 create function world_v2.canonical_json(p jsonb) returns text language plpgsql immutable as $$
 declare result text;
 begin
   case jsonb_typeof(p)
    when 'object' then select '{'||coalesce(string_agg(to_jsonb(key)::text||':'||world_v2.canonical_json(value),',' order by key collate "C"),'')||'}' into result from jsonb_each(p);
    when 'array' then select '['||coalesce(string_agg(world_v2.canonical_json(value),',' order by n),'')||']' into result from jsonb_array_elements(p) with ordinality a(value,n);
    else return p::text;
   end case;
   return result;
 end$$;
 `);
  const source = 'abc';
  const startSql = (
    await readFile(
      new URL(
        '../../database/proposals/season1-runtime-clock-start.sql',
        import.meta.url,
      ),
      'utf8',
    )
  )
    .replace('2255861', '3')
    .replace(
      '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
      sha(source),
    );
  await store.exec(startSql);
  await store.exec(
    await readFile(
      new URL(
        '../../database/proposals/season1-runtime-clock-continuous.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await store.exec(
    "set role authenticated;select set_config('fixture.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false)",
  );
  assert.deepEqual(await status(), { status: 'hold', readinessVersion: null });
  await store.exec('reset role');
  const reg = '{"simTime":"0"}',
    permit = 'a'.repeat(64),
    admission = 'ADMISSION_' + permit.toUpperCase(),
    candidate = 'b'.repeat(64);
  // This is a canonical synthetic Core state, with one still-pending item. Nothing is settled by ticking.
  const pre =
    '{"clock":{"clockVersion":"SIMULATION_CLOCK_V1","simTime":"0"},"orderVersion":"SCHEDULER_ORDER_V1","pauseIntervals":[],"scheduledEvents":[{"dueSimTime":"10","eventType":"TEST_EVENT","idempotencyKey":"TEST_KEY","priorityId":"DEFAULT","scheduledEventId":"TEST_EVENT_1","status":"PENDING"}],"schedulerVersion":"SIMULATION_SCHEDULER_V2","seasonStatus":"PREOPEN"}';
  const running = pre.replace('PREOPEN', 'RUNNING');
  const caps = Array.from({ length: 70 }, (_, i) => [
    'COUNTRY_' + String(i).padStart(2, '0'),
    'cap' + i,
  ]);
  const capHash = sha(caps.map(([c, s]) => c + ':' + sha(s)).join('\n'));
  await store.query('insert into world_v2.world_head values($1,0,0)', [world]);
  await store.query(
    'insert into world_v2.opening_seed_simulation_source values($1,$2,$3,$4)',
    [world, fp, 'DUAL_BATCH', source],
  );
  await store.query(
    "insert into world_v2.runtime_opening_admission values($1,$2,'seed',$3,'model','replay',now())",
    [world, admission, fp],
  );
  await store.query(
    "insert into world_v2.runtime_admission_publication_permit values('permit',$1,$2,'seed',$3,'model','replay',now()-interval '1 hour',now()+interval '1 hour')",
    [permit, world, fp],
  );
  await store.query(
    "insert into world_v2.world_writer_lease values($1,'WORKER',1,now()-interval '1 hour',now()-interval '1 minute',now()+interval '1 hour')",
    [world],
  );
  for (const [c, s] of caps)
    await store.query(
      'insert into world_v2.finance_budget_capacity_original values($1,$2,$3,$4,$5,$6,$7)',
      [world, c, fp, admission, s, sha(s), c],
    );
  await store.query(
    "insert into public.season1_world_launch_check values('season-1',$1,$2,$3,true,true,true,now())",
    [world, candidate, 'd'.repeat(64)],
  );
  await store.query(
    "insert into private.season1_runtime_clock_binding values($1,$2,'registration',$3,$4,'WORKER',1,$5,'DUAL_BATCH',$6,$7,$8,$9)",
    [
      world,
      fp,
      sha(reg),
      admission,
      candidate,
      'c'.repeat(64),
      capHash,
      pre,
      running,
    ],
  );
  await store.exec(
    "set role authenticated;select set_config('fixture.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false)",
  );
  assert.deepEqual(await status(), { status: 'hold', readinessVersion: null }); // full data without actual owner: HOLD
  await store.exec('reset role');
  // Fixture-only owner. In production the actual CONTINUOUS owner contract is not installed or granted by this proposal.
  await store.exec(`
 create table world_v2.fixture_owner(mode text,ref text,origin timestamptz,receipt text);
 insert into world_v2.fixture_owner values('PREOPEN','registration',now()-interval '1 hour',null);
 create function world_v2.commit_continuous_season1_start(text,text,text) returns void language plpgsql as $$begin if not exists(select 1 from private.season1_runtime_clock_start where world_id=$1 and receipt_id=$3) then raise exception 'fixture start absent';end if;end$$;
create function world_v2.season1_continuous_execution_authority(text,text,text,boolean) returns jsonb language sql as $$
 select jsonb_build_object('worldId',$1,'registrationRef',$2,'registrationSha256',encode(sha256(convert_to('{"simTime":"0"}','UTF8')),'hex'),
   'holderId','WORKER','fencingToken','1','controlRevision','1','validFrom',now()-interval '1 hour','validUntil',now()+interval '1 hour',
   'consumerBound',true,'clockWriterBound',true,'restartSafe',true,'mode',mode,'intake','CLOSED','startReceiptId',receipt,'activeFrom',origin)
 from world_v2.fixture_owner where ref=$2
 $$;
 `);
  await store.exec(
    "set role authenticated;select set_config('fixture.uid','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',false)",
  );
  const ready = await status();
  assert.equal(ready.status, 'ready');
  await assert.rejects(
    start('e'.repeat(64), 'request-stale-0001'),
    /Current readiness changed/,
  );
  const begun = await start(ready.readinessVersion, 'request-exact-001');
  assert.equal(begun.status, 'started');
  assert.deepEqual(
    await start(ready.readinessVersion, 'request-exact-001'),
    begun,
  );
  await assert.rejects(
    start(ready.readinessVersion, 'another-request-00'),
    /already started/,
  );
  await store.exec('reset role');
  await store.query(
    "update world_v2.fixture_owner set mode='RUNNING',receipt=$1",
    [begun.receipt.id],
  );
  const origin = await read();
  assert.equal(origin.revision, '0');
  assert.equal(origin.simTime, '0');
  await new Promise((r) => setTimeout(r, 15));
  const first = await advance(origin);
  assert.equal(first.revision, '1');
  assert.equal(
    BigInt(first.simTime),
    (BigInt(Date.parse(first.observedAt)) -
      BigInt(Date.parse(origin.observedAt))) *
      10n,
  );
  assert.equal(
    JSON.parse(first.schedulerBytes).scheduledEvents[0].status,
    'PENDING',
  );
  await assert.rejects(advance(origin), /CLOCK_PREDECESSOR_CHANGED/);
  // Simulated process handoff: old principal/ref becomes unauthorized; the owner
  // explicitly authorizes successor to read same persisted head with continuous coverage.
  await store.exec("update world_v2.fixture_owner set ref='successor'");
  await assert.rejects(read(), /CONTINUOUS_CLOCK_READ_AUTHORITY/);
  const recovered = await read('successor');
  assert.deepEqual(recovered, first);
  await new Promise((r) => setTimeout(r, 15));
  const second = await advance(recovered, 'successor');
  assert.equal(second.revision, '2');
  assert.equal(
    BigInt(second.simTime),
    (BigInt(Date.parse(second.observedAt)) -
      BigInt(Date.parse(origin.observedAt))) *
      10n,
  );
  const facts = await store.query(
    'select revision::text,predecessor_sha256,fact_sha256 from private.season1_runtime_clock_advance_fact order by revision',
  );
  assert.deepEqual(
    facts.rows.map((x) => x.revision),
    ['1', '2'],
  );
  assert.equal(facts.rows[0].predecessor_sha256, origin.factSha256);
  assert.equal(facts.rows[1].predecessor_sha256, facts.rows[0].fact_sha256);
  await store.exec(
    "update world_v2.fixture_owner set origin=now()+interval '1 minute'",
  );
  await assert.rejects(
    advance(second, 'successor'),
    /CLOCK_CONTINUITY_UNKNOWN/,
  );
  assert.deepEqual(await read('successor'), second);
  assert.equal(
    (
      await store.query(
        'select count(*)::int n from private.season1_runtime_clock_start',
      )
    ).rows[0].n,
    1,
  );
  console.log(
    'PASS: missing owner HOLD; stale start CAS; immutable initial receipt; DB-time 10x advance; stale clock CAS; explicit successor recovery; denied unproven gap; unchanged pending work; one start / two facts.',
  );
} finally {
  await store.close();
}
