/** Complete tiny TEST_ONLY Core source; source/admission/publication SQL below
 * is embedded protocol evidence only, never production admission or a Clock.
 * No 70-country generator, existing cfc seed, service loop or credentials. */
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { fixtureBinding } from '../support/isolated-world-clock-fixture.js';
import { parseClockBinding } from '../../apps/world-worker/src/time/clock-contracts.js';
import {
  createIsolatedRentRecoveryClock,
  ISOLATED_RENT_RECOVERY_CLOCK,
} from '../../apps/world-worker/src/persistence/isolated-rent-recovery.js';
import { describe, it, expect } from 'vitest';
import * as C from '@econmind/core';
import {
  prepareBeneficialHousingRentSource,
  consumeBeneficialHousingRentSource,
  retireBeneficialHousingRentSource,
} from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-source.js';
import {
  createPostwarBeneficialHousingRentRuntime,
  isPostwarBeneficialHousingRentRuntime,
  isPostwarBeneficialHousingRentSourceCommitProtectionPort,
  BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE,
} from '../../apps/world-worker/src/persistence/postwar-beneficial-housing-rent-runtime.js';
import { startGOwnedPg16Cluster } from '../support/g-owned-pg16-cluster.js';
import {
  openRentDueStore,
  openColdRentWorker,
  type RentSetupDatabase,
} from '../support/beneficial-rent-due-store.js';
import { OPENING_PUBLICATION_SIGNATURE_DOMAIN } from '../../apps/world-worker/src/admission/private-opening-admission-authority.js';
import type {
  SqlDatabase,
  SqlExecutor,
} from '../../apps/world-worker/src/persistence/sql-database.js';
import { createAuthoritativeWorkerExecution } from '../../apps/world-worker/src/authoritative-execution.js';
import { createIsolatedBeneficialRentConsumptionPreparation } from '../../apps/world-worker/src/preparation/durable-command-consumption.js';
import { scheduleIsolatedRentDueOnce } from '../../apps/world-worker/src/preparation/isolated-rent-due-runner.js';
import { publishPostwarBeneficialRentDue } from '../../apps/world-worker/src/persistence/postwar-beneficial-rent-due-publisher.js';
import { prepareAtomicTransitionCandidate } from '../../apps/world-worker/src/persistence/atomic-transition-repository.js';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const at = '2026-10-30T00:00:00.000Z',
  world = 'WORLD_TEST_ONLY_RENT_RUNTIME',
  worker = 'WORKER_TEST_ONLY_RENT',
  clockRef = 'TEST_ONLY_FROZEN_RENT_CLOCK_V1';
// The recovery case leaves enough real elapsed time to stop the first Node before
// the lease itself is due. Other fixtures retain the original 10-tick periods.
function fixture(periodTicks = '10') {
  const firstDueTick = (1n + BigInt(periodTicks)).toString();
  const source = C.createOpeningSource(
    {
      schemaVersion: C.OPENING_SOURCE_SCHEMA_VERSION,
      sourceId: C.openingSourceId('SOURCE_TEST_ONLY_RENT_PARENT'),
      sourceKind: 'TEST_FIXTURE',
      sourceVersion: 'TEST_ONLY_V1',
      locator:
        'tests/world-core/postwar-beneficial-housing-rent-runtime.test.ts',
      payload: { classification: 'TEST_ONLY_CORE_MECHANISM_NOT_ADMISSION' },
    },
    sha,
  );
  const asset = C.createFinancialAccount({
    worldId: C.worldId(world),
    countryId: C.countryId('COUNTRY_01'),
    ownerId: C.legalEntityId('ENTITY_HOUSEHOLDS_01'),
    accountId: C.financialAccountId('ACCOUNT_HH_TEST_ONLY'),
    accountClass: 'ASSET',
    currency: 'AAA',
    claimId: C.financialClaimId('CLAIM_HH_TEST_ONLY'),
    counterpartyEntityId: C.legalEntityId('ENTITY_BANK_01'),
  });
  const liability = C.createFinancialAccount({
    ...asset,
    accountId: C.financialAccountId('ACCOUNT_BANK_TEST_ONLY'),
    ownerId: C.legalEntityId('ENTITY_BANK_01'),
    accountClass: 'LIABILITY',
    counterpartyEntityId: asset.ownerId,
  });
  const parent = C.createOpeningSeed(
    {
      schemaVersion: C.OPENING_SEED_SCHEMA_VERSION,
      worldId: C.worldId(world),
      seedId: C.openingSeedId('SEED_TEST_ONLY_RENT'),
      openingWorldVersion: '0',
      replayBinding: C.CURRENT_REPLAY_BINDING,
      sources: [source],
      inventoryEntries: [],
      financialBatches: [
        {
          batchId: C.financialOpeningBatchId('OPENING_TEST_ONLY_HH'),
          sourceId: source.sourceId,
          settlementCurrency: 'AAA',
          legs: [
            {
              legId: C.financialOpeningLegId('TEST_ONLY_DEBIT'),
              account: asset,
              direction: 'DEBIT',
              amount: C.Money.from('100.000003', 'AAA'),
              counterpartLegId: C.financialOpeningLegId('TEST_ONLY_CREDIT'),
            },
            {
              legId: C.financialOpeningLegId('TEST_ONLY_CREDIT'),
              account: liability,
              direction: 'CREDIT',
              amount: C.Money.from('100.000003', 'AAA'),
              counterpartLegId: C.financialOpeningLegId('TEST_ONLY_DEBIT'),
            },
          ],
        },
      ],
    },
    sha,
  );
  const locationId = 'REGION_01_E1';
  const child = C.reclassifyBeneficialHousingSeed(
    {
      seed: parent,
      allocationId: 'ALLOCATION_TEST_ONLY_RENT',
      policyRef: 'TEST_ONLY_EXISTING_CORE_RULES',
      sourcePopulationRef: 'TEST_ONLY_SIX_HOUSEHOLDS_EIGHTEEN_PEOPLE',
      countryId: 'COUNTRY_01',
      householdEntityId: asset.ownerId,
      parentAccountId: asset.accountId,
      regions: [{ locationId, households: '6', population: '18' }],
      groups: [
        {
          groupId: 'GROUP_OWNER',
          locationId,
          role: 'OWNER_OCCUPIER',
          firstHouseholdOrdinal: '0',
          households: '2',
          firstPersonOrdinal: '0',
          population: '6',
        },
        {
          groupId: 'GROUP_TENANT',
          locationId,
          role: 'PRIVATE_RENTER',
          firstHouseholdOrdinal: '2',
          households: '2',
          firstPersonOrdinal: '6',
          population: '6',
        },
        {
          groupId: 'GROUP_PUBLIC',
          locationId,
          role: 'PUBLIC_RENTER',
          firstHouseholdOrdinal: '4',
          households: '1',
          firstPersonOrdinal: '12',
          population: '3',
        },
        {
          groupId: 'GROUP_DISPLACED',
          locationId,
          role: 'DISPLACED',
          firstHouseholdOrdinal: '5',
          households: '1',
          firstPersonOrdinal: '15',
          population: '3',
        },
      ],
      pools: [
        {
          poolId: 'POOL_TEST_ONLY',
          locationId,
          landlordGroupId: 'GROUP_OWNER',
          totalUnits: '12',
          habitableUnits: '10',
          ownerOccupiedUnits: '2',
        },
      ],
      leases: [
        {
          leaseId: 'LEASE_TEST_ONLY',
          poolId: 'POOL_TEST_ONLY',
          landlordGroupId: 'GROUP_OWNER',
          tenantGroupId: 'GROUP_TENANT',
          firstHouseholdOrdinal: '0',
          households: '1',
          startTick: '1',
          endTick: (1n + 3n * BigInt(periodTicks)).toString(),
          periodTicks,
          rentPerHouseholdPerPeriod: '5.000001',
          currency: 'AAA',
          genesisRightsRef: 'TEST_ONLY_EXISTING_LEASE_RIGHTS',
        },
      ],
    },
    sha,
  );
  const input = {
      parentSeed: parent,
      seed: child.seed,
      receipts: [child.receipt],
    },
    token = prepareBeneficialHousingRentSource(input),
    data = consumeBeneficialHousingRentSource(token);
  const quote = C.prepareBeneficialHousingRent(
    {
      receipt: data.receipts[0]!,
      state: C.createBeneficialHousingRentState(data.receipts[0]!),
      financialBefore: data.openingFinancial,
      leaseId: 'LEASE_TEST_ONLY',
      periodIndex: '0',
      simTime: C.SimTime.fromTicks(firstDueTick),
    },
    sha,
  );
  const command = C.parseCanonicalCommand(
    {
      schemaVersion: C.COMMAND_SCHEMA_VERSION,
      worldId: world,
      countryId: 'COUNTRY_01',
      officeId: null,
      commandType: C.BENEFICIAL_HOUSING_RENT_COMMAND,
      commandId: 'COMMAND_TEST_ONLY_RENT',
      idempotencyKey: quote.idempotencyKey,
      actorId: 'ACTOR_TEST_ONLY_RENT_PUBLISHER',
      authSubject: '11111111-1111-4111-8111-111111111111',
      correlationId: 'CORRELATION_TEST_ONLY_RENT',
      expectedWorldVersion: '0',
      simTime: firstDueTick,
      submittedAtReal: at,
      payload: quote.commandPayload,
    },
    sha,
  );
  return { input, token, data, command };
}
const clock = { nowReal: () => at, simTime: async () => '11' };

it('retains both generic TEST_OBLIGATION events without issuing rent on recovery', async () => {
  const store = await openRentDueStore();
  const f = await fullRlsRegistrationFixture(store.db);
  try {
    await f.register();
    await installDueWorker(f.db, store.worker);
    await f.db.exec(
      await readFile('database/isolated/beneficial-rent-recovery.sql', 'utf8'),
    );
    await f.asRole(f.publisher, () =>
      f.db.query('select world_v2.start_test_only_rent_clock($1)', [world]),
    );
    // These generic fixture events are due at tick 100 (10 ms). Advance their
    // Core schedule using the same observed elapsed time as the isolated worker.
    await f.db.query('select pg_sleep(0.011)');
    const binding = parseClockBinding(fixtureBinding());
    let savedSchedule = binding.baseSchedulerBytes;
    for (const restarted of [false, true]) {
      if (restarted) await store.restart();
      const config = {
        worldId: world,
        workerId: worker,
        workerRole: store.worker,
        environment: 'ci' as const,
        database: store.connectWorker(),
        clockBindingRef: ISOLATED_RENT_RECOVERY_CLOCK,
      };
      const recoveryClock = createIsolatedRentRecoveryClock(config);
      const runtime = createPostwarBeneficialHousingRentRuntime({
        ...config,
        clock: recoveryClock,
      });
      try {
        await runtime.prepare(f.input);
        const observedTick = await recoveryClock.simTime(world);
        expect(BigInt(observedTick)).toBeGreaterThanOrEqual(100n);
        let state = C.restoreSimulationSchedulerState(savedSchedule);
        if (!restarted) {
          state = C.advanceRunningSimulationScheduler(
            state,
            C.advanceClockInput(
              C.activeRealMillisecondsForSimulationTicks(observedTick),
            ),
          ).state;
          savedSchedule = C.serializeSimulationSchedulerState(state);
        }
        const due = C.pendingDueSimulationEventsInOrder(state);
        expect(due.map((event) => event.scheduledEventId)).toEqual([
          'FIXED_EVENT_A',
          'FIXED_EVENT_B',
        ]);
        expect(await runtime.discoverRegisteredDue()).toEqual([]);
        for (const event of due) {
          expect(event).toMatchObject({
            eventType: 'TEST_OBLIGATION',
            status: 'PENDING',
          });
          const missingOriginal = {
            message: 'BENEFICIAL_RENT_SOURCE:REGISTERED_RENT_ORIGINAL_REQUIRED',
          };
          await expect(
            publishPostwarBeneficialRentDue({
              runtime,
              environment: 'ci',
              worldId: world,
              countryId: f.command.countryId,
              leaseId: 'LEASE_TEST_ONLY',
              periodIndex: '0',
              commandId: event.scheduledEventId,
            }),
          ).rejects.toMatchObject(
            store.native
              ? { outcome: 'ROLLED_BACK', cause: missingOriginal }
              : missingOriginal,
          );
        }
        expect(await readFootprint(f.db)).toEqual({
          originals: 0,
          queued: 0,
          events: 0,
          batches: 0,
          finals: 0,
        });
      } finally {
        await runtime.close();
      }
    }
  } finally {
    await f.close();
  }
}, 30000);
/** Complete published metadata DDL, including both nested PUBLIC RLS policies.
 * The small Core seed and Ed25519 permit are TEST_ONLY; no Owner authority,
 * existing World, external credentials or production enrollment is used. */
async function fullRlsRegistrationFixture(
  owned?: RentSetupDatabase,
  periodTicks?: string,
) {
  const f = fixture(periodTicks);
  const native =
    !owned && process.env.ECONMIND_RENT_SOURCE_RLS_NATIVE === '1'
      ? await startGOwnedPg16Cluster()
      : null;
  const client = native ? await native.admin.connect() : null;
  const db: RentSetupDatabase =
    owned ??
    (client && native
      ? {
          async exec(statement) {
            await client.query(statement);
          },
          async query<Row extends object>(
            statement: string,
            parameters: unknown[] = [],
          ) {
            return {
              rows: (await client.query(statement, parameters)).rows as Row[],
            };
          },
          async close() {
            client.release();
            try {
              native.assertHealthy();
            } finally {
              await native.close();
            }
            const directory = process.env.ECONMIND_RENT_SOURCE_RLS_EVIDENCE_DIR;
            if (directory) {
              await mkdir(directory, { recursive: true });
              await writeFile(
                directory + '/' + native.ownership.nonce + '.json',
                JSON.stringify(
                  {
                    status: 'OWNED_PG16_15_CLEANED',
                    ownership: native.ownership,
                    referenceAccessed: false,
                    production: false,
                  },
                  null,
                  2,
                ) + '\n',
              );
            }
          },
        }
      : new PGlite());
  const principal = (
    await db.query<{ principal: string }>('select session_user as principal')
  ).rows[0]!.principal;
  const load = async (p: string) =>
    db.exec(await readFile(new URL('../../' + p, import.meta.url), 'utf8'));
  const admin = () =>
    db.exec('reset role;set session authorization ' + principal);
  async function asRole<T>(role: string, operation: () => Promise<T>) {
    await admin();
    await db.exec('set session authorization ' + role);
    await db.exec('begin isolation level repeatable read');
    try {
      const result = await operation();
      await db.exec('commit');
      return result;
    } catch (error) {
      await db.exec('rollback');
      throw error;
    } finally {
      await admin();
    }
  }
  try {
    await db.exec(`create schema storage;create table storage.objects(bucket_id text);
      alter table storage.objects enable row level security;
      create role anon nologin;create role authenticated nologin;create role service_role nologin;`);
    const manifest = JSON.parse(
      await readFile(
        new URL('../../database/migrations/manifest.json', import.meta.url),
        'utf8',
      ),
    ) as { migrations: { path: string }[] };
    for (const migration of manifest.migrations) await load(migration.path);
    await load('database/proposals/runtime-read-binding-storage.sql');
    await load('database/proposals/runtime-admission-publication.sql');
    await load(
      'database/proposals/postwar-beneficial-housing-rent-custody.sql',
    );
    const { fingerprint, ...intent } = f.input.seed;
    const replay = C.canonicalSerialize(f.input.seed.replayBinding);
    await db.query('insert into world_v2.world_head values($1,0,0)', [world]);
    await db.query(
      'insert into world_v2.opening_seed values($1,$2,0,$3,$4,$5,$6)',
      [
        world,
        f.input.seed.seedId,
        replay,
        C.canonicalSerialize(intent),
        fingerprint,
        at,
      ],
    );
    const caller = 'world_v2_opening_admission_rent_rls';
    await db.exec(`create role ${caller} nologin noinherit nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
      grant usage on schema world_v2 to ${caller};
      grant execute on function world_v2.publish_runtime_admission_publication(text,text,text) to ${caller};`);
    const claims = {
      schemaVersion: 'opening-publication-authorization-v1',
      purpose: 'AUTHORIZE_OFFICIAL_OPENING_ADMISSION_PUBLICATION',
      authorizationId: 'AUTHORIZATION_TEST_ONLY_RENT_RLS',
      keyId: 'TEST_ONLY_RENT_KEY',
      ownerIdentity: 'TEST_ONLY_NOT_OWNER',
      issuedAtReal: new Date(Date.now() - 86400000).toISOString(),
      expiresAtReal: new Date(Date.now() + 86400000).toISOString(),
      worldId: world,
      seedId: f.input.seed.seedId,
      seedFingerprint: fingerprint,
      modelVersion: f.input.seed.replayBinding.modelVersion,
      replayBinding: replay,
      sourceBundleSha256: f.data.bundleSha256,
    };
    const bytes = C.canonicalSerialize(claims),
      hash = sha(bytes);
    const signature = sign(
      null,
      Buffer.from(OPENING_PUBLICATION_SIGNATURE_DOMAIN + bytes),
      generateKeyPairSync('ed25519').privateKey,
    ).toString('base64url');
    await asRole('world_v2_admission_release', () =>
      db.query(
        `insert into world_v2.runtime_admission_publication_permit(authorization_id,authorization_sha256,canonical_authorization,signature_base64url,world_id,seed_id,seed_fingerprint,model_version,replay_binding,source_bundle_sha256,caller_session_role,valid_from,valid_until)values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [
          claims.authorizationId,
          hash,
          bytes,
          signature,
          world,
          f.input.seed.seedId,
          fingerprint,
          claims.modelVersion,
          replay,
          f.data.bundleSha256,
          caller,
          claims.issuedAtReal,
          claims.expiresAtReal,
        ],
      ),
    );
    await asRole(caller, () =>
      db.query(
        'select world_v2.publish_runtime_admission_publication($1,$2,$3)',
        [claims.authorizationId, hash, f.data.bundleSha256],
      ),
    );
    const publisher = 'world_v2_beneficial_rent_source_publisher',
      reader = 'world_v2_beneficial_rent_source_reader';
    const register = (bundle = f.data.bundleBytes, targetWorld = world) =>
      asRole(publisher, () =>
        db.query<{ count: number }>(
          'select world_v2.register_postwar_beneficial_rent_source($1,$2,$3) as count',
          [targetWorld, bundle, sha(bundle)],
        ),
      );
    const header = () =>
      asRole(reader, () =>
        db.query(
          'select * from world_v2.lock_postwar_beneficial_rent_header($1,$2)',
          [world, 'COUNTRY_01'],
        ),
      );
    return {
      ...f,
      db,
      asRole,
      register,
      header,
      publisher,
      reader,
      permit: claims.authorizationId,
      async close() {
        retireBeneficialHousingRentSource(f.token);
        await db.close();
      },
    };
  } catch (error) {
    retireBeneficialHousingRentSource(f.token);
    await db.close();
    throw error;
  }
}
describe('rent registration through complete baseline admission and seat RLS', () => {
  it('registers and re-reads exact originals using only the separated NOLOGIN publisher and reader', async () => {
    const f = await fullRlsRegistrationFixture();
    try {
      expect((await f.register()).rows).toEqual([{ count: 1 }]);
      const first = (await f.header()).rows;
      expect(first).toHaveLength(1);
      expect((await f.register()).rows).toEqual([{ count: 1 }]);
      expect((await f.header()).rows).toEqual(first);
      const flags = await f.db.query<{
        relname: string;
        relrowsecurity: boolean;
        relforcerowsecurity: boolean;
      }>(
        "select relname,relrowsecurity,relforcerowsecurity from pg_class where oid in('world_v2.runtime_read_seat'::regclass,'world_v2.runtime_opening_admission'::regclass)",
      );
      expect(flags.rows).toHaveLength(2);
      expect(
        flags.rows.every((r) => r.relrowsecurity && r.relforcerowsecurity),
      ).toBe(true);
      const owner = 'world_v2_beneficial_rent_source_owner';
      const required = {
        runtime_read_seat: ['world_id', 'auth_subject'],
        current_commit_authorization: [
          'world_id',
          'auth_subject',
          'country_id',
          'office_id',
          'team_id',
          'authorization_version',
          'active',
        ],
      };
      for (const [table, columns] of Object.entries(required)) {
        const visible = await f.db.query<{ column_name: string }>(
          `select column_name from information_schema.columns where table_schema='world_v2' and table_name=$1 and has_column_privilege($2,'world_v2.'||table_name,column_name,'SELECT') order by column_name`,
          [table, owner],
        );
        expect(visible.rows.map((r) => r.column_name)).toEqual(
          [...columns].sort(),
        );
        expect(
          (
            await f.db.query<{ allowed: boolean }>(
              `select has_table_privilege($1,$2,'SELECT') as allowed`,
              [owner, 'world_v2.' + table],
            )
          ).rows,
        ).toEqual([{ allowed: false }]);
        // Every newly granted column is a real policy dependency, not a broad
        // convenience grant. Removing any one recreates the exact ACL failure.
        for (const column of columns) {
          await f.db.exec(
            `revoke select(${column})on world_v2.${table} from ${owner}`,
          );
          await expect(f.register()).rejects.toMatchObject({
            code: '42501',
            message: 'permission denied for table ' + table,
          });
          await f.db.exec(
            `grant select(${column})on world_v2.${table} to ${owner}`,
          );
        }
      }
      expect((await f.header()).rows).toEqual(first);
      for (const role of [owner, f.publisher, f.reader]) {
        const attributes = (
          await f.db.query<{
            rolcanlogin: boolean;
            rolsuper: boolean;
            rolbypassrls: boolean;
            rolcreatedb: boolean;
            rolcreaterole: boolean;
            rolreplication: boolean;
          }>(
            'select rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole,rolreplication from pg_roles where rolname=$1',
            [role],
          )
        ).rows[0]!;
        expect(Object.values(attributes).every((v) => v === false)).toBe(true);
      }
      for (const role of [f.publisher, f.reader]) {
        const principal = await f.asRole(role, () =>
          f.db.query<{ session: string; effective: string }>(
            'select session_user as session,current_user as effective',
          ),
        );
        expect(principal.rows).toEqual([{ session: role, effective: role }]);
        for (const table of [
          'runtime_read_seat',
          'current_commit_authorization',
          'opening_seed',
        ]) {
          await expect(
            f.asRole(role, () => f.db.query('select * from world_v2.' + table)),
          ).rejects.toMatchObject({ code: '42501' });
        }
        await expect(
          f.asRole(role, () => f.db.exec('set role ' + owner)),
        ).rejects.toMatchObject({ code: '42501' });
      }
    } finally {
      await f.close();
    }
  });
  it('denies an unentitled publisher, mismatched World, revoked source and revoked real admission without restoring authority', async () => {
    const f = await fullRlsRegistrationFixture();
    try {
      await expect(
        f.asRole(f.reader, () =>
          f.db.query(
            'select world_v2.register_postwar_beneficial_rent_source($1,$2,$3)',
            [world, f.data.bundleBytes, f.data.bundleSha256],
          ),
        ),
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        f.register(f.data.bundleBytes, 'WORLD_TEST_ONLY_RENT_OTHER'),
      ).rejects.toMatchObject({
        code: '55000',
        message: 'BENEFICIAL_RENT_REAL_ADMISSION_REQUIRED',
      });
      await f.register();
      expect((await f.header()).rows).toHaveLength(1);
      await f.asRole('world_v2_beneficial_rent_source_owner', async () => {
        await f.db.query(
          "select set_config('econmind.beneficial_rent_world',$1,true)",
          ['WORLD_TEST_ONLY_RENT_OTHER'],
        );
        expect(
          (
            await f.db.query(
              'select world_id from world_v2.runtime_opening_admission where world_id=$1',
              [world],
            )
          ).rows,
        ).toEqual([]);
      });
      await f.asRole(f.publisher, () =>
        f.db.query(
          'select world_v2.revoke_postwar_beneficial_rent_source($1,$2,$3)',
          [world, 'COUNTRY_01', 'TEST_ONLY_SOURCE_REVOKED'],
        ),
      );
      expect((await f.header()).rows).toEqual([]);
      await f.register(); // Immutable registration never deletes revocation.
      expect((await f.header()).rows).toEqual([]);
      await f.asRole('world_v2_admission_release', () =>
        f.db.query(
          'insert into world_v2.runtime_admission_publication_revocation(authorization_id,reason_ref)values($1,$2)',
          [f.permit, 'TEST_ONLY_ADMISSION_REVOKED'],
        ),
      );
      await expect(f.register()).rejects.toMatchObject({
        code: '55000',
        message: 'BENEFICIAL_RENT_REAL_ADMISSION_REQUIRED',
      });
      expect((await f.header()).rows).toEqual([]);
      expect(
        (
          await f.db.query(
            'select count(*)::int as count from world_v2.postwar_beneficial_rent_source',
          )
        ).rows,
      ).toEqual([{ count: 1 }]);
    } finally {
      await f.close();
    }
  });
  it('rolls back partial source registration on invalid bundle and on a confirmed caller abort, then retries exact bytes only', async () => {
    const f = await fullRlsRegistrationFixture();
    try {
      const duplicate = JSON.parse(f.data.bundleBytes) as {
        receipts: unknown[];
      };
      duplicate.receipts.push(duplicate.receipts[0]);
      await expect(
        f.register(C.canonicalSerialize(duplicate)),
      ).rejects.toMatchObject({
        code: '23514',
        message: 'BENEFICIAL_RENT_COMPLETE_BUNDLE_REQUIRED',
      });
      const sourceCount = async () =>
        (
          await f.db.query(
            'select count(*)::int as count from world_v2.postwar_beneficial_rent_source',
          )
        ).rows;
      expect(await sourceCount()).toEqual([{ count: 0 }]);
      await expect(
        f.asRole(f.publisher, async () => {
          await f.db.query(
            'select world_v2.register_postwar_beneficial_rent_source($1,$2,$3)',
            [world, f.data.bundleBytes, f.data.bundleSha256],
          );
          throw Error('TEST_ONLY_CONFIRMED_CALLER_ABORT');
        }),
      ).rejects.toThrow('TEST_ONLY_CONFIRMED_CALLER_ABORT');
      expect(await sourceCount()).toEqual([{ count: 0 }]);
      expect((await f.register()).rows).toEqual([{ count: 1 }]);
      expect((await f.header()).rows).toHaveLength(1);
      expect(
        (
          await f.db.query(
            `select (select count(*)::int from world_v2.authoritative_event) as events,(select count(*)::int from world_v2.command_submission) as commands,(select count(*)::int from world_v2.command_receipt) as receipts,(select count(*)::int from world_v2.financial_posting_batch) as financial,(select count(*)::int from world_v2.inventory_posting) as inventory`,
          )
        ).rows,
      ).toEqual([
        { events: 0, commands: 0, receipts: 0, financial: 0, inventory: 0 },
      ]);
    } finally {
      await f.close();
    }
  });
});
describe('small complete Core source and fixed rent runtime prerequisites', () => {
  it('reconstructs every actual child and retains the same legal household claim without minting admission', () => {
    const f = fixture();
    expect(f.data.receipts).toHaveLength(1);
    expect(f.input.seed.sources).toHaveLength(2);
    expect(
      C.aggregateBeneficialHousingLiquidClaim(
        f.data.openingFinancial,
        f.data.receipts[0]!,
      ),
    ).toMatchObject({ availableAmount: '100.000003' });
    expect(() => consumeBeneficialHousingRentSource({ ...f.token })).toThrow(
      'GENUINE_LIVE_PREPARED',
    );
    expect(f.data.bundleBytes).toContain(
      'postwar-beneficial-housing-rent-source-v1',
    );
    retireBeneficialHousingRentSource(f.token);
    expect(() => consumeBeneficialHousingRentSource(f.token)).toThrow(
      'GENUINE_LIVE_PREPARED',
    );
  });
  it('refuses omitted/duplicate originals and unexplained composed sources instead of weakening the existing 70-country verifier', () => {
    const f = fixture();
    expect(() =>
      prepareBeneficialHousingRentSource({ ...f.input, receipts: [] }),
    ).toThrow('COMPLETE_UNIQUE');
    expect(() =>
      prepareBeneficialHousingRentSource({
        ...f.input,
        receipts: [...f.input.receipts, ...f.input.receipts],
      }),
    ).toThrow('COMPLETE_UNIQUE');
    const extra = C.createOpeningSource(
      {
        schemaVersion: C.OPENING_SOURCE_SCHEMA_VERSION,
        sourceId: C.openingSourceId('SOURCE_TEST_ONLY_UNEXPLAINED'),
        sourceKind: 'TEST_FIXTURE',
        sourceVersion: 'TEST_ONLY',
        locator: 'TEST_ONLY',
        payload: { unused: true },
      },
      sha,
    );
    const seed = C.createOpeningSeed(
      { ...f.input.seed, sources: [...f.input.seed.sources, extra] },
      sha,
    );
    expect(() =>
      prepareBeneficialHousingRentSource({ ...f.input, seed }),
    ).toThrow('COMPLETE_PARENT_AND_COMPOSED');
  });
  it('does not accept a copied runtime/port, unprepared data, a discretionary proof or a formal Clock label', async () => {
    const f = fixture();
    let queries = 0;
    const db: SqlDatabase = {
      query: async () => {
        queries++;
        throw Error('unexpected');
      },
      transaction: async (op) => op(db),
    };
    const config = {
      database: db,
      worldId: world,
      workerId: worker,
      workerRole: 'fixture_rent_worker',
      environment: 'ci' as const,
      clock,
      clockBindingRef: clockRef,
    };
    const runtime = createPostwarBeneficialHousingRentRuntime(config);
    expect(isPostwarBeneficialHousingRentRuntime(runtime)).toBe(true);
    expect(isPostwarBeneficialHousingRentRuntime({ ...runtime })).toBe(false);
    expect(
      isPostwarBeneficialHousingRentSourceCommitProtectionPort(
        runtime.sourceCommitProtectionPort,
      ),
    ).toBe(true);
    expect(
      isPostwarBeneficialHousingRentSourceCommitProtectionPort({
        ...runtime.sourceCommitProtectionPort,
      }),
    ).toBe(false);
    await expect(
      runtime.assertSourceBeforeClaim({
        command: f.command,
        observedAtReal: at,
      }),
    ).rejects.toThrow('SOURCE_NOT_PREPARED');
    await expect(
      runtime.candidateFactory.prepare({
        command: f.command,
        observedAtReal: at,
        commitAuthorization: {} as never,
      }),
    ).rejects.toThrow('CANNOT_BORROW_USER_PROOF');
    expect(() =>
      createPostwarBeneficialHousingRentRuntime({
        ...config,
        environment: 'production' as never,
      }),
    ).toThrow('FORMAL_CLOCK_SOURCE_CONTROL_NOT_REGISTERED');
    expect(queries).toBe(0);
    await runtime.close();
    await expect(
      runtime.assertSourceBeforeClaim({
        command: f.command,
        observedAtReal: at,
      }),
    ).rejects.toThrow('RETIRED');
  });
});

/** All admission metadata and the frozen clock publication here are TEST_ONLY.
 * Economic/queue/fencing/append-only receipt constraints use actual artifacts. */
async function embeddedFixture(testClock = clock) {
  const f = fixture(),
    db = new PGlite(),
    role = 'fixture_rent_worker';
  const load = async (path: string) =>
    db.exec(await readFile(new URL('../../' + path, import.meta.url), 'utf8'));
  try {
    for (const name of [
      '0001_world_v2_namespace.sql',
      '0002_world_v2_command_event_ledger.sql',
      '0003_world_v2_command_receipts_outbox.sql',
      '0004_world_v2_receipt_event_set_integrity.sql',
      '0005_world_v2_writer_lease_fencing.sql',
      '0006_world_v2_writer_lease_lineage_guard.sql',
      '0007_world_v2_atomic_transition_facts.sql',
      '0008_world_v2_materialization_recovery.sql',
      '0009_world_v2_posting_payload_integrity.sql',
      '0010_world_v2_command_claim_fencing.sql',
      '0011_world_v2_current_commit_authorization.sql',
      '0012_world_v2_command_claim_active_lease_guard.sql',
      '0016_world_v2_opening_seed.sql',
    ])
      await load('database/migrations/artifacts/' + name);
    await db.exec(`create table world_v2.runtime_read_seat(world_id text,auth_subject uuid);
create table world_v2.runtime_opening_admission(world_id text,seed_id text,seed_fingerprint text,replay_binding text,model_version text,admission_ref text primary key,admitted_at_real timestamptz);
create table world_v2.runtime_admission_publication_permit(authorization_id text primary key,authorization_sha256 text,world_id text,seed_id text,seed_fingerprint text,model_version text,replay_binding text,valid_from timestamptz,valid_until timestamptz);
create table world_v2.runtime_admission_publication_revocation(authorization_id text);`);
    await load('database/proposals/financial-posting-decimal-validation.sql');
    await load(
      'database/proposals/postwar-beneficial-housing-rent-custody.sql',
    );
    const queries: string[] = [];
    const executor: SqlExecutor = {
      async query<Row extends object>(
        statement: string,
        parameters: readonly unknown[] = [],
      ) {
        queries.push(statement);
        const r = await db.query<Row>(statement, [...parameters]);
        return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
      },
    };
    const scoped = (name: string | null): SqlDatabase => {
      const database: SqlDatabase = {
        query<Row extends object>(
          statement: string,
          parameters: readonly unknown[] = [],
        ) {
          return database.transaction((tx) =>
            tx.query<Row>(statement, parameters),
          );
        },
        async transaction(op) {
          await db.exec('begin isolation level repeatable read');
          try {
            if (name) await db.exec('set local role ' + name);
            const result = await op(executor);
            await db.exec('commit');
            return result;
          } catch (error) {
            await db.exec('rollback');
            throw error;
          }
        },
      };
      return database;
    };
    const database = scoped(role),
      publisher = scoped('world_v2_beneficial_rent_source_publisher');
    const { fingerprint, ...seedIntent } = f.input.seed,
      replay = C.canonicalSerialize(f.input.seed.replayBinding);
    await db.query('insert into world_v2.world_head values($1,0,0)', [world]);
    await db.query(
      'insert into world_v2.opening_seed values($1,$2,0,$3,$4,$5,$6)',
      [
        world,
        f.input.seed.seedId,
        replay,
        C.canonicalSerialize(seedIntent),
        fingerprint,
        at,
      ],
    );
    await db.query(
      'insert into world_v2.runtime_opening_admission values($1,$2,$3,$4,$5,$6,$7)',
      [
        world,
        f.input.seed.seedId,
        fingerprint,
        replay,
        f.input.seed.replayBinding.modelVersion,
        'ADMISSION_' + '1'.repeat(64),
        at,
      ],
    );
    await db.query(
      'insert into world_v2.runtime_admission_publication_permit values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [
        'PERMIT_TEST_ONLY_RENT',
        '1'.repeat(64),
        world,
        f.input.seed.seedId,
        fingerprint,
        f.input.seed.replayBinding.modelVersion,
        replay,
        '2026-10-29T00:00:00.000Z',
        '2026-10-31T00:00:00.000Z',
      ],
    );
    await publisher.transaction((tx) =>
      tx.query(
        'select world_v2.register_postwar_beneficial_rent_source($1,$2,$3)',
        [world, f.data.bundleBytes, f.data.bundleSha256],
      ),
    );
    const c = f.command;
    await db.query(
      `insert into world_v2.command_submission(world_id,command_id,idempotency_key,command_type,schema_version,canonical_payload,payload_sha256,command_fingerprint,auth_subject,actor_id,country_id,office_id,expected_world_version,sim_time,correlation_id,submitted_at_real)values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [
        world,
        c.commandId,
        c.idempotencyKey,
        c.commandType,
        c.schemaVersion,
        c.canonicalPayload,
        c.payloadHash,
        c.fingerprint,
        c.authSubject,
        c.actorId,
        c.countryId,
        c.officeId,
        c.expectedWorldVersion,
        c.simTime.toCanonicalValue(),
        c.correlationId,
        c.submittedAtReal,
      ],
    );
    await db.query(
      'insert into world_v2.world_writer_lease values($1,$2,1,$3,$3,$4)',
      [world, worker, at, '2026-10-30T00:01:00.000Z'],
    );
    await db.query(
      `insert into world_v2.command_queue(world_id,command_id,authority_kind,priority_rank,available_at_sim_time,attempt_count)values($1,$2,'VERSIONED_AUTOMATIC',0,11,0)`,
      [world, c.commandId],
    );
    await db.query(
      `update world_v2.command_queue set queue_state='CLAIMED',attempt_count=1,claimed_by=$3,claimed_at_real=$4,claim_fencing_token=1 where world_id=$1 and command_id=$2`,
      [world, c.commandId, worker, at],
    );
    await publisher.transaction((tx) =>
      tx.query(
        'select world_v2.register_test_only_beneficial_rent_publication($1,$2,$3,$4,$5,$6,$7::timestamptz,$8::timestamptz)',
        [
          world,
          c.countryId,
          c.commandId,
          worker,
          clockRef,
          '11',
          '2026-10-29T00:00:00.000Z',
          '2026-10-31T00:00:00.000Z',
        ],
      ),
    );
    // Writer has economic append/lease/queue I/O; fixed source reader has only
    // EXECUTE, with neither raw source/authority table privileges nor publishers.
    await db.exec(`create role ${role} nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
grant usage on schema world_v2 to ${role};grant world_v2_beneficial_rent_source_reader to ${role};
grant select on world_v2.world_head,world_v2.world_writer_lease,world_v2.command_submission,world_v2.command_queue,world_v2.command_receipt,world_v2.authoritative_event,world_v2.inventory_posting,world_v2.financial_posting_batch,world_v2.current_materialization,world_v2.authoritative_commit_authorization,world_v2.notification_outbox to ${role};
grant update(world_version,event_sequence)on world_v2.world_head to ${role};grant update(fencing_token)on world_v2.world_writer_lease to ${role};grant update(command_id)on world_v2.command_submission to ${role};
grant insert on world_v2.authoritative_event,world_v2.financial_posting_batch,world_v2.command_receipt,world_v2.authoritative_commit_authorization,world_v2.notification_outbox to ${role};grant update on world_v2.command_queue to ${role};`);
    const runtime = createPostwarBeneficialHousingRentRuntime({
      database,
      worldId: world,
      workerId: worker,
      workerRole: role,
      environment: 'ci',
      clock: testClock,
      clockBindingRef: clockRef,
    });
    await runtime.prepare(f.input);
    const execution = createAuthoritativeWorkerExecution({
      database,
      workerId: worker,
      sha256Hex: sha,
      candidateFactory: runtime.candidateFactory,
      beneficialHousingRentSourceCommitProtectionPort:
        runtime.sourceCommitProtectionPort,
    });
    const input = {
      command: c,
      authorityKind: 'VERSIONED_AUTOMATIC' as const,
      commitSimTime: c.simTime,
      recordedAtReal: at,
    };
    const counts = async () =>
      (
        await db.query<{
          events: number;
          batches: number;
          receipts: number;
          finalized: number;
          version: string;
          sequence: string;
          inventory: number;
          materials: number;
        }>(
          `select(select count(*)::int from world_v2.authoritative_event)as events,(select count(*)::int from world_v2.financial_posting_batch)as batches,(select count(*)::int from world_v2.command_receipt)as receipts,(select count(*)::int from world_v2.command_queue where queue_state='FINALIZED')as finalized,(select world_version::text from world_v2.world_head)as version,(select event_sequence::text from world_v2.world_head)as sequence,(select count(*)::int from world_v2.inventory_posting)as inventory,(select count(*)::int from world_v2.current_materialization)as materials`,
        )
      ).rows[0]!;
    const revoke = () =>
      publisher.transaction((tx) =>
        tx.query(
          'select world_v2.revoke_postwar_beneficial_rent_source($1,$2,$3)',
          [world, 'COUNTRY_01', 'TEST_ONLY_REVOKED'],
        ),
      );
    return {
      ...f,
      sourceInput: f.input,
      db,
      database,
      publisher,
      runtime,
      execution,
      input,
      counts,
      revoke,
      queries,
    };
  } catch (error) {
    await db.close();
    throw error;
  }
}
const empty = {
  events: 0,
  batches: 0,
  receipts: 0,
  finalized: 0,
  version: '0',
  sequence: '0',
  inventory: 0,
  materials: 0,
};
describe('TEST_ONLY fixed SQL rent custody and Root Atomic execution', () => {
  it('registers identical rent originals idempotently, keeps exact admitted bytes and refuses altered rights', async () => {
    const f = await embeddedFixture();
    try {
      const registered = () =>
        f.db.query<{
          country_id: string;
          registration_ref: string;
          canonical_seed_sha256: string;
          source_payload_hash: string;
          receipt_bytes: string;
        }>(
          'select country_id,registration_ref,canonical_seed_sha256,source_payload_hash,receipt_bytes from world_v2.postwar_beneficial_rent_source order by country_id',
        );
      const before = (await registered()).rows;
      const seed = await f.db.query<{ canonical_payload: string }>(
        'select canonical_payload from world_v2.opening_seed where world_id=$1',
        [world],
      );
      expect(before).toHaveLength(1);
      expect(before[0]!.canonical_seed_sha256).toBe(
        sha(seed.rows[0]!.canonical_payload),
      );
      const repeat = await f.publisher.query<{ count: number }>(
        'select world_v2.register_postwar_beneficial_rent_source($1,$2,$3) as count',
        [world, f.data.bundleBytes, f.data.bundleSha256],
      );
      expect(repeat.rows).toEqual([{ count: 1 }]);
      expect((await registered()).rows).toEqual(before);
      const changed = JSON.parse(f.data.bundleBytes) as {
        receipts: { groups: unknown[] }[];
      };
      changed.receipts[0]!.groups = [];
      const bytes = C.canonicalSerialize(changed);
      await expect(
        f.publisher.query(
          'select world_v2.register_postwar_beneficial_rent_source($1,$2,$3)',
          [world, bytes, sha(bytes)],
        ),
      ).rejects.toThrow(
        'BENEFICIAL_RENT_ACTUAL_SEED_RIGHTS_AND_BATCH_REQUIRED',
      );
      expect((await registered()).rows).toEqual(before);
      expect(await f.counts()).toEqual(empty);
    } finally {
      await f.runtime.close();
      await f.db.close();
    }
  });
  it('settles one real rent batch atomically, reads the paid receipt at H1 and recovers FINAL after revocation', async () => {
    const f = await embeddedFixture();
    try {
      await f.runtime.assertSourceBeforeClaim({
        command: f.command,
        observedAtReal: at,
      });
      expect(
        await f.runtime.readCurrentReceipt({
          countryId: 'COUNTRY_01',
          leaseId: 'LEASE_TEST_ONLY',
          periodIndex: '0',
        }),
      ).toMatchObject({ status: 'UNPAID', head: { worldVersion: '0' } });
      expect(await f.counts()).toEqual(empty);
      const result = await f.execution.executeQueuedCommand(f.input);
      expect(result.source).toBe('NEW_FINAL');
      expect(result.receipt.outcome).toBe('COMMITTED');
      expect(await f.counts()).toEqual({
        ...empty,
        events: 1,
        batches: 1,
        receipts: 1,
        finalized: 1,
        version: '1',
        sequence: '1',
      });
      const current = await f.runtime.readCurrentReceipt({
        countryId: 'COUNTRY_01',
        leaseId: 'LEASE_TEST_ONLY',
        periodIndex: '0',
      });
      expect(current).toMatchObject({
        status: 'PAID',
        head: { worldVersion: '1', eventSequence: '1' },
        receipt: {
          leaseId: 'LEASE_TEST_ONLY',
          periodIndex: '0',
          amount: '5.000001',
        },
      });
      const stored = (
        await f.db.query<{ canonical_payload: string }>(
          'select canonical_payload from world_v2.financial_posting_batch',
        )
      ).rows[0]!;
      const batch = JSON.parse(stored.canonical_payload) as {
        legs: {
          amount: { amount: string };
          account: {
            ownerId: string;
            accountClass: string;
            claimId: string;
            counterpartyEntityId: string;
          };
        }[];
      };
      expect(batch.legs).toHaveLength(2);
      expect(batch.legs.map((x) => x.amount.amount)).toEqual([
        '5.000001',
        '5.000001',
      ]);
      for (const leg of batch.legs)
        expect(leg.account).toMatchObject({
          ownerId: 'ENTITY_HOUSEHOLDS_01',
          accountClass: 'ASSET',
          claimId: 'CLAIM_HH_TEST_ONLY',
          counterpartyEntityId: 'ENTITY_BANK_01',
        });
      const prior = await f.counts();
      await f.revoke();
      const calls = f.queries.filter((q) =>
        q.includes('lock_postwar_beneficial_rent_original'),
      ).length;
      const repeat = await f.execution.executeQueuedCommand(f.input);
      expect(repeat.source).toBe('EXISTING_FINAL');
      expect(C.canonicalSerialize(repeat.receipt)).toBe(
        C.canonicalSerialize(result.receipt),
      );
      expect(
        f.queries.filter((q) =>
          q.includes('lock_postwar_beneficial_rent_original'),
        ).length,
      ).toBe(calls);
      expect(await f.counts()).toEqual(prior);
    } finally {
      await f.runtime.close();
      await f.db.close();
    }
  });
  it('rejects revoked or expired originals and exact-scope/clock/projection mismatches without economic writes', async () => {
    const f = await embeddedFixture();
    try {
      const draft = await f.runtime.candidateFactory.prepare({
        command: f.command,
        commitAuthorization: null,
        observedAtReal: at,
      });
      const request = {
        phase: 'BEFORE_EVENTS' as const,
        purpose: BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE,
        command: f.command,
        transition: draft.transition,
        currentHead: {
          worldId: C.worldId(world),
          worldVersion: '0',
          eventSequence: '0',
        },
        observedAtReal: at,
        readBinding: draft.officeOperatingSourceReadBinding,
        commitAuthorization: null,
        inventoryPostings: [],
        financialPostingBatches: draft.financialPostingBatches,
        currentMaterializations: [],
      } as const;
      expect(
        await f.database.transaction((tx) =>
          f.runtime.sourceCommitProtectionPort.assertCurrentFrom(tx, request),
        ),
      ).toMatchObject({ status: 'CURRENT_SOURCE_RECHECKED_NOT_AUTHORITY' });
      await expect(
        f.database.transaction((tx) =>
          f.runtime.sourceCommitProtectionPort.assertCurrentFrom(tx, {
            ...request,
            currentMaterializations: [{ key: 'FAKE', payload: {} }],
          }),
        ),
      ).rejects.toThrow('EXACT_AUTOMATIC_NULL_PROOF');
      await expect(
        f.runtime.assertSourceBeforeClaim({
          command: f.command,
          observedAtReal: '2026-10-31T00:00:00.000Z',
        }),
      ).rejects.toThrow('REGISTERED_ADMITTED_SOURCE_MISSING');
      const wrongClock = createPostwarBeneficialHousingRentRuntime({
        database: f.database,
        worldId: world,
        workerId: worker,
        workerRole: 'fixture_rent_worker',
        environment: 'ci',
        clock: { ...clock, simTime: async () => '12' },
        clockBindingRef: clockRef,
      });
      await wrongClock.prepare(f.sourceInput);
      await expect(
        wrongClock.assertSourceBeforeClaim({
          command: f.command,
          observedAtReal: at,
        }),
      ).rejects.toThrow('EXACT_BOUND_HOST_CLOCK_REQUIRED');
      await wrongClock.close();
      await f.revoke();
      await expect(
        f.execution.repository.commit(
          prepareAtomicTransitionCandidate({
            command: f.command,
            commitAuthorization: null,
            draft,
            sha256Hex: sha,
          }),
        ),
      ).rejects.toThrow('REGISTERED_ADMITTED_SOURCE_MISSING');
      expect(await f.counts()).toEqual(empty);
    } finally {
      await f.runtime.close();
      await f.db.close();
    }
  });
  it('exposes no raw source/authority grants and refuses cross-world, cross-country and copied guard requests', async () => {
    const f = await embeddedFixture();
    try {
      const raw = await f.db.query<{
        seed: boolean;
        authority: boolean;
        journal: boolean;
        owner: boolean;
        publisher: boolean;
      }>(
        `select has_column_privilege('world_v2_beneficial_rent_source_reader','world_v2.opening_seed','canonical_payload','SELECT')as seed,has_table_privilege('fixture_rent_worker','world_v2.current_commit_authorization','UPDATE')as authority,has_table_privilege('world_v2_beneficial_rent_source_reader','world_v2.financial_posting_batch','SELECT')as journal,pg_has_role('fixture_rent_worker','world_v2_beneficial_rent_source_owner','MEMBER')as owner,pg_has_role('fixture_rent_worker','world_v2_beneficial_rent_source_publisher','MEMBER')as publisher`,
      );
      expect(raw.rows[0]).toEqual({
        seed: false,
        authority: false,
        journal: false,
        owner: false,
        publisher: false,
      });
      for (const args of [
        ['WORLD_TEST_ONLY_OTHER', 'COUNTRY_01'],
        [world, 'COUNTRY_02'],
      ]) {
        const r = await f.database.transaction((tx) =>
          tx.query(
            'select * from world_v2.lock_postwar_beneficial_rent_header($1,$2)',
            args,
          ),
        );
        expect(r.rows).toEqual([]);
      }
      expect(() =>
        createAuthoritativeWorkerExecution({
          database: f.database,
          workerId: worker,
          sha256Hex: sha,
          candidateFactory: f.runtime.candidateFactory,
          beneficialHousingRentSourceCommitProtectionPort: {
            ...f.runtime.sourceCommitProtectionPort,
          },
        }),
      ).toThrow('fixed runtime issuer');
      await expect(
        f.database.transaction((tx) =>
          tx.query('select canonical_payload from world_v2.opening_seed'),
        ),
      ).rejects.toMatchObject({ code: '42501' });
      expect(await f.counts()).toEqual(empty);
    } finally {
      await f.runtime.close();
      await f.db.close();
    }
  });
  it('drains an already entered genuine guard and rejects a new guard while closing', async () => {
    let blocked = false;
    let entered!: () => void, release!: () => void;
    const entering = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const f = await embeddedFixture({
      ...clock,
      simTime: async () => {
        if (blocked) {
          entered();
          await held;
        }
        return '11';
      },
    });
    try {
      const draft = await f.runtime.candidateFactory.prepare({
        command: f.command,
        commitAuthorization: null,
        observedAtReal: at,
      });
      const request = {
        phase: 'BEFORE_EVENTS' as const,
        purpose: BENEFICIAL_HOUSING_RENT_SOURCE_PURPOSE,
        command: f.command,
        transition: draft.transition,
        currentHead: {
          worldId: C.worldId(world),
          worldVersion: '0',
          eventSequence: '0',
        },
        observedAtReal: at,
        readBinding: draft.officeOperatingSourceReadBinding,
        commitAuthorization: null,
        inventoryPostings: [],
        financialPostingBatches: draft.financialPostingBatches,
        currentMaterializations: [],
      } as const;
      blocked = true;
      let actualTx: SqlExecutor | undefined;
      const guard = f.database.transaction((tx) => {
        actualTx = tx;
        return f.runtime.sourceCommitProtectionPort.assertCurrentFrom(
          tx,
          request,
        );
      });
      await entering;
      let closed = false;
      const closing = f.runtime.close().then(() => {
        closed = true;
      });
      await Promise.resolve();
      expect(closed).toBe(false);
      if (!actualTx) throw Error('actual held SQL executor required');
      await expect(
        f.runtime.sourceCommitProtectionPort.assertCurrentFrom(
          actualTx,
          request,
        ),
      ).rejects.toThrow('RETIRED');
      release();
      await guard;
      await closing;
      expect(closed).toBe(true);
      expect(await f.counts()).toEqual(empty);
    } finally {
      release();
      await f.runtime.close();
      await f.db.close();
    }
  });
});

describe('paged rent custody metadata (TEST_ONLY SQL, separate from full shared replay)', () => {
  it('keeps real publication, country, head and revocation checks without returning or pretending to replay history', async () => {
    const f = await embeddedFixture();
    try {
      await f.db.exec(
        await readFile(
          'database/proposals/postwar-beneficial-rent-paged-custody.sql',
          'utf8',
        ),
      );
      const { lockBeneficialRentPagedOriginalFrom } =
        await import('../../apps/world-worker/src/persistence/postgres-postwar-beneficial-housing-rent-originals.js');
      const read = () =>
        f.database.transaction(async (tx) => {
          await tx.query(
            'set local role world_v2_beneficial_rent_source_reader',
          );
          return lockBeneficialRentPagedOriginalFrom(tx, {
            worldId: world,
            countryId: 'COUNTRY_01',
            commandId: f.command.commandId,
            commandFingerprint: f.command.fingerprint,
            observedAtReal: at,
          });
        });
      const before = await read();
      expect(before.head).toEqual({ worldVersion: '0', eventSequence: '0' });
      expect(before.workerId).toBe(worker);
      expect(before).not.toHaveProperty('prefixRow');
      expect(before).not.toHaveProperty('journal');
      await expect(
        f.database.transaction(async (tx) => {
          await tx.query(
            'set local role world_v2_beneficial_rent_source_reader',
          );
          return lockBeneficialRentPagedOriginalFrom(tx, {
            worldId: world,
            countryId: 'COUNTRY_02',
            commandId: f.command.commandId,
            commandFingerprint: f.command.fingerprint,
            observedAtReal: at,
          });
        }),
      ).rejects.toThrow('REGISTERED_PAGED_SOURCE_MISSING');
      await expect(
        f.database.transaction(async (tx) => {
          await tx.query(
            'set local role world_v2_beneficial_rent_source_reader',
          );
          return lockBeneficialRentPagedOriginalFrom(tx, {
            worldId: world,
            countryId: 'COUNTRY_01',
            commandId: f.command.commandId,
            commandFingerprint: f.command.fingerprint,
            observedAtReal: '2026-11-01T00:00:00.000Z',
          });
        }),
      ).rejects.toThrow('REGISTERED_PAGED_SOURCE_MISSING');
      expect(
        (await f.execution.executeQueuedCommand(f.input)).receipt.outcome,
      ).toBe('COMMITTED');
      const rows = await f.database.transaction(async (tx) => {
        await tx.query('set local role world_v2_beneficial_rent_source_reader');
        return tx.query<Record<string, unknown>>(
          'select * from world_v2.read_postwar_beneficial_rent_paged_current($1,$2)',
          [world, 'COUNTRY_01'],
        );
      });
      expect(rows.rows[0]).toMatchObject({
        world_version: '1',
        event_sequence: '1',
        admission_ref: before.admissionRef,
        history_mode: 'GENUINE_SHARED_PAGED_CORE_REPLAY_REQUIRED',
      });
      expect(rows.rows[0]).not.toHaveProperty('prefix');
      await f.revoke();
      await expect(read()).rejects.toThrow('REGISTERED_PAGED_SOURCE_MISSING');
      expect((await f.counts()).events).toBe(1);
    } finally {
      await f.runtime.close();
      await f.db.close();
    }
  });
});

async function startDueServices(
  database: SqlDatabase,
  databaseRole: string,
  input: ReturnType<typeof fixture>['input'],
  commandId: string,
  observedClock: { nowReal(): string; simTime(): Promise<string> },
) {
  const runtime = createPostwarBeneficialHousingRentRuntime({
    database,
    worldId: world,
    workerId: worker,
    workerRole: databaseRole,
    environment: 'ci',
    clock: observedClock,
    clockBindingRef: clockRef,
  });
  await runtime.prepare(input);
  const consumer = createIsolatedBeneficialRentConsumptionPreparation({
    runtime,
    worldId: world,
    commandId,
    environment: { ECONMIND_ENV: 'ci' },
  });
  const execution = createAuthoritativeWorkerExecution({
    database,
    workerId: worker,
    sha256Hex: sha,
    candidateFactory: runtime.candidateFactory,
    beneficialHousingRentSourceCommitProtectionPort:
      runtime.sourceCommitProtectionPort,
  });
  return {
    database,
    runtime,
    consumer,
    execution,
    close: async () => {
      await consumer.stop();
      await runtime.close();
    },
  };
}
// Freeze an actual database wall-time observation. A caller cannot substitute a simulated tick.
function rentClockObservation(started: string, ended: string) {
  const elapsed = BigInt(ended) - BigInt(started);
  const tick = C.advanceSimulationClock(
    C.createSimulationClockState(),
    C.advanceClockInput(elapsed.toString()),
  ).simTime.toCanonicalValue();
  return Object.freeze({
    nowReal: () => new Date().toISOString(),
    simTime: async () => tick,
  });
}
async function writeDueEvidence(name: string, value: unknown) {
  const dir = process.env.ECONMIND_RENT_DUE_EVIDENCE;
  if (dir)
    await writeFile(`${dir}/rent-${name}.json`, JSON.stringify(value) + '\n', {
      flag: 'wx',
      mode: 0o600,
    });
}
function dueOriginal(
  command: ReturnType<typeof fixture>['command'],
  dueTick: string,
  submittedAtReal: string,
) {
  return C.parseCanonicalCommand(
    {
      schemaVersion: C.COMMAND_SCHEMA_VERSION,
      worldId: world,
      commandId: command.commandId,
      commandType: command.commandType,
      idempotencyKey: command.idempotencyKey,
      actorId: command.actorId,
      authSubject: command.authSubject,
      countryId: command.countryId,
      officeId: null,
      expectedWorldVersion: '0',
      simTime: dueTick,
      correlationId: command.correlationId,
      submittedAtReal,
      payload: JSON.parse(command.canonicalPayload),
    },
    sha,
  );
}
async function installDueWorker(db: RentSetupDatabase, databaseRole: string) {
  await db.exec(
    await readFile(
      new URL(
        '../../database/proposals/financial-posting-decimal-validation.sql',
        import.meta.url,
      ),
      'utf8',
    ),
  );

  await db.exec(`create role ${databaseRole} login nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
      grant usage on schema world_v2 to ${databaseRole};grant world_v2_beneficial_rent_source_reader to ${databaseRole};
      grant select on world_v2.world_head,world_v2.world_writer_lease,world_v2.command_submission,world_v2.command_queue,world_v2.command_receipt,world_v2.authoritative_event,world_v2.inventory_posting,world_v2.financial_posting_batch,world_v2.current_materialization,world_v2.authoritative_commit_authorization,world_v2.notification_outbox to ${databaseRole};
      grant update(world_version,event_sequence) on world_v2.world_head to ${databaseRole};grant update(fencing_token) on world_v2.world_writer_lease to ${databaseRole};grant update(command_id) on world_v2.command_submission to ${databaseRole};
      grant insert on world_v2.authoritative_event,world_v2.financial_posting_batch,world_v2.command_receipt,world_v2.authoritative_commit_authorization,world_v2.notification_outbox to ${databaseRole};grant update on world_v2.command_queue to ${databaseRole};
      grant insert(world_id,command_id,authority_kind,available_at_sim_time) on world_v2.command_queue to ${databaseRole};`);
  await db.query(
    'select * from world_v2.acquire_world_writer_lease($1,$2,clock_timestamp(),120000)',
    [world, worker],
  );
}
async function insertIssuedOriginal(
  db: RentSetupDatabase,
  original: ReturnType<typeof dueOriginal>,
) {
  await db.query(
    `insert into world_v2.command_submission(world_id,command_id,idempotency_key,command_type,schema_version,canonical_payload,payload_sha256,command_fingerprint,auth_subject,actor_id,country_id,office_id,expected_world_version,sim_time,correlation_id,submitted_at_real)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [
      world,
      original.commandId,
      original.idempotencyKey,
      original.commandType,
      original.schemaVersion,
      original.canonicalPayload,
      original.payloadHash,
      original.fingerprint,
      original.authSubject,
      original.actorId,
      original.countryId,
      original.officeId,
      original.expectedWorldVersion,
      original.simTime.toCanonicalValue(),
      original.correlationId,
      original.submittedAtReal,
    ],
  );
}
// An idle queue must not conceal a missing or replaced issued command.
// Compare the canonical bytes in the fixture, keep only their digest in evidence.
type IssuedRentPublication = {
  command_fingerprint: string;
  valid_until_real: string;
};
async function readIssuedOriginal(
  db: RentSetupDatabase,
  original: ReturnType<typeof dueOriginal>,
  publication: IssuedRentPublication,
  expired: boolean,
) {
  expect(publication.command_fingerprint).toBe(original.fingerprint);
  const { rows } = await db.query(
    `select command_id, command_fingerprint, payload_sha256, idempotency_key,
            clock_timestamp() >= $4::timestamptz as expired
       from world_v2.command_submission
      where world_id=$1 and command_id=$2 and canonical_payload=$3
        and submitted_at_real=$5::timestamptz and sim_time::text=$6`,
    [
      world,
      original.commandId,
      original.canonicalPayload,
      publication.valid_until_real,
      original.submittedAtReal,
      original.simTime.toCanonicalValue(),
    ],
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({
    command_id: original.commandId,
    command_fingerprint: original.fingerprint,
    payload_sha256: original.payloadHash,
    idempotency_key: original.idempotencyKey,
    expired,
  });
  return { ...rows[0], validUntil: publication.valid_until_real };
}
const readFootprint = async (db: RentSetupDatabase) =>
  (
    await db.query(`select
    (select count(*)::int from world_v2.command_submission) as originals,
    (select count(*)::int from world_v2.command_queue) as queued,
    (select count(*)::int from world_v2.authoritative_event) as events,
    (select count(*)::int from world_v2.financial_posting_batch) as batches,
    (select count(*)::int from world_v2.command_receipt) as finals`)
  ).rows[0];
it.each([
  {
    scenario:
      'settles once through FIFO and recovers its PAID lease and FINAL after restart',
    mode: 'normal',
  },
  {
    scenario: 'halts before events when its publication expires after claim',
    mode: 'expiry',
  },
  {
    scenario: 'resumes a previously enqueued original after a database restart',
    mode: 'pending',
  },
])(
  'queues an issued due rent and $scenario',
  async ({ mode }) => {
    const store = await openRentDueStore();
    const f = await fullRlsRegistrationFixture(store.db);
    const scope = {
      countryId: 'COUNTRY_01',
      leaseId: 'LEASE_TEST_ONLY',
      periodIndex: '0',
    };
    let expiresAt: string | undefined;
    let heldCutoff = false;
    let cutoffFailure = '';
    const openServices = (
      observedClock: ReturnType<typeof rentClockObservation>,
    ) => {
      const workerDb = store.connectWorker();
      // Delay the actual SQL commit cutoff until the registered window has ended.
      // All original queries and results still use the ordinary PG transaction.
      const delayedDb: SqlDatabase = {
        query: workerDb.query.bind(workerDb),
        transaction: (operation) =>
          workerDb.transaction(async (tx) => {
            try {
              return await operation({
                query: async <Row extends object>(
                  sql: string,
                  values: readonly unknown[] = [],
                ) => {
                  if (
                    expiresAt &&
                    /q\.claim_fencing_token\s*=\s*l\.fencing_token/.test(sql) &&
                    sql.includes('clock_timestamp()')
                  ) {
                    heldCutoff = true;
                    await tx.query('select pg_sleep_until($1::timestamptz)', [
                      expiresAt,
                    ]);
                  }
                  return tx.query<Row>(sql, values);
                },
              });
            } catch (e) {
              if (heldCutoff && e instanceof Error) cutoffFailure = e.message;
              throw e;
            }
          }),
      };
      return startDueServices(
        mode === 'expiry' ? delayedDb : workerDb,
        store.worker,
        f.input,
        f.command.commandId,
        observedClock,
      );
    };
    let services: Awaited<ReturnType<typeof openServices>> | undefined;
    try {
      await f.register();
      await installDueWorker(f.db, store.worker);
      const instant = async () =>
        (
          await f.db.query<{ ms: string }>(
            'select floor(extract(epoch from clock_timestamp())*1000)::bigint::text as ms',
          )
        ).rows[0]!.ms;
      const started = await instant();
      await f.db.query('select pg_sleep(0.025)');
      const ended = await instant();
      const elapsed = BigInt(ended) - BigInt(started);
      expect(elapsed).toBeGreaterThanOrEqual(25n);
      const initialClock = rentClockObservation(started, started);
      const observedClock = rentClockObservation(started, ended);
      const dueTick = await observedClock.simTime();
      const original = dueOriginal(f.command, dueTick, observedClock.nowReal());
      // The synthetic release pre-registers the original. Enqueue/claim/commit are under test.
      await insertIssuedOriginal(f.db, original);
      const emptyIssued = {
        originals: 1,
        queued: 0,
        events: 0,
        batches: 0,
        finals: 0,
      };
      expect(await readFootprint(f.db)).toEqual(emptyIssued);
      services = await openServices(observedClock);
      const publish = (
        runtime: ReturnType<typeof createPostwarBeneficialHousingRentRuntime>,
      ) =>
        publishPostwarBeneficialRentDue({
          worldId: world,
          environment: 'ci',
          runtime,
          ...scope,
          commandId: original.commandId,
        });
      const competitor = createIsolatedBeneficialRentConsumptionPreparation({
        runtime: services.runtime,
        commandId: original.commandId,
        worldId: world,
        environment: { ECONMIND_ENV: 'ci' },
      });
      services.consumer.startPreparation();
      expect(() => competitor.startPreparation()).toThrow(
        /Isolated rent consumer already active/i,
      );
      await services.consumer.stop();
      // Caller has the original bytes, but no automatic grant.
      await expect(publish(services.runtime)).rejects.toThrow();
      expect(await readFootprint(f.db)).toEqual(emptyIssued);
      expiresAt = (
        await f.db.query<{ until: string }>(
          'select (clock_timestamp()+$1::interval)::text as until',
          [mode === 'expiry' ? '4 seconds' : '2 minutes'],
        )
      ).rows[0]!.until;
      const publication = await f.asRole(f.publisher, () =>
        f.db.query<IssuedRentPublication>(
          "select command_fingerprint, valid_until_real::text from world_v2.register_test_only_beneficial_rent_publication($1,$2,$3,$4,$5,$6,clock_timestamp()-interval '1 minute',$7::timestamptz)",
          [
            world,
            scope.countryId,
            original.commandId,
            worker,
            clockRef,
            dueTick,
            expiresAt,
          ],
        ),
      );
      await services.close();
      services = await openServices(initialClock);
      await expect(publish(services.runtime)).rejects.toThrow();
      expect(await readFootprint(f.db)).toEqual(emptyIssued);
      await services.close();
      services = await openServices(observedClock);
      const selector = {
        environment: 'ci' as const,
        worldId: world,
        ...scope,
        commandId: original.commandId,
      };
      const wake = (
        runtime: Awaited<ReturnType<typeof openServices>>['runtime'],
      ) =>
        scheduleIsolatedRentDueOnce({
          runtime,
          selector,
          environment: { ECONMIND_ENV: 'ci' },
          delayMs: 10,
        });
      if (mode === 'pending') {
        expect(await publish(services.runtime)).toEqual({
          status: 'ENQUEUED',
          commandId: original.commandId,
        });
        expect(await readFootprint(f.db)).toEqual({
          ...emptyIssued,
          queued: 1,
        });
        await services.close();
        services = undefined;
        await store.restart();
        expect(await readFootprint(f.db)).toEqual({
          ...emptyIssued,
          queued: 1,
        });
        services = await openServices(observedClock);
      }
      const timerStart = performance.now();
      const fired = await wake(services.runtime).done;
      expect(performance.now() - timerStart).toBeGreaterThanOrEqual(9);
      expect(fired).toMatchObject({
        status: 'ATTEMPTED',
        publication: {
          status: mode === 'pending' ? 'PENDING' : 'ENQUEUED',
          commandId: original.commandId,
        },
      });
      if (fired.status !== 'ATTEMPTED')
        throw Error('Expected a real timer attempt');
      const first = fired.step;
      const issued = await readIssuedOriginal(
        f.db,
        original,
        publication.rows[0]!,
        mode === 'expiry',
      );
      if (mode === 'expiry') {
        expect(heldCutoff).toBe(true);
        expect(cutoffFailure).toContain('REGISTERED_ADMITTED_SOURCE_MISSING');
        expect(first).toMatchObject({
          status: 'BLOCKED',
          commandId: original.commandId,
        });
        expect(await readFootprint(f.db)).toEqual({
          ...emptyIssued,
          queued: 1,
        });
        const held = await f.db.query(
          'select queue_state,attempt_count::int from world_v2.command_queue where world_id=$1 and command_id=$2',
          [world, original.commandId],
        );
        expect(held.rows[0]).toMatchObject({
          queue_state: 'CLAIMED',
          attempt_count: 1,
        });
        await writeDueEvidence(mode, {
          commandFingerprint: original.fingerprint,
          cutoffFailure,
          step: first,
          queue: held.rows[0],
          counts: await readFootprint(f.db),
          expiresAt,
          observed: await instant(),
        });
        return;
      }
      expect(first).toMatchObject({
        status: 'PROCESSED',
        source: 'NEW_FINAL',
        commandId: original.commandId,
        receipt: { outcome: 'COMMITTED' },
      });
      if (first.status !== 'PROCESSED')
        throw Error('Expected an actual committed rent receipt');
      const paid = await services.runtime.readCurrentReceipt(scope);
      expect(paid).toMatchObject({
        status: 'PAID',
        head: { worldVersion: '1' },
        receipt: {
          leaseId: scope.leaseId,
          periodIndex: '0',
          amount: '5.000001',
          commandFingerprint: original.fingerprint,
        },
      });
      const batch = (
        await f.db.query<{ canonical_payload: string }>(
          'select canonical_payload from world_v2.financial_posting_batch where causation_command_id=$1',
          [original.commandId],
        )
      ).rows[0]!;
      const legs: {
        account: { accountId: string };
        direction: string;
        amount: { currency: string; amount: string };
      }[] = JSON.parse(batch.canonical_payload).legs;
      expect(legs).toHaveLength(2);
      expect(legs.map((leg) => leg.direction).sort()).toEqual([
        'CREDIT',
        'DEBIT',
      ]);
      expect(new Set(legs.map((leg) => leg.account.accountId)).size).toBe(2);
      for (const leg of legs)
        expect(leg.amount).toMatchObject({
          amount: '5.000001',
          currency: 'AAA',
        });
      const settled = {
        originals: 1,
        queued: 1,
        events: 1,
        batches: 1,
        finals: 1,
      };
      expect(await readFootprint(f.db)).toEqual(settled);
      const boot = async () =>
        String(
          (await f.db.query('select pg_postmaster_start_time()::text as boot'))
            .rows[0]!.boot,
        );
      let coldNodePid: number | undefined;
      const firstBoot = store.native ? await boot() : null;
      await services.close();
      services = undefined;
      await store.restart();
      expect(
        await readIssuedOriginal(f.db, original, publication.rows[0]!, false),
      ).toEqual(issued);
      if (store.native) {
        expect(await boot()).not.toBe(firstBoot);
        const marker = await store.coldRecovery({
          parentPid: process.pid,
          started,
          ended,
          submittedAtReal: original.submittedAtReal,
          fingerprint: original.fingerprint,
          paid: C.canonicalSerialize(paid),
          final: C.canonicalSerialize(first.receipt),
          scope,
        });
        expect(marker).toMatchObject({
          parentPid: process.pid,
          status: 'FINAL_VERIFIED',
        });
        expect(marker.nodePid).not.toBe(process.pid);
        coldNodePid = marker.nodePid;
      }
      services = await openServices(observedClock);
      expect(
        await services.execution.repository.readFinalReceipt(original),
      ).toEqual(first.receipt);
      expect(await services.runtime.readCurrentReceipt(scope)).toEqual(paid);
      expect(await wake(services.runtime).done).toMatchObject({
        status: 'ALREADY_FINALIZED',
        publication: { status: 'FINALIZED', commandId: original.commandId },
      });
      services.consumer.startPreparation();
      expect(await services.consumer.consumeOnce()).toEqual({ status: 'IDLE' });
      expect(await readFootprint(f.db)).toEqual(settled);
      if (store.native)
        await writeDueEvidence(mode, {
          nodePid: process.pid,
          coldNodePid,
          pgStartBefore: firstBoot,
          pgStartAfter: await boot(),
          elapsedMs: elapsed.toString(),
          dueTick,
          world,
          commandId: original.commandId,
          commandFingerprint: original.fingerprint,
          finalSha256: sha(C.canonicalSerialize(first.receipt)),
          batchSha256: sha(batch.canonical_payload),
          before: emptyIssued,
          after: settled,
          firstWake: fired.publication.status,
          repeated: 'ALREADY_FINALIZED',
          coldQueue: 'IDLE',
          amount: '5.000001',
          currency: 'AAA',
        });
    } finally {
      try {
        await services?.close();
      } finally {
        await f.close();
      }
    }
  },
  90000,
);

const coldPacket = process.env.ECONMIND_TEST_RENT_COLD_PACKET;
if (coldPacket) {
  it('reads the original due rent in a new Node process', async () => {
    const cold = await openColdRentWorker(coldPacket);
    const f = fixture();
    try {
      const {
        parentPid,
        started,
        ended,
        submittedAtReal,
        fingerprint,
        paid,
        final,
        scope,
      } = cold.packet;
      expect(process.pid).not.toBe(parentPid);
      expect(
        await cold.database.query('select current_user as worker'),
      ).toMatchObject({ rows: [{ worker: cold.worker }] });
      const observedClock = rentClockObservation(started, ended);
      const original = dueOriginal(
        f.command,
        await observedClock.simTime(),
        submittedAtReal,
      );
      expect(original.fingerprint).toBe(fingerprint);
      const services = await startDueServices(
        cold.database,
        cold.worker,
        f.input,
        original.commandId,
        observedClock,
      );
      try {
        expect(
          C.canonicalSerialize(
            await services.execution.repository.readFinalReceipt(original),
          ),
        ).toEqual(final);
        expect(
          C.canonicalSerialize(
            await services.runtime.readCurrentReceipt(scope),
          ),
        ).toEqual(paid);
        services.consumer.startPreparation();
        expect(await services.consumer.consumeOnce()).toEqual({
          status: 'IDLE',
        });
        await cold.markRecovered();
      } finally {
        await services.close();
      }
    } finally {
      retireBeneficialHousingRentSource(f.token);
      await cold.close();
    }
  });
}

it('reports an ineligible unqueued period and discovers the next payable original', async () => {
  const store = await openRentDueStore();
  const f = await fullRlsRegistrationFixture(store.db);
  const config = {
    database: store.connectWorker(),
    worldId: world,
    workerId: worker,
    workerRole: store.worker,
    environment: 'ci' as const,
    clockBindingRef: ISOLATED_RENT_RECOVERY_CLOCK,
  };
  const runtime = createPostwarBeneficialHousingRentRuntime({
    ...config,
    clock: createIsolatedRentRecoveryClock(config),
  });
  try {
    await f.register();
    await installDueWorker(f.db, store.worker);
    await f.db.exec(
      await readFile('database/isolated/beneficial-rent-recovery.sql', 'utf8'),
    );
    await f.asRole(f.publisher, () =>
      f.db.query('select world_v2.start_test_only_rent_clock($1)', [world]),
    );
    const valid = f.command;
    const wrongPeriod = C.parseCanonicalCommand(
      {
        schemaVersion: valid.schemaVersion,
        worldId: world,
        countryId: valid.countryId,
        officeId: null,
        commandType: valid.commandType,
        commandId: 'COMMAND_TEST_INELIGIBLE_PERIOD',
        idempotencyKey: 'TEST_INELIGIBLE_PERIOD',
        actorId: valid.actorId,
        authSubject: valid.authSubject,
        correlationId: valid.correlationId,
        expectedWorldVersion: valid.expectedWorldVersion,
        simTime: '10',
        submittedAtReal: valid.submittedAtReal,
        payload: { ...JSON.parse(valid.canonicalPayload), periodIndex: '1' },
      },
      sha,
    );
    for (const original of [wrongPeriod, valid]) {
      await insertIssuedOriginal(f.db, original);
      await f.asRole(f.publisher, () =>
        f.db.query(
          `select world_v2.register_test_only_beneficial_rent_publication($1,$2,$3,$4,$5,$6,
           clock_timestamp() - interval '1 minute', clock_timestamp() + interval '2 minutes')`,
          [
            world,
            original.countryId,
            original.commandId,
            worker,
            config.clockBindingRef,
            original.simTime.toCanonicalValue(),
          ],
        ),
      );
    }
    await runtime.prepare(f.input);
    const { runIsolatedRentRecoveryHost } =
      await import('../../apps/world-worker/src/preparation/isolated-rent-recovery-host.js');
    const stop = new AbortController();
    const statuses: string[] = [];
    await runIsolatedRentRecoveryHost({
      runtime,
      environment: { ECONMIND_ENV: 'ci', ECONMIND_ISOLATED_RENT_RECOVERY: '1' },
      signal: stop.signal,
      reportScan(status, detail) {
        statuses.push(status);
        if (statuses.length === 1)
          expect(detail).toEqual({
            commandId: wrongPeriod.commandId,
            reason:
              'BENEFICIAL_HOUSING_INVALID: period already paid or skipped',
          });
        if (statuses.length === 2) stop.abort();
      },
    });
    expect(statuses).toEqual(['INELIGIBLE', 'PROCESSED']);
    expect(await readFootprint(f.db)).toEqual({
      originals: 2,
      queued: 1,
      events: 1,
      batches: 1,
      finals: 1,
    });
    expect(
      (await f.db.query('select command_id from world_v2.command_receipt'))
        .rows,
    ).toEqual([{ command_id: valid.commandId }]);
  } finally {
    try {
      await runtime.close();
    } finally {
      await f.close();
    }
  }
}, 30000);

it('leaves a pending rent unclaimed when its source is revoked between preflight and claim', async () => {
  const store = await openRentDueStore();
  const f = await fullRlsRegistrationFixture(store.db);
  const workerDb = store.connectWorker();
  let armed = false;
  let revokeBeforeNextTransaction = false;
  let revoked = false;
  let claimLockAfterRevocation = false;
  const database: SqlDatabase = {
    query: workerDb.query.bind(workerDb),
    async transaction(operation) {
      let firstQueryAfterRevocation = revokeBeforeNextTransaction;
      if (revokeBeforeNextTransaction) {
        revokeBeforeNextTransaction = false;
        await f.asRole(f.publisher, () =>
          f.db.query(
            'select world_v2.revoke_postwar_beneficial_rent_source($1,$2,$3)',
            [world, f.command.countryId, 'TEST_ONLY_REVOKED_BEFORE_CLAIM'],
          ),
        );
        revoked = true;
      }
      let sawSource = false;
      const result = await workerDb.transaction((tx) =>
        operation({
          query: async <Row extends object>(
            sql: string,
            values: readonly unknown[] = [],
          ) => {
            if (sql.includes('lock_postwar_beneficial_rent_original('))
              sawSource = true;
            const result = await tx.query<Row>(sql, values);
            // The first statement after the publisher revokes must lock and
            // return this exact original, before the claim rechecks its source.
            if (firstQueryAfterRevocation) {
              firstQueryAfterRevocation = false;
              expect(revoked).toBe(true);
              expect(sql).toMatch(
                /from world_v2\.command_submission\s+where world_id = \$1 and command_id = \$2\s+for update$/iu,
              );
              expect(values).toEqual([world, f.command.commandId]);
              expect(result.rows).toMatchObject([
                {
                  command_world_id: world,
                  command_id: f.command.commandId,
                  command_canonical_payload: f.command.canonicalPayload,
                  command_payload_sha256: f.command.payloadHash,
                  command_fingerprint: f.command.fingerprint,
                },
              ]);
              claimLockAfterRevocation = true;
            }
            return result;
          },
        }),
      );
      // Let the existing read-only assertSourceBeforeClaim finish and release
      // all its locks before the publisher revokes through the actual RPC.
      if (armed && sawSource && !revoked) revokeBeforeNextTransaction = true;
      return result;
    },
  };
  const config = {
    database,
    worldId: world,
    workerId: worker,
    workerRole: store.worker,
    environment: 'ci' as const,
    clockBindingRef: ISOLATED_RENT_RECOVERY_CLOCK,
  };
  const runtime = createPostwarBeneficialHousingRentRuntime({
    ...config,
    clock: createIsolatedRentRecoveryClock(config),
  });
  const consumer = createIsolatedBeneficialRentConsumptionPreparation({
    runtime,
    commandId: f.command.commandId,
    worldId: world,
    environment: { ECONMIND_ENV: 'ci' },
  });
  try {
    await f.register();
    await installDueWorker(f.db, store.worker);
    await f.db.exec(
      await readFile('database/isolated/beneficial-rent-recovery.sql', 'utf8'),
    );
    await f.asRole(f.publisher, () =>
      f.db.query('select world_v2.start_test_only_rent_clock($1)', [world]),
    );
    await insertIssuedOriginal(f.db, f.command);
    await f.asRole(f.publisher, () =>
      f.db.query(
        `select world_v2.register_test_only_beneficial_rent_publication($1,$2,$3,$4,$5,$6,
       clock_timestamp() - interval '1 minute', clock_timestamp() + interval '2 minutes')`,
        [
          world,
          f.command.countryId,
          f.command.commandId,
          worker,
          config.clockBindingRef,
          f.command.simTime.toCanonicalValue(),
        ],
      ),
    );
    await runtime.prepare(f.input);
    const [candidate] = await runtime.discoverRegisteredDue();
    expect(candidate).toBeDefined();
    expect((await runtime.publishRegisteredDue(candidate!)).status).toBe(
      'ENQUEUED',
    );
    armed = true;
    consumer.startPreparation();
    expect(await consumer.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      commandId: f.command.commandId,
      detail: 'BENEFICIAL_RENT_SOURCE:REGISTERED_ADMITTED_SOURCE_MISSING',
    });
    expect(claimLockAfterRevocation).toBe(true);
    expect(
      (
        await f.db.query(
          'select queue_state,attempt_count::int as attempts from world_v2.command_queue',
        )
      ).rows,
    ).toEqual([{ queue_state: 'PENDING', attempts: 0 }]);
    expect(await readFootprint(f.db)).toEqual({
      originals: 1,
      queued: 1,
      events: 0,
      batches: 0,
      finals: 0,
    });
  } finally {
    try {
      await consumer.stop();
      await runtime.close();
    } finally {
      await f.close();
    }
  }
}, 30000);

// Only an actual database and the compiled standalone Node can prove discovery
// across process death. Other configurations retain the embedded #205 regression.
it
  .runIf(process.env.ECONMIND_TEST_REFERENCE_PG_ROOT)
  .each(['valid', 'expired'] as const)(
  'discovers the %s issued rent on standalone Node restart after its lease falls due',
  async (authorization) => {
    const store = await openRentDueStore();
    const periodTicks = authorization === 'valid' ? '119999' : '9999';
    const f = await fullRlsRegistrationFixture(store.db, periodTicks);
    const clockBindingRef = 'TEST_ONLY_RENT_RECOVERY_V1';
    const info = async () =>
      (
        await f.db.query<{ ms: string; boot: string; version: string }>(
          `select floor(extract(epoch from clock_timestamp())*1000)::bigint::text ms,pg_postmaster_start_time()::text boot,current_setting('server_version') version`,
        )
      ).rows[0]!;
    const empty = { originals: 1, queued: 0, events: 0, batches: 0, finals: 0 };
    const settled = {
      originals: 1,
      queued: 1,
      events: 1,
      batches: 1,
      finals: 1,
    };
    try {
      await f.register();
      await installDueWorker(f.db, store.worker);
      await f.db.exec(
        await readFile(
          new URL(
            '../../database/isolated/beneficial-rent-recovery.sql',
            import.meta.url,
          ),
          'utf8',
        ),
      );
      const spawnHost = await store.prepareRecoveryHost(
        C.canonicalSerialize({
          worldId: world,
          workerId: worker,
          workerRole: store.worker,
          clockBindingRef,
          parentSeed: f.input.parentSeed,
          seed: f.input.seed,
          receipts: f.input.receipts,
        }),
      );
      // Capture the DB's real time strictly either side of the authorized initial
      // observation. Subsequent SQL observes its wall clock; it never writes a tick.
      const before = await info();
      await f.asRole(f.publisher, () =>
        f.db.query('select world_v2.start_test_only_rent_clock($1)', [world]),
      );
      const after = await info();
      const due = f.command.simTime.toCanonicalValue();
      const elapsedToDue = BigInt(
        C.activeRealMillisecondsForSimulationTicks(due),
      );
      const original = dueOriginal(
        f.command,
        due,
        new Date(Number(after.ms)).toISOString(),
      );
      await insertIssuedOriginal(f.db, original);
      const publication = await f.asRole(f.publisher, () =>
        f.db.query<IssuedRentPublication>(
          "select command_fingerprint, valid_until_real::text from world_v2.register_test_only_beneficial_rent_publication($1,$2,$3,$4,$5,$6,clock_timestamp()-interval '1 minute',clock_timestamp()+$7::interval)",
          [
            world,
            original.countryId,
            original.commandId,
            worker,
            clockBindingRef,
            due,
            authorization === 'valid' ? '2 minutes' : '100 milliseconds',
          ],
        ),
      );
      const scans: { pid: number | undefined; status: string }[] = [];
      let competingDatabasePids: number[] = [];
      const scanAndStop = async (count: number) => {
        // Synchronize two independent publishers at the real original-row lock.
        // Only the normal worker is allowed to perform the queue/claim/commit.
        if (count === 2) {
          await f.db.exec('begin');
          await f.db.query(
            'select command_id from world_v2.command_submission where world_id=$1 and command_id=$2 for share',
            [world, original.commandId],
          );
        }
        const hosts = Array.from({ length: count }, () => spawnHost());
        async function releaseAfterBothArrive() {
          if (count !== 2) return;
          try {
            const deadline = performance.now() + 10000;
            do {
              await f.db.query('select pg_stat_clear_snapshot()');
              const waiting = await f.db.query<{ pid: number }>(
                `select pid from pg_stat_activity where application_name='isolated-rent-recovery' and wait_event_type='Lock' and query like '%command_submission%for update%' and cardinality(pg_blocking_pids(pid))>0 order by pid`,
              );
              if (waiting.rows.length === 2) {
                competingDatabasePids = waiting.rows.map((row) => row.pid);
                return;
              }
              await f.db.query('select pg_sleep(0.025)');
            } while (performance.now() < deadline);
            throw Error(
              'Both worker sessions must independently reach the same locked original',
            );
          } finally {
            await f.db.exec('rollback');
          }
        }
        try {
          const [completed, barrier] = await Promise.allSettled([
            Promise.all(hosts.map((host) => host.firstScan)),
            releaseAfterBothArrive(),
          ]);
          if (completed.status === 'rejected') throw completed.reason;
          if (barrier.status === 'rejected') throw barrier.reason;
          const results = completed.value;
          scans.push(
            ...results.map((status, i) => ({ pid: hosts[i]!.pid, status })),
          );
          return results;
        } finally {
          await Promise.all(hosts.map((host) => host.stop()));
        }
      };
      let firstNodeStoppedAtMs: string | undefined;
      if (authorization === 'valid') {
        expect(await scanAndStop(1)).toEqual(['IDLE']);
        firstNodeStoppedAtMs = (await info()).ms;
        expect(BigInt(firstNodeStoppedAtMs)).toBeLessThan(
          BigInt(before.ms) + elapsedToDue,
        );
        expect(await readFootprint(f.db)).toEqual(empty);
      }
      // No Node lives during this interval. The database is actually restarted.
      await store.restart();
      expect((await info()).boot).not.toBe(before.boot);
      await f.db.query(
        'select pg_sleep_until(to_timestamp($1::double precision / 1000))',
        [(BigInt(after.ms) + elapsedToDue + 1n).toString()],
      );
      const down = await info();
      expect(BigInt(down.ms)).toBeGreaterThan(BigInt(after.ms) + elapsedToDue);
      expect(await readFootprint(f.db)).toEqual(empty);
      const readOriginal = () =>
        readIssuedOriginal(
          f.db,
          original,
          publication.rows[0]!,
          authorization === 'expired',
        );
      const issued = await readOriginal();
      const restartAndRescan = async (expected: typeof empty) => {
        await store.restart();
        const reboot = await info();
        expect(reboot.boot).not.toBe(down.boot);
        expect(await scanAndStop(1)).toEqual(['IDLE']);
        const footprint = await readFootprint(f.db);
        expect(footprint).toEqual(expected);
        expect(await readOriginal()).toEqual(issued);
        expect(new Set(scans.map((s) => s.pid)).size).toBe(scans.length);
        return { reboot, footprint };
      };
      if (authorization === 'expired') {
        expect(await scanAndStop(1)).toEqual(['IDLE']);
        expect(await readFootprint(f.db)).toEqual(empty);
        const recovery = await restartAndRescan(empty);
        await writeDueEvidence('restart-expired', {
          before,
          after,
          down,
          due,
          scans,
          ...recovery,
          issued,
          fingerprint: original.fingerprint,
        });
        return;
      }
      const results = await scanAndStop(2);
      expect(results.filter((s) => s === 'PROCESSED')).toHaveLength(1);
      expect(await readFootprint(f.db)).toEqual(settled);
      const readSettlement = async () =>
        (
          await f.db.query<{
            receipt: string;
            batch: string;
            queue: string;
            attempts: number;
          }>(
            `select to_jsonb(r)::text receipt,b.canonical_payload batch,q.queue_state queue,q.attempt_count::int attempts from world_v2.command_receipt r join world_v2.financial_posting_batch b on b.world_id=r.world_id and b.causation_command_id=r.command_id join world_v2.command_queue q on q.world_id=r.world_id and q.command_id=r.command_id where r.world_id=$1 and r.command_id=$2`,
            [world, original.commandId],
          )
        ).rows[0]!;
      const first = await readSettlement();
      expect(first).toMatchObject({ queue: 'FINALIZED', attempts: 1 });
      expect(JSON.parse(first.receipt)).toMatchObject({
        command_fingerprint: original.fingerprint,
        outcome: 'COMMITTED',
        world_version_before: 0,
        world_version_after: 1,
      });
      const legs = JSON.parse(first.batch).legs as {
        account: { accountId: string };
        direction: string;
        amount: { currency: string; amount: string };
      }[];
      expect(legs.map((l) => l.direction).sort()).toEqual(['CREDIT', 'DEBIT']);
      expect(new Set(legs.map((l) => l.account.accountId)).size).toBe(2);
      for (const leg of legs)
        expect(leg.amount).toEqual({ currency: 'AAA', amount: '5.000001' });
      const recovery = await restartAndRescan(settled);
      expect(await readSettlement()).toEqual(first);
      await writeDueEvidence('restart-discovery', {
        before,
        after,
        down,
        ...recovery,
        issued,
        due,
        scans,
        firstNodeStoppedAtMs,
        elapsedToDueMs: elapsedToDue.toString(),
        original: original.fingerprint,
        receiptSha256: sha(first.receipt),
        batchSha256: sha(first.batch),
        legs,
        queueAttempts: first.attempts,
        competingDatabasePids,
      });
    } catch (error) {
      await writeDueEvidence('restart-failure-' + authorization, {
        reason: error instanceof Error ? error.message : String(error),
        counts: await readFootprint(f.db),
        databaseErrors: await store.nativeDatabaseErrors(),
      });
      throw error;
    } finally {
      await f.close();
    }
  },
  90000,
);
