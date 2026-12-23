// Isolated native direct-worker role restoration. Never connect to production.
import assert from 'node:assert/strict';
import pg from 'pg';
import { createPostwarSocialSourceRoleScope } from '../../apps/world-worker/dist/persistence/postwar-social-position-runtime.js';

const port = Number(process.env.FIXTURE_PORT);
assert.ok(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const connect = (user) =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    database: 'postgres',
    user,
    password: 'fixture-only-password',
    statement_timeout: 10000,
  });
const admin = connect('postgres');
await admin.connect();
let worker;
try {
  const cluster = (
    await admin.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(cluster.n, 'econmind_continuous_disposable');
  assert.equal(cluster.host, '127.0.0.1');
  assert.match(cluster.v, /PostgreSQL 17\./);
  await admin.query(`
    create role worker_fixture login nosuperuser nocreaterole nocreatedb nobypassrls noinherit password 'fixture-only-password';
    create role world_v2_social_source_reader nologin;
    create role world_v2_social_source_owner nologin;
    create role world_v2_social_source_publisher nologin;
    grant world_v2_social_source_reader to worker_fixture with inherit false,set true;
    create table public.fixture_role_lock(n int);
    grant select on public.fixture_role_lock to world_v2_social_source_reader;
  `);
  worker = connect('worker_fixture');
  await worker.connect();
  const scope = createPostwarSocialSourceRoleScope({
    workerRole: 'worker_fixture',
  });
  const tx = { query: (sql, args) => worker.query(sql, args) };
  const readRole = async () =>
    (
      await worker.query(
        "select current_user as current_name,session_user as session_name,current_setting('role') as setting,system_user",
      )
    ).rows[0];
  await worker.query('begin');
  assert.equal((await readRole()).setting, 'none');
  await scope.withSourceReaderFrom(tx, async () => {
    assert.equal((await readRole()).setting, 'world_v2_social_source_reader');
    await worker.query(
      'lock table public.fixture_role_lock in access share mode',
    );
  });
  const restored = await readRole();
  assert.equal(restored.current_name, 'worker_fixture');
  assert.equal(restored.setting, 'none');
  assert.equal(restored.system_user, 'scram-sha-256:worker_fixture');
  await assert.rejects(
    admin.query(
      'begin;lock table public.fixture_role_lock in access exclusive mode nowait',
    ),
    { code: '55P03' },
  );
  await admin.query('rollback');
  await worker.query('rollback');
  await worker.query('begin;set local role worker_fixture');
  await scope.withSourceReaderFrom(tx, async () => {});
  assert.equal((await readRole()).setting, 'worker_fixture');
  await worker.query('rollback');
  assert.equal((await readRole()).setting, 'none');
  await worker.query('begin');
  await assert.rejects(
    scope.withSourceReaderFrom(tx, async () => {
      throw Error('TEST_ONLY_EXPECTED_SOURCE_FAILURE');
    }),
    /TEST_ONLY_EXPECTED_SOURCE_FAILURE/,
  );
  assert.equal((await readRole()).setting, 'none');
  await worker.query('rollback');
  console.log(
    'TEST_ONLY_PG17_DIRECT_WORKER_ROLE_RESTORE_AND_LOCK_RETENTION_PASS',
  );
} finally {
  await worker?.end();
  await admin.end();
}
