// Explicit TEST_ONLY entry. Never accepts a DSN or a pre-existing cluster.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from 'pg';

const root = process.env.ECONMIND_TEST_REFERENCE_PG_ROOT;
assert(root && isAbsolute(root) && process.argv.length === 2);
assert(!Object.keys(process.env).some((k) => /^PG[A-Z]|DATABASE_URL/.test(k)));
const bin = join(root, 'usr/lib/postgresql/16/bin');
const exec = (name, ...args) =>
  execFileSync(join(bin, name), args, {
    encoding: 'utf8',
    timeout: 45000,
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', TZ: 'UTC' },
  });
assert.match(exec('postgres', '--version'), /\b16\.15\b/);
const hash = (data) => createHash('sha256').update(data).digest('hex');
const file = (p) =>
  readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const manifest = file('database/migrations/manifest.json');
assert.equal(
  hash(manifest),
  'e675bd8bd18ba6c51aeffa674320dba3ac79299b7e12eeef834fe28547f9025e',
);
const sql = file('database/isolated/preopen-continuous-lease.sql');
const cluster = randomUUID();
const dir = mkdtempSync('/tmp/preopen-pg-');
const data = join(dir, 'data');
const passwords = new Map(
  ['postgres', 'test_instance', 'test_record', 'test_state'].map((r) => [
    r,
    randomBytes(32).toString('hex'),
  ]),
);
const clients = [];
const database = 'preopen_test_only';
async function connect(user, db = database) {
  const c = new Client({
    host: dir,
    port: 5432,
    ssl: false,
    user,
    password: passwords.get(user),
    database: db,
    connectionTimeoutMillis: 3000,
    query_timeout: 8000,
  });
  await c.connect();
  clients.push(c);
  const {
    rows: [r],
  } = await c.query(
    'select system_user as auth,session_user as login,pg_backend_pid() as pid',
  );
  assert.equal(r.auth, 'scram-sha-256:' + user);
  assert.equal(r.login, user);
  return c;
}

async function provision(db) {
  await db.query(`
    create role preopen_test_custody nologin noinherit;
    create role preopen_test_operator nologin noinherit;
    create schema world_v2 authorization preopen_test_custody;
    create schema preopen_test authorization preopen_test_custody;`);
  for (const [i, m] of JSON.parse(manifest).migrations.slice(0, 6).entries()) {
    const source = file(m.path);
    assert.equal(m.release_order, i + 1);
    assert.equal(hash(source), m.sha256);
    await db.query(source);
    if (i === 0) await db.query('set role preopen_test_custody');
  }
  await db.query(`
    create table preopen_test.authority(
      world_id text primary key, holder_id text not null, approval text unique not null,
      login_name name not null, login_oid oid not null, session_pid integer not null,
      server_start timestamptz not null, execution text not null, mode text not null,
      intake text not null, hold boolean not null, recovery text not null, revoked boolean not null,
      verified_rows integer not null, distinct_keys integer not null, different_rows integer not null,
      witness_digest text not null, no_prior_lineage boolean not null,
      ttl_ms integer not null, valid_from timestamptz not null, valid_until timestamptz not null
    );
    revoke all on all functions in schema world_v2 from public;
    grant usage,create on schema preopen_test to preopen_test_operator;
    grant usage on schema world_v2 to preopen_test_operator;
    grant select,insert,update(renewed_at_real,lease_expires_at_real)
      on world_v2.world_writer_lease to preopen_test_operator;
    reset role;`);
  await db.query(sql);
  // Random local SCRAM secrets never enter the evidence. There is no role membership.
  for (const [user, password] of passwords) {
    if (user !== 'postgres')
      await db.query(
        `create role ${user} login noinherit password '${password}'`,
      );
  }
  await db.query(`
    set role preopen_test_custody;
    revoke create on schema preopen_test from preopen_test_operator;
    create view preopen_test.original as
      select world_id,ordinal,approval,holder_id,recorded_at,fencing_token,acquired_at_real,
        renewed_at_real,lease_expires_at_real from preopen_test.fact;
    create view preopen_test.current_lease as
      select l.*,a.approval,a.revoked,clock_timestamp() as observed
      from world_v2.world_writer_lease l join preopen_test.authority a using(world_id);
    grant usage on schema preopen_test to test_instance,test_record,test_state;
    grant select on preopen_test.original to test_record;
    grant select on preopen_test.current_lease to test_state;
    reset role;
    grant execute on function preopen_test.transition(text,text,bigint) to test_instance;
    alter role test_record set default_transaction_read_only=on;
    alter role test_state set default_transaction_read_only=on;`);
}

async function check(db) {
  const [actor, history, state, other] = await Promise.all(
    ['test_instance', 'test_record', 'test_state', 'test_instance'].map((u) =>
      connect(u),
    ),
  );
  assert.equal(
    new Set([actor, history, state, other].map((c) => c.processID)).size,
    4,
  );
  for (const client of [actor, history, state]) {
    const {
      rows: [r],
    } = await client.query(`select
      has_schema_privilege('world_v2','usage') as base,
      has_function_privilege('preopen_test.transition(text,text,bigint)','execute') as execute,
      has_table_privilege('preopen_test.original','select') as original,
      has_table_privilege('preopen_test.current_lease','select') as current,
      current_setting('transaction_read_only') as ro`);
    assert.deepEqual(r, {
      base: false,
      execute: client === actor,
      original: client === history,
      current: client === state,
      ro: client === actor ? 'off' : 'on',
    });
  }
  const world = 'WORLD_TEST_ONLY_HOLD';
  const grant = 'TEST_ONLY_DECISION';
  // A synthetic, independent control fixture. No simulated import or real attestation.
  await db.query('insert into world_v2.world_head(world_id) values($1)', [
    world,
  ]);
  await db.query(
    `insert into preopen_test.authority
    select $1,'TEST_ONLY_HOLDER',$2,rolname,oid,$3,pg_postmaster_start_time(),
      'CONTINUOUS','PREOPEN','CLOSED',true,'CLEAR',false,490,490,0,$4,false,
      3500,clock_timestamp(),clock_timestamp()+interval '60 seconds'
      from pg_roles where rolname='test_instance'`,
    [world, grant, actor.processID, hash('TEST_ONLY_INDEPENDENT_WITNESS')],
  );
  const apply = (c, n) =>
    c.query('select preopen_test.transition($1,$2,$3)', [world, grant, n]);
  const readFacts = async () =>
    (
      await history.query(
        'select * from preopen_test.original order by ordinal',
      )
    ).rows;
  const readState = async () =>
    (await state.query('select * from preopen_test.current_lease')).rows;
  const unchanged = async () =>
    (
      await db.query(`select world_version,event_sequence,
    (select count(*) from world_v2.command_queue) as queue,
    (select count(*) from world_v2.command_submission) as command,
    (select count(*) from world_v2.command_receipt) as receipt,
    (select count(*) from world_v2.authoritative_event) as events from world_v2.world_head`)
    ).rows;
  const baseline = await unchanged();
  assert.deepEqual(Object.values(baseline[0]), Array(6).fill('0'));
  await assert.rejects(apply(actor, 0), { code: '42501' }); // No affirmative lineage evidence.
  await db.query(
    'update preopen_test.authority set no_prior_lineage=true,verified_rows=489',
  );
  await assert.rejects(apply(actor, 0), { code: '42501' });
  await db.query('update preopen_test.authority set verified_rows=490');
  await db.query('update preopen_test.authority set distinct_keys=489');
  await assert.rejects(apply(actor, 0), { code: '42501' });
  await db.query(
    'update preopen_test.authority set distinct_keys=490,different_rows=1',
  );
  await assert.rejects(apply(actor, 0), { code: '42501' });
  await db.query('update preopen_test.authority set different_rows=0');
  await assert.rejects(apply(other, 0), { code: '42501' }); // Same login, different backend.
  assert.deepEqual(await readFacts(), []);
  assert.deepEqual(await readState(), []);
  const step = async (n) => {
    await actor.query('begin isolation level read committed');
    // PG16 can retain unflushed counters for previous work by this same backend.
    // Compare deltas within a single transaction, including any unexpected target.
    const stats = async () =>
      (
        await actor.query(`select relname as name,n_tup_ins::int as i,n_tup_upd::int as u,n_tup_del::int as d
      from pg_stat_xact_user_tables order by relid`)
      ).rows;
    const before = await stats();
    await apply(actor, n);
    const rows = (await stats())
      .flatMap(({ name, i, u, d }, j) => {
        assert.equal(name, before[j].name);
        assert.equal(d, before[j].d);
        return i === before[j].i && u === before[j].u
          ? []
          : [{ name, inserts: i - before[j].i, updates: u - before[j].u }];
      })
      .sort((l, r) => l.name.localeCompare(r.name));
    const changed = [{ name: 'fact', inserts: 1, updates: 0 }];
    if (n > 0)
      changed.push({
        name: 'world_writer_lease',
        inserts: n === 1 ? 1 : 0,
        updates: n === 1 ? 0 : 1,
      });
    assert.deepEqual(rows, changed);
    assert.equal((await readFacts()).length, n);
    assert.equal((await readState()).length, n === 2 ? 1 : 0);
    await actor.query('commit');
    const facts = await readFacts();
    assert.deepEqual(
      facts.map((f) => Number(f.ordinal)),
      Array.from({ length: n + 1 }, (_, i) => i),
    );
    return facts.at(-1);
  };
  await step(0);
  assert.deepEqual(await readState(), []);
  await assert.rejects(apply(other, 1), { code: '42501' });
  const first = await step(1);
  await assert.rejects(apply(other, 2), { code: '42501' });
  await wait(1600);
  const renewal = await step(2);
  const expiry = first.lease_expires_at_real;
  assert(
    renewal.renewed_at_real < expiry && renewal.lease_expires_at_real > expiry,
  );
  let current;
  for (let i = 0; i < 100; i++) {
    await wait(75);
    [current] = await readState();
    if (current.observed > expiry) break;
  }
  assert(current.observed > expiry);
  assert(current.observed < current.lease_expires_at_real && !current.revoked);
  const records = await readFacts();
  assert.deepEqual(records[1], first);
  assert.deepEqual(records[2], renewal);
  for (const k of [
    'world_id',
    'approval',
    'holder_id',
    'fencing_token',
    'acquired_at_real',
  ]) {
    assert.deepEqual(current[k], first[k]);
  }
  assert.equal(current.fencing_token, '1');
  assert.deepEqual(current.renewed_at_real, renewal.renewed_at_real);
  assert.deepEqual(
    current.lease_expires_at_real,
    renewal.lease_expires_at_real,
  );
  // A committed revocation must win over a later attempted transition.
  await db.query('begin isolation level read committed');
  await db.query('update preopen_test.authority set revoked=true');
  const denied = assert.rejects(apply(actor, 3), { code: '42501' });
  let blocked = false;
  for (let i = 0; !blocked && i < 100; i++) {
    const {
      rows: [r],
    } = await db.query('select $1::int=any(pg_blocking_pids($2)) as blocked', [
      db.processID,
      actor.processID,
    ]);
    blocked = r.blocked;
    if (!blocked) await wait(10);
  }
  await db.query('commit');
  await denied;
  assert(blocked);
  assert.deepEqual(await readFacts(), records);
  const after = await readState();
  assert.equal(after.length, 1);
  assert(after[0].revoked);
  assert.deepEqual(after[0], {
    ...current,
    revoked: true,
    observed: after[0].observed,
  });
  assert.deepEqual(await unchanged(), baseline);
  // In a second scope, a physical lineage vetoes even an affirmative assertion.
  const old = 'WORLD_TEST_ONLY_HISTORY';
  await db.query('insert into world_v2.world_head(world_id) values($1)', [old]);
  await db.query(
    `insert into world_v2.world_writer_lease
    select $1,'OTHER_HOLDER',1,t,t,t+interval '50 milliseconds' from (select clock_timestamp() t) s`,
    [old],
  );
  await db.query(
    `insert into preopen_test.authority
    select $1,holder_id,'TEST_HISTORY',login_name,login_oid,session_pid,server_start,
      execution,mode,intake,hold,recovery,false,verified_rows,distinct_keys,different_rows,
      witness_digest,true,ttl_ms,valid_from,valid_until from preopen_test.authority where world_id=$2`,
    [old, world],
  );
  await wait(75);
  const existing = (await readState()).find((r) => r.world_id === old);
  assert(existing.lease_expires_at_real < existing.observed);
  await assert.rejects(
    actor.query('select preopen_test.transition($1,$2,0)', [
      old,
      'TEST_HISTORY',
    ]),
    { code: '55000' },
  );
  assert.deepEqual(await readFacts(), records);
  const retained = (await readState()).find((r) => r.world_id === old);
  assert.deepEqual(retained, { ...existing, observed: retained.observed });
  console.log(
    JSON.stringify({
      scope: 'TEST_ONLY',
      sql: hash(sql),
      postgres: '16.15',
      separateScramReaders: 2,
      transitions: records.length,
      firstExpiry: expiry,
      observed: current.observed,
      expiry: current.lease_expires_at_real,
      fence: current.fencing_token,
      revocationLockWait: blocked,
      revoked: '42501',
      priorLineage: '55000',
      businessChanges: 0,
    }),
  );
}

let running = false;
try {
  const pw = join(dir, 'init');
  writeFileSync(pw, passwords.get('postgres') + '\n', { mode: 0o600 });
  exec(
    'initdb',
    '-D',
    data,
    '-U',
    'postgres',
    '--no-locale',
    '-E',
    'UTF8',
    '--auth-host=reject',
    '--auth-local=scram-sha-256',
    '--pwfile=' + pw,
  );
  exec(
    'pg_ctl',
    '-D',
    data,
    '-l',
    join(dir, 'pg.log'),
    '-w',
    '-o',
    `-c listen_addresses='' -c unix_socket_directories=${dir} -c unix_socket_permissions=0700 -c cluster_name=${cluster} -c log_min_error_statement=panic`,
    'start',
  );
  running = true;
  const admin = await connect('postgres', 'postgres');
  const {
    rows: [server],
  } = await admin.query(`select current_setting('server_version_num') as v,
    current_setting('listen_addresses') as net,current_setting('cluster_name') as id,
    current_setting('data_directory') as dir,current_setting('unix_socket_directories') as socket`);
  assert.deepEqual(server, {
    v: '160015',
    net: '',
    id: cluster,
    dir: data,
    socket: dir,
  });
  await admin.query('create database preopen_test_only');
  const db = await connect('postgres');
  await provision(db);
  await check(db);
} finally {
  await Promise.allSettled(clients.map((c) => c.end()));
  if (running) {
    exec('pg_ctl', '-D', data, '-m', 'fast', '-w', 'stop');
    rmSync(dir, { recursive: true });
  }
}
