import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { installFixtureOwnerSplices } from './beneficial-rent-compact-owner-splices-fixture.mjs';
const port = process.env.FIXTURE_PORT;
const db = port
  ? await (async () => {
      const n = Number(port);
      assert.ok(Number.isSafeInteger(n) && n > 0 && n <= 65535);
      const { default: pg } = await import('pg');
      const c = new pg.Client({
        host: '127.0.0.1',
        port: n,
        database: 'postgres',
        user: 'postgres',
        password: 'fixture-only-password',
        statement_timeout: 10000,
      });
      await c.connect();
      const v = (
        await c.query(
          "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
        )
      ).rows[0];
      assert.equal(v.n, 'econmind_rent_link_disposable');
      assert.equal(v.host, '127.0.0.1');
      assert.match(v.v, /PostgreSQL 17\./);
      return {
        query: (s, a) => c.query(s, a),
        exec: (s) => c.query(s),
        close: () => c.end(),
      };
    })()
  : new PGlite();
const sha = (x) => createHash('sha256').update(x).digest('hex');
const world = 'WORLD_RENT_LINK_FIXTURE',
  reg = 'REG_FIXTURE',
  fp = 'sha256:' + 'a'.repeat(64);
const key =
  'BENEFICIAL_RENT_' +
  sha(
    'SHA-256\n' +
      JSON.stringify({ leaseId: 'LEASE_1', periodIndex: '0', receipt: fp }),
  )
    .slice(0, 48)
    .toUpperCase();
const event = {
  eventType: 'BENEFICIAL_HOUSING_RENT_DUE_V1',
  priorityId: 'ORDER_PRIORITY_000',
  scheduledEventId: key,
  idempotencyKey: key,
  status: 'PENDING',
  dueSimTime: '11',
};
const payload = JSON.stringify({
  genesisReceiptFingerprint: fp,
  leaseId: 'LEASE_1',
  periodIndex: '0',
  schemaVersion: 'beneficial-housing-rent-command.v1',
});
try {
  await db.exec(`
create schema private;create schema world_v2;create role anon;create role authenticated;create role service_role;
create table private.season1_continuous_ticket(world_id text,registration_ref text,worker_id text,clock_source_ref text,seed_id text,seed_fingerprint text,admission_ref text);
create table private.mock_clock(world_id text primary key,value jsonb,active boolean);
create function private.season1_continuous_owner(text,text,text,boolean) returns jsonb language sql as $$select case when $2='REG_FIXTURE' and $3='CONSUME' and $4 and active then jsonb_build_object('mode','RUNNING','startReceiptId','START_FIXTURE','activeFrom',clock_timestamp()-interval '1 day','validUntil',clock_timestamp()+interval '2 hours') end from private.mock_clock where world_id=$1$$;
create function private.season1_runtime_clock_current(text) returns jsonb language sql as $$select value from private.mock_clock where world_id=$1$$;
create table world_v2.world_head(world_id text,world_version bigint);
create table world_v2.command_submission(world_id text,command_id text,idempotency_key text,command_type text,office_id text,expected_world_version bigint,sim_time bigint,country_id text,canonical_payload text,command_fingerprint text,payload_sha256 text);
create table world_v2.command_queue(world_id text,command_id text,authority_kind text,queue_state text,priority_rank int,available_at_sim_time bigint);
create table world_v2.command_receipt(world_id text,command_id text);
create table world_v2.postwar_beneficial_rent_source(world_id text,country_id text,registration_ref text,seed_id text,seed_fingerprint text,admission_ref text,receipt_fingerprint text,source_id text,source_payload_hash text);
create table world_v2.postwar_beneficial_rent_publication(world_id text,country_id text,command_id text,command_fingerprint text,registration_ref text,publication_ref text,worker_id text,clock_binding_ref text,clock_sim_time text,valid_from_real timestamptz,valid_until_real timestamptz);
create table world_v2.opening_beneficial_rent_lease_index(world_id text,country_id text,lease_id text,receipt_fingerprint text,start_tick bigint,end_tick bigint,period_ticks bigint);
create table world_v2.opening_beneficial_rent_country_index(world_id text,country_id text,receipt_fingerprint text,source_id text,source_payload_hash text);
create table world_v2.postwar_source_revocation_fence(world_id text,revision bigint);
create table world_v2.runtime_admission_publication_revocation(world_id text,authorization_id text);
create table world_v2.world_actor_binding_revocation(world_id text,binding_ref text);
create table world_v2.postwar_beneficial_rent_revocation(world_id text,registration_ref text);
create table world_v2.postwar_beneficial_rent_publication_revocation(world_id text,publication_ref text);
create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql as $$begin update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=new.world_id;return new;end$$;
create trigger a00_postwar_revocation_fence before insert on world_v2.runtime_admission_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.world_actor_binding_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
`);
  const m = await readFile(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(
    m.slice(
      0,
      m.indexOf('create or replace function world_v2.authoritative_sha256'),
    ),
  );
  await installFixtureOwnerSplices(db, false);
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/beneficial-rent-due-publication-link.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await db.query(
    "insert into private.season1_continuous_ticket values($1,$2,'WORKER','CLOCK_FORMAL','SEED','SEED_FP','ADMISSION')",
    [world, reg],
  );
  await db.query('insert into private.mock_clock values($1,$2::jsonb,true)', [
    world,
    JSON.stringify({
      startReceiptId: 'START_FIXTURE',
      simTime: '11',
      schedulerBytes: JSON.stringify({ scheduledEvents: [event] }),
    }),
  ]);
  await db.query('insert into world_v2.world_head values($1,0)', [world]);
  await db.query(
    'insert into world_v2.postwar_source_revocation_fence values($1,0)',
    [world],
  );
  await db.query(
    "insert into world_v2.postwar_beneficial_rent_source values($1,'COUNTRY_01','RENT_REG','SEED','SEED_FP','ADMISSION',$2,'SOURCE','HASH')",
    [world, fp],
  );
  await db.query(
    "insert into world_v2.opening_beneficial_rent_lease_index values($1,'COUNTRY_01','LEASE_1',$2,1,31,10)",
    [world, fp],
  );
  await db.query(
    "insert into world_v2.opening_beneficial_rent_country_index values($1,'COUNTRY_01',$2,'SOURCE','HASH')",
    [world, fp],
  );
  const dueKey = async (e) =>
    (
      await db.query(
        "select encode(sha256(convert_to(jsonb_build_array('season1-due-v1',$1::text,'START_FIXTURE',$2::jsonb-'status')::text,'UTF8')),'hex') k",
        [world, JSON.stringify(e)],
      )
    ).rows[0].k;
  const link = async (e = event, r = reg) =>
    (
      await db.query(
        'select private.continuous_beneficial_rent_publication_link($1,$2,$3::jsonb,$4) s',
        [world, r, JSON.stringify(e), await dueKey(e)],
      )
    ).rows[0].s;
  assert.equal(await link(), null);
  await db.query(
    "insert into world_v2.command_submission values($1,'COMMAND_1',$2,'POSTWAR_BENEFICIAL_HOUSING_RENT_V1',null,0,11,'COUNTRY_01',$3,$4,$5)",
    [world, key, payload, fp, 'sha256:' + sha('SHA-256\n' + payload)],
  );
  assert.equal(await link(), null);
  await db.query(
    "insert into world_v2.postwar_beneficial_rent_publication values($1,'COUNTRY_01','COMMAND_1',$2,'RENT_REG','PUBLICATION','WORKER','CLOCK_FORMAL','11',clock_timestamp()-interval '1 minute',clock_timestamp()+interval '1 hour')",
    [world, fp],
  );
  assert.equal(await link(), null);
  await db.query(
    "insert into world_v2.command_queue values($1,'COMMAND_1','VERSIONED_AUTOMATIC','PENDING',0,11)",
    [world],
  );
  assert.deepEqual(await link(), {
    dueKey: await dueKey(event),
    commandId: 'COMMAND_1',
    commandFingerprint: fp,
  });
  assert.deepEqual(await link(), {
    dueKey: await dueKey(event),
    commandId: 'COMMAND_1',
    commandFingerprint: fp,
  });
  await assert.rejects(link(event, 'WRONG'), /CURRENT_OWNER_REQUIRED/);
  await assert.rejects(
    link({ ...event, dueSimTime: '12' }),
    /EXACT_FIRST_EVENT_REQUIRED/,
  );
  const rejectAfter = async (change, restore, pattern) => {
    await db.exec(change);
    await assert.rejects(link(), pattern);
    await db.exec(restore);
  };
  await rejectAfter(
    "update private.season1_continuous_ticket set clock_source_ref='TEST_ONLY_FROZEN'",
    "update private.season1_continuous_ticket set clock_source_ref='CLOCK_FORMAL'",
    /FORMAL_CLOCK_REQUIRED/,
  );
  await rejectAfter(
    "update world_v2.postwar_beneficial_rent_publication set worker_id='OTHER'",
    "update world_v2.postwar_beneficial_rent_publication set worker_id='WORKER'",
    /PUBLICATION_SCOPE_INVALID/,
  );
  await rejectAfter(
    'update world_v2.world_head set world_version=1',
    'update world_v2.world_head set world_version=0',
    /PUBLICATION_SCOPE_INVALID/,
  );
  await rejectAfter(
    "update world_v2.command_queue set authority_kind='PLAYER'",
    "update world_v2.command_queue set authority_kind='VERSIONED_AUTOMATIC'",
    /PUBLICATION_SCOPE_INVALID/,
  );
  await rejectAfter(
    'update world_v2.opening_beneficial_rent_lease_index set start_tick=2',
    'update world_v2.opening_beneficial_rent_lease_index set start_tick=1',
    /EXACT_ORIGINAL_REQUIRED/,
  );
  await rejectAfter(
    'alter table world_v2.postwar_beneficial_rent_revocation disable trigger a00_postwar_revocation_fence',
    'alter table world_v2.postwar_beneficial_rent_revocation enable trigger a00_postwar_revocation_fence',
    /REVOCATION_FENCE_REQUIRED/,
  );
  await db.query(
    "insert into world_v2.postwar_beneficial_rent_publication_revocation values($1,'PUBLICATION')",
    [world],
  );
  await assert.rejects(link(), /EXISTING_PUBLICATION_REVOKED/);
  await db.exec(
    'delete from world_v2.postwar_beneficial_rent_publication_revocation',
  );
  await db.query(
    "insert into world_v2.postwar_beneficial_rent_revocation values($1,'RENT_REG')",
    [world],
  );
  await assert.rejects(link(), /EXACT_ORIGINAL_REQUIRED/);
  const acl = (
    await db.query(
      "select has_function_privilege('anon','private.continuous_beneficial_rent_publication_link(text,text,jsonb,text)','execute') a,has_function_privilege('authenticated','private.continuous_beneficial_rent_publication_link(text,text,jsonb,text)','execute') b,has_function_privilege('service_role','private.continuous_beneficial_rent_publication_link(text,text,jsonb,text)','execute') c",
    )
  ).rows[0];
  assert.deepEqual(acl, { a: false, b: false, c: false });
  assert.equal(
    Number(
      (await db.query('select count(*) n from world_v2.command_queue')).rows[0]
        .n,
    ),
    1,
  );
  assert.equal(
    Number(
      (await db.query('select count(*) n from world_v2.command_receipt'))
        .rows[0].n,
    ),
    0,
  );
  console.log(
    'TEST_ONLY_' +
      (port ? 'PG17' : 'PGLITE') +
      '_RENT_FORMAL_LINK_SCOPE_FENCE_NO_WRITE_PASS',
  );
} finally {
  await db.close();
}
