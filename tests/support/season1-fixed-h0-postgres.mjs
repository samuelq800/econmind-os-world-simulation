import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [candidate, frozenSource, seedFile, container] = process.argv.slice(2);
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
  'b0f01897d5227659bea1885ead049f77e7d18ea667484f37b8d326dc7865b08c',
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
const admin = pool('postgres');
const writer = pool('h0_fixture_writer');
const reader = pool('h0_fixture_reader');
const other = pool('h0_fixture_other');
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
  await admin.query(proposal.toString('utf8'));
  await admin.query(`
    create role h0_fixture_writer login;
    create role h0_fixture_reader login;
    create role h0_fixture_other login;
    grant usage on schema world_v2 to h0_fixture_writer,h0_fixture_reader,h0_fixture_other;
    grant execute on function world_v2.initialize_season1_h0(text,text,text) to h0_fixture_writer;
    grant execute on function world_v2.audit_season1_h0(text,text) to h0_fixture_reader`);
  const {
    rows: [{ target }],
  } = await admin.query(`
    select encode(sha256(convert_to(jsonb_build_array(
      system_identifier::text, current_database(),
      (select oid::text from pg_database where datname = current_database())
    )::text, 'UTF8')), 'hex') as target from pg_control_system()`);
  await assert.rejects(audit(reader, ticket, target), identityDenied);
  await admin.query(
    `
    insert into world_v2.season1_h0_ticket
      (manifest_sha256,target_sha256,writer,reader,expected_ledger,expires_at)
    values ($1,$2,'h0_fixture_writer','h0_fixture_reader',$3,clock_timestamp()+interval '10 minutes')`,
    [ticket, target, JSON.stringify(ledger)],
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
    'grant select (world_id) on world_v2.opening_seed to h0_fixture_writer',
  );
  await assert.rejects(audit(reader, ticket, target), identityDenied);
  await admin.query(
    'revoke select (world_id) on world_v2.opening_seed from h0_fixture_writer',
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

  console.log(
    'Fixed H0: exact 23-entry baseline, atomic initialization, rollback, read-only audit, retry, and 14 rejection cases passed.',
  );
} finally {
  await Promise.all(
    [admin, writer, reader, other].map((connection) => connection.end()),
  );
}
