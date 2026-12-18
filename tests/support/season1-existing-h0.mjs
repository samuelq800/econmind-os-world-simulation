import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { Duplex } from 'node:stream';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { createRequire, registerHooks } from 'node:module';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  profile,
  reviewObserverProgram,
  reviewPrograms,
  approvalBytes,
  verifyApproval,
} from '../../scripts/season1-existing-h0.mjs';
const [root, seed, cid] = process.argv.slice(2);
assert.match(cid, /^[0-9a-f]{64}$/u);
const [container] = JSON.parse(
  execFileSync('docker', ['inspect', cid], { encoding: 'utf8' }),
);
assert.equal(container.Config.Labels.purpose, 'world-canonical-review');
assert.equal(
  container.Config.Image,
  'postgres@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9',
);
assert.equal(container.HostConfig.NetworkMode, 'none');
assert.equal(
  container.Mounts.some((m) => m.Type === 'bind'),
  false,
);
assert.equal(
  execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
    encoding: 'utf8',
  }).trim(),
  '4831f00cb0006141f19d28a1e8b51dd0dbabbefd',
);
const require = createRequire(join(root, 'package.json'));
assert.equal(require('pg/package.json').version, '8.16.3');
const { Client } = require('pg');
const hash = (x) => createHash('sha256').update(x).digest('hex');
const text = (f) => readFile(f, 'utf8');
const scalar = async (tx, sql, params) =>
  Object.values((await tx.query(sql, params)).rows[0])[0];
// Local container loopback only. Keep the real inet_server_addr target checks.
// Pipe the PostgreSQL protocol through docker exec without publishing ports.
const clients = [];
async function open(user) {
  const child = spawn(
    'docker',
    [
      'exec',
      '-i',
      cid,
      'bash',
      '-c',
      'exec 3<>/dev/tcp/127.0.0.1/5432; cat <&3 & relay=$!; cat >&3; wait "$relay"',
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  const stream = Duplex.from({ readable: child.stdout, writable: child.stdin });
  stream.setNoDelay = () => {};
  stream.connect = () => queueMicrotask(() => stream.emit('connect'));
  const tx = new Client({
    stream,
    user,
    database: 'postgres',
    host: '127.0.0.1',
    ssl: false,
    connectionTimeoutMillis: 10000,
  });
  tx.on('error', () => {});
  await tx.connect();
  clients.push(tx);
  await tx.query("set search_path=pg_catalog,pg_temp; set lock_timeout='2s'");
  return tx;
}
const admin = await open('fixture_admin');
assert.equal(
  await scalar(
    admin,
    `select current_setting('server_version_num') where current_setting('s1.fixture')='canonical-review'
and inet_server_addr()='127.0.0.1'::inet and to_regnamespace('world_v2') is null`,
  ),
  '170012',
);
console.log(
  'PASS pinned PG17.12 isolated container, internal loopback, no host ports',
);
await admin.query(
  'create role postgres login createrole nosuperuser bypassrls; create role anon nologin; create role authenticated nologin; create schema storage; create table storage.objects(bucket_id text)',
);
const baseline = await text('database/migrations/manifest.json');
assert.equal(
  hash(baseline),
  'e675bd8bd18ba6c51aeffa674320dba3ac79299b7e12eeef834fe28547f9025e',
);
const ledger = [];
for (const m of JSON.parse(baseline).migrations) {
  const sql = await text(m.path);
  assert.equal(hash(sql), m.sha256);
  await admin.query(sql);
  ledger.push([
    m.migration_id,
    m.sha256,
    m.artifact_source_commit,
    m.release_order,
  ]);
  await admin.query(
    'insert into world_v2.schema_release values($1,$2,$3,$4)',
    ledger.at(-1),
  );
}
assert.equal(
  hash(JSON.stringify(ledger)),
  '530cc4522fe42567d2308f7b514c62c40baf2c076b5171b68d0073cc0af9ed43',
);
await admin.query(`alter schema world_v2 owner to postgres;
 alter table world_v2.world_head owner to postgres;
 alter table world_v2.opening_seed owner to postgres;
 grant select,insert,maintain on world_v2.schema_release to postgres;
 grant select on world_v2.schema_release,world_v2.command_submission,world_v2.authoritative_event,world_v2.world_writer_lease to postgres with grant option;
 grant execute on function world_v2.reject_authoritative_history_mutation() to postgres;
 revoke all on function pg_catalog.pg_control_system() from public;
 grant execute on function pg_catalog.pg_control_system() to postgres;
 create role fixture_api login noinherit;create role fixture_publisher login noinherit;
 grant usage on schema world_v2 to fixture_api,fixture_publisher;
 grant select(world_id,world_version,event_sequence) on world_v2.world_head to fixture_api;
 grant select(world_id,seed_id,opening_world_version,replay_binding,canonical_payload,seed_fingerprint)
 on world_v2.opening_seed to fixture_api;
 create policy fixture_api_only on world_v2.opening_seed for select to fixture_api using(world_id='WORLD_POSTWAR_GCU_OPENING_20261029_V1');`);
const registrar = await open('postgres');
const proposal = (p) => text('database/proposals/' + p + '.sql');
await registrar.query(
  'create role world_v2_finance_budget_source_reader nologin;create role world_v2_social_source_reader nologin',
);
await registrar.query(await proposal('runtime-read-binding-storage'));
await admin.query(await proposal('runtime-admission-publication'));
await admin.query(await proposal('world-command-execution-registration'));
// Test only at the end of a disposable run. Use the original publication
// procedure, its restricted caller and original release role. No trigger is
// disabled. Other-world DML is always rolled back.
async function checkLegacy(db, held) {
  const caller = 'world_v2_opening_admission_fixture';
  await db.query(`create role world_v2_opening_admission_fixture login noinherit;
 grant usage on schema world_v2 to world_v2_opening_admission_fixture;
 grant execute on function world_v2.publish_runtime_admission_publication(text,text,text),
 world_v2.read_runtime_admission_publication(text,text,text) to world_v2_opening_admission_fixture;`);
  const pub = await open(caller);
  const cmd = 'select world_v2.publish_runtime_admission_publication($1,$2,$3)';
  const other = 'OTHER_WORLD_FIXTURE';
  const replay = '{"modelVersion":"MODEL_FIXTURE"}';
  const seed = 'OTHER_SEED_FIXTURE';
  const seedHash = 'sha256:' + hash('SHA-256\n' + replay);
  await db.query('insert into world_v2.world_head(world_id) values ($1)', [
    other,
  ]);
  await db.query(
    'insert into world_v2.opening_seed(world_id,seed_id,opening_world_version,replay_binding,canonical_payload,seed_fingerprint,bootstrapped_at_real) values($1,$2,0,$3,$3,$4,clock_timestamp())',
    [other, seed, replay, seedHash],
  );
  const pair = generateKeyPairSync('ed25519');
  async function permitFor(w, id) {
    const {
      rows: [f],
    } = await db.query(
      'select seed_id,seed_fingerprint,replay_binding from world_v2.opening_seed where world_id=$1',
      [w],
    );
    const sha = hash('fixture:' + id);
    const a = {
      schemaVersion: 'opening-publication-authorization-v1',
      purpose: 'AUTHORIZE_OFFICIAL_OPENING_ADMISSION_PUBLICATION',
      authorizationId: id,
      keyId: 'TEMP',
      ownerIdentity: 'FIXTURE',
      issuedAtReal: new Date(Date.now() - 1000).toISOString(),
      expiresAtReal: new Date(Date.now() + 60000).toISOString(),
      worldId: w,
      seedId: f.seed_id,
      seedFingerprint: f.seed_fingerprint,
      modelVersion: JSON.parse(f.replay_binding).modelVersion,
      replayBinding: f.replay_binding,
      sourceBundleSha256: sha,
    };
    const raw = JSON.stringify(a, Object.keys(a).sort());
    const sig = sign(
      null,
      Buffer.from('EconMindWorld/opening-admission-publication/v1\n' + raw),
      pair.privateKey,
    ).toString('base64url');
    await db.query('set role world_v2_admission_release');
    await db.query(
      'insert into world_v2.runtime_admission_publication_permit(authorization_id,authorization_sha256,canonical_authorization,signature_base64url,world_id,seed_id,seed_fingerprint,model_version,replay_binding,source_bundle_sha256,caller_session_role,valid_from,valid_until)values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)',
      [
        id,
        hash(raw),
        raw,
        sig,
        w,
        f.seed_id,
        f.seed_fingerprint,
        a.modelVersion,
        f.replay_binding,
        sha,
        caller,
        a.issuedAtReal,
        a.expiresAtReal,
      ],
    );
    await db.query('reset role');
    return [id, hash(raw), sha];
  }
  const params = await permitFor(other, 'AUTH_OTHER');
  await assert.rejects(
    pub.query(cmd, [params[0], hash('wrong'), params[2]]),
    /ENTRYPOINT_MISSING/u,
  );
  await pub.query('begin');
  await pub.query(cmd, params);
  assert.equal(
    (
      await pub.query(
        'select * from world_v2.read_runtime_admission_publication($1,$2,$3)',
        params,
      )
    ).rows[0].world_id,
    other,
  );
  await pub.query('rollback');
  await db.query(
    "set role world_v2_admission_release;insert into world_v2.runtime_admission_publication_revocation(authorization_id,reason_ref)values('AUTH_OTHER','FIXTURE');reset role",
  );
  await assert.rejects(pub.query(cmd, params), /ENTRYPOINT_MISSING/u);
  console.log(
    'PASS original publication for other world, rolled back; invalid and revoked authorizations refused. HOLD present:',
    held,
  );
  if (held) {
    const paramsFixed = await permitFor(
      'WORLD_POSTWAR_GCU_OPENING_20261029_V1',
      'AUTH_FIXED',
    );
    await assert.rejects(pub.query(cmd, paramsFixed), {
      code: '23514',
      constraint: 'season1_block_admission_until_review',
    });
    console.log(
      'PASS valid permit path to fixed World refused by the scoped HOLD',
    );
  }
  assert.equal(
    await scalar(db, 'select count(*) from world_v2.runtime_opening_admission'),
    '0',
  );
}
if (process.argv[5] === 'baseline') {
  await checkLegacy(admin, false);
  await Promise.all(clients.map((c) => c.end()));
  process.exit(0);
}

const six = [
  'runtime_opening_admission',
  'runtime_read_seat',
  'runtime_admission_publication_permit',
  'runtime_admission_publication_revocation',
  'world_command_execution_registration',
  'world_command_execution_revocation',
];
async function shape() {
  const { rows } = await admin.query(
    `select c.oid,c.relfilenode,c.relname,c.relowner,c.relacl,c.relrowsecurity,c.relforcerowsecurity,
 (select jsonb_agg(to_jsonb(p) order by p.oid) from pg_policy p where p.polrelid=c.oid) as policies,
 (select jsonb_agg(to_jsonb(t) order by t.oid) from pg_trigger t where t.tgrelid=c.oid and t.tgname<>'runtime_admission_requires_season1_simulation') as triggers,
 (select jsonb_agg(a.attacl order by a.attnum) from pg_attribute a where a.attrelid=c.oid) as columns
 from pg_class c where c.relnamespace='world_v2'::regnamespace and c.relname=any($1) order by c.oid`,
    [six],
  );
  assert.equal(rows.length, 6);
  return rows;
}
const original = await shape();
const before = await scalar(registrar, profile);
assert.match(before, /^[a-f0-9]{64}$/u);
const target = await scalar(
  registrar,
  `select encode(sha256(convert_to(jsonb_build_array(system_identifier::text,current_database(),(select oid::text from pg_database where datname=current_database()))::text,'UTF8')),'hex') from pg_control_system()`,
);
const oid = (name) =>
  scalar(registrar, 'select oid::int from pg_roles where rolname=$1', [name]);
// Disposable oracle only. A production profile must come from independent
// review of an exact trusted catalog, never from a self-enrollment query.
const closed = (await proposal('season1-existing-h0/closed'))
  .replace('@PROFILE@', profile)
  .replace('@BEFORE@', before);
await registrar.query('begin;' + closed);
const blocked = await scalar(registrar, profile);
assert.equal(
  await scalar(registrar, await proposal('season1-existing-h0/closed-state')),
  true,
);
await registrar.query('rollback');
const observerInput = {
  before,
  blocked,
  target,
  binding: hash('test-observer'),
  registrar: await oid('postgres'),
  expires: new Date(Date.now() + 300000).toISOString(),
};
const observe = reviewObserverProgram(observerInput);
assert.throws(() => reviewPrograms(observerInput), /REGISTRATION/u);
const denied = async (sql, re) => {
  await assert.rejects(registrar.query(sql), re);
  await registrar.query('rollback');
};
await denied(
  reviewObserverProgram({ ...observerInput, target: hash('wrong') }),
  /DENIED/u,
);
await admin.query(
  'grant select(world_id) on world_v2.runtime_read_seat to anon',
);
await denied(observe, /DENIED/u);
await admin.query(
  'revoke select(world_id) on world_v2.runtime_read_seat from anon',
);
const roles = ['native', 'issuer', 'witness'];
const keys = Object.fromEntries(
  roles.map((name) => [name, generateKeyPairSync('ed25519')]),
);
const trust = Object.fromEntries(
  roles.map((name) => [name, keys[name].publicKey]),
);
const scope = {
  run: 1,
  attempt: 1,
  actor: 134145263,
  trigger: 134145263,
  approver: 258837680,
  approvedRun: 1,
  job: 2,
  check: 3,
  os: '1'.repeat(40),
  world: '2'.repeat(40),
  approval: hash('local'),
  ticket: hash('unused'),
  target,
  witness: hash(before),
};
const used = new Set();
function authorize(op, sql) {
  const n = used.size + 1;
  const run = {
    ...scope,
    run: n,
    approvedRun: n,
    ticket: hash('fixture-ticket-' + op),
    approval: hash('fixture-approval-' + op),
  };
  const bytes = approvalBytes(op, sql, run);
  const signatures = Object.fromEntries(
    roles.map((name) => [name, sign(null, bytes, keys[name].privateKey)]),
  );
  assert.throws(
    () => verifyApproval(op, sql + 'x', run, trust, signatures),
    /SIGNATURE/u,
  );
  assert.throws(
    () =>
      verifyApproval(op, sql, { ...run, approvedRun: 0 }, trust, signatures),
    /RUN/u,
  );
  assert.throws(
    () =>
      verifyApproval(
        op,
        sql,
        { ...run, actor: run.approver },
        trust,
        signatures,
      ),
    /RUN/u,
  );
  verifyApproval(op, sql, run, trust, signatures);
  assert(!used.has(run.ticket));
  used.add(run.ticket);
}
authorize('observe', observe);
await registrar.query(
  'begin; alter table world_v2.runtime_opening_admission add column unexpected text',
);
assert.notEqual(await scalar(registrar, profile), before);
await registrar.query('rollback');
await registrar.query(
  'begin; alter table world_v2.runtime_read_seat rename to missing_fixture',
);
assert.equal(await scalar(registrar, profile), null);
await registrar.query('rollback');
await registrar.query(
  'begin; alter table world_v2.runtime_opening_admission no force row level security',
);
assert.notEqual(await scalar(registrar, profile), before);
await registrar.query('rollback');
await registrar.query(observe);
const observer = await open('world_v2_season1_h0_observer');
const transaction = (tx) => ({
  transaction: async (work) => {
    await tx.query('begin');
    try {
      const result = await work(tx);
      await tx.query('commit');
      return result;
    } catch (e) {
      await tx.query('rollback');
      throw e;
    }
  },
});
const read = (tx, sql, params) =>
  transaction(tx).transaction(async (c) => {
    await c.query('set transaction isolation level repeatable read read only');
    return scalar(c, sql, params);
  });
const observation = () =>
  read(observer, 'select world_v2.observe_season1_h0_enrollment()');
const first = await observation();
assert.match(first.catalogSha256, /^[a-f0-9]{64}$/u);
assert.deepEqual(first, {
  state: 'ABSENT',
  ticketState: 'ABSENT',
  ticketRows: null,
  targetSha256: target,
  bindingSha256: observerInput.binding,
  catalogSha256: first.catalogSha256,
  readOnly: true,
  rolesScoped: true,
  exactRuntimeAcl: false,
  writerOid: await oid('world_v2_season1_h0_writer'),
  readerOid: await oid('world_v2_season1_h0_reader'),
  worldInitialized: false,
  worldVersion: null,
  eventSequence: null,
  simulationRows: 0,
});
const args = {
  ...observerInput,
  writer: first.writerOid,
  reader: first.readerOid,
  sourceReader: await oid('fixture_api'),
  admissionOid: await scalar(
    registrar,
    "select 'world_v2.runtime_opening_admission'::regclass::oid::int",
  ),
};
const { observe: replay, enroll, attach } = reviewPrograms(args);
assert.equal(replay, observe);
for (const sourceReader of [
  undefined,
  args.reader,
  args.writer,
  args.registrar,
]) {
  assert.throws(
    () => reviewPrograms({ ...args, sourceReader }),
    /REGISTRATION/u,
  );
}
await denied(
  reviewPrograms({ ...args, blocked: hash('wrong') }).enroll,
  /CONTROL_DENIED/u,
);
assert.equal(await scalar(registrar, profile), before);
authorize('enroll', enroll);
await registrar.query(enroll);
const installed = await observation();
assert.match(installed.catalogSha256, /^[a-f0-9]{64}$/u);
assert.notEqual(installed.catalogSha256, first.catalogSha256);
assert.deepEqual(installed, {
  ...first,
  state: 'INSTALLED',
  ticketState: 'EMPTY',
  ticketRows: 0,
  exactRuntimeAcl: true,
  catalogSha256: installed.catalogSha256,
});
console.log(
  'PASS six original relations, 23 rows, scoped observer and companion. Wrong target, ACL drift and control mismatch rejected',
);
const writer = await open('world_v2_season1_h0_writer');
const reader = await open('world_v2_season1_h0_reader');
const publisher = await open('fixture_publisher');
const api = await open('fixture_api');
const world = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';
const seedId = 'SEED_POSTWAR_GCU_OPENING_20261029_V1';
const runtime = pathToFileURL(join(root, 'packages/core/dist/index.js')).href;
const { parseOpeningSeed, canonicalSerialize } = await import(runtime);
const raw = await readFile(seed);
assert.equal(
  hash(raw),
  '835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f',
);
const { fingerprint, ...payload } = parseOpeningSeed(JSON.parse(raw), hash);
assert.equal(
  fingerprint,
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
);
const h0 = canonicalSerialize(payload);
const h0m = hash('fixture-only-head:' + hash(h0));
await registrar.query(
  `insert into world_v2.season1_h0_ticket
(manifest_sha256,target_sha256,writer,reader,expected_ledger,expires_at)
values ($1,$2,'world_v2_season1_h0_writer','world_v2_season1_h0_reader',$3,$4)`,
  [h0m, target, JSON.stringify(ledger), args.expires],
);
const audit = () =>
  read(reader, 'select world_v2.audit_season1_h0($1,$2)', [h0m, target]);
assert.equal((await audit()).status, 'EMPTY');
const init = 'select world_v2.initialize_season1_h0($1,$2,$3)';
await assert.rejects(reader.query(init, [h0m, target, 'x']), { code: '42501' });
await assert.rejects(
  writer.query(init, [h0m, target, 'x']),
  /FIXED_SEED_REQUIRED/u,
);
await assert.rejects(writer.query(init, [h0m, hash('wrong'), 'x']), /DENIED/u);
await assert.rejects(writer.query('select * from world_v2.world_head'), {
  code: '42501',
});
authorize('initialize', h0m);
assert.equal(await scalar(writer, init, [h0m, target, h0]), 'BOOTSTRAPPED');
const observed = await audit();
assert.equal(observed.status, 'H0');
assert.equal(observed.manifestSha256, h0m);
assert.equal(observed.targetSha256, target);
assert.equal(observed.worldVersion, '0');
assert.equal(observed.eventSequence, '0');
const apiQuery = (
  await text('apps/world-api/src/integration/postgres-server-read-binding.ts')
)
  .split('export const POSTGRES_OPENING_HEAD_FACTS_QUERY = `')[1]
  .split('`.trim()')[0];
async function verifyApi(connection = api) {
  await transaction(connection).transaction(async (tx) => {
    await tx.query('set transaction isolation level repeatable read read only');
    const { rows } = await tx.query(apiQuery, [world]);
    assert.equal(rows.length, 1);
    const fact = rows[0];
    assert.deepEqual(
      [
        fact.world_id,
        fact.seed_id,
        fact.opening_world_version,
        fact.world_version,
        fact.event_sequence,
        fact.seed_fingerprint,
      ],
      [world, seedId, '0', '0', '0', fingerprint],
    );
    assert.equal(hash(fact.canonical_payload), hash(h0));
    assert.equal(
      fact.replay_binding,
      canonicalSerialize(payload.replayBinding),
    );
  });
}
await verifyApi();
console.log(
  'PASS H0 initializer, independent audit + real API head facts SQL: one exact seed, version/event 0/0',
);
const base =
  'docs/reports/world-connection/season1-adr21-conversion/review-package/';
const conversionManifest = await text(base + 'conversion-manifest.json');
const simulationJsonl = await text(
  base + 'season1-production-simulation.jsonl',
);
assert.equal(
  hash(conversionManifest),
  '06dbb3b13868528689be1a1918b68fd5f51eacb85697c204cfbb9eea522219b4',
);
assert.equal(
  hash(simulationJsonl),
  '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
);
// Load actual World Worker TypeScript. Only the frozen core and a relative
// .js -> .ts source extension are resolved here. No test implementation.
const hooks = registerHooks({
  resolve(spec, context, next) {
    if (spec === '@econmind/core') return { shortCircuit: true, url: runtime };
    if (
      spec === './private-opening-admission-authority.js' &&
      context.parentURL.endsWith('/season1-opening-simulation-import.ts')
    )
      return {
        shortCircuit: true,
        url: new URL(
          './private-opening-admission-authority.ts',
          context.parentURL,
        ).href,
      };
    return next(spec, context);
  },
});
const worker =
  await import('../../apps/world-worker/src/admission/season1-opening-simulation-import.ts');
hooks.deregister();
const key = generateKeyPairSync('ed25519');
const ownerIdentity = 'FIXTURE_OWNER';
const keyId = 'FIXTURE_KEY';
const trustedKeys = new Map([
  [keyId, { ownerIdentity, publicKey: key.publicKey }],
]);
const common = {
  purpose: 'IMPORT_SEASON1_SIMULATION_SOURCE_ONLY',
  worldId: world,
  seedId,
  seedFingerprint: fingerprint,
  conversionManifestSha256: hash(conversionManifest),
  dataSha256: hash(simulationJsonl),
  targetSha256: target,
  publisherRole: 'fixture_publisher',
  readerRole: 'world_v2_season1_h0_reader',
};
const releaseManifest = canonicalSerialize({
  ...common,
  schemaVersion: 'season1-simulation-release-v1',
  commit: scope.world,
  projectRef: 'offline',
  registeredNode: 'local',
  buildRef: 'fixture',
  rollbackRef: 'fixture',
});
const reference = 'ISOLATED_CANONICAL_490';
const canonical_authorization = canonicalSerialize({
  ...common,
  schemaVersion: 'season1-simulation-import-authorization-v1',
  reference,
  releaseManifestSha256: hash(releaseManifest),
  keyId,
  ownerIdentity,
  issuedAtReal: new Date(Date.now() - 1000).toISOString(),
  expiresAtReal: args.expires,
});
const signature_base64url = sign(
  null,
  Buffer.from(
    worker.SEASON1_SIMULATION_IMPORT_SIGNATURE_DOMAIN + canonical_authorization,
  ),
  key.privateKey,
).toString('base64url');
const permit = { canonical_authorization, signature_base64url };
const validation = {
  reference,
  permit,
  releaseManifest,
  trustedKeys,
  observedAt: new Date().toISOString(),
};
assert.throws(
  () =>
    worker.verifySeason1SimulationPermitForEnrollment({
      ...validation,
      permit: { ...permit, signature_base64url: 'a'.repeat(86) },
    }),
  /INVALID/u,
);
worker.verifySeason1SimulationPermitForEnrollment(validation);
const transfer = '-- Complete ownership transfers after ACL and RLS DDL.';
const parts = attach.split(transfer);
assert.equal(parts.length, 2);
authorize(
  'attach',
  JSON.stringify([
    hash(attach),
    hash(canonical_authorization),
    hash(signature_base64url),
    h0m,
  ]),
);
const wrongIdentity = reviewPrograms({
  ...args,
  admissionOid: args.admissionOid + 1,
}).attach;
await denied(
  'begin; set local search_path=pg_catalog,pg_temp;' +
    wrongIdentity.split(transfer)[0],
  /SEASON1_FORWARD_DENIED/u,
);
console.log(
  'PASS mismatched admission object identity rejected before installation',
);
const install = async (rollback, overlap = false) => {
  await registrar.query(
    'begin; set local search_path=pg_catalog,pg_temp; lock table world_v2.schema_release in share row exclusive mode',
  );
  try {
    await registrar.query(
      'select world_id from world_v2.world_head where world_id=$1 for update',
      [world],
    );
    await registrar.query(
      "select set_config('econmind.season1_forward_h0_receipt',$1,true)",
      [h0m],
    );
    await registrar.query(parts[0]);
    // Fixture analog of the separately signed OS outer registrar splice.
    await registrar.query(`grant execute on function world_v2.read_season1_simulation_permit(text),
 world_v2.import_season1_simulation_source(text,text,text) to fixture_publisher;
 grant execute on function world_v2.read_season1_simulation_source(text) to fixture_api;
 grant execute on function world_v2.read_season1_simulation_receipt(text) to world_v2_season1_h0_reader;
 ${overlap ? 'grant execute on function world_v2.read_season1_simulation_source(text) to world_v2_season1_h0_reader;' : ''}
 set local role world_v2_season1_490_bootstrap;
 grant world_v2_season1_490_release to session_user with set true, inherit false, admin false;
 set local role world_v2_season1_490_release;`);
    await registrar.query(
      'insert into world_v2.season1_simulation_permit(reference,canonical_authorization,signature_base64url) values ($1,$2,$3)',
      [reference, canonical_authorization, signature_base64url],
    );
    await registrar.query(
      'set local role world_v2_season1_490_bootstrap; revoke world_v2_season1_490_release from session_user; reset role;' +
        parts[1],
    );
    await registrar.query(
      'insert into world_v2.schema_release(migration_id,artifact_sha256,source_repo_commit,release_order) values ($1,$2,$3,24)',
      ['fixture_only', hash(attach), scope.world],
    );
    await registrar.query(rollback ? 'rollback' : 'commit');
  } catch (error) {
    await registrar.query('rollback');
    throw error;
  }
};
await assert.rejects(install(true, true), {
  code: '42501',
  message: 'SEASON1_SEPARATE_READERS_REQUIRED',
});
console.log(
  'PASS overlapping source + receipt EXECUTE rejected before commit (42501)',
);
await install(true);
assert.equal(
  await scalar(
    registrar,
    "select to_regclass('world_v2.opening_seed_simulation_source')",
  ),
  null,
);
assert.equal(
  await scalar(registrar, 'select count(*) from world_v2.schema_release'),
  '23',
);
assert.equal(await scalar(registrar, profile), blocked);
await install(false);
assert.equal(
  await scalar(registrar, 'select count(*) from world_v2.schema_release'),
  '24',
);
console.log(
  'PASS scoped 490 installer rollback, clean reconstitution, fresh Worker permit signature, fixture-only 24th entry',
);
const input = {
  reader: transaction(reader),
  publisher: transaction(publisher),
  trustedKeys,
  releaseManifest,
  conversionManifest,
  simulationJsonl,
};
const integration = worker.createSeason1SimulationImport(input);
assert.throws(
  () =>
    worker.createSeason1SimulationImport({ ...input, publisher: input.reader }),
  /SEPARATE_READER/u,
);
assert.throws(
  () =>
    worker.createSeason1SimulationImport({
      ...input,
      simulationJsonl: simulationJsonl.slice(1),
    }),
  /DIGEST/u,
);
await assert.rejects(integration.readback(reference), /UNAVAILABLE/u);
await assert.rejects(
  reader.query('select world_v2.import_season1_simulation_source($1,$2,$3)', [
    reference,
    hash(canonical_authorization),
    'bad',
  ]),
  { code: '42501' },
);
await assert.rejects(
  publisher.query(
    'select * from world_v2.read_season1_simulation_receipt($1)',
    [world],
  ),
  { code: '42501' },
);
await assert.rejects(
  publisher.query('select * from world_v2.opening_seed_simulation_source'),
  { code: '42501' },
);
await assert.rejects(
  publisher.query(
    'select world_v2.import_season1_simulation_source($1,$2,$3)',
    [reference, hash(canonical_authorization), 'bad'],
  ),
  /SOURCE_MISMATCH/u,
);
authorize('import', hash(canonical_authorization));
let submits = 0;
const interrupted = worker.createSeason1SimulationImport({
  ...input,
  publisher: {
    transaction: async (work) => {
      submits++;
      const disposition = await input.publisher.transaction(work);
      assert.equal(disposition, 'IMPORTED');
      throw Error('SIMULATED_LOST_ACK');
    },
  },
});
await assert.rejects(
  interrupted.importSource(reference),
  /SIMULATED_LOST_ACK/u,
);
const expected = simulationJsonl
  .slice(0, -1)
  .split('\n')
  .map((line) => [JSON.parse(line).recordId, hash(line)]);
assert.equal(expected.length, 490);
assert.equal(new Set(expected.map((x) => x[0])).size, 490);
const groups = new Map();
for (const [record] of expected) {
  const [country, category] = record.split(':');
  if (!groups.has(country)) groups.set(country, new Set());
  groups.get(country).add(category);
}
assert.equal(groups.size, 70);
for (const categories of groups.values()) assert.equal(categories.size, 7);
// No SET ROLE. The regular head/source consumer and the independent
// receipt verifier connect separately and have no publisher transport.
async function splitReaders(source, receipt) {
  const connect = (tx) =>
    worker.createSeason1SimulationImport({
      ...input,
      publisher: undefined,
      reader: transaction(tx),
    });
  const identities = await Promise.all(
    [source, receipt].map((tx) =>
      tx
        .query(
          `select session_user, pg_backend_pid() as pid
      where session_user=current_user and current_setting('role')='none'`,
        )
        .then(({ rows }) => rows[0]),
    ),
  );
  assert.equal(identities[0].session_user, 'fixture_api');
  assert.equal(identities[1].session_user, common.readerRole);
  assert.notEqual(identities[0].pid, identities[1].pid);
  const consumer = connect(source);
  const verifier = connect(receipt);
  await assert.rejects(verifier.readback(), {
    code: '42501',
    message: 'permission denied for function read_season1_simulation_source',
  });
  await assert.rejects(consumer.readback(reference), {
    code: '42501',
    message: 'permission denied for function read_season1_simulation_receipt',
  });
  for (const tx of [source, receipt]) {
    for (const sql of [
      'select rows_jsonl from world_v2.opening_seed_simulation_source',
      'update world_v2.opening_seed_simulation_source set rows_jsonl=null where false',
      'delete from world_v2.opening_seed_simulation_source where false',
      'insert into world_v2.opening_seed_simulation_source(world_id) select null where false',
      'select * from world_v2.read_season1_simulation_permit($1)',
      "select world_v2.import_season1_simulation_source($1,'','')",
    ])
      await assert.rejects(
        tx.query(sql, sql.includes('$1') ? [reference] : []),
        { code: '42501' },
      );
  }
  await assert.rejects(receipt.query(apiQuery, [world]), { code: '42501' });
  console.log(
    'PASS separate logins and backends, receipt denied source and API SQL, source denied receipt, both denied base SELECT/INSERT/UPDATE/DELETE, permit and import (42501)',
  );
  return { consumer, verifier };
}
const fresh = await open(common.readerRole);
const { consumer, verifier } = await splitReaders(api, fresh);
function checkRecords(result) {
  assert.equal(result.targetSha256, target);
  assert.equal(result.releaseManifestSha256, hash(releaseManifest));
  assert.equal(result.worldVersion, '0');
  assert.equal(result.eventSequence, '0');
  assert.equal(result.admitted, false);
  assert.deepEqual(result.records, expected);
}
const firstReceipt = await verifier.readback(reference);
checkRecords(firstReceipt);
assert.equal(firstReceipt.batchId, reference);
assert.match(firstReceipt.writtenAt, /\.\d{6}Z$/u);
console.log(
  'PASS real Worker independent receipt 490/490 ordered, 70x7, missing=0 duplicate=0 mismatch=0, H0 0/0, admitted=false, batch=%s writtenAt=%s',
  firstReceipt.batchId,
  firstReceipt.writtenAt,
);
const firstSource = await consumer.readback();
checkRecords(firstSource);
assert(
  !Object.hasOwn(firstSource, 'batchId') &&
    !Object.hasOwn(firstSource, 'writtenAt'),
);
console.log(
  'PASS real Worker source 490/490 ordered, 70x7, missing=0 duplicate=0 mismatch=0, H0 0/0, admitted=false',
);
await assert.rejects(verifier.readback('OTHER_BATCH'), /MISMATCH/u);
assert.equal(submits, 1);
assert.equal(used.size, 5);
for (const mutate of [
  (records) => records.pop(),
  (records) => {
    records[1] = records[0];
  },
  (records) => {
    records[1][1] = hash('corrupt');
  },
]) {
  const distorted = worker.createSeason1SimulationImport({
    ...input,
    publisher: undefined,
    reader: {
      transaction: (work) =>
        transaction(fresh).transaction((tx) =>
          work({
            async query(sql, params) {
              const result = await tx.query(sql, params);
              if (result.rows[0]?.records) mutate(result.rows[0].records);
              return result;
            },
          }),
        ),
    },
  });
  await assert.rejects(distorted.readback(reference), /READBACK/u);
}
console.log(
  'PASS Worker rejected missing, duplicate, wrong hash and mismatched batch',
);
await verifyApi();
assert.deepEqual(await shape(), original);
for (const name of [
  ...six,
  'world_writer_lease',
  'authoritative_event',
  'command_submission',
  'financial_posting_batch',
  'inventory_posting',
])
  assert.equal(
    await scalar(admin, 'select count(*) from world_v2.' + name),
    '0',
  );
assert.equal(
  await scalar(
    admin,
    'select count(*) from world_v2.opening_seed_simulation_source',
  ),
  '1',
);
assert.equal(
  await scalar(
    admin,
    "select count(*) from pg_trigger where tgrelid='world_v2.runtime_opening_admission'::regclass and tgname='runtime_admission_requires_season1_simulation' and tgenabled='O'",
  ),
  '1',
);
assert.equal(
  await scalar(registrar, await proposal('season1-existing-h0/closed-state')),
  true,
);
await assert.rejects(
  registrar.query(
    'insert into world_v2.runtime_opening_admission(world_id) values($1)',
    [world],
  ),
  /SIMULATION_SOURCE_REQUIRED_FOR_ADMISSION/u,
);
await assert.rejects(
  registrar.query(
    'insert into world_v2.runtime_opening_admission(world_id,seed_fingerprint) values($1,$2)',
    [world, fingerprint],
  ),
  /ADMISSION_PUBLICATION_ENTRYPOINT_MISSING/u,
);
console.log(
  'PASS missing attachment rejected by permit guard and exact attachment still rejected by original admission guard',
);
assert.equal(
  await scalar(
    admin,
    'select count(*) from world_v2.runtime_opening_admission',
  ),
  '0',
);
await registrar.query(
  'begin;alter table world_v2.runtime_opening_admission drop constraint season1_block_admission_until_review',
);
assert.equal(
  await scalar(registrar, await proposal('season1-existing-h0/closed-state')),
  false,
);
await registrar.query('rollback');
console.log(
  'PASS no retry after simulated lost ACK, six original objects/ACL/RLS/trigger set preserved plus reviewed veto and permit guard; no admission, lease, seat, event or posting',
);
const epoch = await scalar(admin, 'select pg_postmaster_start_time()::text');
await Promise.all(clients.splice(0).map((c) => c.end()));
// Restart only the unique disposable test DB. This does not exercise command
// processing, application publication, a production lease or the Seoul host.
execFileSync('docker', ['restart', '--timeout', '5', cid]);
execFileSync('docker', [
  'exec',
  cid,
  'bash',
  '-ec',
  'for i in {1..80}; do pg_isready -h 127.0.0.1 -q -U fixture_admin -d postgres && exit 0; sleep .25; done; exit 1',
]);
const reopened = await open(common.readerRole);
assert.notEqual(
  await scalar(reopened, 'select pg_postmaster_start_time()::text'),
  epoch,
);
const reopenedSource = await open('fixture_api');
await verifyApi(reopenedSource);
const recovered = await splitReaders(reopenedSource, reopened);
async function verifyRecovery() {
  assert.deepEqual(await recovered.verifier.readback(reference), firstReceipt);
  assert.deepEqual(await recovered.consumer.readback(), firstSource);
  assert.equal(submits, 1);
}
await verifyRecovery();
console.log(
  'PASS fresh PostgreSQL process: same target, release, batch, database time and 490 ordered hashes on independent paths, no reimport',
);
const legacyAdmin = await open('fixture_admin');
await checkLegacy(legacyAdmin, true);
await verifyRecovery();
console.log(
  'PASS fixed source and receipt still readable after unrelated publication and revocation',
);

await Promise.all(clients.map((c) => c.end()));
