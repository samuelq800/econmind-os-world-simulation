// PREPARATION_ONLY_NOT_V09_3_STARTED: disposable PostgreSQL evidence only.

import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import {
  COMMAND_SCHEMA_VERSION,
  EVENT_SCHEMA_VERSION,
  INVENTORY_POSTING_SCHEMA_VERSION,
  Quantity,
  SimTime,
  acquireWorldWriterLease,
  canonicalHashInput,
  canonicalSha256,
  commodityId,
  countryId,
  createAuthoritativeTransition,
  createFinalCommandReceipt,
  createInventoryAccount,
  createOutboxMessage,
  createReservationPosting,
  createWorldWriterCommitAssertion,
  eventId,
  inventoryBatchId,
  inventoryLocationId,
  inventoryPostingId,
  inventoryReservationId,
  legalEntityId,
  parseAuthoritativeEvent,
  parseCanonicalCommand,
  parseWorldWriterLease,
  workerId,
  worldId,
  worldWriterLeaseRequest,
  type Sha256Hex,
} from '@econmind/core';
import { createRegisteredResident } from '../../apps/world-api/src/runtime/registered-resident-consumer.js';
import {
  AtomicTransitionRepository,
  prepareAtomicTransitionCandidate,
} from '../../apps/world-worker/src/persistence/atomic-transition-repository.js';
import { createTransactionCutoffAuthorizationGuard } from '../../apps/world-worker/src/authoritative-execution.js';
import type { SqlDatabase } from '../../apps/world-worker/src/persistence/sql-database.js';
import { WorldRecoveryCoordinator } from '../../apps/world-worker/src/recovery/world-recovery.js';
import { createLocalPostgresV09AtomicTestDatabase } from '../support/v09-atomic-database.js';
import type { V09AtomicTestDatabase } from '../support/v09-atomic-contract.js';
import { assertV29NativePostgresTwoDelivery } from '../support/v29-worker-native-postgres-harness.js';

const root = path.resolve(import.meta.dirname, '../..');
const migrations = [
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
] as const;
const sha256Hex: Sha256Hex = (preimage: string) =>
  createHash('sha256').update(preimage, 'utf8').digest('hex');
const WORLD = worldId('WORLD_POSTGRES_RECOVERY');
const WORKER = workerId('WORKER_POSTGRES_RECOVERY');
const AT_0 = '2026-09-12T00:00:00.000Z';
const AT_1 = '2026-09-12T00:00:01.000Z';
const AT_60 = '2026-09-12T00:01:00.000Z';

const postgresDescribe = process.env.V09_TEST_DATABASE_URL
  ? describe
  : describe.skip;

let database: V09AtomicTestDatabase;

beforeAll(async () => {
  if (!process.env.V09_TEST_DATABASE_URL) return;
  database = createLocalPostgresV09AtomicTestDatabase();
  await database.executeScript('create extension if not exists pgcrypto');
  await database.executeScript('drop schema if exists world_v2 cascade');
  for (const migration of migrations) {
    await database.executeScript(
      await readFile(
        path.join(root, 'database/migrations/artifacts', migration),
        'utf8',
      ),
    );
  }
});

afterAll(async () => {
  if (database === undefined) return;
  await database.executeScript('drop schema if exists world_v2 cascade');
  await database.close();
});

postgresDescribe(
  'V09 atomic/recovery disposable PostgreSQL integration',
  () => {
    it('commits through 0007 and resumes only after 0008 recovery work is complete', async () => {
      const simTime = SimTime.fromTicks('10000');
      const command = parseCanonicalCommand(
        {
          actorId: 'ACTOR_POSTGRES_RECOVERY',
          authSubject: '00000000-0000-4000-8000-000000000001',
          commandId: 'COMMAND_POSTGRES_RECOVERY',
          commandType: 'TEST_POSTGRES_RECOVERY',
          correlationId: 'CORRELATION_POSTGRES_RECOVERY',
          countryId: 'COUNTRY_POSTGRES_RECOVERY',
          expectedWorldVersion: '0',
          idempotencyKey: 'IDEMPOTENCY_POSTGRES_RECOVERY',
          officeId: null,
          payload: { operation: 'POSTGRES_RECOVERY' },
          schemaVersion: COMMAND_SCHEMA_VERSION,
          simTime: simTime.toCanonicalValue(),
          submittedAtReal: AT_0,
          worldId: WORLD,
        },
        sha256Hex,
      );
      const event = parseAuthoritativeEvent(
        {
          causationCommandId: command.commandId,
          correlationId: command.correlationId,
          correctsEventId: null,
          eventId: eventId('EVENT_POSTGRES_RECOVERY'),
          eventType: 'TEST_POSTGRES_RECOVERY_COMMITTED',
          payload: { commandId: command.commandId },
          recordedAtReal: AT_1,
          schemaVersion: EVENT_SCHEMA_VERSION,
          sequence: '1',
          simTime: simTime.toCanonicalValue(),
          worldId: WORLD,
          worldVersion: '1',
        },
        sha256Hex,
      );
      const transition = createAuthoritativeTransition({
        command,
        events: [event],
        worldVersionAfter: '1',
        worldVersionBefore: '0',
      });
      const owner = legalEntityId('ENTITY_POSTGRES_RECOVERY');
      const available = createInventoryAccount({
        worldId: WORLD,
        countryId: countryId('COUNTRY_POSTGRES_RECOVERY'),
        commodityId: commodityId('POSTGRES_GOOD'),
        batchId: inventoryBatchId('POSTGRES_BATCH'),
        unit: 'tonne',
        physicalLocationId: inventoryLocationId('POSTGRES_LOCATION'),
        bucket: 'AVAILABLE',
        reservationId: null,
        shipmentId: null,
        titleHolderId: owner,
        riskBearerId: owner,
        economicRecognitionId: null,
      });
      const reserved = createInventoryAccount({
        ...available,
        bucket: 'RESERVED',
        reservationId: inventoryReservationId('POSTGRES_RESERVATION'),
      });
      const posting = createReservationPosting(
        {
          schemaVersion: INVENTORY_POSTING_SCHEMA_VERSION,
          postingId: inventoryPostingId('POSTING_POSTGRES_RECOVERY'),
          worldId: WORLD,
          causationCommandId: command.commandId,
          causationEventIds: transition.eventIds,
          worldVersionBefore: '0',
          worldVersionAfter: '1',
          simTime,
          command,
          transition,
          quantity: Quantity.from('1', 'tonne'),
          source: available,
          destination: reserved,
        },
        sha256Hex,
      );
      const receipt = createFinalCommandReceipt({
        command,
        outcome: 'COMMITTED',
        reasonCode: null,
        transition,
        simTime,
        recordedAtReal: AT_1,
      });
      const outboxPayload = { commandId: command.commandId };
      const outbox = createOutboxMessage({
        messageId: 'OUTBOX_POSTGRES_RECOVERY',
        worldId: WORLD,
        commandId: command.commandId,
        eventId: event.eventId,
        payload: outboxPayload,
        payloadHash: canonicalSha256(
          canonicalHashInput(outboxPayload),
          sha256Hex,
        ),
        availableAtSimTime: simTime,
      });
      const lease = acquireWorldWriterLease(
        null,
        worldWriterLeaseRequest(WORLD, WORKER, AT_0, AT_60),
      );
      const candidate = prepareAtomicTransitionCandidate({
        command,
        commitAuthorization: null,
        draft: {
          transition,
          inventoryPostings: [posting],
          financialPostingBatches: [],
          receipt,
          outboxMessages: [outbox],
          currentMaterializations: [
            { key: 'POSTGRES_STATE', payload: { worldVersion: '1' } },
          ],
          authorityKind: 'VERSIONED_AUTOMATIC',
          commitAssertion: createWorldWriterCommitAssertion(lease.lease, '0'),
          observedAtReal: AT_1,
        },
        sha256Hex,
      });

      await database.query(
        'insert into world_v2.world_head (world_id) values ($1)',
        [WORLD],
      );
      await database.query(
        'select * from world_v2.acquire_world_writer_lease($1, $2, $3, 60000)',
        [WORLD, WORKER, AT_0],
      );
      await database.query(
        `insert into world_v2.command_submission
           (world_id, command_id, idempotency_key, command_type,
            schema_version, canonical_payload, payload_sha256,
            command_fingerprint, auth_subject, actor_id, country_id,
            office_id, expected_world_version, sim_time, correlation_id,
            submitted_at_real)
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          command.worldId,
          command.commandId,
          command.idempotencyKey,
          command.commandType,
          command.schemaVersion,
          command.canonicalPayload,
          command.payloadHash,
          command.fingerprint,
          command.authSubject,
          command.actorId,
          command.countryId,
          command.officeId,
          command.expectedWorldVersion,
          command.simTime.toCanonicalValue(),
          command.correlationId,
          command.submittedAtReal,
        ],
      );
      await database.query(
        `insert into world_v2.command_queue
           (world_id, command_id, authority_kind, priority_rank,
            available_at_sim_time, attempt_count)
         values ($1,$2,'VERSIONED_AUTOMATIC',0,$3,0)`,
        [WORLD, command.commandId, simTime.toCanonicalValue()],
      );
      await database.query(
        `update world_v2.command_queue
            set queue_state = 'CLAIMED',
                attempt_count = 1,
                claimed_by = $3,
                claimed_at_real = $4,
                claim_fencing_token = 1
          where world_id = $1 and command_id = $2`,
        [WORLD, command.commandId, WORKER, AT_0],
      );

      const repository = new AtomicTransitionRepository({
        database: database as SqlDatabase,
        authorizationGuard: createTransactionCutoffAuthorizationGuard(),
        workerId: WORKER,
        sha256Hex,
      });
      await expect(repository.commit(candidate)).resolves.toMatchObject({
        source: 'NEW_COMMIT',
      });

      const recovery = new WorldRecoveryCoordinator({
        database: database as SqlDatabase,
        workerId: WORKER,
      });
      await expect(recovery.inspect(WORLD, AT_1)).resolves.toMatchObject({
        status: 'RECOVERY_REQUIRED',
        pendingOutboxCount: '1',
      });
      await recovery.recordOutboxAttempt({
        worldId: WORLD,
        messageId: outbox.messageId,
        attemptedAtReal: AT_1,
        delivered: true,
      });
      await expect(recovery.inspect(WORLD, AT_1)).resolves.toMatchObject({
        status: 'READY',
        pendingOutboxCount: '0',
      });
    }, 30_000);

    it('rejects arbitrary fencing, wrong holder and expired leases in the real PostgreSQL claim transition', async () => {
      const claimWorld = worldId('WORLD_POSTGRES_CLAIM_GUARD');
      const expiredWorld = worldId('WORLD_POSTGRES_EXPIRED_CLAIM');
      async function insertPendingCommand(
        currentWorld: string,
        commandId: string,
      ): Promise<void> {
        await database.query(
          `insert into world_v2.command_submission
             (world_id, command_id, idempotency_key, command_type,
              schema_version, canonical_payload, payload_sha256,
              command_fingerprint, auth_subject, actor_id, country_id,
              office_id, expected_world_version, sim_time, correlation_id,
              submitted_at_real)
           values ($1, $2, $3, 'POSTGRES_CLAIM_GUARD', 'command-v1', '{}',
                   'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
                   'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
                   '00000000-0000-4000-8000-000000000002', 'ACTOR_CLAIM_GUARD',
                   'COUNTRY_CLAIM_GUARD', null, 0, 10000, $4, $5)`,
          [
            currentWorld,
            commandId,
            `IDEMPOTENCY_${commandId}`,
            `CORRELATION_${commandId}`,
            AT_0,
          ],
        );
        await database.query(
          `insert into world_v2.command_queue
             (world_id, command_id, authority_kind, priority_rank,
              available_at_sim_time, attempt_count)
           values ($1, $2, 'VERSIONED_AUTOMATIC', 0, 10000, 0)`,
          [currentWorld, commandId],
        );
      }

      await database.query(
        'insert into world_v2.world_head (world_id) values ($1), ($2)',
        [claimWorld, expiredWorld],
      );
      await database.query(
        'select * from world_v2.acquire_world_writer_lease($1, $2, $3, 60000)',
        [claimWorld, 'WORKER_POSTGRES_CLAIM', AT_0],
      );
      await insertPendingCommand(claimWorld, 'COMMAND_POSTGRES_TOKEN');
      await insertPendingCommand(claimWorld, 'COMMAND_POSTGRES_HOLDER');

      await expect(
        database.query(
          `update world_v2.command_queue
              set queue_state = 'CLAIMED', attempt_count = 1,
                  claimed_by = $3, claimed_at_real = $4, claim_fencing_token = 999
            where world_id = $1 and command_id = $2`,
          [claimWorld, 'COMMAND_POSTGRES_TOKEN', 'WORKER_POSTGRES_CLAIM', AT_1],
        ),
      ).rejects.toThrow(
        'Command claim must bind the exact active World writer lease holder and fencing token',
      );
      await expect(
        database.query(
          `update world_v2.command_queue
              set queue_state = 'CLAIMED', attempt_count = 1,
                  claimed_by = 'WORKER_POSTGRES_WRONG', claimed_at_real = $3,
                  claim_fencing_token = 1
            where world_id = $1 and command_id = $2`,
          [claimWorld, 'COMMAND_POSTGRES_HOLDER', AT_1],
        ),
      ).rejects.toThrow(
        'Command claim must bind the exact active World writer lease holder and fencing token',
      );

      await database.query(
        'select * from world_v2.acquire_world_writer_lease($1, $2, $3, 1000)',
        [expiredWorld, 'WORKER_POSTGRES_EXPIRED', AT_0],
      );
      await insertPendingCommand(expiredWorld, 'COMMAND_POSTGRES_EXPIRED');
      await expect(
        database.query(
          `update world_v2.command_queue
              set queue_state = 'CLAIMED', attempt_count = 1,
                  claimed_by = $3, claimed_at_real = $4, claim_fencing_token = 1
            where world_id = $1 and command_id = $2`,
          [
            expiredWorld,
            'COMMAND_POSTGRES_EXPIRED',
            'WORKER_POSTGRES_EXPIRED',
            AT_1,
          ],
        ),
      ).rejects.toThrow(
        'Command claim must bind the exact active World writer lease holder and fencing token',
      );
    }, 30_000);

    it.each([
      'CONTROL',
      'QUEUE',
      'STALE',
      'REVOKED',
      'DUE_EXPIRED',
      'DB_EXPIRED',
      'UNKNOWN',
    ] as const)(
      'refreshes a live resident lease once or fails closed at the renewal margin (%s)',
      async (scenario) => {
        const world = worldId('WORLD_REFRESH_' + scenario);
        const controller = new AbortController();
        await database.query(
          'insert into world_v2.world_head (world_id) values ($1)',
          [world],
        );
        async function changeLease(at: string) {
          const { rows } = await database.query<{
            acquisition_kind: string;
            fencing_token: string;
            acquired_at_real: Date;
            renewed_at_real: Date;
            lease_expires_at_real: Date;
          }>(
            'select * from world_v2.acquire_world_writer_lease($1,$2,$3,60000)',
            [world, WORKER, at],
          );
          const [row] = rows;
          if (!row) throw Error('TEST_LEASE_MISSING');
          expect(row.acquisition_kind).toBe(
            at === AT_0 ? 'ACQUIRED' : 'RENEWED',
          );
          return parseWorldWriterLease({
            schemaVersion: 'world-writer-lease-v1',
            worldId: world,
            holderId: WORKER,
            fencingToken: row.fencing_token,
            acquiredAtReal: row.acquired_at_real.toISOString(),
            renewedAtReal: row.renewed_at_real.toISOString(),
            expiresAtReal: row.lease_expires_at_real.toISOString(),
          });
        }
        const original = await changeLease(AT_0);
        // Use explicit observation times and a deterministic elapsed timer.
        // Acquire and renew against PostgreSQL. No live clock or business work.
        let elapsed = 0,
          reads = 0;
        const renew = vi.fn(async (at: string) => {
          expect(at).toBe(AT_1);
          expect(resident.commandRecoveryRequired()).toBe(true);
          return changeLease(at);
        });
        const check = vi.fn(async () => {
          elapsed = 1000;
          if (scenario === 'UNKNOWN') throw Error('TEST_DUE_UNKNOWN');
          return {
            state: 'CURRENT' as const,
            checkInMs: scenario === 'DUE_EXPIRED' ? 1000 : 5000,
          };
        });
        const consumeOnce = vi.fn(async () => {
          controller.abort();
          return { status: 'IDLE' as const };
        });
        const resident = createRegisteredResident({
          worldId: world,
          workerId: WORKER,
          registrationRef: 'TEST_REFRESH',
          fencingToken: '1',
          idleMinMs: 10,
          idleMaxMs: 20,
          renewBeforeMs: 59000,
          lease: {
            status: () => ({ ready: true, lastConfirmedLease: original }),
            renew,
            drain: async () => {},
          },
          observe: async () => {
            if (++reads > 2) throw Error('TEST_REPEATED_READ');
            if (reads === 2) {
              expect(resident.commandRecoveryRequired()).toBe(true);
              if (scenario === 'REVOKED') throw Error('TEST_REVOKED');
            }
            if (scenario === 'CONTROL') elapsed = 1000;
            return {
              worldId: world,
              workerId: WORKER,
              registrationRef: 'TEST_REFRESH',
              revision: '1',
              executionMode: 'CONTINUOUS',
              mode: 'RUNNING',
              intake: 'ELIGIBLE',
              recovery: 'CLEAR',
              observedAtReal:
                reads === 1 || scenario === 'STALE'
                  ? AT_0
                  : scenario === 'DB_EXPIRED'
                    ? '2026-09-12T00:00:05.000Z'
                    : AT_1,
              checkInMs: 5000,
            };
          },
          advanceAndStage: check,
        });
        const ok = scenario === 'CONTROL' || scenario === 'QUEUE';
        const time = vi
          .spyOn(performance, 'now')
          .mockImplementation(() => elapsed);
        try {
          const result = resident.run({
            worldId: world,
            signal: controller.signal,
            ready: () => true,
            consumer: { consumeOnce },
            report: vi.fn(),
          });
          if (ok) await result;
          else
            await expect(result).rejects.toThrow(
              scenario === 'REVOKED'
                ? 'TEST_REVOKED'
                : scenario === 'UNKNOWN'
                  ? 'TEST_DUE_UNKNOWN'
                  : 'REGISTERED_RESIDENT_STALE_OBSERVATION',
            );
        } finally {
          time.mockRestore();
        }
        expect(reads).toBe(
          scenario === 'DUE_EXPIRED' || scenario === 'UNKNOWN' ? 1 : 2,
        );
        expect(check).toHaveBeenCalledTimes(1);
        expect(renew).toHaveBeenCalledTimes(ok ? 1 : 0);
        expect(consumeOnce).toHaveBeenCalledTimes(ok ? 1 : 0);
        expect(resident.commandRecoveryRequired()).toBe(true);
        const state = await database.query(
          `select holder_id, fencing_token::text, acquired_at_real, renewed_at_real from world_v2.world_writer_lease where world_id=$1`,
          [world],
        );
        expect(state.rows).toEqual([
          {
            holder_id: WORKER,
            fencing_token: '1',
            acquired_at_real: new Date(AT_0),
            renewed_at_real: new Date(ok ? AT_1 : AT_0),
          },
        ]);
      },
    );

    it('executes two V29 same-World Worker deliveries on disposable native PG16 with lost acknowledgement and restart/retry', async () => {
      const evidence = await assertV29NativePostgresTwoDelivery(database);
      console.info('V29_NATIVE_PG_DURABLE_HASHES', JSON.stringify(evidence));
    }, 30_000);
  },
);
