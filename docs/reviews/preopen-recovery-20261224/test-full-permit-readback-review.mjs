import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
const read = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
const src = read('./preopen-epoch-owner-review-candidate.sql'),
  old = read(
    '../../../database/proposals/preopen-owner/registered-preopen.sql',
  ),
  orig = read(
    '../../../database/migrations/artifacts/0005_world_v2_writer_lease_fencing.sql',
  ),
  review = read('./preopen-epoch-full-permit-readback-review.sql');
const table = (s, name) => {
  const r = s.match(
    new RegExp('create table world_v2\\.' + name + ' \\([\\s\\S]+?\\n\\);'),
  );
  assert(r);
  return r[0];
};
const fn = (s, name) => {
  const r = s.match(
    new RegExp('create function world_v2\\.' + name + '\\([\\s\\S]+?\\$\\$;'),
  );
  assert(r);
  return r[0];
};
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
  q = "'" + world + "'",
  h = 'a'.repeat(64);
const db = new PGlite();
const sql =
  'create schema world_v2;create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);insert into world_v2.world_head values(' +
  q +
  ',0,0);' +
  table(orig, 'world_writer_lease') +
  table(old, 'preopen_ticket') +
  table(src, 'preopen_epoch_ticket') +
  table(src, 'preopen_epoch_registration') +
  table(src, 'preopen_epoch_lease_fact') +
  fn(src, 'preopen_epoch_clock_unstarted') +
  fn(src, 'verify_preopen_epoch_issued_permit');
const expected = {
  world_id: world,
  registration_ref: 'FIXTURE_TEST',
  holder_id: 'FIXTURE_HOST',
  batch_id: 'DUALADMIN_' + 'A'.repeat(64),
  admission_ref: 'ADMISSION_' + 'B'.repeat(64),
  capacity_binding_sha256: 'a'.repeat(64),
  target_sha256: 'b'.repeat(64),
  release_sha256: 'c'.repeat(64),
  witness_sha256: 'd'.repeat(64),
  instance_sha256: 'e'.repeat(64),
  login_oid: 123,
  session_pid: 456,
  server_start: '2026-01-01T00:00:00.000Z',
  backend_start: '2026-01-01T00:00:00.000Z',
  revision: 0,
  ttl_ms: 30000,
  valid_from: '2026-01-01T00:00:00.000Z',
  valid_until: '2026-01-01T00:02:00.000Z',
  authority_epoch: 1,
  native_run_id: 11,
  authority_sha256: h,
  authority_until: '2026-01-01T01:00:00.000Z',
};
const verify =
  'select world_v2.verify_preopen_epoch_issued_permit_full($1,$2,$3,$4,$5,$6,$7) as exact';
const call = async (body = expected, prior = null) =>
  (
    await db.query(verify, [
      world,
      1,
      'FIXTURE_TEST',
      11,
      h,
      prior,
      JSON.stringify(body),
    ])
  ).rows[0].exact;
try {
  assert.match(review, /REVIEW_ONLY_FULL_PERMIT_READBACK/);
  assert.ok(review.trimEnd().endsWith('rollback;'));
  await db.exec(sql);
  await assert.rejects(
    db.exec(
      "do $review$ begin raise exception 'REVIEW_ONLY_FULL_PERMIT_READBACK'; end $review$;",
    ),
    /REVIEW_ONLY_FULL_PERMIT_READBACK/,
  );
  await db.exec(
    fn(review, 'verify_preopen_epoch_issued_permit_full') +
      'revoke all on function world_v2.verify_preopen_epoch_issued_permit_full(text,bigint,text,bigint,text,jsonb,jsonb) from public;grant execute on function world_v2.verify_preopen_epoch_issued_permit_full(text,bigint,text,bigint,text,jsonb,jsonb) to postgres;create role fixture_writer;grant usage on schema world_v2 to fixture_writer;',
  );
  await db.query(
    'insert into world_v2.preopen_epoch_ticket select (jsonb_populate_record(null::world_v2.preopen_epoch_ticket,$1::jsonb)).*',
    [JSON.stringify(expected)],
  );
  await assert.rejects(call(), (e) => e.code === '42501');
  await db.exec("set timezone='Asia/Shanghai'; begin read only");
  assert.equal(
    await call(),
    true,
    'exact expired row must remain reconcilable',
  );
  const mutations = {
    world_id: 'OTHER_WORLD',
    registration_ref: 'OTHER_REG',
    holder_id: 'OTHER_HOLDER',
    batch_id: 'DUALADMIN_' + 'C'.repeat(64),
    admission_ref: 'ADMISSION_' + 'D'.repeat(64),
    capacity_binding_sha256: 'f'.repeat(64),
    target_sha256: 'f'.repeat(64),
    release_sha256: 'f'.repeat(64),
    witness_sha256: 'f'.repeat(64),
    instance_sha256: 'f'.repeat(64),
    login_oid: 321,
    session_pid: 654,
    server_start: '2026-01-01T00:00:01.000Z',
    backend_start: '2026-01-01T00:00:01.000Z',
    revision: 1,
    ttl_ms: 60000,
    valid_from: '2026-01-01T00:00:01.000Z',
    valid_until: '2026-01-01T00:03:00.000Z',
    authority_epoch: 2,
    native_run_id: 12,
    authority_sha256: 'b'.repeat(64),
    authority_until: '2026-01-01T02:00:00.000Z',
  };
  for (const [k, value] of Object.entries(mutations))
    assert.equal(await call({ ...expected, [k]: value }), false, k);
  for (const body of [
    [],
    null,
    { ...expected, extra: 'x' },
    { ...expected, session_pid: 'invalid' },
    { ...expected, valid_until: 'invalid time' },
    Object.fromEntries(
      Object.entries(expected).filter(([k]) => k !== 'authority_until'),
    ),
  ])
    assert.equal(await call(body), false);
  assert.equal(await call(expected, { authorityEpoch: '1' }), false);
  await db.exec('rollback; set role fixture_writer; begin read only;');
  await assert.rejects(call(), (e) => e.code === '42501');
  await db.exec('rollback; reset role');
  assert.equal(
    (
      await db.query(
        'select count(*)::int as n from world_v2.preopen_epoch_ticket',
      )
    ).rows[0].n,
    1,
  );
  console.log(
    'FULL_PERMIT_READBACK_SYNTHETIC_PASS: exact expired row accepted, 22 distinct field mutations and malformed/role/transaction/previous-lineage rejected; one immutable synthetic row, no real source or production.',
  );
} finally {
  await db.close();
}
