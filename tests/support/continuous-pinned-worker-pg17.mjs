// Owned native loopback fixture only; no production identity, pool or credentials.
import assert from 'node:assert/strict';
import pg from 'pg';
import {
  createPinnedRegisteredWorker,
  isPinnedRegisteredWorker,
} from '../../apps/world-api/src/runtime/registered-pinned-worker.ts';
const port = Number(process.env.FIXTURE_PORT);
assert.ok(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const config = (user) => ({
  host: '127.0.0.1',
  port,
  database: 'postgres',
  user,
  password: 'fixture-only-password',
  max: 2,
  statement_timeout: 10000,
});
const admin = new pg.Client(config('postgres'));
await admin.connect();
try {
  const c = (
    await admin.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(c.n, 'econmind_continuous_disposable');
  assert.equal(c.host, '127.0.0.1');
  assert.match(c.v, /PostgreSQL 17\./);
  await admin.query(
    "create role pinned_worker_fixture login nosuperuser nocreaterole nocreatedb nobypassrls noinherit password 'fixture-only-password'",
  );
  const raw = new pg.Pool(config('pinned_worker_fixture'));
  const bound = await createPinnedRegisteredWorker(
    raw,
    'pinned_worker_fixture',
  );
  assert.equal(isPinnedRegisteredWorker(bound), true);
  assert.equal(isPinnedRegisteredWorker({ ...bound }), false);
  const pid = bound.proof.pid;
  const first = await bound.pool.connect();
  await first.query('begin');
  assert.equal((await first.query('select pg_backend_pid() n')).rows[0].n, pid);
  let secondGranted = false;
  const secondP = bound.pool.connect().then((c) => {
    secondGranted = true;
    return c;
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.equal(secondGranted, false);
  await first.query('commit');
  first.release();
  const second = await secondP;
  assert.equal(
    (await second.query('select pg_backend_pid() n')).rows[0].n,
    pid,
  );
  second.release();
  assert.equal(
    (await bound.pool.query('select pg_backend_pid() n')).rows[0].n,
    pid,
  );
  assert.equal(raw.totalCount, 1);
  const active = await bound.pool.connect();
  await active.query('begin');
  const close = bound.close();
  await assert.rejects(
    bound.pool.connect(),
    /CONTINUOUS_PINNED_WORKER_UNAVAILABLE/,
  );
  assert.equal(
    (await active.query('select pg_backend_pid() n')).rows[0].n,
    pid,
  );
  await active.query('rollback');
  active.release();
  await close;
  await assert.rejects(
    bound.pool.query('select 1'),
    /CONTINUOUS_PINNED_WORKER_UNAVAILABLE/,
  );
  const other = new pg.Pool(config('pinned_worker_fixture'));
  const retired = await createPinnedRegisteredWorker(
    other,
    'pinned_worker_fixture',
  );
  const lease = await retired.pool.connect();
  lease.release(Error('TEST_ONLY_UNKNOWN_COMMIT'));
  await assert.rejects(
    retired.pool.query('select 1'),
    /CONTINUOUS_PINNED_WORKER_UNAVAILABLE/,
  );
  await retired.close();
  const wrong = new pg.Pool(config('postgres'));
  await assert.rejects(
    createPinnedRegisteredWorker(wrong, 'pinned_worker_fixture'),
    /CONTINUOUS_DIRECT_SCRAM_SESSION_PROOF_REQUIRED/,
  );
  console.log('TEST_ONLY_PG17_PINNED_DIRECT_WORKER_SERIAL_DRAIN_RETIRE_PASS');
} finally {
  await admin.end();
}
