import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { installFixtureOwnerSplices } from './beneficial-rent-compact-owner-splices-fixture.mjs';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const world = 'WORLD_TEST_RENT',
  country = 'COUNTRY_01',
  lease = 'LEASE_1',
  registration = 'REGISTRATION_RENT',
  fp = 'sha256:' + 'a'.repeat(64),
  fact = 'b'.repeat(64);
const key =
  'BENEFICIAL_RENT_' +
  sha(
    'SHA-256\n' +
      JSON.stringify({ leaseId: lease, periodIndex: '0', receipt: fp }),
  )
    .slice(0, 48)
    .toUpperCase();
const fixturePort = process.env.FIXTURE_PORT;
const db = fixturePort
  ? await (async () => {
      const port = Number(fixturePort);
      assert.ok(Number.isSafeInteger(port) && port > 0 && port <= 65535);
      const { default: pg } = await import('pg');
      const c = new pg.Client({
        host: '127.0.0.1',
        port,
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
      assert.equal(v.n, 'econmind_rent_reader_disposable');
      assert.equal(v.host, '127.0.0.1');
      assert.match(v.v, /PostgreSQL 17\./);
      return {
        exec: (s) => c.query(s),
        query: (s, a) => c.query(s, a),
        close: () => c.end(),
      };
    })()
  : new PGlite();
try {
  await db.exec(`
create schema world_v2;create schema private;create role anon;create role authenticated;create role service_role;
create table private.season1_continuous_ticket(world_id text,registration_ref text,seed_id text,seed_fingerprint text,admission_ref text);
create table private.mock_clock(world_id text primary key,value jsonb);
create function private.season1_continuous_owner(text,text,text,boolean) returns jsonb language sql as $$select case when $1='WORLD_TEST_RENT' and $2='REGISTRATION_RENT' and $3='CONSUME' and not $4 then '{"mode":"RUNNING","startReceiptId":"START_FIXTURE"}'::jsonb end$$;
create function private.season1_runtime_clock_current(text) returns jsonb language sql as $$select value from private.mock_clock where world_id=$1$$;
create table world_v2.opening_beneficial_rent_manifest(world_id text,seed_id text,manifest_sha256 text);
create table world_v2.world_head(world_id text,world_version bigint);
create table world_v2.opening_beneficial_rent_lease_index(world_id text,country_id text,lease_id text,receipt_fingerprint text,start_tick bigint,end_tick bigint,period_ticks bigint);
create table world_v2.opening_beneficial_rent_country_index(world_id text,country_id text,receipt_fingerprint text,source_id text,source_payload_hash text);
create table world_v2.postwar_beneficial_rent_source(world_id text,country_id text,receipt_fingerprint text,source_id text,source_payload_hash text,seed_fingerprint text,admission_ref text,registration_ref text,seed_id text default 'SEED_FIXTURE');
create table world_v2.postwar_beneficial_rent_revocation(world_id text,registration_ref text);
create table world_v2.postwar_beneficial_rent_publication(world_id text,country_id text,publication_ref text,registration_ref text,command_id text,command_fingerprint text,worker_id text,clock_binding_ref text,clock_sim_time text,valid_from_real timestamptz,valid_until_real timestamptz);
create table world_v2.postwar_beneficial_rent_publication_revocation(world_id text,publication_ref text);
create table world_v2.command_submission(world_id text,country_id text,command_id text,command_type text,office_id text,command_fingerprint text,sim_time bigint,canonical_payload text);
create table world_v2.postwar_source_revocation_fence(world_id text,revision bigint);
create table world_v2.runtime_admission_publication_revocation(world_id text,authorization_id text);
create table world_v2.world_actor_binding_revocation(world_id text,binding_ref text);
create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql as $$begin update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=new.world_id;return new;end$$;
create trigger a00_postwar_revocation_fence before insert on world_v2.runtime_admission_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.postwar_beneficial_rent_publication_revocation for each row execute function world_v2.advance_postwar_revocation_fence();
create trigger a00_postwar_revocation_fence before insert on world_v2.world_actor_binding_revocation for each row execute function world_v2.advance_postwar_revocation_fence();

create table world_v2.mock_paid(world_id text,country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint);
create function world_v2.read_beneficial_rent_paid_frontier(text,text,bigint,bigint)
returns table(country_id text,lease_id text,genesis_receipt_fingerprint text,paid_period_count bigint)
language sql as $$select country_id,lease_id,genesis_receipt_fingerprint,paid_period_count from world_v2.mock_paid where world_id=$1$$;
`);
  await installFixtureOwnerSplices(db, false);
  await db.query(
    'insert into world_v2.postwar_source_revocation_fence values($1,0)',
    [world],
  );
  const migration = await readFile(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await db.exec(
    migration.slice(
      0,
      migration.indexOf(
        'create or replace function world_v2.authoritative_sha256',
      ),
    ),
  );
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/continuous-owner/beneficial-rent-due-source-reader.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await db.query(
    "insert into private.season1_continuous_ticket values($1,$2,'SEED_FIXTURE','FP_SEED','ADMISSION_FIXTURE')",
    [world, registration],
  );
  await db.query(
    "insert into world_v2.opening_beneficial_rent_manifest values($1,'SEED_FIXTURE','MANIFEST_PIN')",
    [world],
  );
  await db.query('insert into world_v2.world_head values($1,0)', [world]);
  await db.query(
    'insert into world_v2.opening_beneficial_rent_lease_index values($1,$2,$3,$4,1,31,10)',
    [world, country, lease, fp],
  );
  await db.query(
    "insert into world_v2.opening_beneficial_rent_country_index values($1,$2,$3,'SOURCE_1','HASH_1')",
    [world, country, fp],
  );
  await db.query(
    "insert into world_v2.postwar_beneficial_rent_source values($1,$2,$3,'SOURCE_1','HASH_1','FP_SEED','ADMISSION_FIXTURE','RENT_REGISTRATION')",
    [world, country, fp],
  );
  await db.query('insert into world_v2.mock_paid values($1,$2,$3,$4,0)', [
    world,
    country,
    lease,
    fp,
  ]);
  const event = {
    scheduledEventId: key,
    idempotencyKey: key,
    eventType: 'BENEFICIAL_HOUSING_RENT_DUE_V1',
    priorityId: 'ORDER_PRIORITY_000',
    status: 'PENDING',
    dueSimTime: '11',
  };
  const clock = async (events) => {
    const v = {
      startReceiptId: 'START_FIXTURE',
      revision: '1',
      factSha256: fact,
      simTime: '11',
      schedulerBytes: JSON.stringify({ scheduledEvents: events }),
    };
    await db.query(
      'insert into private.mock_clock values($1,$2::jsonb) on conflict(world_id) do update set value=excluded.value',
      [world, JSON.stringify(v)],
    );
  };
  const read = async (reg = registration, revision = 1) =>
    (
      await db.query(
        'select world_v2.read_continuous_beneficial_rent_due_source($1,$2,$3,$4) s',
        [world, reg, revision, fact],
      )
    ).rows[0].s;
  await clock([event]);
  const valid = await read();
  assert.deepEqual(valid, {
    kind: 'BENEFICIAL_RENT',
    countryId: country,
    leaseId: lease,
    periodIndex: '0',
    genesisReceiptFingerprint: fp,
    expectedIdempotencyKey: key,
    dueSimTime: '11',
    lockedSimTime: '11',
    expectedWorldVersion: '0',
  });
  await assert.rejects(read('BAD_REG'), /OWNER_OR_HEAD_REQUIRED/);
  await assert.rejects(read(registration, 2), /OWNER_OR_HEAD_REQUIRED/);
  await clock([{ ...event, scheduledEventId: 'OTHER_ID' }]);
  await assert.rejects(read(), /EVENT_SCOPE/);
  await clock([event]);
  await db.exec('update world_v2.mock_paid set paid_period_count=1');
  await assert.rejects(read(), /EXACT_NEXT_ORIGINAL_REQUIRED/);
  await db.exec('update world_v2.mock_paid set paid_period_count=0');
  await clock([
    {
      ...event,
      eventType: 'SOME_OTHER_DOMAIN',
      dueSimTime: '10',
      scheduledEventId: 'OTHER',
      idempotencyKey: 'OTHER',
    },
    event,
  ]);
  assert.equal(await read(), null);
  await clock([event]);
  await db.query(
    "insert into world_v2.postwar_beneficial_rent_revocation values($1,'RENT_REGISTRATION')",
    [world],
  );
  await assert.rejects(read(), /EXACT_NEXT_ORIGINAL_REQUIRED/);
  for (const role of ['anon', 'authenticated', 'service_role'])
    assert.equal(
      (
        await db.query(
          "select has_function_privilege($1,'world_v2.read_continuous_beneficial_rent_due_source(text,text,bigint,text)','EXECUTE') allowed",
          [role],
        )
      ).rows[0].allowed,
      false,
    );
  console.log(
    fixturePort
      ? 'TEST_ONLY_PG17_RENT_CONTINUOUS_OWNER_EXACT_NEXT_SCOPE_PASS'
      : 'TEST_ONLY_PGLITE_RENT_CONTINUOUS_OWNER_EXACT_NEXT_SCOPE_PASS',
  );
} finally {
  await db.close();
}
