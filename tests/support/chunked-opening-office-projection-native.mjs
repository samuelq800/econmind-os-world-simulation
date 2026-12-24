import pg from 'pg';
import { readFileSync, mkdtempSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, isAbsolute, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { renderOfficeProjectionAdapter } from '../../database/proposals/helpers/render-office-projection-capsules.mjs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
const w = new URL('.', import.meta.url);
const read = (p) => readFileSync(new URL(p, w), 'utf8');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const externalFixture = process.env.ECONMIND_PROJECTION_TEST_DOCKER === '1';
const bin = process.env.ECONMIND_PROJECTION_TEST_PG_BIN;
const port = Number(process.env.ECONMIND_PROJECTION_TEST_PG_PORT ?? 58436);
assert(Number.isSafeInteger(port) && port >= 1024 && port <= 65535);
const dir = externalFixture
  ? null
  : mkdtempSync(join(tmpdir(), 'econmind-projection-test-only-'));
const data = dir ? join(dir, 'data') : null;
const exec = (name, args) =>
  execFileSync(join(bin, name), args, { encoding: 'utf8', timeout: 90000 });
if (externalFixture) {
  assert.equal(port, 58436);
  assert.equal(bin, undefined);
} else {
  assert(
    bin && isAbsolute(bin),
    'explicit local PG17 binary directory required',
  );
  assert.match(
    execFileSync(join(bin, 'postgres'), ['--version'], { encoding: 'utf8' }),
    /\b17\./u,
  );
  exec('initdb', [
    '-D',
    data,
    '-A',
    'trust',
    '--no-locale',
    '-E',
    'UTF8',
    '-U',
    'supabase_admin',
  ]);
  exec('pg_ctl', [
    '-D',
    data,
    '-l',
    join(dir, 'postgres.log'),
    '-o',
    `-p ${port} -h 127.0.0.1 -k '' -c shared_buffers=64MB -c max_connections=15`,
    '-w',
    'start',
  ]);
}
const bootstrap = new pg.Client({
  host: '127.0.0.1',
  port,
  user: 'supabase_admin',
  database: 'postgres',
  ssl: false,
  connectionTimeoutMillis: 3000,
});
const client = new pg.Client({
  host: '127.0.0.1',
  port,
  user: 'postgres',
  database: 'postgres',
  ssl: false,
  connectionTimeoutMillis: 3000,
});
const q = (s, v = []) => client.query(s, v);
const world = 'WORLD_TEST_ONLY_PROJECTION';
const seedId = 'SEED_TEST_ONLY_PROJECTION';
const admission = 'ADMISSION_' + 'A'.repeat(64),
  sourceBundle = 'b'.repeat(64);
const countries = Array.from(
  { length: 70 },
  (_, i) => 'COUNTRY_' + String(i + 1).padStart(2, '0'),
);
const offices = {
  SOCIAL: ['positions', 'service-pools', 'offers', 'minimum-wage'],
  FINANCE: ['currency-fx', 'opening-financial-legs'],
  CENTRAL_BANK: [
    'currency-fx',
    'cb-categories',
    'cb-holdings',
    'bank-loans',
    'opening-financial-legs',
  ],
  INDUSTRY: ['opening-inventory-entries', 'regional-source-capacity'],
  TRADE: ['opening-inventory-entries'],
  CAPTAIN: ['regional-source-capacity', 'public-service-summary'],
};
const spec = [];
for (const c of countries)
  for (const o of Object.keys(offices).sort())
    for (const d of [...offices[o]].sort()) spec.push([c, o, d]);
assert.equal(spec.length, 1120);
const social = (c) => ({
  countryId: c,
  state: {
    labour: {
      positions:
        c === 'COUNTRY_01'
          ? Array.from({ length: 101 }, (_, i) => ({
              positionId: 'P_' + String(i).padStart(3, '0'),
              capacity: '1',
              regionId: c + '_R',
            }))
          : [],
    },
    servicePools: [{ poolId: c + '_POOL', active: true }],
  },
  offers: [{ offerId: c + '_OFFER', count: '2' }],
  minimumWage: { amount: '3.00', currency: 'GCU' },
});
const fin = (c) => ({
  countryId: c,
  localCurrency: 'GCU',
  openingFx: { rate: '1.0' },
  cbRegister: { categories: [{ id: c + '_CAT' }], holdings: [] },
  bankLoans: [{ id: c + '_LOAN', amount: '5' }],
});
const roster = (c) => ({
  countryId: c,
  roster: { government: c + '_GOV', centralBank: c + '_CB', bank: c + '_BANK' },
});
const chosenRegions = countries.map((c) => ({
  id: c + '_SOURCE',
  initial: { capacity: '8', unit: 'WATER' },
}));
const mapping = countries.map((c) => ({
  coreCountryId: c,
  sourceRegionId: c + '_SOURCE',
  normalizedRegionId: c + '_R',
}));
const services = countries.flatMap((c) => [
  {
    regionId: c + '_R',
    serviceId: 'S2',
    kind: 'HEALTH',
    demandCount: 2,
    capacityCount: 1,
    allocatedCount: 1,
    unallocatedCount: 1,
  },
  {
    regionId: c + '_R',
    serviceId: 'S1',
    kind: 'EDUCATION',
    demandCount: null,
    capacityCount: 2,
    allocatedCount: 1,
    unallocatedCount: 0,
  },
]);
const financialBytes = JSON.stringify({
  contract: { countries: countries.map(fin) },
});
const OP = {
  sourceId: 'TEST_OPERATING_SOURCE',
  sourceVersion: 'TEST_OPERATING_V1',
  payloadHash: 'sha256:' + 'a'.repeat(64),
};
const FIN = {
  sourceId: 'TEST_FINANCIAL_SOURCE',
  sourceVersion: 'TEST_FINANCIAL_V1',
  payloadHash: 'sha256:' + 'c'.repeat(64),
};
const opPayload = {
  schemaVersion: 'postwar-operating-genesis-seed-source-v1',
  carrier: {
    socialEmployment: { countries: countries.map(social) },
    documents: [
      {
        documentId: 'POSTWAR_FINANCIAL_OFFICE_ORIGINALS',
        bytes: financialBytes,
      },
    ],
    selectedSource: {
      regionsBytes: JSON.stringify(chosenRegions),
      regionMappingBytes: JSON.stringify({ mappings: mapping }),
    },
    facts: {
      regions: countries.map((c) => ({ countryId: c, regionId: c + '_R' })),
      services,
    },
  },
};
const finPayload = {
  schemaVersion: 'adopted-financial-opening-source-v2',
  assembly: { countries: countries.map(roster) },
};
const inventory = countries.flatMap((c) => [
  {
    entryId: c + '_Z',
    sourceId: FIN.sourceId,
    account: { countryId: c },
    quantity: { amount: '5' },
  },
  {
    entryId: c + '_A',
    sourceId: FIN.sourceId,
    account: { countryId: c },
    quantity: { amount: '2' },
  },
  {
    entryId: c + '_EXCLUDED',
    sourceId: 'OTHER_SOURCE',
    account: { countryId: c },
  },
]);
const batches = countries.flatMap((c) => [
  {
    batchId: c + '_Z',
    sourceId: FIN.sourceId,
    legs: [
      {
        legId: 'Z',
        account: { countryId: c, ownerId: c + '_GOV' },
        amount: '2',
      },
      {
        legId: 'B',
        account: { countryId: c, ownerId: c + '_CB' },
        amount: '3',
      },
    ],
  },
  {
    batchId: c + '_A',
    sourceId: FIN.sourceId,
    legs: [
      {
        legId: 'Y',
        account: { countryId: c, ownerId: c + '_GOV' },
        amount: '4',
      },
      {
        legId: 'A',
        account: { countryId: c, ownerId: c + '_BANK' },
        amount: '5',
      },
      { legId: 'EXCLUDED', account: { countryId: c, ownerId: c + '_OTHER' } },
    ],
  },
]);
const replay = JSON.stringify({ modelVersion: 'world-v2-foundation-1' });
const seedText = JSON.stringify({
  worldId: world,
  seedId,
  replayBinding: JSON.parse(replay),
  sources: [
    { ...OP, canonicalPayload: JSON.stringify(opPayload) },
    { ...FIN, canonicalPayload: JSON.stringify(finPayload) },
  ],
  inventoryEntries: inventory,
  financialBatches: batches,
});
const seedSha = sha(seedText),
  fingerprint = 'sha256:' + sha('SHA-256\n' + seedText);
const make = (c, o, d) => {
  let items, more;
  const common = {
    sourceId: OP.sourceId,
    sourcePayloadHash: OP.payloadHash,
    decode: 'sources[].canonicalPayload',
    countryId: c,
  };
  if (o === 'SOCIAL') {
    const s = social(c),
      names = {
        positions: [s.state.labour.positions, 'state.labour.positions'],
        'service-pools': [s.state.servicePools, 'state.servicePools'],
        offers: [s.offers, 'offers'],
        'minimum-wage': [[s.minimumWage], 'minimumWage'],
      };
    [items, more] = names[d];
    more = { path: 'carrier.socialEmployment.countries[countryId].' + more };
  } else if (d === 'opening-financial-legs') {
    const owners = o === 'FINANCE' ? [c + '_GOV'] : [c + '_CB', c + '_BANK'];
    items = batches
      .flatMap((b) =>
        b.legs
          .filter(
            (l) =>
              l.account.countryId === c && owners.includes(l.account.ownerId),
          )
          .map((l) => ({ batchId: b.batchId, sourceId: b.sourceId, leg: l })),
      )
      .sort(
        (a, b) =>
          a.batchId.localeCompare(b.batchId) ||
          a.leg.legId.localeCompare(b.leg.legId),
      );
    more = {
      path: 'seed.financialBatches[].legs[account.countryId;actualOfficeRosterOwner]',
      financialSourceId: FIN.sourceId,
      financialSourcePayloadHash: FIN.payloadHash,
      dataset: d,
    };
  } else if (o === 'FINANCE' || o === 'CENTRAL_BANK') {
    const f = fin(c);
    items = {
      'currency-fx': [
        {
          countryId: c,
          localCurrency: f.localCurrency,
          openingFx: f.openingFx,
        },
      ],
      'cb-categories': f.cbRegister.categories,
      'cb-holdings': f.cbRegister.holdings,
      'bank-loans': f.bankLoans,
    }[d];
    more = {
      path: 'carrier.documents[POSTWAR_FINANCIAL_OFFICE_ORIGINALS].bytes::json.contract.countries[countryId]',
      dataset: d,
    };
  } else if (d === 'opening-inventory-entries') {
    items = inventory
      .filter((i) => i.account.countryId === c && i.sourceId === FIN.sourceId)
      .sort((a, b) => a.entryId.localeCompare(b.entryId));
    more = {
      path: 'seed.inventoryEntries[account.countryId;sourceId=originalAdoptedFinancialSource]',
    };
  } else if (d === 'regional-source-capacity') {
    items = [
      {
        countryId: c,
        locationId: c + '_R',
        sourceRegionId: c + '_SOURCE',
        sourceInitial: { capacity: '8', unit: 'WATER' },
        sourceStatus: 'PINNED_SOURCE_CAPACITY_NOT_CURRENT_DELIVERY',
      },
    ];
    more = {
      path: 'carrier.selectedSource.regionsBytes::json.initial',
      mapping: 'carrier.selectedSource.regionMappingBytes::json.mappings',
    };
  } else {
    items = services
      .filter((x) => x.regionId === c + '_R')
      .sort((a, b) => a.serviceId.localeCompare(b.serviceId))
      .map((x) =>
        Object.fromEntries(
          [
            'regionId',
            'kind',
            'demandCount',
            'capacityCount',
            'allocatedCount',
            'unallocatedCount',
          ].map((k) => [k, x[k] === null ? null : String(x[k])]),
        ),
      );
    more = { path: 'carrier.facts.services[region.countryId].publicSummary' };
  }
  return {
    countryId: c,
    officeId: o,
    dataset: d,
    canonicalSeedSha256: seedSha,
    seedFingerprint: fingerprint,
    sourceRevision: OP.sourceVersion,
    sourceId: OP.sourceId,
    sourcePayloadHash: OP.payloadHash,
    sourcePointer: { ...common, ...more },
    items,
  };
};
const caps = spec.map(([c, o, d]) => {
  const text = JSON.stringify(make(c, o, d));
  return { c, o, d, text, sha: sha(text), bytes: Buffer.byteLength(text) };
});
const repo = read('../../database/proposals/postwar-office-derived-read.sql');
const originalPublisher = repo.slice(
  repo.indexOf('create function world_v2.publish_postwar_office_projection('),
  repo.indexOf('alter function world_v2.publish_postwar_office_projection('),
);
const compact = read(
  '../../database/proposals/chunked-opening-compact-indexes.sql',
);
const legacy = read(
  '../../database/proposals/chunked-opening-legacy-publication-preactivation-guard.sql',
);
function extract(source, begin, delimiter) {
  const part = source.slice(source.indexOf(begin));
  const opening = part.indexOf(delimiter);
  assert(opening >= 0);
  return part.slice(
    opening + delimiter.length,
    part.indexOf(delimiter, opening + delimiter.length),
  );
}
const pins = {
  publisherBodySha256: sha(
    extract(
      originalPublisher,
      'create function world_v2.publish_postwar_office_projection(',
      '$$',
    ),
  ),
  derivativeGuardBodySha256: sha(
    extract(
      compact,
      'CREATE FUNCTION world_v2.guard_opening_seed_derivative_manifest()',
      '$guard$',
    ),
  ),
  legacyGuardBodySha256: sha(
    extract(
      legacy,
      'CREATE FUNCTION world_v2.reject_unconverted_chunked_publication()',
      '$guard$',
    ),
  ),
};
const expectedRows = caps.map((x) => [x.c, x.o, x.d, x.bytes, x.sha]);
const payload = JSON.stringify({
  schemaVersion: 'office-projection-capsules-v1',
  kind: 'OFFICE_PROJECTION_CAPSULES',
  worldId: world,
  canonicalSha256: seedSha,
  livePublisherBodySha256: pins.publisherBodySha256,
  expectedRows,
});
const testScopes = spec.filter(
  ([c]) => c === 'COUNTRY_01' || c === 'COUNTRY_70',
);

const projectionDDL = repo.slice(
  repo.indexOf('create role world_v2_postwar_projection_owner'),
  repo.indexOf('grant select on world_v2.world_head'),
);
const header = repo.slice(
  repo.indexOf('create function world_v2.postwar_projection_admission_header'),
  repo.indexOf('create function world_v2.read_postwar_office_projection_seats'),
);
assert(
  projectionDDL.includes('force row level security') &&
    header.includes('owner to world_v2_postwar_projection_owner'),
);
async function fail(sql, args, pattern) {
  await q('savepoint expected_failure');
  try {
    await assert.rejects(q(sql, args), pattern);
  } finally {
    await q('rollback to expected_failure');
    await q('release savepoint expected_failure');
  }
}
async function setup() {
  await q(`create role anon nologin;create role authenticated nologin;create role service_role nologin;
 create schema world_v2 authorization postgres;
 create table world_v2.world_head(world_id text primary key,world_version bigint,event_sequence bigint);
 create table world_v2.opening_seed(world_id text primary key,seed_id text unique,opening_world_version bigint not null,replay_binding text not null,canonical_payload text not null check(canonical_payload<>''),seed_fingerprint text not null,bootstrapped_at_real timestamptz,unique(world_id,seed_fingerprint));
 create table world_v2.runtime_opening_admission(admission_ref text primary key,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,admitted_at_real timestamptz);
 create table world_v2.runtime_admission_publication_permit(authorization_id text primary key,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,source_bundle_sha256 text,valid_from timestamptz,valid_until timestamptz);
 create table world_v2.runtime_admission_publication_revocation(authorization_id text primary key);
 create function world_v2.reject_authoritative_history_mutation() returns trigger language plpgsql as $$begin raise exception 'IMMUTABLE';end$$;`);
  await q(projectionDDL);
  await q(`grant select on world_v2.world_head,world_v2.opening_seed,world_v2.runtime_opening_admission,world_v2.runtime_admission_publication_permit,world_v2.runtime_admission_publication_revocation to world_v2_postwar_projection_owner;
 grant update(world_version) on world_v2.world_head to world_v2_postwar_projection_owner;
 grant update(authorization_id) on world_v2.runtime_admission_publication_permit to world_v2_postwar_projection_owner;`);
  await q(header);
  await q(originalPublisher);
  await q(`alter function world_v2.publish_postwar_office_projection(text,text,text,text,text,text,text,text) owner to world_v2_postwar_projection_owner;
 revoke all on function world_v2.publish_postwar_office_projection(text,text,text,text,text,text,text,text) from public;
 grant execute on function world_v2.publish_postwar_office_projection(text,text,text,text,text,text,text,text) to world_v2_postwar_projection_publisher;`);
  await q(
    read('../../database/proposals/chunked-opening-payload-representation.sql'),
  );
  await q(compact);
  await q(
    'create table world_v2.finance_budget_policy_original(world_id text);create table world_v2.social_operating_source_registration(world_id text);',
  );
  await q(legacy);
}
async function seed(mode) {
  await q('insert into world_v2.world_head values($1,0,0)', [world]);
  await q(
    'insert into world_v2.opening_seed values($1,$2,0,$3,$4,$5,clock_timestamp(),$6)',
    [
      world,
      seedId,
      replay,
      mode === 'INLINE' ? seedText : null,
      fingerprint,
      mode,
    ],
  );
  await q(
    "insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,'world-v2-foundation-1',$5,clock_timestamp())",
    [admission, world, seedId, fingerprint, replay],
  );
  await q(
    "insert into world_v2.runtime_admission_publication_permit values('TEST_AUTH',$1,$2,$3,$4,'world-v2-foundation-1',$5,$6,clock_timestamp()-interval '1 day',clock_timestamp()+interval '1 day')",
    ['a'.repeat(64), world, seedId, fingerprint, replay, sourceBundle],
  );
}
async function publish([c, o, d]) {
  await q('set local role world_v2_postwar_projection_publisher');
  try {
    const res = await q(
      'select * from world_v2.publish_postwar_office_projection($1,$2,$3,$4,$5,$6,$7,$8)',
      [world, c, o, d, fingerprint, seedSha, sourceBundle, admission],
    );
    assert.equal(res.rows.length, 1);
    return res.rows[0].document_ref;
  } finally {
    await q('reset role');
  }
}
async function snapshot() {
  const refs = [];
  for (const scope of testScopes) refs.push(await publish(scope));
  const docs = (
    await q(
      "select to_jsonb(d)-'generated_at' as d from world_v2.postwar_office_projection_document d order by country_id,office_id,dataset",
    )
  ).rows;
  const pages = (
    await q(
      'select * from world_v2.postwar_office_projection_page order by document_ref,page_index',
    )
  ).rows;
  assert.equal(docs.length, testScopes.length);
  assert(refs.length === testScopes.length);
  return { docs, pages };
}
try {
  await bootstrap.connect();
  if (externalFixture) {
    const result = (
      await bootstrap.query(
        "select current_setting('cluster_name') cluster,host(inet_server_addr()) host,version() v,current_user u",
      )
    ).rows[0];
    assert.equal(result.cluster, 'econmind_projection_disposable');
    assert.equal(result.host, '127.0.0.1');
    assert.equal(result.u, 'supabase_admin');
    assert.match(result.v, /PostgreSQL 17\./);
  }
  await bootstrap.query(
    'create role postgres login superuser createrole bypassrls noinherit;alter database postgres owner to postgres',
  );
  await client.connect();
  if (!externalFixture)
    assert.equal(
      resolve((await q('show data_directory')).rows[0].data_directory),
      resolve(data),
    );
  await setup();
  await q('begin');
  await seed('INLINE');
  const original = await snapshot();
  await q('rollback');
  // The actual protected installer is non-superuser postgres with ADMIN
  // only. Bootstrap is a different principal. Observe exact restoration,
  // then restore fixture postgres super only for the existing test harness.
  await q(
    'revoke create on schema world_v2 from world_v2_postwar_projection_owner',
  );
  await bootstrap.query(
    'grant world_v2_postwar_projection_owner to postgres with admin true,inherit false,set false granted by supabase_admin;alter role postgres nosuperuser createrole bypassrls',
  );
  const ownerGraph = async () =>
    (
      await q(
        "select pg_get_userbyid(m.grantor) grantor,m.admin_option,m.inherit_option,m.set_option,pg_has_role('postgres',r.oid,'SET') can_set,pg_has_role('postgres',r.oid,'USAGE') can_inherit,has_schema_privilege(r.oid,'world_v2','CREATE') owner_create from pg_roles r join pg_auth_members m on m.roleid=r.oid where r.rolname='world_v2_postwar_projection_owner' and m.member='postgres'::regrole",
      )
    ).rows;
  const before = await ownerGraph();
  assert.deepEqual(before, [
    {
      grantor: 'supabase_admin',
      admin_option: true,
      inherit_option: false,
      set_option: false,
      can_set: false,
      can_inherit: false,
      owner_create: false,
    },
  ]);
  await q('begin');
  await q(
    renderOfficeProjectionAdapter(
      read(
        '../../database/proposals/chunked-opening-office-projection-adapter.template.sql',
      ),
      pins,
    ),
  );
  assert.deepEqual(await ownerGraph(), before);
  await q('commit');
  assert.deepEqual(await ownerGraph(), before);
  console.log(
    'TEST_ONLY_PG17_PROJECTION_TEMPLATE_NON_SUPERUSER_OWNER_EDGE_RESTORED_PASS',
  );
  await bootstrap.query('alter role postgres superuser');
  await q('begin');
  await seed('INLINE');
  const inlined = await snapshot();
  assert.deepEqual(inlined, original);
  await q('rollback');
  console.log(
    'TEST_ONLY_INLINE_EXACT_EQUIVALENCE',
    original.docs.length,
    original.pages.length,
  );
  await q('begin');
  await seed('CHUNKED');
  const chunk = Buffer.from(seedText);
  const specs = [[0, chunk.length, sha(chunk)]];
  await q(
    'insert into world_v2.opening_seed_payload_manifest values($1,$2,$3,$4,$5,1,$6::jsonb,$7,$8,1)',
    [
      world,
      fingerprint,
      seedSha,
      sha(replay),
      chunk.length,
      JSON.stringify(specs),
      'd'.repeat(64),
      'e'.repeat(64),
    ],
  );
  const insertManifest = (p, rs) =>
    q(
      'insert into world_v2.opening_seed_derivative_manifest values($1,$2,$3,$4,1120,$5,$6::jsonb)',
      [
        world,
        'OFFICE_PROJECTION_CAPSULES',
        seedSha,
        sha(p),
        p,
        JSON.stringify(rs),
      ],
    );
  const badRows = [...expectedRows];
  badRows[1] = badRows[0];
  const badPayload = JSON.stringify({
    ...JSON.parse(payload),
    expectedRows: badRows,
  });
  await fail(
    'insert into world_v2.opening_seed_derivative_manifest values($1,$2,$3,$4,1120,$5,$6::jsonb)',
    [
      world,
      'OFFICE_PROJECTION_CAPSULES',
      seedSha,
      sha(badPayload),
      badPayload,
      JSON.stringify(badRows),
    ],
    /POSTWAR_PROJECTION_MANIFEST_EXACT_ROSTER_REQUIRED/,
  );
  await insertManifest(payload, expectedRows);
  const ins = (x) =>
    q(
      'insert into world_v2.opening_office_projection_capsule(world_id,country_id,office_id,dataset,canonical_sha256,capsule_text,capsule_sha256) values($1,$2,$3,$4,$5,$6,$7)',
      [world, x.c, x.o, x.d, seedSha, x.text, x.sha],
    );
  const first = caps[0];
  await fail(
    'insert into world_v2.opening_office_projection_capsule(world_id,country_id,office_id,dataset,canonical_sha256,capsule_text,capsule_sha256) values($1,$2,$3,$4,$5,$6,$7)',
    [
      world,
      first.c,
      first.o,
      first.d,
      seedSha,
      first.text + ' ',
      sha(first.text + ' '),
    ],
    /POSTWAR_CAPSULE_NOT_IN_VERIFIED_MANIFEST/,
  );
  for (const x of caps) await ins(x);
  assert.equal(
    (
      await q(
        'select count(*)::int n from world_v2.opening_office_projection_capsule',
      )
    ).rows[0].n,
    1120,
  );
  await q('set local role world_v2_postwar_projection_publisher');
  await fail(
    'select * from world_v2.publish_postwar_office_projection($1,$2,$3,$4,$5,$6,$7,$8)',
    [
      world,
      ...testScopes[0].slice(0),
      fingerprint,
      seedSha,
      sourceBundle,
      admission,
    ],
    /POSTWAR_VERIFIED_CAPSULE_MANIFEST_REQUIRED/,
  );
  await q('reset role');
  await q(
    'insert into world_v2.opening_seed_payload_chunk values($1,0,$2,$3)',
    [world, chunk, sha(chunk)],
  );
  const bounded = await snapshot();
  assert.deepEqual(bounded, original);
  const second = await snapshot();
  assert.deepEqual(second, original);
  await fail(
    'insert into world_v2.finance_budget_policy_original values($1)',
    [world],
    /CHUNKED_OPENING_PUBLICATION_NOT_ACTIVATED/,
  );
  await fail(
    'insert into world_v2.social_operating_source_registration values($1)',
    [world],
    /CHUNKED_OPENING_PUBLICATION_NOT_ACTIVATED/,
  );
  await q('set local role world_v2_postwar_projection_owner');
  await q("select set_config('econmind.postwar_projection_world',$1,true)", [
    world,
  ]);
  await fail(
    "insert into world_v2.postwar_office_projection_document select ('BAD_'||d.document_ref),d.world_id,d.country_id,d.office_id,d.dataset,d.projection_version,d.source_version,d.source_revision,d.admission_ref,d.seed_id,d.seed_fingerprint,d.canonical_seed_sha256,d.source_bundle_sha256,d.source_id,d.source_payload_hash,d.source_pointer,d.model_version,d.replay_binding,d.world_version,d.event_sequence,d.document_sha256,d.total_rows,d.page_count,d.generated_at from world_v2.postwar_office_projection_document d limit 1",
    [],
    /POSTWAR_CHUNKED_PROJECTION_DOCUMENT_MISMATCH/,
  );
  await q('reset role');
  await fail(
    'update world_v2.opening_office_projection_capsule set capsule_text=capsule_text where world_id=$1',
    [world],
    /IMMUTABLE/,
  );
  await fail(
    'delete from world_v2.opening_office_projection_capsule where world_id=$1',
    [world],
    /IMMUTABLE/,
  );
  await q(
    "insert into world_v2.runtime_admission_publication_revocation values('TEST_AUTH')",
  );
  await q('set local role world_v2_postwar_projection_publisher');
  await fail(
    'select * from world_v2.publish_postwar_office_projection($1,$2,$3,$4,$5,$6,$7,$8)',
    [world, ...testScopes[0], fingerprint, seedSha, sourceBundle, admission],
    /POSTWAR_REAL_IMMUTABLE_ADMISSION_REQUIRED/,
  );
  await q('reset role');
  const rights = (
    await q(
      "select has_column_privilege('world_v2_postwar_projection_owner','world_v2.opening_seed_payload_chunk','content','SELECT') raw,has_table_privilege('world_v2_postwar_projection_reader','world_v2.opening_office_projection_capsule','SELECT') reader,has_table_privilege('world_v2_postwar_projection_publisher','world_v2.opening_office_projection_capsule','INSERT') publisher",
    )
  ).rows[0];
  assert.deepEqual(rights, { raw: false, reader: false, publisher: false });
  await q('rollback');
  console.log(
    'TEST_ONLY_CHUNKED_EXACT_EQUIVALENCE',
    bounded.docs.length,
    bounded.pages.length,
    'complete roster 1120; missing chunk/tamper/revoke/immutability/ACL rejected',
  );
} finally {
  await client.end().catch(() => {});
  await bootstrap.end().catch(() => {});
  if (!externalFixture)
    exec('pg_ctl', ['-D', data, '-m', 'fast', '-w', 'stop']);
}
