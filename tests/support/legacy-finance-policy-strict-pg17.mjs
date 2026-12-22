// Isolated actual source + synthetic policy envelopes; never uses production.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { deriveOpeningCompactIndexes } from '../../database/proposals/helpers/derive-opening-compact-indexes.mjs';
import { renderLegacyChunkedAdapter as strict } from '../../database/proposals/helpers/render-legacy-chunked-adapters.mjs';
const h = (x) => createHash('sha256').update(x).digest('hex');
const originalPath = process.env.FIXTURE_ORIGINAL_RENDERER,
  originalBytes = readFileSync(originalPath, 'utf8');
assert.equal(
  h(originalBytes),
  '2ba46886f790e33ed85ed6df066526811902801b32e11685f87a6c065a3b434e',
);
const { renderLegacyChunkedAdapter: original } = await import(
  pathToFileURL(originalPath).href
);
const seed = JSON.parse(readFileSync(process.env.FIXTURE_CHILD_SEED, 'utf8'));
const { fingerprint, ...intent } = seed,
  raw = JSON.stringify(intent),
  replay = JSON.stringify(seed.replayBinding);
const sha = 'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',
  replaySha =
    'bf881d8b9a0b0be24366148b669ebe08674154a229a1415be5d7b4ae1b7576cc';
assert.equal(h(raw), sha);
assert.equal(h(replay), replaySha);
const { derivatives, pins } = deriveOpeningCompactIndexes(
  { seed: raw, replay },
  {
    canonicalSha256: sha,
    replaySha256: replaySha,
    seedFingerprint: fingerprint,
    countryCount: 70,
  },
);
assert.equal(pins.FINANCE_COUNTRY_IDENTITY.count, 70);
assert.equal(pins.SOCIAL_REGISTRATION.count, 70);
assert.equal(pins.INVENTORY_BATCH_IDS.count, 863);
const world = seed.worldId,
  seedId = seed.seedId,
  admission = 'ADMISSION_' + 'A'.repeat(64),
  normative =
    '6152e2c87a5545e1c354c8a6dbe8b948bbfcb3d396ef54624d9326d0bc1b8385';
const financeData = JSON.parse(derivatives.finance);
const port = Number(process.env.FIXTURE_PORT);
assert.equal(port, 55506);
const sessions = [];
async function open(user) {
  const c = new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    password: 'fixture-only-policy-password',
    database: 'postgres',
    statement_timeout: 15000,
  });
  await c.connect();
  sessions.push(c);
  return c;
}
const root = await open('supabase_admin');
try {
  const server = (
    await root.query(
      "select current_setting('cluster_name') n,version() v,host(inet_server_addr()) host",
    )
  ).rows[0];
  assert.equal(server.n, 'econmind_legacy_finance_policy_strict_disposable');
  assert.match(server.v, /PostgreSQL 17\./);
  assert.equal(server.host, '127.0.0.1');
  await root.query(`create role postgres login noinherit createrole bypassrls password 'fixture-only-policy-password';grant create on database postgres to postgres;
 create role anon;create role authenticated;create role service_role;
 create role world_v2_finance_budget_source_owner nologin;create role world_v2_finance_budget_source_publisher nologin;create role world_v2_finance_budget_source_reader nologin;create role world_v2_social_source_owner nologin;
 grant world_v2_finance_budget_source_owner to postgres with admin option;grant world_v2_finance_budget_source_owner to postgres with inherit true;
 create role fixture_finance_publisher login password 'fixture-only-policy-password';grant world_v2_finance_budget_source_publisher to fixture_finance_publisher;
 create role fixture_finance_reader login password 'fixture-only-policy-password';grant world_v2_finance_budget_source_reader to fixture_finance_reader;`);
  const admin = await open('postgres'),
    pub = await open('fixture_finance_publisher'),
    reader = await open('fixture_finance_reader');
  await admin.query(`create schema world_v2;
 grant usage,create on schema world_v2 to world_v2_finance_budget_source_owner;
 grant usage on schema world_v2 to world_v2_finance_budget_source_publisher,world_v2_finance_budget_source_reader,world_v2_social_source_owner;
 create table world_v2.opening_seed(world_id text primary key,seed_id text,seed_fingerprint text,payload_storage text,canonical_payload text,replay_binding text,unique(world_id,seed_fingerprint));
 create table world_v2.opening_seed_payload_manifest(world_id text primary key,canonical_sha256 text,seed_fingerprint text);
 create table world_v2.runtime_opening_admission(world_id text primary key,admission_ref text unique,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.runtime_admission_publication_permit(authorization_id text primary key,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text);
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'immutable' using errcode='55000';end$$;
 grant select on world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_finance_budget_source_owner;
 grant update(authorization_id) on world_v2.runtime_admission_publication_permit to world_v2_finance_budget_source_owner;`);
  await admin.query(
    "insert into world_v2.opening_seed values($1,$2,$3,'CHUNKED',null,$4)",
    [world, seedId, fingerprint, replay],
  );
  await admin.query(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2,$3)',
    [world, sha, fingerprint],
  );
  await admin.query(
    'insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,$5,$6,clock_timestamp())',
    [
      world,
      admission,
      seedId,
      fingerprint,
      seed.replayBinding.modelVersion,
      replay,
    ],
  );
  await admin.query(
    "insert into world_v2.runtime_admission_publication_permit values('TEST_AUTH',$1,$2,$3,$4,$5,$6,clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 hour')",
    [
      'a'.repeat(64),
      world,
      seedId,
      fingerprint,
      seed.replayBinding.modelVersion,
      replay,
    ],
  );
  const file = (x) =>
    readFileSync(
      new URL('../../database/proposals/' + x, import.meta.url),
      'utf8',
    );
  await admin.query(file('chunked-opening-compact-indexes.sql'));
  const financeRows = financeData.countries.map((x) => [
    x.countryId,
    x.governmentEntityId,
    x.currency,
  ]);
  await admin.query(
    "insert into world_v2.opening_seed_derivative_manifest values($1,'FINANCE_COUNTRY_IDENTITY',$2,$3,70,$4,$5)",
    [
      world,
      sha,
      pins.FINANCE_COUNTRY_IDENTITY.sha256,
      derivatives.finance,
      JSON.stringify(financeRows),
    ],
  );
  for (const row of financeRows)
    await admin.query(
      'insert into world_v2.opening_finance_identity_index(world_id,country_id,government_entity_id,currency) values($1,$2,$3,$4)',
      [world, ...row],
    );
  await admin.query(file('chunked-source-consumer/legacy-index-readers.sql'));
  await admin.query(
    file('chunked-source-consumer/legacy-publication-guard.sql'),
  );
  const source = file('finance-budget-custody.sql');
  assert.equal(
    h(source),
    'a75cd5dcf89a59fd163b731c5297c0a67feb1bdc4d40fb02f1bedf3af53ae803',
  );
  const part = (a, b) =>
    source.slice(source.indexOf(a), source.indexOf(b, source.indexOf(a)));
  await admin.query(
    part(
      'create table world_v2.finance_budget_policy_original(',
      'grant select on world_v2.world_head',
    ),
  );
  const immutable = source
    .split('\n')
    .find((x) =>
      x.startsWith(
        'create function world_v2.finance_budget_original_immutable()',
      ),
    );
  assert.ok(immutable);
  await admin.query(immutable);
  for (const l of source
    .split('\n')
    .filter(
      (x) =>
        x.startsWith('create trigger budget_policy_') ||
        x.startsWith('create trigger budget_revocation_'),
    ))
    await admin.query(l);
  const declaration = part(
    'create function world_v2.publish_finance_budget_policy(',
    'create function world_v2.revoke_finance_budget_policy(',
  );
  const start = declaration.indexOf('as $$') + 5,
    body = declaration.slice(start, declaration.indexOf('$$;', start));
  const spec = {
    kind: 'finance-policy',
    body,
    reviewedOriginalBodySha256: h(body),
  };
  const fn =
    'world_v2.publish_finance_budget_policy(text,text,text,text,text,text)';
  const acl =
    'revoke all on function ' +
    fn +
    ' from public;grant execute on function ' +
    fn +
    ' to world_v2_finance_budget_source_publisher';
  await admin.query(declaration.replace(body, () => original(spec)));
  await admin.query(acl);
  await admin.query(
    'set role world_v2_finance_budget_source_owner;create trigger aa_chunked_legacy_guard before insert on world_v2.finance_budget_policy_original for each row execute function world_v2.guard_chunked_legacy_source_publication();reset role',
  );
  function args(i, patch = {}) {
    const row = financeData.countries[i];
    return [
      'TEST_ONLY_POLICY_' + i,
      'TEST_ONLY',
      JSON.stringify({
        schemaVersion: 'finance-native-budget-policy-v1',
        ruleRef: 'FINANCE_ORDINARY_SELF_ADMINISTRATION_FULL_V1',
        worldId: world,
        countryId: row.countryId,
        governmentEntityId: row.governmentEntityId,
        currency: row.currency,
        requestingOfficeId: 'FINANCE',
        programmeOwnerOfficeId: 'FINANCE',
        classification: 'ORDINARY_DEPARTMENTAL',
        funding: 'FULL_UNCONDITIONAL',
        requiredApprovalOffices: ['FINANCE'],
        sourceDocumentSHA256: 'sha256:' + normative,
        normativeUnits: [
          'FINANCE-U0247',
          'FINANCE-U0252',
          'FINANCE-U0265',
          'FINANCE-U0295',
        ],
        envelopeRef: 'TEST_ONLY_ENVELOPE_' + i,
        effectivePeriodRef: 'TEST_ONLY',
        validFromSimTime: '0',
        validUntilSimTime: '1',
        ...patch,
      }),
      fingerprint,
      admission,
      normative,
    ];
  }
  const call =
    'select world_v2.publish_finance_budget_policy($1,$2,$3,$4,$5,$6) ref';
  await pub.query('begin');
  assert.equal(
    (await pub.query(call, args(0, { schemaVersion: null }))).rows[0].ref,
    'TEST_ONLY_POLICY_0',
  );
  await pub.query('rollback');
  console.log(
    'TEST_ONLY_ORIGINAL_265_NULL_SCHEMA_BYPASS_REPRODUCED_ROLLED_BACK',
  );
  await admin.query('drop function ' + fn);
  await admin.query(declaration.replace(body, () => strict(spec)));
  await admin.query(acl);
  await admin.query(
    'revoke create on schema world_v2 from world_v2_finance_budget_source_owner',
  );
  await root.query(
    'grant world_v2_finance_budget_source_owner to postgres with inherit false',
  );
  for (const patch of [
    { schemaVersion: null },
    { ruleRef: null },
    { requiredApprovalOffices: null },
    { governmentEntityId: null },
    { currency: 'WRONG' },
    { validFromSimTime: null },
    { validUntilSimTime: '0' },
  ])
    await assert.rejects(pub.query(call, args(0, patch)), { code: '23514' });
  for (let i = 0; i < 70; i++)
    assert.equal(
      (await pub.query(call, args(i))).rows[0].ref,
      'TEST_ONLY_POLICY_' + i,
    );
  assert.equal(
    (await pub.query(call, args(0))).rows[0].ref,
    'TEST_ONLY_POLICY_0',
  );
  await assert.rejects(reader.query(call, args(0)), { code: '42501' });
  await assert.rejects(
    pub.query('select * from world_v2.opening_finance_identity_index'),
    { code: '42501' },
  );
  await admin.query('set role world_v2_finance_budget_source_owner');
  const actual = (
    await admin.query(
      'select * from world_v2.finance_budget_policy_original order by country_id',
    )
  ).rows;
  assert.equal(actual.length, 70);
  for (let i = 0; i < 70; i++) {
    assert.equal(actual[i].policy_text, args(i)[2]);
    assert.equal(actual[i].policy_sha256, h(args(i)[2]));
  }
  await admin.query('reset role');
  await admin.query(
    "insert into world_v2.runtime_admission_publication_revocation values('TEST_AUTH')",
  );
  await assert.rejects(pub.query(call, args(0)), { code: '42501' });
  console.log(
    'TEST_ONLY_ACTUAL_A_70_STRICT_FINANCE_POLICY_EXISTING_265_GUARD_BYTE_MATCH_IDEMPOTENCE_REVOKED_ACL_PASS',
  );
} finally {
  await Promise.allSettled(sessions.map((c) => c.end()));
}
