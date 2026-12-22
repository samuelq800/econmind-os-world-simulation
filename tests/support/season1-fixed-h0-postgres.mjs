import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  fixtureReader,
  fixtureWriter,
  prepareFixtureCompanion,
  verifyFixtureCompanionAcl,
} from './season1-fixed-h0-companion-fixture.mjs';
import {
  installFixtureObserver,
  observerLogin,
  readFixtureObserver,
} from './season1-fixed-h0-observer-fixture.mjs';

const [candidatePath, frozenSourcePath, seedPath, container, mode, ...extra] =
  process.argv.slice(2);
assert(!extra.length && (mode === undefined || mode === '--companion'));
const candidate = path.resolve(candidatePath);
const frozenSource = path.resolve(frozenSourcePath);
const seedFile = path.resolve(seedPath);
const companion = mode === '--companion';
const writerName = companion ? fixtureWriter : 'h0_fixture_writer';
const readerName = companion ? fixtureReader : 'h0_fixture_reader';
assert.match(container ?? '', /^world-fixed-h0-review-[0-9]+-[0-9]+$/u);
assert.equal(
  execFileSync('git', ['-C', frozenSource, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim(),
  '4831f00cb0006141f19d28a1e8b51dd0dbabbefd',
);

const image =
  'postgres@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9';
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8' }).trim();
assert.equal(
  docker('inspect', '--format', '{{.Config.Image}}', container),
  image,
);
assert.equal(
  docker(
    'inspect',
    '--format',
    '{{index .Config.Labels "purpose"}}',
    container,
  ),
  'world-fixed-h0-review',
);
const endpoint = docker('port', container, '5432/tcp');
assert.match(endpoint, /^127\.0\.0\.1:[0-9]+$/u);
const port = Number(endpoint.split(':')[1]);

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const baseline = readFileSync(
  path.join(candidate, 'database/migrations/manifest.json'),
);
assert.equal(
  hash(baseline),
  'e675bd8bd18ba6c51aeffa674320dba3ac79299b7e12eeef834fe28547f9025e',
);
const { migrations } = JSON.parse(baseline);
assert.equal(migrations.length, 23);
const proposal = readFileSync(
  path.join(
    candidate,
    'database/proposals/season1-fixed-h0-initialization.sql',
  ),
);
assert.equal(
  hash(proposal),
  'e92e1e00215d0470260fa53b7b460a655ee7503d2f7f72822ce421ebf2dda4e7',
);
const seedBytes = readFileSync(seedFile);
assert.equal(
  hash(seedBytes),
  '835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f',
);

const loadFrozen = (relative) =>
  pathToFileURL(path.resolve(frozenSource, relative));
const { Pool } = createRequire(loadFrozen('package.json'))('pg');
const { canonicalSerialize, parseOpeningSeed } = await import(
  loadFrozen('packages/core/dist/index.js').href
);
const { fingerprint, ...seed } = parseOpeningSeed(JSON.parse(seedBytes), hash);
assert.equal(
  fingerprint,
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
);
assert.equal(seed.worldId, 'WORLD_POSTWAR_GCU_OPENING_20261029_V1');
assert.equal(seed.seedId, 'SEED_POSTWAR_GCU_OPENING_20261029_V1');
const payload = canonicalSerialize(seed);

const pool = (user) =>
  new Pool({
    host: '127.0.0.1',
    port,
    database: 'postgres',
    user,
    ssl: false,
    max: 1,
  });
const admin = pool('h0_fixture_admin');
const registrar = pool('postgres');
const writer = pool(writerName);
const reader = pool(readerName);
const other = pool('h0_fixture_other');
const observer = companion ? pool(observerLogin) : null;
const ticket = hash('disposable H0 review ticket');
const wrong = hash('unrelated disposable input');
const callAudit = 'select world_v2.audit_season1_h0($1,$2) as receipt';
const callWrite = 'select world_v2.initialize_season1_h0($1,$2,$3) as result';
const identityDenied = /SEASON1_H0_IDENTITY_OR_TARGET_DENIED/u;
const partialDenied = /SEASON1_H0_PARTIAL_ADVANCED_OR_OTHER_BATCH/u;
const ledger = migrations.map((m) => [
  m.migration_id,
  m.sha256,
  m.artifact_source_commit,
  m.release_order,
]);

async function audit(connection, manifest, target) {
  const client = await connection.connect();
  try {
    await client.query('begin isolation level repeatable read read only');
    return (await client.query(callAudit, [manifest, target])).rows[0].receipt;
  } finally {
    await client.query('rollback');
    client.release();
  }
}

try {
  const {
    rows: [initial],
  } = await admin.query(
    "select current_setting('server_version_num')::integer as version, to_regnamespace('world_v2') as installed",
  );
  assert.equal(Math.floor(initial.version / 10000), 17);
  assert.equal(initial.installed, null);
  await admin.query(`
    create role anon nologin;
    create role authenticated nologin;
    create schema storage;
    create table storage.objects(bucket_id text)`);
  for (const [index, migration] of migrations.entries()) {
    const bytes = readFileSync(path.join(candidate, migration.path));
    assert.equal(hash(bytes), migration.sha256);
    await admin.query(bytes.toString('utf8'));
    await admin.query(
      'insert into world_v2.schema_release(migration_id,artifact_sha256,source_repo_commit,release_order) values($1,$2,$3,$4)',
      ledger[index],
    );
  }
  // Build the frozen baseline with the fixture administrator. Give the actual
  // provisioning session the narrowly relevant project-registrar capabilities.
  await admin.query(`
    create role postgres login createrole nosuperuser ${companion ? 'bypassrls' : 'nobypassrls'};
    alter schema world_v2 owner to postgres;
    alter table world_v2.world_head owner to postgres;
    alter table world_v2.opening_seed owner to postgres;
    grant select on world_v2.schema_release, world_v2.command_submission,
      world_v2.authoritative_event, world_v2.world_writer_lease to postgres with grant option;
    grant execute on function world_v2.reject_authoritative_history_mutation() to postgres;
    revoke all on function pg_catalog.pg_control_system() from public;
    grant execute on function pg_catalog.pg_control_system() to postgres`);
  assert.deepEqual(
    (
      await registrar.query(`
    select rolsuper as superuser, rolcreaterole as create_role, rolbypassrls as bypass_rls,
      has_function_privilege('pg_catalog.pg_control_system()', 'EXECUTE') as execute,
      has_function_privilege('pg_catalog.pg_control_system()', 'EXECUTE WITH GRANT OPTION') as delegate
    from pg_roles where rolname=current_user`)
    ).rows[0],
    {
      superuser: false,
      create_role: true,
      bypass_rls: companion,
      execute: true,
      delegate: false,
    },
  );
  const pending = async () =>
    (
      await admin.query(`
    select to_regrole('world_v2_h0_bootstrap') is not null as bootstrap,
      to_regrole('world_v2_season1_h0_owner') is not null as owner,
      to_regclass('world_v2.season1_h0_ticket') is not null as ticket,
      to_regprocedure('world_v2.season1_h0_target_sha256()') is not null as helper,
      exists(select from pg_attribute where attrelid='world_v2.opening_seed'::regclass
        and attname='season1_h0_manifest_sha256' and not attisdropped) as receipt_column`)
    ).rows[0];
  const original = await pending();
  assert.deepEqual(original, {
    bootstrap: false,
    owner: false,
    ticket: false,
    helper: false,
    receipt_column: false,
  });
  const {
    rows: [{ target }],
  } = await registrar.query(`
    select encode(sha256(convert_to(jsonb_build_array(
      system_identifier::text, current_database(),
      (select oid::text from pg_database where datname = current_database())
    )::text, 'UTF8')), 'hex') as target from pg_control_system()`);
  const beforeObserver = observer
    ? await installFixtureObserver({
        admin,
        registrar,
        observer,
        writer,
        candidate,
        target,
      })
    : null;
  const ddl = companion
    ? await prepareFixtureCompanion({
        admin,
        registrar,
        proposal,
        baseline,
        targetSha256: target,
        principalsInstalled: true,
        async assertUninstalled() {
          assert.deepEqual(await pending(), original);
        },
      })
    : proposal.toString('utf8');
  assert(ddl.endsWith('commit;\n'));

  const fault = ddl.replace(
    /commit;\n$/u,
    () =>
      "do $$ begin raise exception 'H0_OWNER_FIXTURE_ABORT'; end $$;\ncommit;\n",
  );
  await assert.rejects(registrar.query(fault), /H0_OWNER_FIXTURE_ABORT/u);
  await registrar.query('rollback');
  assert.deepEqual(await pending(), original);
  await registrar.query(ddl);
  assert.deepEqual(await pending(), {
    bootstrap: false,
    owner: true,
    ticket: true,
    helper: true,
    receipt_column: true,
  });
  assert.deepEqual(
    (
      await admin.query(`
    select current_database() = 'postgres' as database_matches,
      not exists(select from pg_auth_members where roleid = 'world_v2_season1_h0_owner'::regrole
        or member = 'world_v2_season1_h0_owner'::regrole) as no_members,
      not has_schema_privilege('world_v2_season1_h0_owner','world_v2','CREATE') as no_schema_create,
      relrowsecurity and relforcerowsecurity as force_rls
    from pg_class where oid='world_v2.opening_seed'::regclass`)
    ).rows[0],
    {
      database_matches: true,
      no_members: true,
      no_schema_create: true,
      force_rls: true,
    },
  );
  const installed = await pending();
  const ownerId = (
    await admin.query("select 'world_v2_season1_h0_owner'::regrole::oid as id")
  ).rows[0].id;
  await assert.rejects(registrar.query(ddl), { code: '42710' });
  await registrar.query('rollback');
  assert.deepEqual(await pending(), installed);
  assert.equal(
    (
      await admin.query(
        "select 'world_v2_season1_h0_owner'::regrole::oid as id",
      )
    ).rows[0].id,
    ownerId,
  );
  if (companion) {
    await verifyFixtureCompanionAcl(reader);
    const enrolled = await readFixtureObserver(observer);
    assert.equal(enrolled.state, 'INSTALLED');
    assert.equal(enrolled.ticketRows, 0);
    assert.equal(enrolled.ticketState, 'EMPTY');
    assert.equal(enrolled.exactRuntimeAcl, true);
    assert.equal(enrolled.targetSha256, beforeObserver.targetSha256);
    assert.notEqual(enrolled.catalogSha256, beforeObserver.catalogSha256);
    assert.equal(enrolled.worldInitialized, false);
    assert.equal(enrolled.simulationRows, 0);
    await admin.query(
      'grant execute on function world_v2.observe_season1_h0_enrollment() to public',
    );
    await assert.rejects(
      readFixtureObserver(observer),
      /SEASON1_H0_OBSERVATION_UNVERIFIED/u,
    );
    await admin.query(
      'revoke execute on function world_v2.observe_season1_h0_enrollment() from public',
    );
    assert.deepEqual(await readFixtureObserver(observer), enrolled);
  } else {
    await admin.query(`
    create role h0_fixture_writer login;
    create role h0_fixture_reader login;
    create role h0_fixture_other login;
    grant usage on schema world_v2 to h0_fixture_writer,h0_fixture_reader,h0_fixture_other;
    grant execute on function world_v2.initialize_season1_h0(text,text,text) to h0_fixture_writer;
    grant execute on function world_v2.audit_season1_h0(text,text) to h0_fixture_reader`);
  }
  assert.equal(
    (
      await registrar.query(
        'select world_v2.season1_h0_target_sha256() as digest',
      )
    ).rows[0].digest,
    target,
  );
  for (const runtime of [writer, reader, other]) {
    await assert.rejects(
      runtime.query('select world_v2.season1_h0_target_sha256()'),
      { code: '42501' },
    );
  }
  await assert.rejects(audit(reader, ticket, target), identityDenied);
  await assert.rejects(
    writer.query(callWrite, [ticket, target, payload]),
    identityDenied,
  );
  await registrar.query(
    `
    insert into world_v2.season1_h0_ticket
      (manifest_sha256,target_sha256,writer,reader,expected_ledger,expires_at)
    values ($1,$2,$3,$4,$5,clock_timestamp()+interval '10 minutes')`,
    [ticket, target, writerName, readerName, JSON.stringify(ledger)],
  );
  await assert.rejects(
    registrar.query(
      'insert into world_v2.season1_h0_ticket select * from world_v2.season1_h0_ticket',
    ),
    { code: '23505' },
  );
  const empty = await audit(reader, ticket, target);
  assert.equal(empty.status, 'EMPTY');
  assert.equal(empty.seedFingerprint, null);
  assert.equal(empty.writtenAt, null);
  assert.deepEqual(empty.ledger, ledger);
  await assert.rejects(
    reader.query(callAudit, [ticket, target]),
    identityDenied,
  );
  await assert.rejects(audit(other, ticket, target), { code: '42501' });
  await assert.rejects(reader.query(callWrite, [ticket, target, '{}']), {
    code: '42501',
  });
  await assert.rejects(writer.query(callAudit, [ticket, target]), {
    code: '42501',
  });
  await assert.rejects(
    reader.query('select world_id from world_v2.opening_seed'),
    { code: '42501' },
  );
  await assert.rejects(
    writer.query('insert into world_v2.world_head(world_id) values($1)', [
      seed.worldId,
    ]),
    { code: '42501' },
  );
  await assert.rejects(
    writer.query(callWrite, [ticket, wrong, '{}']),
    identityDenied,
  );
  await assert.rejects(
    writer.query(callWrite, [wrong, target, '{}']),
    identityDenied,
  );
  await assert.rejects(
    writer.query(callWrite, [ticket, target, '{}']),
    /SEASON1_H0_FIXED_SEED_REQUIRED/u,
  );

  await admin.query('insert into world_v2.world_head(world_id) values($1)', [
    seed.worldId,
  ]);
  await assert.rejects(audit(reader, ticket, target), partialDenied);
  await admin.query('delete from world_v2.world_head where world_id=$1', [
    seed.worldId,
  ]);
  await admin.query(
    `grant select (world_id) on world_v2.opening_seed to ${writerName}`,
  );
  await assert.rejects(audit(reader, ticket, target), identityDenied);
  await admin.query(
    `revoke select (world_id) on world_v2.opening_seed from ${writerName}`,
  );

  await admin.query(`
    create function world_v2.h0_fixture_abort() returns trigger language plpgsql
      as $$ begin raise exception 'H0_FIXTURE_ABORT'; end; $$;
    create trigger h0_fixture_abort before insert on world_v2.opening_seed
      for each row execute function world_v2.h0_fixture_abort()`);
  await assert.rejects(
    writer.query(callWrite, [ticket, target, payload]),
    /H0_FIXTURE_ABORT/u,
  );
  assert.deepEqual(await audit(reader, ticket, target), empty);
  await admin.query(`
    drop trigger h0_fixture_abort on world_v2.opening_seed;
    drop function world_v2.h0_fixture_abort()`);

  assert.equal(
    (await writer.query(callWrite, [ticket, target, payload])).rows[0].result,
    'BOOTSTRAPPED',
  );
  const initialized = await audit(reader, ticket, target);
  assert.deepEqual(initialized, {
    status: 'H0',
    targetSha256: target,
    manifestSha256: ticket,
    worldId: seed.worldId,
    seedId: seed.seedId,
    seedFingerprint: fingerprint,
    worldVersion: '0',
    eventSequence: '0',
    writtenAt: initialized.writtenAt,
    admitted: false,
    seats: 0,
    commands: 0,
    events: 0,
    writerLeases: 0,
    clockStarted: false,
    ledger,
  });
  assert.match(
    initialized.writtenAt,
    /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/u,
  );
  assert.equal(
    (await writer.query(callWrite, [ticket, target, payload])).rows[0].result,
    'ALREADY_BOOTSTRAPPED',
  );
  assert.deepEqual(await audit(reader, ticket, target), initialized);
  await admin.query(
    'update world_v2.world_head set world_version=1 where world_id=$1',
    [seed.worldId],
  );
  await assert.rejects(
    writer.query(callWrite, [ticket, target, '{}']),
    partialDenied,
  );

  // A reserved-name collision must preserve the prior role. Docker discards it.
  await admin.query('create role world_v2_h0_bootstrap nologin');
  const reservedId = (
    await admin.query("select 'world_v2_h0_bootstrap'::regrole::oid as id")
  ).rows[0].id;
  await assert.rejects(registrar.query(ddl), { code: '42710' });
  await registrar.query('rollback');
  assert.equal(
    (await admin.query("select 'world_v2_h0_bootstrap'::regrole::oid as id"))
      .rows[0].id,
    reservedId,
  );
  if (companion) {
    console.log(
      JSON.stringify({
        fixtureOnly: true,
        companionAuthorization: 'verified',
        registrarIsSuperuser: false,
        ownerMemberships: 0,
        exactNonOwnerExecuteGrants: 2,
        ordinaryAndAnonymousExecute: false,
        independentReadback: {
          worldVersion: initialized.worldVersion,
          eventSequence: initialized.eventSequence,
        },
        activated: initialized.admitted || initialized.clockStarted,
        importedRows: 0,
      }),
    );
  }
  console.log(
    'Fixed H0: exact baseline, non-superuser provisioning, zero membership, unchanged target digest, atomic rollback, two preserved collision cases, independent readback and retry passed.',
  );
} finally {
  await Promise.all(
    [admin, registrar, writer, reader, other, observer]
      .filter(Boolean)
      .map((connection) => connection.end()),
  );
}
