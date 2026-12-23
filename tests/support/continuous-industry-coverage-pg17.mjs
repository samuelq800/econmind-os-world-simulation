// Isolated fixture: real PostgreSQL roles/PIDs and exact candidate verifiers,
// synthetic source rows and stubbed original publisher bodies, never release evidence.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
const port = Number(process.env.FIXTURE_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const conn = (user, database = 'postgres') =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database,
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
const root = conn('postgres');
await root.connect();
let admin, publisher, worker, writer;
const world = 'WORLD_FIXTURE',
  seed = 'SEED_FIXTURE',
  fp = 'sha256:' + 'a'.repeat(64),
  admission = 'ADMISSION_' + 'B'.repeat(64),
  adapter = 'c'.repeat(64);
const sha = (x) => createHash('sha256').update(x).digest('hex');
const read = (f) =>
  readFileSync(
    new URL('../../database/proposals/continuous-owner/' + f, import.meta.url),
    'utf8',
  );
try {
  const check = (
    await root.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(check.n, 'econmind_continuous_disposable');
  assert.equal(check.host, '127.0.0.1');
  assert.match(check.v, /PostgreSQL 17\./);
  await root.query('create database industry_coverage_fixture');
  admin = conn('postgres', 'industry_coverage_fixture');
  await admin.connect();
  await admin.query(`
 create schema private;create schema world_v2;
 do $$declare n text;begin foreach n in array array['anon','authenticated','service_role','world_v2_industry_source_owner','world_v2_industry_source_publisher','world_v2_industry_source_reader','world_v2_revocation_fence_owner'] loop if not exists(select from pg_roles where rolname=n) then execute format('create role %I nologin',n);end if;end loop;end$$;
 create role industry_coverage_publisher login noinherit password 'fixture-only-password';
 create role industry_coverage_worker login noinherit password 'fixture-only-password';
 create role industry_coverage_writer login noinherit password 'fixture-only-password';
 grant world_v2_industry_source_publisher to industry_coverage_publisher with set true,inherit false;
 grant world_v2_industry_source_reader to industry_coverage_worker with set true,inherit false;
 grant usage on schema world_v2 to industry_coverage_publisher,industry_coverage_worker,industry_coverage_writer,world_v2_industry_source_publisher,world_v2_industry_source_reader;
 grant usage,create on schema world_v2 to world_v2_industry_source_owner,world_v2_revocation_fence_owner;
 grant world_v2_industry_source_owner,world_v2_revocation_fence_owner to postgres with set true,inherit false;
 create table world_v2.postwar_industry_first_day_source(world_id text,country_id text,facility_id text,registration_ref text,source_ref text,source_sha256 text,source_text text,seed_id text,seed_fingerprint text,admission_ref text);
 create table world_v2.postwar_industry_first_day_source_revocation(world_id text,source_ref text);
 create table world_v2.postwar_industry_original_revocation(world_id text,registration_ref text);
 create table world_v2.runtime_admission_publication_revocation(world_id text);
 create table world_v2.postwar_source_revocation_fence(world_id text primary key,revision int);
 insert into world_v2.postwar_source_revocation_fence values('WORLD_FIXTURE',0);
 alter table world_v2.postwar_source_revocation_fence owner to world_v2_revocation_fence_owner;
 alter table world_v2.postwar_source_revocation_fence enable row level security;
 alter table world_v2.postwar_source_revocation_fence force row level security;
 create policy fixture_fence on world_v2.postwar_source_revocation_fence to world_v2_revocation_fence_owner using(world_id=current_setting('econmind.revocation_fence_world',true));
 create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql security definer as $$begin update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=new.world_id;return new;end$$;
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
 do $$declare n text;begin foreach n in array array['postwar_industry_first_day_source','postwar_industry_first_day_source_revocation','postwar_industry_original_revocation'] loop
 execute format('alter table world_v2.%I owner to world_v2_industry_source_owner',n);
 execute format('alter table world_v2.%I enable row level security',n);
 execute format('alter table world_v2.%I force row level security',n);
 execute format('create policy fixture_scope on world_v2.%I to world_v2_industry_source_owner using(world_id=current_setting(''econmind.industry_source_world'',true))',n);
 end loop;
 foreach n in array array['runtime_admission_publication_revocation','postwar_industry_first_day_source_revocation','postwar_industry_original_revocation'] loop
 execute format('create trigger a00_postwar_revocation_fence before insert on world_v2.%I for each row execute function world_v2.advance_postwar_revocation_fence()',n);
 end loop;end$$;
 create table private.season1_continuous_ticket(world_id text primary key,registration_ref text,due_adapter_sha256 text,worker_oid oid,writer_oid oid,worker_pid int,writer_pid int,server_start timestamptz,seed_id text,seed_fingerprint text,admission_ref text);
 create function private.continuous_live_sessions(t private.season1_continuous_ticket) returns bool language sql as $$select true$$;
 create table world_v2.command_receipt(id text);
 create function private.capture_continuous_industry_schedule() returns trigger language plpgsql as $$begin return new;end$$;
 create trigger capture_continuous_industry_schedule after insert on world_v2.command_receipt for each row execute function private.capture_continuous_industry_schedule();
 create function private.capture_continuous_immediate_schedule() returns trigger language plpgsql as $$begin return new;end$$;
 create trigger capture_continuous_immediate_schedule after insert on world_v2.command_receipt for each row execute function private.capture_continuous_immediate_schedule();
 create function world_v2.read_postwar_industry_work_publication_for_run(text,text,text,text) returns jsonb language sql as $$select null::jsonb$$;
 create function world_v2.read_continuous_industry_due_source(text,text,bigint,text) returns jsonb language sql as $$select null::jsonb$$;
 create function world_v2.register_next_continuous_industry_schedule(text,text,bigint,text) returns jsonb language sql as $$select null::jsonb$$;
 create function private.assert_continuous_schedule_registration_clear(text) returns bool language sql as $$select true$$;
 create function private.continuous_industry_wage_due_source(text,jsonb) returns jsonb language sql as $$select null::jsonb$$;
 create function private.continuous_industry_wage_publication_link(text,jsonb,text) returns jsonb language sql as $$select null::jsonb$$;
 create function world_v2.read_continuous_additional_due_source(text,text,bigint,text) returns jsonb language sql as $$select null::jsonb$$;
 create function world_v2.read_postwar_industry_wage_publication(text,text,text,text) returns jsonb language sql as $$select null::jsonb$$;
 set role world_v2_industry_source_owner;
 create function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text) returns jsonb language sql security definer as $$select null::jsonb$$;
 create function world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text) returns jsonb language sql security definer as $$select null::jsonb$$;
 create function world_v2.inspect_continuous_industry_wage_original(text,text,text,text,text,text,text,text,text) returns jsonb language sql security definer as $$select null::jsonb$$;
 revoke all on function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text),world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text),world_v2.inspect_continuous_industry_wage_original(text,text,text,text,text,text,text,text,text) from public;
 grant execute on function world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text),world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text) to world_v2_industry_source_publisher;
 grant execute on function world_v2.inspect_continuous_industry_wage_original(text,text,text,text,text,text,text,text,text) to postgres;
 `);
  await admin.query(read('industry-source-digest-bridge.sql'));
  await admin.query(
    'reset role; revoke create on schema world_v2 from world_v2_industry_source_owner; revoke world_v2_industry_source_owner from postgres',
  );
  await admin.query('set role world_v2_revocation_fence_owner');
  await admin.query(read('additional-fence-owner-splice.sql'));
  await admin.query(
    'reset role; revoke create on schema world_v2 from world_v2_revocation_fence_owner; revoke world_v2_revocation_fence_owner from postgres',
  );
  await admin.query(read('registered-domain-coverage.sql'));
  await admin.query(read('additional-domain-coverage.sql'));
  publisher = conn('industry_coverage_publisher', 'industry_coverage_fixture');
  await publisher.connect();
  worker = conn('industry_coverage_worker', 'industry_coverage_fixture');
  await worker.connect();
  writer = conn('industry_coverage_writer', 'industry_coverage_fixture');
  await writer.connect();
  const pid = async (x) =>
    (await x.query('select pg_backend_pid() pid')).rows[0].pid;
  const pp = await pid(publisher),
    wp = await pid(worker),
    wr = await pid(writer);
  await admin.query(
    `insert into private.season1_continuous_ticket values($1,'REG_FIXTURE',$2,'industry_coverage_worker'::regrole,'industry_coverage_writer'::regrole,$3,$4,pg_postmaster_start_time(),$5,$6,$7)`,
    [world, adapter, wp, wr, seed, fp, admission],
  );
  const raw1 = 'exact-source-one',
    raw2 = 'exact-source-two';
  const rows = [
    ['COUNTRY_01', 'FACILITY_1', 'SRC_1', sha(raw1), raw1],
    ['COUNTRY_02', 'FACILITY_2', 'SRC_2', sha(raw2), raw2],
  ];
  const digest = sha(rows.map((r) => r.slice(0, 4).join(':')).join('\n'));
  await admin.query(
    `insert into private.season1_continuous_industry_work_custody select $1,'REG_FIXTURE','industry_coverage_publisher'::regrole,$2,backend_start,pg_postmaster_start_time(),$3,2,encode(sha256(convert_to(pg_get_functiondef('world_v2.publish_postwar_industry_work_due(text,text,text,text,text,timestamptz,text,text,text)'::regprocedure),'UTF8')),'hex') from pg_stat_activity where pid=$2`,
    [world, pp, digest],
  );
  await admin.query(
    `insert into private.season1_continuous_additional_custody select $1,'REG_FIXTURE','INDUSTRY_WAGE','industry_coverage_publisher'::regrole,$2,backend_start,pg_postmaster_start_time(),encode(sha256(convert_to(pg_get_functiondef('world_v2.publish_postwar_industry_wage_due(text,text,text,text,text,text,timestamptz,text,text)'::regprocedure),'UTF8')),'hex') from pg_stat_activity where pid=$2`,
    [world, pp],
  );
  for (const r of rows)
    await admin.query(
      'insert into private.season1_continuous_industry_work_scope values($1,$2,$3,$4,$5)',
      [world, ...r.slice(0, 4)],
    );
  const add = async (r, i) =>
    admin.query(
      'insert into world_v2.postwar_industry_first_day_source values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [world, r[0], r[1], 'REG_' + i, ...r.slice(2), seed, fp, admission],
    );
  const verify = async (family, lock = true) =>
    (
      await admin.query(
        'select world_v2.assert_continuous_industry_' +
          family +
          "_registration($1,'REG_FIXTURE',$2,$3) ok",
        [world, adapter, lock],
      )
    ).rows[0].ok;
  await add(rows[0], 1);
  assert.equal(await verify('work'), false);
  assert.equal(await verify('wage'), false);
  await add(rows[1], 2);
  assert.equal(await verify('work'), true);
  assert.equal(await verify('wage'), true);
  await assert.rejects(
    worker.query('select * from world_v2.postwar_industry_first_day_source'),
    { code: '42501' },
  );
  await assert.rejects(
    worker.query(
      'select world_v2.read_continuous_industry_source_digest($1,$2,$3,$4)',
      [world, seed, fp, admission],
    ),
    { code: '42501' },
  );
  await assert.rejects(
    publisher.query(
      'select world_v2.publish_postwar_industry_work_due(null,null,null,null,null,null,null,null,null)',
    ),
    { code: '42501' },
  );
  await publisher.query('set role world_v2_industry_source_publisher');
  assert.equal(await verify('work', false), true);
  await admin.query(
    'alter table world_v2.command_receipt disable trigger capture_continuous_immediate_schedule',
  );
  assert.equal(await verify('work'), true);
  assert.equal(await verify('wage'), false);
  await admin.query(
    'alter table world_v2.command_receipt enable trigger capture_continuous_immediate_schedule',
  );
  await admin.query(
    "insert into world_v2.postwar_industry_first_day_source_revocation values($1,'SRC_1')",
    [world],
  );
  assert.equal(await verify('work'), false);
  assert.equal(await verify('wage'), false);
  console.log(
    'TEST_ONLY_PG17_INDUSTRY_OWNER_DIGEST_REAL_SET_ONLY_PUBLISHER_AND_WAGE_GATE_PASS',
  );
} finally {
  await publisher?.end();
  await worker?.end();
  await writer?.end();
  await admin?.end();
  await root.end();
}
