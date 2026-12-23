// Isolated native PostgreSQL 17 recovery oracle. Synthetic authority and
// fixture publication only; no real ticket, DB credential or business start.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { createRegisteredConsumerRecovery } from '../../apps/world-api/src/runtime/registered-consumer-recovery.ts';
const port = Number(process.env.FIXTURE_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const connect = (user, database = 'postgres') =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database,
    password: 'fixture-only-password',
    statement_timeout: 10000,
  });
const root = connect('postgres');
await root.connect();
let admin, worker;
const world = 'WORLD_TEST',
  reg = 'REG_TEST',
  fp = 'sha256:' + 'a'.repeat(64),
  fact = 'b'.repeat(64);
try {
  const cluster = (
    await root.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(cluster.n, 'econmind_continuous_disposable');
  assert.equal(cluster.host, '127.0.0.1');
  assert.match(cluster.v, /PostgreSQL 17\./);
  await root.query('create database consumer_recovery_fixture');
  admin = connect('postgres', 'consumer_recovery_fixture');
  await admin.connect();
  await admin.query(`
 create schema private;create schema world_v2;
 do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin;end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role nologin;end if;
 end$$;
 create role consumer_fixture login nosuperuser nocreaterole nocreatedb nobypassrls noinherit password 'fixture-only-password';
 grant usage on schema world_v2 to consumer_fixture;
 create table private.season1_runtime_clock_binding(world_id text primary key);
 insert into private.season1_runtime_clock_binding values('WORLD_TEST');
 create function private.season1_continuous_owner(w text,r text,op text,l boolean) returns jsonb
 language plpgsql security definer set search_path=pg_catalog as $$
 begin if session_user<>'consumer_fixture' or system_user<>'scram-sha-256:consumer_fixture' or w<>'WORLD_TEST' or r<>'REG_TEST' or op not in ('CONSUME','READ_CLOCK') then return null;end if;
 return jsonb_build_object('mode','RUNNING','startReceiptId','START_TEST');end$$;
 create function private.season1_runtime_clock_current(w text)returns jsonb language sql as $$select jsonb_build_object('startReceiptId','START_TEST','revision','0','factSha256','${fact}','simTime','60')$$;
 `);
  for (const f of [
    '0002_world_v2_command_event_ledger.sql',
    '0003_world_v2_command_receipts_outbox.sql',
  ])
    await admin.query(
      readFileSync(
        new URL('../../database/migrations/artifacts/' + f, import.meta.url),
        'utf8',
      ),
    );
  await admin.query(`
 insert into world_v2.world_head values('WORLD_TEST',0,0);
 create table world_v2.postwar_paged_current_document(document_ref text primary key,world_id text,country_id text,world_version bigint,event_sequence bigint);
 create table world_v2.postwar_paged_current_revocation(document_ref text primary key,world_id text not null);
 create role world_v2_postwar_projection_owner nologin;
 grant usage,create on schema world_v2 to world_v2_postwar_projection_owner;
 alter table world_v2.postwar_paged_current_document owner to world_v2_postwar_projection_owner;
 alter table world_v2.postwar_paged_current_revocation owner to world_v2_postwar_projection_owner;
 alter table world_v2.postwar_paged_current_document enable row level security;
 alter table world_v2.postwar_paged_current_document force row level security;
 alter table world_v2.postwar_paged_current_revocation enable row level security;
 alter table world_v2.postwar_paged_current_revocation force row level security;
 create policy fixture_doc_scope on world_v2.postwar_paged_current_document to world_v2_postwar_projection_owner using(world_id=current_setting('econmind.postwar_projection_world',true));
 create policy fixture_revocation_scope on world_v2.postwar_paged_current_revocation to world_v2_postwar_projection_owner using(world_id=current_setting('econmind.postwar_projection_world',true));
 `);
  await admin.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/derived-persistence-bridge.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    'revoke create on schema world_v2 from world_v2_postwar_projection_owner',
  );
  await admin.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/registered-consumer-recovery.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  worker = connect('consumer_fixture', 'consumer_recovery_fixture');
  await worker.connect();
  await assert.rejects(
    worker.query(
      'select world_v2.confirm_continuous_derived_document($1,$2,$3,$4)',
      [world, 'COUNTRY_01', 1, 1],
    ),
    { code: '42501' },
  );
  await assert.rejects(
    worker.query('select * from world_v2.postwar_paged_current_document'),
    { code: '42501' },
  );
  await assert.rejects(
    worker.query('select world_v2.read_continuous_consumer_recovery($1,$2)', [
      world,
      reg,
    ]),
    { code: '42501' },
  );
  await admin.query(
    'grant execute on function world_v2.read_continuous_consumer_recovery(text,text),world_v2.begin_continuous_consumer_turn(text,text),world_v2.finish_continuous_consumer_turn(text,text,bigint,text,jsonb) to consumer_fixture',
  );
  const db = { query: (q, v) => worker.query(q, v) };
  const guard = createRegisteredConsumerRecovery({
    database: db,
    worldId: world,
    registrationRef: reg,
  });
  const read = async () =>
    (
      await worker.query(
        'select world_v2.read_continuous_consumer_recovery($1,$2) s',
        [world, reg],
      )
    ).rows[0].s;
  const add = async (id) => {
    await admin.query(
      `insert into world_v2.command_submission(world_id,command_id,command_type,schema_version,canonical_payload,payload_sha256,command_fingerprint,auth_subject,actor_id,country_id,sim_time,correlation_id,submitted_at_real)
 values($1,$2,'TEST','TEST','{}',$3,$3,'00000000-0000-0000-0000-000000000001','ACTOR_TEST','COUNTRY_01',0,'CORR_TEST',clock_timestamp())`,
      [world, id, fp],
    );
    await admin.query(
      "insert into world_v2.command_queue(world_id,command_id,authority_kind,available_at_sim_time) values($1,$2,'VERSIONED_AUTOMATIC',0)",
      [world, id],
    );
  };
  const claim = async (id) =>
    admin.query(
      "update world_v2.command_queue set queue_state='CLAIMED',claimed_by='FIXTURE',claimed_at_real=clock_timestamp(),attempt_count=1 where world_id=$1 and command_id=$2",
      [world, id],
    );
  const rejected = async (id) => {
    await claim(id);
    await admin.query(
      "insert into world_v2.command_receipt(world_id,command_id,schema_version,command_fingerprint,outcome,reason_code,sim_time,recorded_at_real) values($1,$2,'command-receipt-v2',$3,'REJECTED','TEST_DENIAL',0,clock_timestamp())",
      [world, id, fp],
    );
    await admin.query(
      "update world_v2.command_queue set queue_state='FINALIZED',finalized_at_real=clock_timestamp() where world_id=$1 and command_id=$2",
      [world, id],
    );
  };
  let calls = 0;
  assert.equal(await guard.read(), 'CLEAR');
  const idle = guard.wrap({
    async consumeOnce() {
      calls++;
      throw Error('NO_CALL_EXPECTED');
    },
  });
  assert.equal((await idle.consumeOnce()).status, 'IDLE');
  assert.equal(calls, 0);
  await add('CMD_REJECTED');
  const actual = guard.wrap({
    async consumeOnce() {
      calls++;
      await rejected('CMD_REJECTED');
      return { status: 'PROCESSED', commandId: 'CMD_REJECTED' };
    },
  });
  assert.equal((await actual.consumeOnce()).status, 'PROCESSED');
  assert.equal(await guard.read(), 'CLEAR');
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_consumer_turn_end',
      )
    ).rows[0].n,
    1,
  );
  // Real ledger event and FINAL with a synthetic persisted derived document;
  // acknowledgement must match the exact committed World head.
  await add('CMD_COMMITTED');
  const committed = guard.wrap({
    async consumeOnce() {
      calls++;
      await claim('CMD_COMMITTED');
      await admin.query(
        "insert into world_v2.authoritative_event(world_id,event_id,event_sequence,world_version,causation_command_id,correlation_id,event_type,schema_version,canonical_payload,payload_sha256,event_fingerprint,sim_time,recorded_at_real) values($1,'EVENT_TEST',1,1,'CMD_COMMITTED','CORR_TEST','TEST','TEST','{}',$2,$2,0,clock_timestamp())",
        [world, fp],
      );
      await admin.query(
        "insert into world_v2.command_receipt(world_id,command_id,schema_version,command_fingerprint,outcome,transition_id,world_version_before,world_version_after,sim_time,event_ids,recorded_at_real) values($1,'CMD_COMMITTED','command-receipt-v2',$2,'COMMITTED','CMD_COMMITTED',0,1,0,'[\"EVENT_TEST\"]',clock_timestamp())",
        [world, fp],
      );
      await admin.query(
        "update world_v2.command_queue set queue_state='FINALIZED',finalized_at_real=clock_timestamp() where world_id=$1 and command_id='CMD_COMMITTED'",
        [world],
      );
      await admin.query(
        'update world_v2.world_head set world_version=1,event_sequence=1 where world_id=$1',
        [world],
      );
      const realAck = {
        status: 'PROCESSED',
        commandId: 'CMD_COMMITTED',
        derivedPublication: {
          status: 'PUBLISHED',
          commandId: 'CMD_COMMITTED',
          countryId: 'COUNTRY_01',
          head: { worldId: world, worldVersion: '1', eventSequence: '1' },
          documentCount: 1,
          captain: 'NO_REGISTERED_ORIGINAL',
        },
      };
      const finish =
        'select world_v2.finish_continuous_consumer_turn($1,$2,$3,$4,$5::jsonb) s';
      await assert.rejects(
        worker.query(finish, [
          world,
          reg,
          '2',
          'CMD_COMMITTED',
          JSON.stringify({
            ...realAck,
            derivedPublication: {
              ...realAck.derivedPublication,
              head: { ...realAck.derivedPublication.head, worldVersion: '2' },
            },
          }),
        ]),
        /CONTINUOUS_RECOVERY_DERIVED_ACK_REQUIRED/,
      );
      await assert.rejects(
        worker.query(finish, [
          world,
          reg,
          '2',
          'CMD_COMMITTED',
          JSON.stringify(realAck),
        ]),
        /CONTINUOUS_RECOVERY_DERIVED_PERSISTENCE_REQUIRED/,
      );
      assert.equal(await read(), 'REQUIRED');
      await admin.query(
        "insert into world_v2.postwar_paged_current_document values('DOC_TEST',$1,'COUNTRY_01',1,1)",
        [world],
      );
      return realAck;
    },
  });
  assert.equal((await committed.consumeOnce()).status, 'PROCESSED');
  assert.equal(await read(), 'CLEAR');
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_consumer_turn_end',
      )
    ).rows[0].n,
    2,
  );
  // A lost acknowledgement is sticky both in-process and across fresh calls.
  await add('CMD_UNCERTAIN');
  const fail = guard.wrap({
    async consumeOnce() {
      calls++;
      await rejected('CMD_UNCERTAIN');
      throw Error('TEST_ONLY_LOST_ACK');
    },
  });
  await assert.rejects(fail.consumeOnce(), /TEST_ONLY_LOST_ACK/);
  assert.equal(await guard.read(), 'REQUIRED');
  assert.equal(await read(), 'REQUIRED');
  const restart = createRegisteredConsumerRecovery({
    database: db,
    worldId: world,
    registrationRef: reg,
  });
  assert.equal(await restart.read(), 'REQUIRED');
  await assert.rejects(
    restart
      .wrap({
        async consumeOnce() {
          calls++;
          throw Error('NO_RETRY');
        },
      })
      .consumeOnce(),
    /CONTINUOUS_CONSUMER_REQUIRES_RECOVERY/,
  );
  assert.equal(calls, 3);
  await assert.rejects(
    worker.query('delete from private.season1_consumer_turn_begin'),
    { code: '42501' },
  );
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_consumer_turn_begin',
      )
    ).rows[0].n,
    3,
  );
  assert.equal(
    (
      await admin.query(
        'select count(*)::int n from private.season1_consumer_turn_end',
      )
    ).rows[0].n,
    2,
  );
  console.log('TEST_ONLY_PG17_DURABLE_CONSUMER_RECOVERY_NO_RETRY_PASS');
} finally {
  await worker?.end();
  await admin?.end();
  await root.end();
}
