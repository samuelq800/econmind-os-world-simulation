/** Disposable Unix-socket-only PostgreSQL. No connection URL, production
 * identity, or existing database is accepted. Run after building the worker. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  sign,
} from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import {
  canonicalSerialize,
  CURRENT_REPLAY_BINDING,
} from '../../packages/core/dist/index.js';
import { createOfficialOpeningServerPublicationComposition } from '../../apps/world-worker/dist/admission/official-opening-server-publication-composition.js';
import { OPENING_PUBLICATION_SIGNATURE_DOMAIN } from '../../apps/world-worker/dist/admission/private-opening-admission-authority.js';
import { OfficialOpeningBundleLoader } from '../../apps/world-worker/dist/preparation/official-opening-bundle-loader.js';
import {
  PostgresSqlDatabase,
  PostgresTransactionError,
} from '../../apps/world-worker/dist/persistence/postgres-sql-database.js';

const root = path.resolve(import.meta.dirname, '../..');
const { Pool } = createRequire(
  path.join(root, 'apps/world-worker/package.json'),
)('pg');
const parentPackageRoot = process.env.WORLD_CHILD_REVIEW_PARENT_DIR,
  childDirectory = process.env.WORLD_CHILD_REVIEW_CHILD_DIR;
const pg = process.env.WORLD_CHILD_REVIEW_PG_BIN;
assert.ok(
  parentPackageRoot && childDirectory && pg && path.isAbsolute(pg),
  'Set WORLD_CHILD_REVIEW_PARENT_DIR, WORLD_CHILD_REVIEW_CHILD_DIR and WORLD_CHILD_REVIEW_PG_BIN',
);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const json = async (f) => JSON.parse(await readFile(f, 'utf8'));
const nonce = randomBytes(16).toString('hex'),
  databaseName = 'season1_child_review_test_' + nonce;
const pub = 'world_v2_opening_admission_child_test',
  src = 'child_fixture_source',
  observer = 'child_fixture_observer';
const dir = await mkdtemp(path.join(tmpdir(), 's1child-'));
const data = path.join(dir, 'data');
const run = (cmd, args) =>
  execFileSync(path.join(pg, cmd), args, {
    env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
const pools = [];
function pool(database, user) {
  const p = new Pool({
    host: dir,
    port: 5432,
    database,
    user,
    password: '',
    ssl: false,
    max: 2,
    connectionTimeoutMillis: 5000,
    application_name: 'ISOLATED_CHILD_REVIEW_FIXTURE',
  });
  pools.push(p);
  return p;
}
async function worldState(admin) {
  const { rows: tables } = await admin.query(
    "select c.relname as name from pg_class c join pg_namespace n on c.relnamespace=n.oid where n.nspname='world_v2' and c.relkind in ('r','p') order by c.relname",
  );
  const counts = {};
  for (const { name } of tables) {
    assert.match(name, /^[a-z0-9_]+$/);
    counts[name] = (
      await admin.query('select count(*)::int as n from world_v2.' + name)
    ).rows[0].n;
  }
  return counts;
}
let running = false;
try {
  assert.match(
    run('postgres', ['--version']),
    /^postgres \(PostgreSQL\) 16\.15\s*$/,
  );
  run('initdb', [
    '-D',
    data,
    '-U',
    'postgres',
    '--auth=trust',
    '--no-locale',
    '--encoding=UTF8',
  ]);
  // 0700 temp directory, no TCP listener or external socket directory.
  run('pg_ctl', [
    '-D',
    data,
    '-l',
    path.join(dir, 'server.log'),
    '-o',
    `-c listen_addresses='' -c unix_socket_directories=${dir} -c unix_socket_permissions=0700 -c cluster_name=${nonce}`,
    '-w',
    'start',
  ]);
  running = true;
  const control = pool('postgres', 'postgres');
  assert.deepEqual(
    (
      await control.query(
        "select current_setting('listen_addresses') as tcp,current_setting('cluster_name') as nonce",
      )
    ).rows,
    [{ tcp: '', nonce }],
  );
  await control.query('create database ' + databaseName);
  const admin = pool(databaseName, 'postgres');
  console.log(
    JSON.stringify({
      stage: 'owned-database',
      databaseName,
      serverVersion: (await admin.query('show server_version')).rows[0]
        .server_version,
      tcp: false,
    }),
  );
  await admin.query(
    'create schema storage; create table storage.objects(bucket_id text); alter table storage.objects enable row level security',
  );
  for (const role of ['anon', 'authenticated', 'service_role'])
    await admin.query('create role ' + role + ' nologin noinherit');
  const manifest = await json(
    path.join(root, 'database/migrations/manifest.json'),
  );
  assert.equal(manifest.migrations.length, 23);
  for (const m of manifest.migrations) {
    const bytes = await readFile(path.join(root, m.path));
    assert.equal(sha(bytes), m.sha256);
    await admin.query(bytes.toString('utf8'));
    await admin.query(
      'insert into world_v2.schema_release(migration_id,artifact_sha256,source_repo_commit,release_order) values($1,$2,$3,$4)',
      [m.migration_id, m.sha256, m.artifact_source_commit, m.release_order],
    );
  }
  for (const proposal of [
    'runtime-read-binding-storage.sql',
    'runtime-admission-publication.sql',
  ])
    await admin.query(
      await readFile(path.join(root, 'database/proposals', proposal), 'utf8'),
    );
  for (const role of [pub, src, observer])
    await admin.query(
      'create role ' +
        role +
        ' login noinherit nosuperuser nobypassrls nocreatedb nocreaterole noreplication',
    );
  await admin.query(
    await readFile(
      path.join(import.meta.dirname, 'isolated-opening-child-fixture.sql'),
      'utf8',
    ),
  );
  await admin.query(
    'insert into season1_child_review.environment_marker values($1)',
    [nonce],
  );
  const before = await worldState(admin);
  assert.equal(before.runtime_opening_admission, 0);
  assert.equal(before.runtime_admission_publication_permit, 0);
  const login = pool(databaseName, pub),
    independent = pool(databaseName, observer);
  assert.deepEqual(
    (
      await login.query(
        "select current_user as login,rolsuper or rolbypassrls or rolcreaterole or rolcreatedb or rolreplication as elevated,has_table_privilege(current_user,'season1_child_review.authorization','UPDATE') as owns_grants,has_table_privilege(current_user,'world_v2.runtime_opening_admission','INSERT') as admits from pg_roles where rolname=current_user",
      )
    ).rows,
    [{ login: pub, elevated: false, owns_grants: false, admits: false }],
  );
  const registered = async () =>
    (
      await independent.query(
        'select * from season1_child_review.registration order by world_id,child_reference',
      )
    ).rows;
  const incoming = await json(
    path.join(parentPackageRoot, 'incoming-manifest.json'),
  );
  const childManifest = await json(path.join(childDirectory, 'manifest.json'));
  const rawReceipts = await readFile(
    path.join(childDirectory, 'receipts.json'),
  );
  assert.equal(sha(rawReceipts), childManifest.files['receipts.json'].sha256);
  const countryReceipts = JSON.parse(rawReceipts).map((r) => ({
    countryId: r.countryId,
    sha256: sha(canonicalSerialize(r)),
  }));
  assert.equal(countryReceipts.length, 70);
  assert.equal(new Set(countryReceipts.map((r) => r.countryId)).size, 70);
  const lineageSha256 =
    'd91581f9990d496d3265a1e9a6af7926dbc3ae8c13599459330eec9b442233cd';
  const parent = {
    schemaVersion: 'opening-publication-authorization-v1',
    purpose: 'AUTHORIZE_OFFICIAL_OPENING_ADMISSION_PUBLICATION',
    authorizationId: 'TEST_REVIEW_PARENT',
    keyId: 'SYNTHETIC_ISOLATED_KEY',
    ownerIdentity: 'SYNTHETIC_REVIEW_OWNER',
    issuedAtReal: '2026-10-08T04:00:00.000Z',
    expiresAtReal: '2026-10-08T08:00:00.000Z',
    worldId: childManifest.worldId,
    seedId: childManifest.seedId,
    modelVersion: CURRENT_REPLAY_BINDING.modelVersion,
    replayBinding: canonicalSerialize(CURRENT_REPLAY_BINDING),
    sourceBundleSha256: incoming.expectedBundleSha256,
    seedFingerprint: childManifest.parentSeedFingerprint,
  };
  const scopeSha256 = sha(
    canonicalSerialize({
      schemaVersion: 'postwar-opening-child-authorization-review-v1',
      lineageSha256,
      parentAuthorizationSha256: sha(canonicalSerialize(parent)),
    }),
  );
  const child = {
    ...parent,
    authorizationId: 'TEST_REVIEW_CHILD',
    issuedAtReal: '2026-10-08T05:00:00.000Z',
    expiresAtReal: '2026-10-08T07:00:00.000Z',
    seedFingerprint: childManifest.seedFingerprint,
    sourceBundleSha256: scopeSha256,
  };
  const keys = generateKeyPairSync('ed25519');
  const saveClaims = async (claims, key) => {
    const body = canonicalSerialize(claims),
      sig = sign(
        null,
        Buffer.from(OPENING_PUBLICATION_SIGNATURE_DOMAIN + body),
        key,
      ).toString('base64url');
    await admin.query(
      'insert into season1_child_review.authorization(reference,canonical_authorization,signature_base64url) values($1,$2,$3)',
      [claims.authorizationId, body, sig],
    );
  };
  await saveClaims(parent, keys.privateKey);
  await saveClaims(child, keys.privateKey);
  const bad = { ...child, authorizationId: 'TEST_CHILD_BAD_SIGNATURE' };
  await saveClaims(bad, generateKeyPairSync('ed25519').privateKey);
  const configuration = {
    databaseName,
    markerNonce: nonce,
    parentPackageRoot,
    childDirectory,
    trustedKeys: new Map([
      [
        child.keyId,
        { publicKey: keys.publicKey, ownerIdentity: child.ownerIdentity },
      ],
    ]),
  };
  const realDB = new PostgresSqlDatabase(login);
  // The test can drop the response only after a real transaction committed.
  let loseAck = true,
    expireOnLoss = false,
    calls = 0,
    writes = 0,
    lostAcks = 0;
  const database = {
    query(statement, args) {
      calls++;
      return realDB.query(statement, args);
    },
    async transaction(operation) {
      calls++;
      let touched = false;
      const result = await realDB.transaction((tx) =>
        operation({
          query: async (text, args) => {
            if (
              /^\s*insert into season1_child_review\.registration/i.test(text)
            ) {
              touched = true;
              writes++;
            }
            return tx.query(text, args);
          },
        }),
      );
      if (touched && loseAck) {
        loseAck = false;
        lostAcks++;
        if (expireOnLoss) now = child.expiresAtReal;
        throw new PostgresTransactionError({
          outcome: 'COMMIT_OUTCOME_UNKNOWN',
          cause: new Error('SYNTHETIC_TEST_LOST_COMMIT_RESPONSE'),
        });
      }
      return result;
    },
  };
  const loader = new OfficialOpeningBundleLoader({
    repositoryRoot: parentPackageRoot,
    incoming,
    financialAdoptionRegistration: await json(
      path.join(parentPackageRoot, 'financial-registration.json'),
    ),
  });
  let now = '2026-10-08T06:00:00.000Z';
  const common = {
    database,
    publisherRole: pub,
    sourceDatabase: new PostgresSqlDatabase(pool(databaseName, src)),
    sourceReaderRole: src,
    nowReal: () => now,
    trustedKeys: new Map(),
    sourceLoaders: new Map([[incoming.expectedBundleSha256, loader]]),
  };
  assert.equal(
    createOfficialOpeningServerPublicationComposition(common)
      .registerIsolatedOpeningChild,
    undefined,
  );
  assert.throws(
    () =>
      createOfficialOpeningServerPublicationComposition({
        ...common,
        trustedKeys: new Map([
          [
            'OFFICIAL_ALIAS',
            {
              ownerIdentity: 'SYNTHETIC_OTHER_OWNER',
              publicKey: keys.publicKey,
            },
          ],
        ]),
        isolatedChildReview: configuration,
      }),
    /ISOLATED_CHILD_REVIEW_KEYS_OVERLAP/,
  );
  assert.equal(calls, 0);
  const api = createOfficialOpeningServerPublicationComposition({
    ...common,
    isolatedChildReview: configuration,
  });
  const request = {
    worldId: parent.worldId,
    parentReference: parent.authorizationId,
    childReference: child.authorizationId,
  };
  await assert.rejects(
    api.publish({
      worldId: parent.worldId,
      authorizationReference: parent.authorizationId,
    }),
    /OPENING_PUBLICATION_AUTHORIZATION_DENIED/,
  );
  const authorizationRolledBack = (error) =>
    error instanceof PostgresTransactionError &&
    error.outcome === 'ROLLED_BACK' &&
    error.cause?.message === 'OPENING_PUBLICATION_AUTHORIZATION_DENIED';
  await assert.rejects(
    api.registerIsolatedOpeningChild({
      ...request,
      childReference: bad.authorizationId,
    }),
    authorizationRolledBack,
  );
  now = child.expiresAtReal;
  await assert.rejects(
    api.registerIsolatedOpeningChild(request),
    authorizationRolledBack,
  );
  now = '2026-10-08T06:00:00.000Z';
  assert.equal(writes, 0);
  assert.deepEqual(await registered(), []);
  console.log(
    JSON.stringify({
      stage: 'before-registration',
      disabled: true,
      officialPublish: 'OPENING_PUBLICATION_AUTHORIZATION_DENIED',
      badSignature: 'DENIED',
      expired: 'DENIED',
      registrations: 0,
    }),
  );
  const receipt = await api.registerIsolatedOpeningChild(request);
  assert.equal(writes, 1);
  assert.equal(lostAcks, 1);
  const sourceBinding = {
    parentSeedFingerprint: parent.seedFingerprint,
    childSeedFingerprint: child.seedFingerprint,
    receiptsSha256: sha(rawReceipts),
    parentSourceBundleSha256: parent.sourceBundleSha256,
  };
  const childAuthorizationSha256 = sha(canonicalSerialize(child));
  assert.deepEqual(receipt, {
    ...request,
    status: 'REGISTERED_FOR_REVIEW_ONLY',
    scopeSha256,
    lineageSha256,
    countryReceipts,
    sourceBinding,
    childAuthorizationSha256,
    admissionAllowed: false,
    executionAllowed: false,
    clockStarted: false,
  });
  assert.deepEqual(await api.registerIsolatedOpeningChild(request), receipt);
  const rows = await registered();
  assert.deepEqual(rows, [
    {
      world_id: request.worldId,
      parent_reference: request.parentReference,
      child_reference: request.childReference,
      lineage_sha256: lineageSha256,
      scope_sha256: scopeSha256,
      source_binding: sourceBinding,
      child_authorization_sha256: childAuthorizationSha256,
      country_receipts: countryReceipts,
    },
  ]);
  // The same request's commit has occurred, but an expired authorization
  // prevents the independent confirmation. Never issue a second write.
  loseAck = true;
  expireOnLoss = true;
  const beforeUnknown = writes;
  await assert.rejects(
    api.registerIsolatedOpeningChild(request),
    (error) =>
      error instanceof PostgresTransactionError &&
      error.outcome === 'COMMIT_OUTCOME_UNKNOWN',
  );
  assert.equal(writes, beforeUnknown + 1);
  assert.equal(lostAcks, 2);
  assert.deepEqual(await registered(), rows);
  now = '2026-10-08T06:00:00.000Z';

  // A distinct, still-unregistered child has a valid test grant. Its real
  // revocation owns the row lock before the ordinary publisher reads it.
  const pendingChild = {
    ...child,
    authorizationId: 'TEST_CHILD_PENDING_REVOCATION',
  };
  await saveClaims(pendingChild, keys.privateKey);
  const revoker = await admin.connect();
  const beforeRace = writes;
  let blocked = false;
  try {
    await revoker.query('begin');
    const revokerPid = (await revoker.query('select pg_backend_pid() as pid'))
      .rows[0].pid;
    await revoker.query(
      'update season1_child_review.authorization set revoked_at=clock_timestamp() where reference=$1',
      [pendingChild.authorizationId],
    );
    const outcome = api
      .registerIsolatedOpeningChild({
        ...request,
        childReference: pendingChild.authorizationId,
      })
      .then(
        () => null,
        (error) => error,
      );
    const deadline = performance.now() + 10000;
    while (performance.now() < deadline) {
      blocked = (
        await admin.query(
          'select exists(select 1 from pg_stat_activity where datname=current_database() and usename=$1 and $2=any(pg_blocking_pids(pid))) as blocked',
          [pub, revokerPid],
        )
      ).rows[0].blocked;
      if (blocked) break;
      await delay(25);
    }
    assert.ok(
      blocked,
      'the revoker must be blocking this publisher before COMMIT',
    );
    await revoker.query('commit');
    assert.ok(authorizationRolledBack(await outcome));
  } finally {
    if (!blocked) await revoker.query('rollback');
    revoker.release();
  }
  assert.equal(writes, beforeRace);
  assert.deepEqual(await registered(), rows);
  await admin.query(
    'update season1_child_review.authorization set revoked_at=clock_timestamp() where reference=$1',
    [child.authorizationId],
  );
  const writesBeforeRevoked = writes;
  await assert.rejects(
    api.registerIsolatedOpeningChild(request),
    authorizationRolledBack,
  );
  assert.equal(writes, writesBeforeRevoked);
  assert.deepEqual(await registered(), rows);
  assert.deepEqual(await worldState(admin), before);
  console.log(
    JSON.stringify({
      stage: 'verified',
      registrations: 1,
      firstAttemptWrites: 1,
      aliasedKeyRejectedBeforeDatabase: true,
      observedRevocationLockWait: blocked,
      unknownWithoutAuthorizedReadback: true,
      lostAcks,
      unchangedWorldTables: Object.keys(before).length,
      formalAdmissionRows: before.runtime_opening_admission,
      formalPermits: before.runtime_admission_publication_permit,
      receipt,
      processMaxRssKiB: process.resourceUsage().maxRSS,
    }),
  );
} finally {
  await Promise.all(pools.map((p) => p.end()));
  if (running) run('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
  await rm(dir, { recursive: true, force: true });
}
