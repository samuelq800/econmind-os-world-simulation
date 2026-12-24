import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyPreopenReadPool,
  requirePreopenReadPin,
} from '../../apps/world-api/src/runtime/registered-preopen-database-config.ts';
const role = 'world_v2_reader_fixture';
const env = {
  WORLD_PREOPEN_DATABASE_TRANSPORT: 'linked-session-v1',
  WORLD_PREOPEN_EXPECTED_READ_LOGIN: role,
};
const stamp = {
  login: role,
  effective_login: role,
  auth: 'scram-sha-256:' + role,
  login_oid: '42',
  session_pid: 78,
  backend_start: '2030-01-01 00:01Z',
  server_start: '2030-01-01 00:00Z',
  read_only: 'on',
  default_read_only: 'on',
  rolcanlogin: true,
  rolsuper: false,
  rolbypassrls: false,
  rolcreaterole: false,
  rolcreatedb: false,
  rolreplication: false,
};
function fake(a = { ...stamp }, b = { ...stamp }) {
  const seen = [],
    released = [];
  let i = 0;
  return {
    seen,
    released,
    pool: {
      connect: async () => ({
        query: async (sql) => {
          seen.push(sql);
          const x = [a, b][i++];
          if (x instanceof Error) throw x;
          return { rowCount: x ? 1 : 0, rows: x ? [x] : [] };
        },
        release: (destroy) => released.push(destroy),
      }),
    },
  };
}
test('direct mode unchanged', () =>
  assert.equal(requirePreopenReadPin({}, role), false));
test('reviewed role must equal independent env pin', () => {
  assert.equal(requirePreopenReadPin(env, role), true);
  assert.throws(() => requirePreopenReadPin(env, 'other'));
  assert.throws(() =>
    requirePreopenReadPin(
      { ...env, WORLD_PREOPEN_EXPECTED_READ_LOGIN: 'postgres' },
      'postgres',
    ),
  );
});
test('two stable scoped SCRAM readonly sessions pass and release', async () => {
  const f = fake();
  await verifyPreopenReadPool(f.pool, role);
  assert.equal(f.seen.length, 2);
  assert.ok(f.seen.every((s) => s.startsWith('SELECT')));
  assert.deepEqual(f.released, [false]);
});
for (const [name, key, value] of [
  ['wrong role', 'login', 'wrong'],
  ['wrong effective role', 'effective_login', 'wrong'],
  ['not SCRAM', 'auth', 'password'],
  ['rotated PID', 'session_pid', 79],
  ['rotated OID', 'login_oid', '43'],
  ['changed backend', 'backend_start', 'changed'],
  ['restarted server', 'server_start', 'changed'],
  ['write transaction', 'read_only', 'off'],
  ['default read-write', 'default_read_only', 'off'],
  ['superuser', 'rolsuper', true],
  ['bypass RLS', 'rolbypassrls', true],
  ['create role privilege', 'rolcreaterole', true],
  ['create db privilege', 'rolcreatedb', true],
  ['replication privilege', 'rolreplication', true],
  ['no login', 'rolcanlogin', false],
])
  test(name + ' fails closed and destroys client', async () => {
    const f = fake({ ...stamp }, { ...stamp, [key]: value });
    await assert.rejects(verifyPreopenReadPool(f.pool, role));
    assert.deepEqual(f.released, [true]);
  });
test('missing or unavailable identity destroys client', async () => {
  for (const b of [null, new Error('db unavailable')]) {
    const f = fake({ ...stamp }, b);
    await assert.rejects(verifyPreopenReadPool(f.pool, role));
    assert.deepEqual(f.released, [true]);
  }
});
test('publisher disabled requires stable reader and strict positive ACL on both observations', async () => {
  const scoped = {
    ...stamp,
    no_raw_mutation: true,
    no_seat_publisher_membership: true,
  };
  const f = fake(scoped, { ...scoped });
  await verifyPreopenReadPool(f.pool, role, true);
  assert.equal(f.seen.length, 2);
  assert.ok(
    f.seen.every(
      (s) =>
        s.includes('no_raw_mutation') &&
        s.includes('no_seat_publisher_membership') &&
        s.includes('has_any_column_privilege'),
    ),
  );
  assert.deepEqual(f.released, [false]);
  for (const bad of [
    { ...scoped, no_raw_mutation: false },
    { ...scoped, no_seat_publisher_membership: false },
    { ...scoped, no_raw_mutation: 'true' },
    { ...scoped, no_seat_publisher_membership: undefined },
    { ...scoped, session_pid: 79 },
  ]) {
    const rejected = fake(scoped, bad);
    await assert.rejects(verifyPreopenReadPool(rejected.pool, role, true));
    assert.deepEqual(rejected.released, [true]);
  }
});
