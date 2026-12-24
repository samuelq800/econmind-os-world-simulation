// Disposable synthetic catalog guard. No credentials, original business data,
// production environment, or admission authority is accepted by this script.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
const db = new PGlite();
const sha = (x) => createHash('sha256').update(x).digest('hex');
const world = 'WORLD_FIXTURE',
  seed = 'SEED_FIXTURE',
  fingerprint = 'sha256:' + sha('fixture'),
  canonical = sha('canonical fixture'),
  authorization = sha('authorization fixture'),
  admission = 'ADMISSION_' + authorization.toUpperCase();
const q = (s, p = []) => db.query(s, p);
const read = (country, ref = admission) =>
  q('select world_v2.read_industry_compact_opening_country($1,$2,$3,$4,$5) r', [
    world,
    country,
    seed,
    fingerprint,
    ref,
  ]);
const files = await readFile(
  new URL(
    '../../database/proposals/industry-chunked-opening/industry-compact-opening-custody.sql',
    import.meta.url,
  ),
  'utf8',
);
const canonicalSql = (
  await readFile(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  )
).split('create or replace function world_v2.authoritative_sha256')[0];
try {
  await db.exec(`create schema world_v2;create role anon;create role authenticated;create role service_role;create role world_v2_industry_source_owner nologin;create role world_v2_industry_source_publisher nologin;create role world_v2_industry_source_reader nologin;grant usage on schema world_v2 to world_v2_industry_source_owner,world_v2_industry_source_publisher,world_v2_industry_source_reader;
 create table world_v2.opening_seed(world_id text primary key,seed_id text,seed_fingerprint text,payload_storage text,canonical_payload text);
 create table world_v2.opening_seed_payload_manifest(world_id text primary key,canonical_sha256 text,seed_fingerprint text,native_run_id bigint,authorization_manifest_sha256 text,release_manifest_sha256 text);
 create table world_v2.opening_seed_payload_chunk(world_id text,ordinal int,content bytea);
 create table world_v2.runtime_opening_admission(world_id text,seed_id text,seed_fingerprint text,admission_ref text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.runtime_admission_publication_permit(authorization_id text,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'IMMUTABLE';end$$;`);
  await db.exec(canonicalSql);
  await q("insert into world_v2.opening_seed values($1,$2,$3,'CHUNKED',null)", [
    world,
    seed,
    fingerprint,
  ]);
  await q(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2,$3,1,$4,$5)',
    [
      world,
      canonical,
      fingerprint,
      sha('source-auth-fixture'),
      sha('source-release-fixture'),
    ],
  );
  await db.exec(files);
  const rows = Array.from({ length: 70 }, (_, i) => {
    const country = 'COUNTRY_' + String(i + 1).padStart(2, '0');
    const payload = JSON.stringify({
      countryId: country,
      sourceCountryId: country,
      roster: { operator: 'OP_FIXTURE', bank: 'BANK_FIXTURE' },
      facilityMappings: [{ facilityId: 'F_FIXTURE_' + i }],
      depositPairs: [
        { kind: 'OPERATOR_BANK_DEPOSIT', zeroOriginal: true },
        { kind: 'HOUSEHOLD_BANK_DEPOSIT', zeroOriginal: true },
      ],
    });
    return [country, payload, sha(payload)];
  });
  const values = [
    world,
    seed,
    fingerprint,
    canonical,
    1,
    sha('source-auth-fixture'),
    sha('source-release-fixture'),
    'OP_SOURCE_FIXTURE',
    'OP_HASH_FIXTURE',
    'FIN_SOURCE_FIXTURE',
    'FIN_HASH_FIXTURE',
    sha('owner'),
    sha('checksums'),
    sha('mapping'),
    sha('regions'),
    sha('candidate'),
    JSON.stringify(rows.map((x) => [x[0], x[2]])),
  ];
  const keys = [
    'world_id',
    'seed_id',
    'seed_fingerprint',
    'canonical_sha256',
    'source_native_run_id',
    'source_authorization_manifest_sha256',
    'source_release_manifest_sha256',
    'operating_source_id',
    'operating_source_hash',
    'financial_source_id',
    'financial_source_hash',
    'physical_owner_original_sha256',
    'source_checksums_sha256',
    'physical_mapping_sha256',
    'region_mapping_sha256',
    'candidate_sha256',
    'expected_rows',
  ];
  const manifest = Object.fromEntries(
    keys.map((k, i) => [k, i === 16 ? JSON.parse(values[i]) : values[i]]),
  );
  const manifestText = JSON.stringify(
    Object.fromEntries(
      Object.keys(manifest)
        .sort()
        .map((k) => [k, manifest[k]]),
    ),
  );
  values.push(sha(manifestText));
  const insert =
    'insert into world_v2.industry_compact_opening_manifest values(' +
    values.map((_, i) => '$' + (i + 1)).join(',') +
    ')';
  const tampered = [...values];
  tampered[15] = sha('tamper');
  await assert.rejects(
    () => q(insert, tampered),
    /INDUSTRY_COMPACT_MANIFEST_MISMATCH/,
  );
  // Rehashing a wrong roster or wrong native A receipt is still rejected.
  const rehash = (fields) => {
    const obj = Object.fromEntries(
      keys.map((k, i) => [k, i === 16 ? JSON.parse(fields[i]) : fields[i]]),
    );
    fields[17] = sha(
      JSON.stringify(
        Object.fromEntries(
          Object.keys(obj)
            .sort()
            .map((k) => [k, obj[k]]),
        ),
      ),
    );
    return fields;
  };
  const wrongRoster = [...values];
  const replacementRows = JSON.parse(wrongRoster[16]);
  replacementRows[0][0] = 'WRONG_FIXTURE';
  wrongRoster[16] = JSON.stringify(replacementRows);
  await assert.rejects(
    () => q(insert, rehash(wrongRoster)),
    /INDUSTRY_COMPACT_MANIFEST_MISMATCH/,
  );
  const wrongRun = [...values];
  wrongRun[4] = 2;
  await assert.rejects(
    () => q(insert, rehash(wrongRun)),
    /INDUSTRY_COMPACT_MANIFEST_MISMATCH/,
  );
  await q(insert, values);
  await assert.rejects(
    () => read(rows[0][0]),
    /INDUSTRY_COMPACT_ADMISSION_MISSING_OR_REVOKED/,
  );
  await q(
    "insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,'MODEL_FIXTURE','REPLAY_FIXTURE','2026-12-23T00:00Z')",
    [world, seed, fingerprint, admission],
  );
  await q(
    "insert into world_v2.runtime_admission_publication_permit values('AUTH_FIXTURE',$1,$2,$3,$4,'MODEL_FIXTURE','REPLAY_FIXTURE','2026-12-22T00:00Z','2026-12-24T00:00Z')",
    [authorization, world, seed, fingerprint],
  );
  await assert.rejects(() => read(rows[0][0]), /INDUSTRY_COMPACT_INCOMPLETE/);
  const invalid = JSON.stringify({
    ...JSON.parse(rows[0][1]),
    sourceCountryId: 'TAMPER_FIXTURE',
  });
  await assert.rejects(
    () =>
      q(
        'insert into world_v2.industry_compact_opening_country values($1,$2,$3,$4)',
        [world, rows[0][0], invalid, sha(invalid)],
      ),
    /INDUSTRY_COMPACT_COUNTRY_MISMATCH/,
  );
  for (const row of rows)
    await q(
      'insert into world_v2.industry_compact_opening_country values($1,$2,$3,$4)',
      [world, ...row],
    );
  for (const row of rows)
    assert.deepEqual(
      (await read(row[0])).rows[0].r.country,
      JSON.parse(row[1]),
    );
  // Privileged tamper simulations in this disposable fixture only: readback
  // must fail closed even if a corrupted catalog somehow survives an installer.
  await q(
    "update world_v2.opening_seed_payload_manifest set seed_fingerprint='TAMPER_FIXTURE'",
  );
  await assert.rejects(
    () => read(rows[0][0]),
    /INDUSTRY_COMPACT_SOURCE_NOT_BOUND/,
  );
  await q(
    'update world_v2.opening_seed_payload_manifest set seed_fingerprint=$1',
    [fingerprint],
  );
  await db.exec(
    'alter table world_v2.industry_compact_opening_manifest disable trigger user',
  );
  await q(
    'update world_v2.industry_compact_opening_manifest set manifest_sha256=$1',
    [sha('read-time-tamper')],
  );
  await assert.rejects(
    () => read(rows[0][0]),
    /INDUSTRY_COMPACT_SOURCE_NOT_BOUND/,
  );
  await q(
    'update world_v2.industry_compact_opening_manifest set manifest_sha256=$1',
    [values.at(-1)],
  );
  await db.exec(
    'alter table world_v2.industry_compact_opening_manifest enable trigger user',
  );
  await db.exec(
    'alter table world_v2.industry_compact_opening_country disable trigger user',
  );
  await q(
    'update world_v2.industry_compact_opening_country set capsule_text=$1,capsule_sha256=$2 where country_id=$3',
    [invalid, sha(invalid), rows[0][0]],
  );
  await assert.rejects(() => read(rows[1][0]), /INDUSTRY_COMPACT_INCOMPLETE/);
  await q(
    'update world_v2.industry_compact_opening_country set capsule_text=$1,capsule_sha256=$2 where country_id=$3',
    [rows[0][1], rows[0][2], rows[0][0]],
  );
  await db.exec(
    'alter table world_v2.industry_compact_opening_country enable trigger user',
  );
  await assert.rejects(
    () => read('WRONG_FIXTURE'),
    /INDUSTRY_COMPACT_COUNTRY_NOT_BOUND/,
  );
  await db.exec('set role world_v2_industry_source_owner');
  await assert.rejects(() => read(rows[0][0]), /permission denied/);
  await assert.rejects(
    () => q('select * from world_v2.opening_seed_payload_chunk'),
    /permission denied/,
  );
  await db.exec('reset role');
  // Test-only simulation of a separately approved narrow original owner EXECUTE.
  await db.exec(
    'grant execute on function world_v2.read_industry_compact_opening_country(text,text,text,text,text) to world_v2_industry_source_owner;set role world_v2_industry_source_owner',
  );
  assert.equal(
    (await read(rows[0][0])).rows[0].r.country.countryId,
    rows[0][0],
  );
  await assert.rejects(
    () => q('select * from world_v2.industry_compact_opening_country'),
    /permission denied/,
  );
  await assert.rejects(
    () => q('select * from world_v2.opening_seed_payload_chunk'),
    /permission denied/,
  );
  await db.exec('reset role;set role world_v2_industry_source_publisher');
  await assert.rejects(() => read(rows[0][0]), /permission denied/);
  await db.exec('reset role');
  await q(
    "insert into world_v2.runtime_admission_publication_revocation values('AUTH_FIXTURE')",
  );
  await assert.rejects(
    () => read(rows[0][0]),
    /INDUSTRY_COMPACT_ADMISSION_MISSING_OR_REVOKED/,
  );
  await assert.rejects(
    () => q('delete from world_v2.industry_compact_opening_country'),
    /IMMUTABLE/,
  );
  console.log('TEST_ONLY_INDUSTRY_COMPACT_70_COUNTRY_CATALOG_GUARD_PASS');
} finally {
  await db.close();
}
