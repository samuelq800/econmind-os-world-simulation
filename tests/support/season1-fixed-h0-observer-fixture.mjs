import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const templatePath = 'database/proposals/season1-h0-observer/install.sql';
const hash = (value) => createHash('sha256').update(value).digest('hex');
export const observerLogin = 'world_v2_season1_h0_observer';
const query = 'select world_v2.observe_season1_h0_enrollment() as observation';

export async function readFixtureObserver(connection) {
  const client = await connection.connect();
  try {
    await client.query('begin isolation level repeatable read read only');
    return (await client.query(query)).rows[0].observation;
  } finally {
    await client.query('rollback');
    client.release();
  }
}

export async function installFixtureObserver({
  admin,
  registrar,
  observer,
  writer,
  candidate,
  target,
}) {
  const template = readFileSync(path.join(candidate, templatePath));
  assert.equal(
    hash(template),
    '093b0ec1693c5c5333a5b254ffd65e42add0817792a226c425d4f63502ba3408',
  );
  await admin.query('create role world_v2_season1_h0_observer login noinherit');
  const { rows } =
    await registrar.query(`select rolname, oid from pg_roles where rolname in
    ('postgres','world_v2_season1_h0_observer','world_v2_season1_h0_writer','world_v2_season1_h0_reader')`);
  const ids = new Map(rows.map(({ rolname, oid }) => [rolname, Number(oid)]));
  assert.equal(ids.size, 4);
  const args = {
    TARGET: target,
    OBSERVER_BINDING: hash('World disposable observer binding'),
    REGISTRAR_OID: ids.get('postgres'),
    OBSERVER_OID: ids.get(observerLogin),
    WRITER_OID: ids.get('world_v2_season1_h0_writer'),
    READER_OID: ids.get('world_v2_season1_h0_reader'),
    EXPIRES_AT: new Date(Date.now() + 600_000).toISOString(),
  };
  const render = (values) =>
    template.toString('utf8').replace(/@([A-Z_]+)@/gu, (_, key) => {
      assert(Object.hasOwn(values, key));
      return String(values[key]);
    });
  await assert.rejects(
    registrar.query(
      render({ ...args, TARGET: hash('disposable wrong target') }),
    ),
    /SEASON1_H0_OBSERVER_INSTALL_DENIED/u,
  );
  await registrar.query('rollback');
  await registrar.query(render(args));
  const before = await readFixtureObserver(observer);
  assert.equal(before.state, 'ABSENT');
  assert.equal(before.ticketState, 'ABSENT');
  assert.equal(before.ticketRows, null);
  assert.equal(before.worldInitialized, false);
  assert.equal(before.targetSha256, target);
  await assert.rejects(readFixtureObserver(writer), { code: '42501' });
  await assert.rejects(
    observer.query(query),
    /SEASON1_H0_OBSERVATION_UNVERIFIED/u,
  );
  return before;
}
