import test from 'node:test';
import assert from 'node:assert/strict';
import {
  preopenDatabaseConfig,
  samePreopenIdentity,
} from '../../apps/world-api/src/runtime/registered-preopen-database-config.ts';

const project = 'vimksjrhaxdpnkvgsavz';
const host = 'aws-0-ap-northeast-1.pooler.supabase.com';
const direct = 'db.' + project + '.supabase.co';
const keys = ['READ', 'PREOPEN_WRITER', 'PREOPEN_FACT', 'PREOPEN_STATE'].map(
  (s) => 'WORLD_NODE_' + s + '_DATABASE_URL',
);
const roles = [
  'world_v2_test_reader',
  'world_v2_preopen_writer',
  'world_v2_preopen_fact',
  'world_v2_preopen_state',
];
const env = (pool = true) =>
  Object.fromEntries([
    ...keys.map((key, i) => [
      key,
      'postgresql://' +
        roles[i] +
        (pool ? '.' + project : '') +
        ':fixture@' +
        (pool ? host : direct) +
        ':5432/postgres',
    ]),
    ...(pool
      ? [
          ['WORLD_PREOPEN_DATABASE_TRANSPORT', 'linked-session-v1'],
          ['WORLD_PREOPEN_EXPECTED_READ_LOGIN', roles[0]],
        ]
      : []),
  ]);
test('direct remains default; only the reviewed session endpoint is an opt-in', () => {
  for (const e of [env(false), env()]) {
    const result = preopenDatabaseConfig(e, project);
    assert.equal(result.length, 4);
    for (const c of result)
      assert.deepEqual(c.ssl, { rejectUnauthorized: true });
  }
});
for (const [name, mutate] of [
  ['no explicit opt-in', (e) => delete e.WORLD_PREOPEN_DATABASE_TRANSPORT],
  ['unknown mode', (e) => (e.WORLD_PREOPEN_DATABASE_TRANSPORT = 'transaction')],
  ['absent reader pin', (e) => delete e.WORLD_PREOPEN_EXPECTED_READ_LOGIN],
  [
    'wrong reader pin',
    (e) => (e.WORLD_PREOPEN_EXPECTED_READ_LOGIN = 'other_reader'),
  ],
  [
    'admin login',
    (e) => {
      e.WORLD_PREOPEN_EXPECTED_READ_LOGIN = 'postgres';
      e[keys[0]] = e[keys[0]].replace(roles[0], 'postgres');
    },
  ],
  [
    'reserved supabase login',
    (e) => {
      e.WORLD_PREOPEN_EXPECTED_READ_LOGIN = 'supabase_admin';
      e[keys[0]] = e[keys[0]].replace(roles[0], 'supabase_admin');
    },
  ],
  [
    'wrong tenant in writer',
    (e) => (e[keys[1]] = e[keys[1]].replace('.' + project, '.other')),
  ],
  ['no tenant', (e) => (e[keys[2]] = e[keys[2]].replace('.' + project, ''))],
  [
    'another region',
    (e) => (e[keys[2]] = e[keys[2]].replace('ap-northeast-1', 'us-east-1')),
  ],
  [
    'wrong hostname',
    (e) => (e[keys[2]] = e[keys[2]].replace(host, host + '.invalid')),
  ],
  [
    'wrong dedicated role',
    (e) => (e[keys[1]] = e[keys[1]].replace(roles[1], 'postgres')),
  ],
  [
    'transaction port',
    (e) => (e[keys[2]] = e[keys[2]].replace('5432', '6543')),
  ],
  ['mixed transports', (e) => (e[keys[0]] = env(false)[keys[0]])],
  [
    'duplicate role',
    (e) => {
      e.WORLD_PREOPEN_EXPECTED_READ_LOGIN = roles[1];
      e[keys[0]] = e[keys[1]];
    },
  ],
  ['TLS URL override', (e) => (e[keys[2]] += '?sslmode=disable')],
  ['other DB', (e) => (e[keys[3]] = e[keys[3]].replace('/postgres', '/other'))],
  ['URL fragment', (e) => (e[keys[1]] += '#fragment')],
])
  test('rejects ' + name, () => {
    const e = env();
    mutate(e);
    assert.throws(() => preopenDatabaseConfig(e, project));
  });
test('transport cannot be enabled for another project', () =>
  assert.throws(() => preopenDatabaseConfig(env(), 'other')));
const expected = roles[1];
const stamp = {
  login: expected,
  effective_login: expected,
  auth: 'scram-sha-256:' + expected,
  login_oid: '42',
  session_pid: 78,
  server_start: '2030-01-01 00:00Z',
  backend_start: '2030-01-01 00:01Z',
  read_only: 'off',
};
test('two observations of same authenticated backend agree', () =>
  assert.equal(samePreopenIdentity(stamp, { ...stamp }, expected), true));
for (const key of Object.keys(stamp))
  test('rejects changed ' + key, () =>
    assert.equal(
      samePreopenIdentity(stamp, { ...stamp, [key]: 'changed' }, expected),
      false,
    ),
  );
test('a non-SCRAM connection cannot attest itself twice', () => {
  const a = { ...stamp, auth: null };
  assert.equal(samePreopenIdentity(a, a, expected), false);
});
test('two invalid background PID values are not evidence', () => {
  const a = { ...stamp, session_pid: 0 };
  assert.equal(samePreopenIdentity(a, a, expected), false);
});
