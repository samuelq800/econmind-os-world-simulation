// Non-superuser native verification of the exact candidate owner/fence gates.
// Synthetic roster, live SCRAM sessions and stub publishing bodies only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
const port = Number(process.env.FIXTURE_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const conn = (user) =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database: 'postgres',
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
const boot = conn('supabase_admin');
await boot.connect();
let admin, pub, worker, writer;
const world = 'WORLD_FIXTURE',
  fp = 'sha256:' + 'a'.repeat(64),
  admission = 'ADMISSION_' + 'B'.repeat(64),
  adapter = 'c'.repeat(64);
const read = (f) =>
  readFileSync(
    new URL('../../database/proposals/continuous-owner/' + f, import.meta.url),
    'utf8',
  );
try {
  const check = (
    await boot.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(check.n, 'econmind_continuous_social_disposable');
  assert.equal(check.host, '127.0.0.1');
  assert.match(check.v, /PostgreSQL 17\./);
  await boot.query(`
 create role postgres login nosuperuser bypassrls nocreaterole nocreatedb password 'fixture-only-password';
 grant pg_read_all_stats to postgres;
 create schema world_v2 authorization postgres;create schema private authorization postgres;
 create role anon nologin;create role authenticated nologin;create role service_role nologin;
 create role world_v2_social_source_owner nologin;create role world_v2_social_source_publisher nologin;create role world_v2_social_source_reader nologin;create role world_v2_revocation_fence_owner nologin;
 create role social_owner_publisher login noinherit password 'fixture-only-password';
 create role social_owner_worker login noinherit password 'fixture-only-password';
 create role social_owner_writer login noinherit password 'fixture-only-password';
 grant world_v2_social_source_owner,world_v2_revocation_fence_owner to postgres with admin true,set true,inherit false;
 grant world_v2_social_source_publisher to social_owner_publisher with set true,inherit false;
 grant world_v2_social_source_reader to social_owner_worker with set true,inherit false;
 grant usage,create on schema world_v2 to world_v2_social_source_owner,world_v2_revocation_fence_owner;
 grant usage on schema world_v2 to social_owner_publisher,social_owner_worker,social_owner_writer,world_v2_social_source_publisher,world_v2_social_source_reader;
 create table world_v2.opening_social_registration_index(world_id text,country_id text,source_id text,source_payload_hash text);
 alter table world_v2.opening_social_registration_index owner to postgres;
 create table world_v2.social_operating_source_registration(world_id text,country_id text,registration_ref text,seed_fingerprint text,source_id text,source_payload_hash text,admission_ref text);
 create table world_v2.social_operating_match_publisher(world_id text,country_id text,grant_ref text,registration_ref text,admission_ref text,issuer_role name,rule_version text,valid_from_day bigint,valid_until_day bigint,revision bigint);
 create table world_v2.social_operating_source_revocation(world_id text,registration_ref text);
 create table world_v2.social_operating_match_publisher_revocation(world_id text,grant_ref text);
 create table world_v2.social_operating_match_publication(world_id text,plan_command_id text,rule_version text);
 do $$declare n text;begin foreach n in array array['social_operating_source_registration','social_operating_match_publisher','social_operating_source_revocation','social_operating_match_publisher_revocation','social_operating_match_publication'] loop
 execute format('alter table world_v2.%I owner to world_v2_social_source_owner',n);
 execute format('alter table world_v2.%I enable row level security',n);
 execute format('alter table world_v2.%I force row level security',n);
 execute format('create policy fixture_scope on world_v2.%I to world_v2_social_source_owner using(world_id=current_setting(''econmind.social_custody_world'',true))',n);
 end loop;end$$;
 create table world_v2.postwar_source_revocation_fence(world_id text primary key,revision int);
 insert into world_v2.postwar_source_revocation_fence values('WORLD_FIXTURE',0);
 alter table world_v2.postwar_source_revocation_fence owner to world_v2_revocation_fence_owner;
 alter table world_v2.postwar_source_revocation_fence enable row level security;
 alter table world_v2.postwar_source_revocation_fence force row level security;
 create policy fixture_fence on world_v2.postwar_source_revocation_fence to world_v2_revocation_fence_owner using(world_id=current_setting('econmind.revocation_fence_world',true));
 create table world_v2.runtime_admission_publication_revocation(world_id text);
 create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql security definer as $$begin perform set_config('econmind.revocation_fence_world',new.world_id,true);update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=new.world_id;return new;end$$;
 alter function world_v2.advance_postwar_revocation_fence() owner to world_v2_revocation_fence_owner;
 do $$declare n text;begin foreach n in array array['runtime_admission_publication_revocation','social_operating_source_revocation','social_operating_match_publisher_revocation'] loop execute format('create trigger a00_postwar_revocation_fence before insert on world_v2.%I for each row execute function world_v2.advance_postwar_revocation_fence()',n);end loop;end$$;
 `);
  admin = conn('postgres');
  await admin.connect();
  await admin.query(`
 create table private.season1_continuous_ticket(world_id text primary key,registration_ref text,due_adapter_sha256 text,server_start timestamptz,worker_pid int,writer_pid int,worker_oid oid,writer_oid oid,seed_fingerprint text,admission_ref text);
 create function private.continuous_live_sessions(t private.season1_continuous_ticket) returns bool language sql as $$select true$$;
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
 create function world_v2.assert_continuous_industry_work_registration(text,text,text,bool) returns bool language sql as $$select false$$;
 create function private.continuous_social_match_due_source(text,jsonb) returns jsonb language sql as $$select null::jsonb$$;
 create function private.continuous_social_match_publication_link(text,jsonb,text) returns jsonb language sql as $$select null::jsonb$$;
 create function world_v2.read_continuous_additional_due_source(text,text,bigint,text) returns jsonb language sql as $$select null::jsonb$$;
 -- Same limited compact-reader contract; separately tested actual #265.
 create function world_v2.read_opening_social_roster_v2(p_world text,p_fp text) returns table(country_id text,source_id text,source_payload_hash text)
 language sql stable security definer as $$select i.country_id,i.source_id,i.source_payload_hash from world_v2.opening_social_registration_index i where i.world_id=p_world$$;
 revoke all on function world_v2.read_opening_social_roster_v2(text,text) from public;
 grant execute on function world_v2.read_opening_social_roster_v2(text,text) to world_v2_social_source_owner;
 set role world_v2_social_source_owner;
 create function world_v2.publish_social_operating_paged_match_due(text,text,text,text) returns jsonb language sql security definer as $$select null::jsonb$$;
 revoke all on function world_v2.publish_social_operating_paged_match_due(text,text,text,text) from public;
 grant execute on function world_v2.publish_social_operating_paged_match_due(text,text,text,text) to world_v2_social_source_publisher;
 `);
  await admin.query(read('additional-social-owner-splice.sql'));
  await admin.query('reset role;set role world_v2_revocation_fence_owner');
  await admin.query(read('additional-fence-owner-splice.sql'));
  await admin.query(
    'reset role;revoke create on schema world_v2 from world_v2_social_source_owner,world_v2_revocation_fence_owner',
  );
  await boot.query(
    'revoke world_v2_social_source_owner,world_v2_revocation_fence_owner from postgres',
  );
  await admin.query(read('additional-domain-coverage.sql'));
  await assert.rejects(
    admin.query('select * from world_v2.social_operating_match_publisher'),
    { code: '42501' },
  );
  await assert.rejects(
    admin.query('select * from world_v2.postwar_source_revocation_fence'),
    { code: '42501' },
  );
  pub = conn('social_owner_publisher');
  worker = conn('social_owner_worker');
  writer = conn('social_owner_writer');
  await pub.connect();
  await worker.connect();
  await writer.connect();
  const pid = async (c) =>
    (await c.query('select pg_backend_pid() pid')).rows[0].pid;
  const pp = await pid(pub),
    wp = await pid(worker),
    wr = await pid(writer);
  await admin.query(
    "insert into private.season1_continuous_ticket values($1,'REG_FIXTURE',$2,pg_postmaster_start_time(),$3,$4,'social_owner_worker'::regrole,'social_owner_writer'::regrole,$5,$6)",
    [world, adapter, wp, wr, fp, admission],
  );
  await admin.query(
    `insert into private.season1_continuous_additional_custody select $1,'REG_FIXTURE','SOCIAL_MATCH','social_owner_publisher'::regrole,$2,backend_start,pg_postmaster_start_time(),encode(sha256(convert_to(pg_get_functiondef('world_v2.publish_social_operating_paged_match_due(text,text,text,text)'::regprocedure),'UTF8')),'hex') from pg_stat_activity where pid=$2`,
    [world, pp],
  );
  const add = async (i) => {
    const country = 'COUNTRY_' + String(i).padStart(2, '0'),
      src = 'SOURCE_1',
      h = 'sha256:' + 'e'.repeat(64),
      reg = 'REG_' + i;
    await boot.query(
      'insert into world_v2.opening_social_registration_index values($1,$2,$3,$4)',
      [world, country, src, h],
    );
    await boot.query(
      'insert into world_v2.social_operating_source_registration values($1,$2,$3,$4,$5,$6,$7)',
      [world, country, reg, fp, src, h, admission],
    );
    await boot.query(
      "insert into world_v2.social_operating_match_publisher values($1,$2,$3,$4,$5,'world_v2_social_source_publisher','SOCIAL_JOB_MATCH_RULE_V1',0,1,1)",
      [world, country, 'GRANT_' + i, reg, admission],
    );
  };
  const verify = async (lock = true) =>
    (
      await admin.query(
        "select world_v2.assert_continuous_social_match_registration($1,'REG_FIXTURE',$2,$3) ok",
        [world, adapter, lock],
      )
    ).rows[0].ok;
  for (let i = 1; i <= 69; i++) await add(i);
  assert.equal(await verify(), false);
  await add(70);
  assert.equal(await verify(), true);
  await admin.query('begin read only');
  assert.equal(await verify(false), true);
  await admin.query('rollback');
  await admin.query('begin isolation level repeatable read');
  assert.equal(await verify(), true);
  await admin.query('rollback');
  await assert.rejects(
    worker.query(
      'select world_v2.inspect_continuous_social_day_zero_coverage($1,$2,$3)',
      [world, fp, admission],
    ),
    { code: '42501' },
  );
  await assert.rejects(
    worker.query(
      "select world_v2.inspect_continuous_publication_fence($1,'SOCIAL',false)",
      [world],
    ),
    { code: '42501' },
  );
  await boot.query(
    "update world_v2.social_operating_match_publisher set valid_until_day=2 where country_id='COUNTRY_70'",
  );
  assert.equal(await verify(), false);
  await boot.query(
    "update world_v2.social_operating_match_publisher set valid_until_day=1 where country_id='COUNTRY_70'",
  );
  await admin.query('begin isolation level repeatable read');
  await admin.query('select 1 from private.season1_continuous_ticket');
  await boot.query(
    "insert into world_v2.social_operating_match_publisher_revocation values($1,'GRANT_1')",
    [world],
  );
  await assert.rejects(verify(), { code: '40001' });
  await admin.query('rollback');
  assert.equal(await verify(), false);
  console.log(
    'TEST_ONLY_PG17_SOCIAL_DAY_ZERO_NON_SUPERUSER_OWNER_FENCE_NO_SELECT_PASS\nTEST_ONLY_PG17_RR_STALE_FENCE_REVOCATION_40001_PASS',
  );
} finally {
  await pub?.end();
  await worker?.end();
  await writer?.end();
  await admin?.end();
  await boot.end();
}
