import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const fp = (x) => 'sha256:' + sha('SHA-256\n' + x);
const canon = (x) =>
  JSON.stringify(
    Object.fromEntries(
      Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    ),
  );
const f = 'sha256:' + 'a'.repeat(64),
  world = 'WORLD_FIXTURE',
  country = 'COUNTRY_A',
  lease = 'LEASE_A',
  pin = 'b'.repeat(64);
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
      const h = (
        await c.query(
          "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
        )
      ).rows[0];
      assert.equal(h.n, 'econmind_rent_paid_disposable');
      assert.equal(h.host, '127.0.0.1');
      assert.match(h.v, /PostgreSQL 17\./);
      return {
        exec: (s) => c.query(s),
        query: (s, a) => c.query(s, a),
        close: () => c.end(),
      };
    })()
  : new PGlite();
try {
  await db.exec(`create schema world_v2;create role anon;create role authenticated;create role service_role;
create table world_v2.world_head(world_id text primary key,world_version bigint);
create table world_v2.authoritative_event(world_id text,event_id text,event_type text,canonical_payload text,causation_command_id text,corrects_event_id text,world_version bigint,sim_time bigint,payload_sha256 text,primary key(world_id,event_id));
create table world_v2.command_submission(world_id text,command_id text,command_fingerprint text,country_id text,canonical_payload text,command_type text,office_id text,idempotency_key text,sim_time bigint,expected_world_version bigint,primary key(world_id,command_id));
create table world_v2.command_receipt(world_id text,command_id text,command_fingerprint text,outcome text,reason_code text,event_ids jsonb,sim_time bigint,world_version_before bigint,world_version_after bigint,primary key(world_id,command_id));
create table world_v2.command_queue(world_id text,command_id text,authority_kind text,queue_state text,available_at_sim_time bigint,primary key(world_id,command_id));
create table world_v2.financial_posting_batch(world_id text,causation_command_id text,batch_id text,event_ids jsonb,sim_time bigint,world_version_before bigint,world_version_after bigint,batch_fingerprint text,canonical_payload text,primary key(world_id,batch_id));
create table world_v2.opening_beneficial_rent_lease_index(world_id text,country_id text,lease_id text,receipt_fingerprint text,start_tick bigint,end_tick bigint,period_ticks bigint,primary key(world_id,country_id,lease_id));
create function world_v2.opening_beneficial_rent_compact_complete(text,text) returns boolean language sql as $$select $1='WORLD_FIXTURE' and $2=repeat('b',64)$$;
insert into world_v2.world_head values('WORLD_FIXTURE',3);
insert into world_v2.opening_beneficial_rent_lease_index values('WORLD_FIXTURE','COUNTRY_A','LEASE_A','sha256:'||repeat('a',64),1,301,100);`);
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
        '../../database/proposals/beneficial-rent-paid-frontier-verification.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const snapshot = async (fn) => {
    await db.exec('begin isolation level repeatable read');
    try {
      return await fn();
    } finally {
      await db.exec('rollback');
    }
  };
  const read = async (tick = 301, version = 3, p = pin) =>
    (
      await db.query(
        'select * from world_v2.read_beneficial_rent_paid_frontier($1,$2,$3,$4)',
        [world, p, tick, version],
      )
    ).rows;
  const put = async (index, version, opts = {}) => {
    const periodIndex = String(index),
      command = 'COMMAND_' + version,
      event = 'EVENT_' + version,
      commandFp = 'sha256:' + String(version).repeat(64),
      tick = opts.tick ?? 1 + (index + 1) * 100;
    const logical = sha(
      'SHA-256\n' + canon({ leaseId: lease, periodIndex, receipt: f }),
    )
      .slice(0, 48)
      .toUpperCase();
    const cp = canon({
      schemaVersion: 'beneficial-housing-rent-command.v1',
      genesisReceiptFingerprint: f,
      leaseId: lease,
      periodIndex,
    });
    const ep = canon({
      schemaVersion: 'beneficial-housing-rent-event.v1',
      genesisReceiptFingerprint: f,
      leaseId: lease,
      periodIndex,
    });
    const bp = canon({ fixture: 'shape-only' });
    await db.query(
      "insert into world_v2.command_submission values($1,$2,$3,$4,$5,'POSTWAR_BENEFICIAL_HOUSING_RENT_V1',null,$6,$7,$8)",
      [
        world,
        command,
        commandFp,
        country,
        cp,
        'BENEFICIAL_RENT_' + logical,
        tick,
        version - 1,
      ],
    );
    await db.query(
      "insert into world_v2.authoritative_event values($1,$2,'POSTWAR_BENEFICIAL_HOUSING_RENT_SETTLED_V1',$3,$4,null,$5,$6,$7)",
      [world, event, ep, command, version, tick, fp(ep)],
    );
    await db.query(
      "insert into world_v2.command_receipt values($1,$2,$3,'COMMITTED',null,$4::jsonb,$5,$6,$7)",
      [
        world,
        command,
        commandFp,
        JSON.stringify([event]),
        tick,
        version - 1,
        version,
      ],
    );
    await db.query(
      "insert into world_v2.command_queue values($1,$2,'VERSIONED_AUTOMATIC',$3,$4)",
      [world, command, opts.queue ?? 'FINALIZED', tick],
    );
    await db.query(
      'insert into world_v2.financial_posting_batch values($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9)',
      [
        world,
        command,
        'BATCH_BENEFICIAL_RENT_' + logical,
        JSON.stringify([event]),
        tick,
        version - 1,
        version,
        opts.badBatch ? 'sha256:' + 'f'.repeat(64) : fp(bp),
        bp,
      ],
    );
  };
  await assert.rejects(read(), /SNAPSHOT_REQUIRED/);
  await snapshot(async () => {
    assert.equal(Number((await read())[0].paid_period_count), 0);
  });
  await snapshot(async () => {
    await put(0, 1);
    await put(1, 2);
    assert.equal(Number((await read())[0].paid_period_count), 2);
  });
  await snapshot(async () => {
    await put(1, 1);
    await assert.rejects(read(), /NONCONTIGUOUS/);
  });
  await snapshot(async () => {
    await put(0, 1, { tick: 99 });
    await assert.rejects(read(), /NONCONTIGUOUS/);
  });
  await snapshot(async () => {
    await put(0, 1, { queue: 'PENDING' });
    await assert.rejects(read(), /NONCONTIGUOUS/);
  });
  await snapshot(async () => {
    await put(0, 1, { badBatch: true });
    await assert.rejects(read(), /NONCONTIGUOUS/);
  });
  await snapshot(async () => {
    await assert.rejects(read(301, 2), /STALE_HEAD/);
  });
  await snapshot(async () => {
    await assert.rejects(read(301, 3, 'f'.repeat(64)), /SCOPE_REQUIRED/);
  });
  for (const role of ['anon', 'authenticated', 'service_role'])
    assert.equal(
      (
        await db.query(
          "select has_function_privilege($1,'world_v2.read_beneficial_rent_paid_frontier(text,text,bigint,bigint)','EXECUTE') allowed",
          [role],
        )
      ).rows[0].allowed,
      false,
    );
  console.log(
    fixturePort
      ? 'TEST_ONLY_PG17_RENT_PAID_FRONTIER_EXACT_LINKS_PREFIX_AND_HOLD_PASS'
      : 'TEST_ONLY_PGLITE_RENT_PAID_FRONTIER_EXACT_LINKS_PREFIX_AND_HOLD_PASS',
  );
} finally {
  await db.close();
}
