// Native isolated owner/digest/coverage oracle. Synthetic originals and
// synthetic ticket/publisher: never use this fixture as production evidence.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';
const port = Number(process.env.FIXTURE_PORT);
assert(Number.isSafeInteger(port) && port > 0 && port <= 65535);
const conn = (user, database = 'postgres') =>
  new pg.Client({
    host: '127.0.0.1',
    port,
    user,
    database,
    password: 'fixture-only-password',
    statement_timeout: 15000,
  });
const root = conn('postgres');
await root.connect();
let admin, worker;
const world = 'WORLD_FIXTURE',
  seed = 'SEED_FIXTURE',
  fp = 'sha256:' + 'a'.repeat(64),
  admission = 'ADMISSION_' + 'B'.repeat(64),
  canonical =
    'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',
  adapter = 'c'.repeat(64);
const sha = (x) => createHash('sha256').update(x).digest('hex');
const norm = (x) =>
  Array.isArray(x)
    ? x.map(norm)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, norm(x[k])]),
        )
      : x;
const canon = (x) => JSON.stringify(norm(x));
try {
  const c = (
    await root.query(
      "select current_setting('cluster_name') n,host(inet_server_addr()) host,version() v",
    )
  ).rows[0];
  assert.equal(c.n, 'econmind_continuous_disposable');
  assert.equal(c.host, '127.0.0.1');
  assert.match(c.v, /PostgreSQL 17\./);
  await root.query('create database rent_coverage_fixture');
  admin = conn('postgres', 'rent_coverage_fixture');
  await admin.connect();
  await admin.query(`
 create schema world_v2;create schema private;
 do $$begin
 if not exists(select from pg_roles where rolname='anon') then create role anon nologin;end if;
 if not exists(select from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;
 if not exists(select from pg_roles where rolname='service_role') then create role service_role nologin;end if;
 if not exists(select from pg_roles where rolname='world_v2_beneficial_rent_source_owner') then create role world_v2_beneficial_rent_source_owner nologin;end if;
 end$$;
 create role rent_coverage_worker login nosuperuser nocreaterole nocreatedb nobypassrls noinherit password 'fixture-only-password';
 grant usage on schema world_v2 to rent_coverage_worker;
 grant usage,create on schema world_v2 to world_v2_beneficial_rent_source_owner;
 create table world_v2.postwar_beneficial_rent_source(world_id text,country_id text,registration_ref text primary key,seed_id text,seed_fingerprint text,admission_ref text,canonical_seed_sha256 text,bundle_sha256 text,receipt_fingerprint text,receipt_bytes text,source_id text,source_payload_hash text);
 create table world_v2.postwar_beneficial_rent_revocation(world_id text,registration_ref text primary key);
 alter table world_v2.postwar_beneficial_rent_source owner to world_v2_beneficial_rent_source_owner;
 alter table world_v2.postwar_beneficial_rent_revocation owner to world_v2_beneficial_rent_source_owner;
 alter table world_v2.postwar_beneficial_rent_source enable row level security;
 alter table world_v2.postwar_beneficial_rent_source force row level security;
 alter table world_v2.postwar_beneficial_rent_revocation enable row level security;
 alter table world_v2.postwar_beneficial_rent_revocation force row level security;
 create policy fixture_source_scope on world_v2.postwar_beneficial_rent_source to world_v2_beneficial_rent_source_owner using(world_id=current_setting('econmind.beneficial_rent_world',true));
 create policy fixture_revocation_scope on world_v2.postwar_beneficial_rent_revocation to world_v2_beneficial_rent_source_owner using(world_id=current_setting('econmind.beneficial_rent_world',true));
 create table world_v2.opening_beneficial_rent_manifest(world_id text,seed_id text,canonical_sha256 text,manifest_sha256 text,country_count int,lease_count int);
 create table world_v2.opening_beneficial_rent_country_index(world_id text,country_id text,source_id text,source_payload_hash text,receipt_fingerprint text,receipt_sha256 text);
 create table world_v2.opening_beneficial_rent_lease_index(world_id text,lease_id text);
 create table private.season1_runtime_rent_schedule_fact(world_id text);
 create table private.season1_continuous_ticket(world_id text,registration_ref text,due_adapter_sha256 text,worker_oid oid,seed_id text,seed_fingerprint text,admission_ref text,preopen_capacity_sha256 text);
 create table private.fixture_publisher(ok bool);insert into private.fixture_publisher values(true);
 create function private.continuous_live_sessions(t private.season1_continuous_ticket)returns bool language sql as $$select true$$;
 create function private.assert_continuous_beneficial_rent_publisher(text,text,text,bool)returns bool language sql as $$select ok from private.fixture_publisher$$;
 create function private.continuous_beneficial_rent_publication_link(text,text,jsonb,text)returns jsonb language sql as $$select null::jsonb$$;
 create function world_v2.continuous_opening_authority(text,text,text,bool)returns bool language sql as $$select true$$;
 create function world_v2.opening_beneficial_rent_compact_complete(p text,m text)returns bool language sql as $$select (select count(*) from world_v2.opening_beneficial_rent_country_index where world_id=p)=70 and (select count(*) from world_v2.opening_beneficial_rent_lease_index where world_id=p)=244$$;
 create function world_v2.read_continuous_beneficial_rent_due_source(text,text,bigint,text)returns jsonb language sql security definer as $$select null::jsonb$$;
 create function world_v2.register_next_continuous_rent_cohort(text,text,bigint,text)returns jsonb language sql security definer as $$select null::jsonb$$;
 create function world_v2.read_continuous_beneficial_rent_frontier(text,text,bigint,text)returns jsonb language sql security definer as $$select null::jsonb$$;
 revoke all on function world_v2.read_continuous_beneficial_rent_due_source(text,text,bigint,text),world_v2.register_next_continuous_rent_cohort(text,text,bigint,text),world_v2.read_continuous_beneficial_rent_frontier(text,text,bigint,text) from public;
 grant execute on function world_v2.read_continuous_beneficial_rent_due_source(text,text,bigint,text),world_v2.register_next_continuous_rent_cohort(text,text,bigint,text),world_v2.read_continuous_beneficial_rent_frontier(text,text,bigint,text) to rent_coverage_worker;
 create table world_v2.postwar_source_revocation_fence(world_id text primary key,revision int);
 insert into world_v2.postwar_source_revocation_fence values('WORLD_FIXTURE',0);
 create function world_v2.advance_postwar_revocation_fence() returns trigger language plpgsql as $$begin update world_v2.postwar_source_revocation_fence set revision=revision+1 where world_id=new.world_id;return new;end$$;
 create table world_v2.runtime_admission_publication_revocation(world_id text);
 create table world_v2.postwar_beneficial_rent_publication_revocation(world_id text);
 create table world_v2.world_actor_binding_revocation(world_id text);
 do $$declare n text;begin foreach n in array array['runtime_admission_publication_revocation','postwar_beneficial_rent_revocation','postwar_beneficial_rent_publication_revocation','world_actor_binding_revocation'] loop execute format('create trigger a00_postwar_revocation_fence before insert on world_v2.%I for each row execute function world_v2.advance_postwar_revocation_fence()',n);end loop;end$$;
 `);
  const canonicalMigration = readFileSync(
    new URL(
      '../../database/migrations/artifacts/0009_world_v2_posting_payload_integrity.sql',
      import.meta.url,
    ),
    'utf8',
  );
  await admin.query(
    canonicalMigration.slice(
      0,
      canonicalMigration.indexOf(
        'create or replace function world_v2.authoritative_sha256',
      ),
    ),
  );
  await admin.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/beneficial-rent-source-digest-bridge.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    'revoke create on schema world_v2 from world_v2_beneficial_rent_source_owner',
  );
  await admin.query(
    readFileSync(
      new URL(
        '../../database/proposals/continuous-owner/beneficial-rent-domain-coverage.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  await admin.query(
    "insert into private.season1_continuous_ticket values($1,'REG_FIXTURE',$2,'rent_coverage_worker'::regrole,$3,$4,$5,$2)",
    [world, adapter, seed, fp, admission],
  );
  await admin.query(
    'insert into world_v2.opening_beneficial_rent_manifest values($1,$2,$3,$4,70,244)',
    [world, seed, canonical, adapter],
  );
  await admin.query(
    "insert into world_v2.opening_beneficial_rent_lease_index select $1,'LEASE_'||i from generate_series(1,244)i",
    [world],
  );
  const verify = async (lock) =>
    (
      await admin.query(
        "select world_v2.assert_continuous_beneficial_rent_registration($1,'REG_FIXTURE',$2,$3) ok",
        [world, adapter, lock],
      )
    ).rows[0].ok;
  const add = async (i) => {
    const country = 'COUNTRY_' + String(i).padStart(2, '0'),
      r = {
        worldId: world,
        seedId: seed,
        countryId: country,
        rentPaidAtOpening: '0',
        rentAccruedAtOpening: '0',
        newLegalClaims: false,
        leases: [],
      };
    const receipt = {
        ...r,
        fingerprint: 'sha256:' + sha('SHA-256\n' + canon(r)),
      },
      text = canon(receipt),
      source = 'SOURCE_' + i,
      sfp = 'sha256:' + 'd'.repeat(64);
    await admin.query(
      'insert into world_v2.opening_beneficial_rent_country_index values($1,$2,$3,$4,$5,$6)',
      [world, country, source, sfp, receipt.fingerprint, sha(text)],
    );
    await admin.query(
      'insert into world_v2.postwar_beneficial_rent_source values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [
        world,
        country,
        'REG_' + i,
        seed,
        fp,
        admission,
        canonical,
        adapter,
        receipt.fingerprint,
        text,
        source,
        sfp,
      ],
    );
  };
  for (let i = 1; i <= 69; i++) await add(i);
  assert.equal(await verify(true), false);
  await add(70);
  assert.equal(await verify(false), true);
  assert.equal(await verify(true), true);
  worker = conn('rent_coverage_worker', 'rent_coverage_fixture');
  await worker.connect();
  await assert.rejects(
    worker.query('select * from world_v2.postwar_beneficial_rent_source'),
    { code: '42501' },
  );
  await assert.rejects(
    worker.query(
      'select world_v2.read_continuous_beneficial_rent_source_digest($1,$2,$3,$4,$5)',
      [world, seed, fp, admission, canonical],
    ),
    { code: '42501' },
  );
  await admin.query('update private.fixture_publisher set ok=false');
  assert.equal(await verify(true), false);
  await admin.query('update private.fixture_publisher set ok=true');
  await admin.query(
    "insert into world_v2.postwar_beneficial_rent_revocation values($1,'REG_1')",
    [world],
  );
  assert.equal(await verify(true), false);
  console.log('TEST_ONLY_PG17_RENT_FULL_ROSTER_OWNER_DIGEST_AND_REVOKE_PASS');
} finally {
  await worker?.end();
  await admin?.end();
  await root.end();
}
