/** Isolated PostgreSQL coverage of the new import/independent readback entry. */
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { canonicalSerialize } from '@econmind/core';
import { PostgresSqlDatabase } from '../../apps/world-worker/dist/persistence/postgres-sql-database.js';
import { createOfficialOpeningServerPublicationComposition } from '../../apps/world-worker/dist/admission/official-opening-server-publication-composition.js';
import { SEASON1_SIMULATION_IMPORT_SIGNATURE_DOMAIN } from '../../apps/world-worker/dist/admission/season1-opening-simulation-import.js';
import { assertV09PostgresTestEnvironment } from '../../scripts/v09-postgres-test-environment.mjs';

const selectedWorld = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const publisherRole = 'world_v2_opening_admission_simulation_ci';
const readerRole = 'world_v2_simulation_reader_ci';
const otherRole = 'world_v2_simulation_unenrolled_ci';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const root = path.resolve(import.meta.dirname, '../..');
const read = (relative) => readFile(path.join(root, relative), 'utf8');
const target = assertV09PostgresTestEnvironment(process.env);
assert.equal(
  new URL(target.connectionString).pathname,
  '/econmind_v09_simulation_import',
);
const [seedPath] = process.argv.slice(2);
assert(seedPath, 'Provide the exact archived child seed bytes');
const seedBytes = await readFile(seedPath, 'utf8');
assert.equal(
  digest(seedBytes),
  '835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f',
);
// This does not rerun the archived loader acceptance. It installs the same
// previously verified seed for the isolated attachment test.
const { fingerprint, ...seed } = JSON.parse(seedBytes);
assert.equal(seed.worldId, selectedWorld);
const canonicalSeed = JSON.stringify(seed);
assert.equal(`sha256:${digest(`SHA-256\n${canonicalSeed}`)}`, fingerprint);
const directory =
  'docs/reports/world-connection/season1-adr21-conversion/review-package';
const conversionManifest = await read(`${directory}/conversion-manifest.json`);
const simulationJsonl = await read(
  `${directory}/season1-production-simulation.jsonl`,
);

const pools = [];
function pool(role) {
  const connection = new URL(target.connectionString);
  connection.username = role;
  const pool = new Pool({
    connectionString: connection.toString(),
    max: 3,
    options: '-c lock_timeout=10000 -c statement_timeout=35000',
  });
  pools.push(pool);
  return pool;
}
const admin = pool('postgres');
const publisher = new PostgresSqlDatabase(pool(publisherRole));
const reader = new PostgresSqlDatabase(pool(readerRole));
const other = pool(otherRole);
const nestedError = (pattern) => (error) =>
  pattern.test(error.cause?.message ?? error.message);

try {
  assert.equal(
    (await admin.query("select to_regnamespace('world_v2') as ns")).rows[0].ns,
    null,
  );
  const artifacts = 'database/migrations/artifacts';
  const migrations = (await readdir(path.join(root, artifacts)))
    .filter((filename) => /^00(?:0[1-9]|1[0-9])_.*\.sql$/u.test(filename))
    .sort();
  assert.equal(migrations.length, 19);
  for (const migration of migrations)
    await admin.query(await read(`${artifacts}/${migration}`));
  await admin.query(
    await read('database/proposals/runtime-read-binding-storage.sql'),
  );
  await admin.query(
    await read('database/proposals/runtime-admission-publication.sql'),
  );
  await admin.query(
    await read('database/proposals/season1-opening-simulation-source.sql'),
  );
  await admin.query(`create role ${publisherRole} login;
    create role ${readerRole} login;
    create role ${otherRole} login;
    grant usage on schema world_v2 to ${publisherRole}, ${readerRole}, ${otherRole};
    grant execute on function world_v2.read_season1_simulation_permit(text),
      world_v2.import_season1_simulation_source(text,text,text) to ${publisherRole};
    grant execute on function world_v2.read_season1_simulation_source(text) to ${readerRole};`);
  const {
    rows: [identity],
  } = await admin.query(
    'select world_v2.season1_simulation_target_sha256() as fingerprint',
  );
  assert.match(identity.fingerprint, /^[a-f0-9]{64}$/u);

  const purpose = 'IMPORT_SEASON1_SIMULATION_SOURCE_ONLY';
  const manifest = {
    schemaVersion: 'season1-simulation-release-v1',
    purpose,
    worldId: selectedWorld,
    seedId: seed.seedId,
    seedFingerprint: fingerprint,
    conversionManifestSha256: digest(conversionManifest),
    dataSha256: digest(simulationJsonl),
    targetSha256: identity.fingerprint,
    publisherRole,
    readerRole,
    commit: 'b2a05c951245d815ee7f3611ac52c50480585e88',
    projectRef: 'ISOLATED_FIXTURE',
    registeredNode: 'ISOLATED_NODE',
    buildRef: 'ISOLATED_BUILD',
    rollbackRef: 'DISCARD_DISPOSABLE_DATABASE',
  };
  const releaseManifest = canonicalSerialize(manifest);
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const config = {
    database: publisher,
    publisherRole,
    sourceDatabase: reader,
    sourceReaderRole: readerRole,
    nowReal: () => new Date().toISOString(),
    sourceLoaders: new Map(),
    trustedKeys: new Map([
      [
        'ISOLATED_TEST_KEY',
        { ownerIdentity: 'ISOLATED_TEST_OWNER', publicKey },
      ],
    ]),
    season1Simulation: { releaseManifest, conversionManifest, simulationJsonl },
  };
  const entry = createOfficialOpeningServerPublicationComposition(config);
  const { importSeason1Simulation: ingest, readSeason1Simulation: readback } =
    entry;
  assert(ingest && readback);
  const now = Date.now();

  async function register(reference, overrides = {}, signingKey = privateKey) {
    const envelope = canonicalSerialize({
      schemaVersion: 'season1-simulation-import-authorization-v1',
      purpose,
      reference,
      worldId: selectedWorld,
      seedId: seed.seedId,
      seedFingerprint: fingerprint,
      conversionManifestSha256: manifest.conversionManifestSha256,
      dataSha256: manifest.dataSha256,
      releaseManifestSha256: digest(releaseManifest),
      targetSha256: manifest.targetSha256,
      readerRole,
      publisherRole,
      keyId: 'ISOLATED_TEST_KEY',
      ownerIdentity: 'ISOLATED_TEST_OWNER',
      issuedAtReal: new Date(now - 5_000).toISOString(),
      expiresAtReal: new Date(now + 300_000).toISOString(),
      ...overrides,
    });
    const signature = sign(
      null,
      Buffer.from(SEASON1_SIMULATION_IMPORT_SIGNATURE_DOMAIN + envelope),
      signingKey,
    ).toString('base64url');
    const client = await admin.connect();
    try {
      await client.query('begin');
      await client.query('set local role world_v2_admission_release');
      await client.query(
        'insert into world_v2.season1_simulation_permit(reference, canonical_authorization, signature_base64url) values ($1,$2,$3)',
        [reference, envelope, signature],
      );
      await client.query('commit');
    } finally {
      client.release();
    }
    return digest(envelope);
  }

  await assert.rejects(
    ingest('ISOLATED_ABSENT'),
    nestedError(/PERMIT_REQUIRED/u),
  );
  await assert.rejects(readback(), nestedError(/READBACK_UNAVAILABLE/u));
  await register('ISOLATED_WRONG_TARGET', { targetSha256: 'a'.repeat(64) });
  await assert.rejects(
    ingest('ISOLATED_WRONG_TARGET'),
    nestedError(/PERMIT_BINDING_DENIED/u),
  );
  await register('ISOLATED_WRONG_ROLE', { publisherRole: otherRole });
  await assert.rejects(
    ingest('ISOLATED_WRONG_ROLE'),
    nestedError(/PERMIT_BINDING_DENIED/u),
  );
  await register('ISOLATED_WRONG_PURPOSE', {
    purpose: 'AUTHORIZE_OFFICIAL_OPENING_ADMISSION_PUBLICATION',
  });
  await assert.rejects(
    ingest('ISOLATED_WRONG_PURPOSE'),
    nestedError(/PERMIT_BINDING_DENIED/u),
  );
  await register('ISOLATED_EXPIRED', {
    expiresAtReal: new Date(now - 1_000).toISOString(),
  });
  await assert.rejects(
    ingest('ISOLATED_EXPIRED'),
    nestedError(/PERMIT_BINDING_DENIED/u),
  );
  await register('ISOLATED_WRONG_RELEASE', {
    releaseManifestSha256: 'b'.repeat(64),
  });
  await assert.rejects(
    ingest('ISOLATED_WRONG_RELEASE'),
    nestedError(/PERMIT_INVALID/u),
  );
  await register(
    'ISOLATED_WRONG_SIGNATURE',
    {},
    generateKeyPairSync('ed25519').privateKey,
  );
  await assert.rejects(
    ingest('ISOLATED_WRONG_SIGNATURE'),
    nestedError(/PERMIT_INVALID/u),
  );
  assert.throws(
    () =>
      createOfficialOpeningServerPublicationComposition({
        ...config,
        season1Simulation: {
          ...config.season1Simulation,
          simulationJsonl: `${simulationJsonl}\n`,
        },
      }),
    /PACKAGE_DIGEST_MISMATCH/u,
  );

  const reference = 'ISOLATED_EXACT';
  const authSha = await register(reference);
  await admin.query('insert into world_v2.world_head(world_id) values ($1)', [
    selectedWorld,
  ]);
  await assert.rejects(
    ingest(reference),
    nestedError(/EXACT_UNADMITTED_H0_REQUIRED/u),
  );
  await admin.query(
    `insert into world_v2.opening_seed
    (world_id,seed_id,opening_world_version,replay_binding,canonical_payload,seed_fingerprint,bootstrapped_at_real)
    values ($1,$2,0,$3,$4,$5,clock_timestamp())`,
    [
      selectedWorld,
      seed.seedId,
      canonicalSerialize(seed.replayBinding),
      canonicalSeed,
      fingerprint,
    ],
  );

  const attemptedAdmission = `insert into world_v2.runtime_opening_admission
    (world_id,seed_id,seed_fingerprint,model_version,replay_binding) values ($1,$2,$3,$4,$5)`;
  const admissionArgs = [
    selectedWorld,
    seed.seedId,
    fingerprint,
    seed.replayBinding.modelVersion,
    canonicalSerialize(seed.replayBinding),
  ];
  await assert.rejects(
    admin.query(attemptedAdmission, admissionArgs),
    /SIMULATION_SOURCE_REQUIRED_FOR_ADMISSION/u,
  );
  // This write reaches PostgreSQL and then rolls back before an independent read.
  await assert.rejects(
    publisher.transaction(async (tx) => {
      assert.equal(
        (
          await tx.query(
            'select world_v2.import_season1_simulation_source($1,$2,$3) as disposition',
            [reference, authSha, simulationJsonl],
          )
        ).rows[0].disposition,
        'IMPORTED',
      );
      throw Error('ISOLATED_ABORT_AFTER_INSERT');
    }),
    (error) =>
      error.outcome === 'ROLLED_BACK' &&
      /ISOLATED_ABORT_AFTER_INSERT/u.test(error.cause.message),
  );
  await assert.rejects(readback(), nestedError(/READBACK_UNAVAILABLE/u));

  const attempts = await Promise.all([ingest(reference), ingest(reference)]);
  assert.deepEqual(attempts.sort(), ['ALREADY_IMPORTED', 'IMPORTED']);
  const observed = await readback();
  assert.equal(observed.records.length, 490);
  assert.equal(
    new Set(observed.records.map(([key]) => key.slice(0, 10))).size,
    70,
  );
  assert.deepEqual(
    [observed.worldVersion, observed.eventSequence, observed.admitted],
    ['0', '0', false],
  );
  await assert.rejects(
    admin.query(attemptedAdmission, admissionArgs),
    /ADMISSION_PUBLICATION_ENTRYPOINT_MISSING/u,
  );
  await register('ISOLATED_CONFLICT');
  await assert.rejects(
    ingest('ISOLATED_CONFLICT'),
    nestedError(/IMPORT_CONFLICT/u),
  );
  await assert.rejects(
    publisher.query('select * from world_v2.opening_seed_simulation_source'),
    /permission denied/u,
  );
  await assert.rejects(
    reader.query('select world_v2.import_season1_simulation_source($1,$2,$3)', [
      reference,
      authSha,
      simulationJsonl,
    ]),
    /permission denied/u,
  );
  await assert.rejects(
    other.query('select * from world_v2.read_season1_simulation_source($1)', [
      selectedWorld,
    ]),
    /permission denied/u,
  );
  await assert.rejects(
    reader.transaction(async (tx) => {
      await tx.query('set transaction read only');
      return tx.query(
        "select * from world_v2.read_season1_simulation_source('WORLD_OTHER')",
      );
    }),
    nestedError(/READBACK_SCOPE_DENIED/u),
  );
  const {
    rows: [state],
  } = await admin.query(`select
    (select count(*)::int from world_v2.opening_seed_simulation_source) as packages,
    (select count(*)::int from world_v2.runtime_opening_admission) as admissions,
    (select count(*)::int from world_v2.runtime_read_seat) as seats,
    (select count(*)::int from world_v2.command_submission) as commands`);
  assert.deepEqual(state, {
    packages: 1,
    admissions: 0,
    seats: 0,
    commands: 0,
  });
  console.log(
    JSON.stringify({
      status: 'PASS',
      postgres: (await admin.query('show server_version')).rows[0]
        .server_version,
      rows: observed.records.length,
      uniqueCountries: 70,
      worldVersion: observed.worldVersion,
      eventSequence: observed.eventSequence,
      exactRetry: 'ALREADY_IMPORTED',
      rollback: 'CONFIRMED',
      publicationGuard: 'REQUIRES_SOURCE_AND_EXISTING_ADMISSION_PERMIT',
      dataSha256: manifest.dataSha256,
      ...state,
    }),
  );
} finally {
  await Promise.all(pools.map((pool) => pool.end()));
}
