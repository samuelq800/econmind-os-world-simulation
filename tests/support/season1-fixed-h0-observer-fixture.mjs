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
    '31f5023aa546a14b90c9d1fb77d918a1f97b2ff8aa86baa92474c794aeae4d71',
  );
  const {
    rows: [{ oid }],
  } = await registrar.query(
    'select oid::int as oid from pg_roles where rolname = session_user',
  );
  const args = {
    TARGET: target,
    OBSERVER_BINDING: hash('World disposable observer binding'),
    REGISTRAR_OID: oid,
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
  const roles = [
    'world_v2_season1_h0_observer',
    'world_v2_season1_h0_writer',
    'world_v2_season1_h0_reader',
    'world_v2_h0_observer_owner',
    'world_v2_h0_observer_bootstrap',
  ];
  const installedRoles = () =>
    admin.query(
      `select rolname, rolcanlogin, rolinherit, rolbypassrls, rolcreaterole,
      (rolpassword is null) as password_unset,
      not exists(select from pg_auth_members m where r.oid in (m.member, m.roleid)) as isolated
      from pg_authid r where rolname=any($1::text[]) order by rolname`,
      [roles],
    );
  assert.equal((await installedRoles()).rowCount, 0);
  for (const denied of [
    render({ ...args, EXPIRES_AT: new Date(0).toISOString() }),
    render(args).replace(
      /commit;\n$/u,
      () =>
        "do $$ begin raise exception 'SCOPED_OWNER_FIXTURE_ABORT'; end $$;\ncommit;\n",
    ),
  ]) {
    await assert.rejects(
      registrar.query(denied),
      /OBSERVER_INSTALL_DENIED|SCOPED_OWNER_FIXTURE_ABORT/u,
    );
    await registrar.query('rollback');
    assert.equal((await installedRoles()).rowCount, 0);
  }

  await registrar.query(render(args));
  await assert.rejects(
    registrar.query(render(args)),
    /OBSERVER_INSTALL_DENIED/u,
  );
  await registrar.query('rollback');
  const installed = (await installedRoles()).rows;
  assert.equal(installed.length, 4);
  assert(
    installed.every(
      (role) =>
        role.rolcanlogin === (role.rolname !== 'world_v2_h0_observer_owner') &&
        !role.rolinherit &&
        !role.rolbypassrls &&
        !role.rolcreaterole &&
        role.password_unset &&
        role.isolated,
    ),
  );
  const before = await readFixtureObserver(observer);
  assert.equal(before.state, 'ABSENT');
  assert.equal(before.ticketState, 'ABSENT');
  assert.equal(before.ticketRows, null);
  assert.equal(before.worldInitialized, false);
  assert.equal(before.targetSha256, target);
  assert(Number.isSafeInteger(before.writerOid));
  assert(Number.isSafeInteger(before.readerOid));
  await assert.rejects(readFixtureObserver(writer), { code: '42501' });
  await assert.rejects(
    observer.query(query),
    /SEASON1_H0_OBSERVATION_UNVERIFIED/u,
  );
  return before;
}
