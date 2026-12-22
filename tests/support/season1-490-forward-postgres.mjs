/** Disposable native PostgreSQL coverage for the exact forward installation SQL. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
assert.equal(args.length, 4);
const [candidatePath, frozenPath, seedPath, container] = args;
const candidate = path.resolve(candidatePath);
const frozen = path.resolve(frozenPath);
const seedFile = path.resolve(seedPath);
const image =
  'postgres@sha256:97fb53376be3e4fb1a8a61421daa69dcc3bf2fa39bda3259f5245f9a455af1a9';
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8' }).trim();
assert.match(container ?? '', /^world-season1-490-forward-[0-9]+-[0-9]+$/u);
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
  'world-season1-490-forward-pr',
);
const port = docker('port', container, '5432/tcp').match(
  /^127\.0\.0\.1:([0-9]+)$/u,
);
assert(port);

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (rel, sha) => {
  const bytes = readFileSync(path.join(candidate, rel));
  assert.equal(hash(bytes), sha);
  return bytes.toString('utf8');
};
const { migrations } = JSON.parse(
  read(
    'database/migrations/manifest.json',
    'e675bd8bd18ba6c51aeffa674320dba3ac79299b7e12eeef834fe28547f9025e',
  ),
);
assert.equal(migrations.length, 23);
const h0 = read(
  'database/proposals/season1-fixed-h0-initialization.sql',
  'e92e1e00215d0470260fa53b7b460a655ee7503d2f7f72822ce421ebf2dda4e7',
);
const forwardSha =
  '62cae5ba9c5506934737630755c9dc6bf5e378deb8f7d43a039c5f0a4a1521ff';
const forward = read(
  'database/proposals/season1-490-forward/install.sql',
  forwardSha,
);
read(
  'docs/reports/world-connection/season1-adr21-conversion/review-package/season1-production-simulation.jsonl',
  '8c2e002caeab7a59c866e653f29be039bbbd78e2b6f9911658db82c9c39c86ee',
);
const seed = readFileSync(seedFile);
assert.equal(
  hash(seed),
  '835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f',
);
const { Pool } = createRequire(path.join(frozen, 'package.json'))('pg');
const { canonicalSerialize, parseOpeningSeed } = await import(
  pathToFileURL(path.join(frozen, 'packages/core/dist/index.js')).href
);
const { fingerprint, ...payload } = parseOpeningSeed(JSON.parse(seed), hash);
assert.equal(
  fingerprint,
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
);
const connect = (user) =>
  new Pool({
    host: '127.0.0.1',
    port: Number(port[1]),
    user,
    database: 'postgres',
    ssl: false,
    max: 1,
  });
const admin = connect('forward_fixture_admin');
const registrar = connect('postgres');
const writer = connect('forward_fixture_writer');
const reader = connect('forward_fixture_reader');
const scalar = async (db, sql, values) =>
  Object.values((await db.query(sql, values)).rows[0])[0];

const ledger = migrations.map((entry) => [
  entry.migration_id,
  entry.sha256,
  entry.artifact_source_commit,
  entry.release_order,
]);
const receipt = hash('disposable forward review H0');
const legacy = () =>
  scalar(
    admin,
    `select jsonb_agg(jsonb_build_array(
  r.oid, r.rolname, (select jsonb_agg(to_jsonb(m) order by m.member,m.grantor)
    from pg_auth_members m where m.roleid=r.oid or m.member=r.oid),
  (select jsonb_agg(to_jsonb(d) order by d.dbid,d.classid,d.objid,d.objsubid,d.deptype)
    from pg_shdepend d where d.refclassid='pg_authid'::regclass and d.refobjid=r.oid))
  order by r.rolname) from pg_roles r
  where rolname in ('world_v2_admission_owner','world_v2_admission_release')`,
  );

try {
  assert.equal(await scalar(admin, "select to_regnamespace('world_v2')"), null);
  assert.match(await scalar(admin, 'show server_version_num'), /^17/u);
  await admin.query(`create role postgres login createrole nosuperuser nobypassrls;
    create role anon nologin; create role authenticated nologin;
    create schema storage; create table storage.objects(bucket_id text);
    create role forward_fixture_writer login; create role forward_fixture_reader login;`);
  for (const [i, migration] of migrations.entries()) {
    await admin.query(read(migration.path, migration.sha256));
    await admin.query(
      'insert into world_v2.schema_release(migration_id,artifact_sha256,source_repo_commit,release_order) values($1,$2,$3,$4)',
      ledger[i],
    );
  }
  await admin.query(`alter schema world_v2 owner to postgres;
    alter table world_v2.world_head owner to postgres;
    alter table world_v2.opening_seed owner to postgres;
    grant select on world_v2.schema_release,world_v2.command_submission,world_v2.authoritative_event,
      world_v2.world_writer_lease,world_v2.inventory_posting,world_v2.financial_posting_batch to postgres with grant option;
    grant execute on function world_v2.reject_authoritative_history_mutation() to postgres;
    revoke all on function pg_catalog.pg_control_system() from public;
    grant execute on function pg_catalog.pg_control_system() to postgres;
    grant usage on schema world_v2 to forward_fixture_writer,forward_fixture_reader;`);
  assert.equal(
    await scalar(
      registrar,
      "select has_function_privilege('pg_catalog.pg_control_system()', 'EXECUTE WITH GRANT OPTION')",
    ),
    false,
  );
  await registrar.query('create role world_v2_admission_owner nologin');
  await admin.query(`create role world_v2_admission_release nologin;
    create schema legacy_fixture; create table legacy_fixture.original(id int);
    alter table legacy_fixture.original owner to world_v2_admission_owner;
    grant select on legacy_fixture.original to world_v2_admission_release;`);
  const before = await legacy();
  const ownerEdge = before.find(
    (role) => role[1] === 'world_v2_admission_owner',
  )[2];
  assert.equal(ownerEdge.length, 1);
  assert.deepEqual(
    [
      ownerEdge[0].admin_option,
      ownerEdge[0].set_option,
      ownerEdge[0].inherit_option,
    ],
    [true, false, false],
  );

  await registrar.query(h0);
  await admin.query(`grant execute on function world_v2.initialize_season1_h0(text,text,text) to forward_fixture_writer;
    grant execute on function world_v2.audit_season1_h0(text,text) to forward_fixture_reader;`);
  const target = await scalar(
    registrar,
    'select world_v2.season1_h0_target_sha256()',
  );
  await registrar.query(
    `insert into world_v2.season1_h0_ticket
    (manifest_sha256,target_sha256,writer,reader,expected_ledger,expires_at)
    values($1,$2,'forward_fixture_writer','forward_fixture_reader',$3,clock_timestamp()+interval '10 minutes')`,
    [receipt, target, JSON.stringify(ledger)],
  );
  assert.equal(
    await scalar(writer, 'select world_v2.initialize_season1_h0($1,$2,$3)', [
      receipt,
      target,
      canonicalSerialize(payload),
    ]),
    'BOOTSTRAPPED',
  );
  const audit = async () => {
    await reader.query('begin isolation level repeatable read read only');
    try {
      return await scalar(reader, 'select world_v2.audit_season1_h0($1,$2)', [
        receipt,
        target,
      ]);
    } finally {
      await reader.query('rollback');
    }
  };
  const h0Before = await audit();
  assert.equal(h0Before.status, 'H0');
  const headAndSeed = () =>
    scalar(
      admin,
      `select jsonb_build_array(h.world_id,
    h.world_version, h.event_sequence, s.seed_id,s.seed_fingerprint,s.season1_h0_manifest_sha256)
    from world_v2.world_head h join world_v2.opening_seed s using(world_id)`,
    );
  const fixedBefore = await headAndSeed();
  const runForward = async (manifest, apply) => {
    await registrar.query('begin');
    try {
      await registrar.query(
        "select set_config('econmind.season1_forward_h0_receipt',$1,true)",
        [manifest],
      );
      await registrar.query(forward);
      if (apply) await registrar.query('commit');
    } finally {
      if (!apply) await registrar.query('rollback');
    }
  };
  await assert.rejects(
    runForward(hash('wrong H0'), false),
    /H0_CONTENT_MISMATCH/u,
  );
  assert.equal(
    await scalar(admin, "select to_regrole('world_v2_season1_490_owner')"),
    null,
  );
  assert.equal(
    await scalar(
      admin,
      "select to_regclass('world_v2.opening_seed_simulation_source')",
    ),
    null,
  );
  assert.deepEqual(await legacy(), before);

  await runForward(receipt, true);
  assert.equal(
    await scalar(
      admin,
      "select count(*)::int from pg_auth_members m join pg_roles r on r.oid in (m.member,m.roleid) where r.rolname in ('world_v2_season1_490_owner','world_v2_season1_490_release')",
    ),
    0,
  );
  assert.equal(
    await scalar(admin, "select to_regrole('world_v2_season1_490_bootstrap')"),
    null,
  );
  assert.deepEqual(await legacy(), before);
  assert.deepEqual(await headAndSeed(), fixedBefore);
  await assert.rejects(audit(), /SEASON1_H0_BASELINE_OR_HISTORY_CONFLICT/u);
  for (const table of [
    'opening_seed_simulation_source',
    'runtime_opening_admission',
    'runtime_read_seat',
    'command_submission',
    'authoritative_event',
    'world_writer_lease',
  ]) {
    assert.equal(
      await scalar(admin, 'select count(*)::int from world_v2.' + table),
      0,
    );
  }
  console.log(
    JSON.stringify({
      fixtureOnly: true,
      exactForwardSql: forwardSha,
      preservedLegacyRoles: true,
      badH0RolledBack: true,
      zeroNewMemberships: true,
      independentH0ReadbackBeforeForwardInstall: true,
      activated: false,
      importedRows: 0,
    }),
  );
} finally {
  await Promise.all([admin, registrar, writer, reader].map((p) => p.end()));
}
