import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  COMMAND_SCHEMA_VERSION,
  EVENT_SCHEMA_VERSION,
  INVENTORY_POSTING_SCHEMA_VERSION,
  DomainError,
  Quantity,
  canonicalSerialize,
  createAuthoritativeTransition,
  createFinalCommandReceipt,
  createInventoryAccount,
  createReservationPosting,
  inventoryPostingId,
  parseAuthoritativeEvent,
  parseCanonicalCommand,
  worldId,
  type CanonicalCommand,
} from '@econmind/core';

import * as authoritative from '../../apps/world-worker/src/authoritative-execution.js';
import { DurableV08LedgerLineageReader } from '../../apps/world-worker/src/persistence/durable-v08-ledger-lineage-reader.js';
import { PostgresTransactionError } from '../../apps/world-worker/src/persistence/postgres-sql-database.js';
import * as deliverySource from '../../apps/world-worker/src/persistence/sql-narrow-treasury-gcu-delivery-preparation-source.js';
import * as shipmentSource from '../../apps/world-worker/src/persistence/sql-narrow-treasury-gcu-shipment-preparation-source.js';
import type {
  SqlDatabase,
  SqlExecutor,
} from '../../apps/world-worker/src/persistence/sql-database.js';
import {
  DURABLE_COMMAND_CONSUMPTION_STATUS,
  createDurableCommandConsumptionPreparation,
  type DurableConsumptionClock,
} from '../../apps/world-worker/src/preparation/durable-command-consumption.js';
import * as reservation from '../../apps/world-worker/src/preparation/local-narrow-reservation-worker.js';
import { createV10TwoCountryTestFixture } from '../support/v10-two-country-fixture.js';

const AT = '2026-10-07T00:00:00.000Z';
const WORLD = 'WORLD_CONSUMPTION_MECHANISM';
const HOLDER = 'WORKER_CONSUMPTION_MECHANISM';
const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const realExecution = authoritative.createAuthoritativeWorkerExecution;

function command(
  type = 'CORE_GOODS_DELIVERY_V1',
  officeId: string | null = null,
) {
  // Canonical identity fixture, deliberately NOT economic source/adoption.
  return parseCanonicalCommand(
    {
      schemaVersion: COMMAND_SCHEMA_VERSION,
      commandId: 'COMMAND_CONSUMPTION',
      commandType: type,
      worldId: WORLD,
      actorId: 'ACTOR_CONSUMPTION',
      authSubject: '00000000-0000-4000-8000-000000000001',
      countryId: 'COUNTRY_CONSUMPTION',
      officeId,
      expectedWorldVersion: '0',
      simTime: '10',
      submittedAtReal: AT,
      idempotencyKey: 'KEY_CONSUMPTION',
      correlationId: 'CORRELATION_CONSUMPTION',
      payload: { mechanismOnly: true },
    },
    hash,
  );
}

function harness(
  options: {
    readonly command?: CanonicalCommand;
    readonly authority?: string;
    readonly clock?: DurableConsumptionClock | null;
    readonly actualDelivery?: boolean;
    readonly actualShipment?: boolean;
  } = {},
) {
  const durable = options.command ?? command();
  const row = {
    command_id: durable.commandId,
    authority_kind: options.authority ?? 'VERSIONED_AUTOMATIC',
    queue_state: 'PENDING',
    available_at_sim_time: '10',
    claimed_by: null as string | null,
    claim_fencing_token: null as string | null,
  };
  const state = {
    lockedCommand: durable,
    headVersion: '0',
    lease: true,
    idle: false,
    claimRows: 1,
    failure: null as unknown,
    reserveProof: [] as Record<string, unknown>[],
  };
  const transactions: SqlExecutor[] = [];
  const statements: {
    sql: string;
    values: readonly unknown[];
    executor: SqlExecutor;
  }[] = [];
  const database: SqlDatabase = {
    async query<Row extends object>(
      this: SqlExecutor,
      sql: string,
      values: readonly unknown[] = [],
    ) {
      statements.push({ sql, values, executor: this });
      if (state.failure) throw state.failure;
      let rows: object[];
      if (sql.includes('join world_v2.command_receipt'))
        rows = state.reserveProof;
      else if (sql.includes('from world_v2.command_queue'))
        rows = state.idle ? [] : [{ ...row }];
      else if (sql.includes('from world_v2.command_receipt')) rows = [];
      else if (sql.includes('from world_v2.world_writer_lease'))
        rows = state.lease
          ? [
              {
                world_id: WORLD,
                holder_id: HOLDER,
                fencing_token: '7',
                acquired_at_real: AT,
                renewed_at_real: AT,
                lease_expires_at_real: '2026-10-07T00:01:00.000Z',
              },
            ]
          : [];
      else if (sql.startsWith('update world_v2.command_queue'))
        return { rows: [], rowCount: state.claimRows };
      else if (sql.includes('from world_v2.command_submission')) {
        // Real canonical decoding on the claim, including both stored hashes.
        const c = state.lockedCommand;
        rows = [
          {
            command_actor_id: c.actorId,
            command_auth_subject: c.authSubject,
            command_canonical_payload: c.canonicalPayload,
            command_country_id: c.countryId,
            command_expected_world_version: c.expectedWorldVersion,
            command_fingerprint: c.fingerprint,
            command_id: c.commandId,
            command_idempotency_key: c.idempotencyKey,
            command_office_id: c.officeId,
            command_payload_sha256: c.payloadHash,
            command_schema_version: c.schemaVersion,
            command_sim_time: c.simTime.toCanonicalValue(),
            command_submitted_at_real: c.submittedAtReal,
            command_type: c.commandType,
            command_world_id: c.worldId,
            correlation_id: c.correlationId,
          },
        ];
      } else throw new Error(`UNEXPECTED_SQL: ${sql}`);
      return { rows: rows as Row[], rowCount: rows.length };
    },
    async transaction(operation) {
      // The selector, claim and ordinary database reads must stay distinguishable.
      const transaction: SqlExecutor = { query: database.query };
      transactions.push(transaction);
      return operation(transaction);
    },
  };
  const read = vi
    .spyOn(DurableV08LedgerLineageReader.prototype, 'readCommandFrom')
    .mockResolvedValue(durable);
  const rebuild = vi
    .spyOn(DurableV08LedgerLineageReader.prototype, 'rebuildFrom')
    .mockImplementation(
      async () =>
        ({
          headWorldVersion: state.headVersion,
          headEventSequence: '0',
          ledgers: {},
        }) as unknown as Awaited<
          ReturnType<DurableV08LedgerLineageReader['rebuildFrom']>
        >,
    );
  // Rejected fixture receipt demonstrates PROCESSED is not COMMITTED. These
  // spies test composition only; they are never native/runtime golden evidence.
  const receipt = createFinalCommandReceipt({
    command: durable,
    outcome: 'REJECTED',
    reasonCode: 'COMMAND_SCHEMA_INVALID',
    transition: null,
    simTime: durable.simTime,
    recordedAtReal: AT,
  });
  const executeReserve = vi
    .fn()
    .mockResolvedValue({ source: 'EXISTING_FINAL', receipt });
  const reserveFactory = vi
    .spyOn(reservation, 'createLocalNarrowReservationWorker')
    .mockReturnValue({ execute: executeReserve });
  const executeDelivery = vi
    .fn()
    .mockResolvedValue({ source: 'EXISTING_FINAL', receipt });
  const executeShipment = vi
    .fn()
    .mockResolvedValue({ source: 'EXISTING_FINAL', receipt });
  const sqlFactory = vi.spyOn(
    deliverySource,
    'createSqlNarrowTreasuryGcuDeliveryCandidateFactory',
  );
  const executionFactory = vi.spyOn(
    authoritative,
    'createAuthoritativeWorkerExecution',
  );
  // Spies observe the real fixed factory; neither SQL source is substituted.
  const sqlShipmentFactory = vi.spyOn(
    shipmentSource,
    'createSqlNarrowTreasuryGcuShipmentCandidateFactory',
  );
  const loadShipment = vi.spyOn(
    shipmentSource.SqlNarrowTreasuryGcuShipmentPreparationSource.prototype,
    'load',
  );
  executionFactory.mockImplementation((input) => {
    const isShipment =
      input.candidateFactory === sqlShipmentFactory.mock.results.at(-1)?.value;
    const execution = realExecution(input);
    if (isShipment ? options.actualShipment : options.actualDelivery)
      return execution;
    return {
      ...execution,
      executeQueuedCommand: isShipment ? executeShipment : executeDelivery,
    };
  });
  const clock =
    options.clock === undefined
      ? { nowReal: () => AT, simTime: vi.fn(async () => '10') }
      : options.clock;
  const worker = createDurableCommandConsumptionPreparation({
    database,
    environment: { ECONMIND_ENV: 'local' },
    workerId: HOLDER,
    worldId: WORLD,
    sha256Hex: hash,
    clock,
  });
  return {
    worker,
    row,
    state,
    statements,
    transactions,
    database,
    read,
    rebuild,
    receipt,
    executeReserve,
    executeDelivery,
    executeShipment,
    reserveFactory,
    sqlFactory,
    sqlShipmentFactory,
    loadShipment,
    executionFactory,
    clock,
  };
}

afterEach(() => vi.restoreAllMocks());

function changedCommand(
  original: CanonicalCommand,
  overrides: Record<string, unknown>,
) {
  const { fingerprint, payloadHash, canonicalPayload, simTime, ...identity } =
    original;
  void fingerprint;
  void payloadHash;
  return parseCanonicalCommand(
    {
      ...identity,
      payload: JSON.parse(canonicalPayload),
      simTime: simTime.toCanonicalValue(),
      ...overrides,
    },
    hash,
  );
}

function shipmentFacts() {
  // Reuse the existing TEST_ONLY inventory account fixture, not F's code or
  // SQL economic preparation. Pure Core builders create only mock row facts.
  const fixture = createV10TwoCountryTestFixture();
  const available = createInventoryAccount({
    ...fixture.inventoryAccounts.sellerAvailable,
    worldId: worldId(WORLD),
  });
  const reserved = createInventoryAccount({
    ...fixture.inventoryAccounts.sellerReserved,
    worldId: worldId(WORLD),
  });
  const transfer = changedCommand(command('CORE_GOODS_TRANSFER_V1', 'TRADE'), {
    commandId: 'COMMAND_C_RESERVE',
    countryId: available.countryId,
    payload: {
      schemaVersion: 'core-goods-transfer-v1',
      commodityId: 'GRAIN',
      sellerCountryId: available.countryId,
      buyerCountryId: fixture.countries.buyer,
      quantity: { amount: '2', unit: 'tonne' },
      price: { amount: '3', currency: 'GCU', perUnit: 'tonne' },
      assetSource: {
        batchId: available.batchId,
        physicalLocationId: available.physicalLocationId,
        titleHolderId: available.titleHolderId,
        riskBearerId: available.riskBearerId,
        economicRecognitionId: available.economicRecognitionId,
      },
      paymentSource: 'BUYER_TREASURY_GCU',
      policyVersion: 'V10_TREASURY_GCU_V1',
      threshold: {
        policyVersion: 'V10_TREASURY_GCU_THRESHOLD_V1',
        maxSettlement: { amount: '6', currency: 'GCU' },
      },
      expiresAtReal: '2026-10-07T00:10:00.000Z',
    },
  });
  const shipment = changedCommand(command('CORE_GOODS_SHIPMENT_V1'), {
    countryId: transfer.countryId,
    expectedWorldVersion: '1',
    payload: {
      schemaVersion: 'core-goods-shipment-v1',
      shipmentId: 'SHIPMENT_C_CONSUMPTION',
      transferCommandId: transfer.commandId,
      transferFingerprint: transfer.fingerprint,
    },
  });
  const event = parseAuthoritativeEvent(
    {
      schemaVersion: EVENT_SCHEMA_VERSION,
      eventId: 'EVENT_C_RESERVE',
      eventType: 'NARROW_TREASURY_GCU_RESERVED_V1',
      worldId: WORLD,
      causationCommandId: transfer.commandId,
      correlationId: transfer.correlationId,
      sequence: '1',
      worldVersion: '1',
      simTime: '10',
      recordedAtReal: AT,
      correctsEventId: null,
      payload: { purpose: 'MOCK_CONSUMER_SOURCE_REJECTION_ONLY' },
    },
    hash,
  );
  const transition = createAuthoritativeTransition({
    command: transfer,
    worldVersionBefore: '0',
    worldVersionAfter: '1',
    events: [event],
  });
  const posting = createReservationPosting(
    {
      schemaVersion: INVENTORY_POSTING_SCHEMA_VERSION,
      postingId: inventoryPostingId('POSTING_C_RESERVE'),
      worldId: worldId(WORLD),
      causationCommandId: transfer.commandId,
      causationEventIds: transition.eventIds,
      worldVersionBefore: '0',
      worldVersionAfter: '1',
      simTime: transfer.simTime,
      command: transfer,
      transition,
      quantity: Quantity.from('2', 'tonne'),
      source: available,
      destination: reserved,
    },
    hash,
  );
  const { fingerprint, ...postingIntent } = posting;
  const proof = {
    canonical_payload: canonicalSerialize(postingIntent),
    fingerprint,
    command_fingerprint: transfer.fingerprint,
    outcome: 'COMMITTED',
    reason_code: null,
    transition_id: transfer.commandId,
    world_version_before: '0',
    world_version_after: '1',
    sim_time: '10',
    event_ids: transition.eventIds,
    committed_event_ids: transition.eventIds,
  };
  return { transfer, shipment, reserved, available, posting, proof };
}

function actualShipmentHarness() {
  const facts = shipmentFacts();
  const h = harness({ command: facts.shipment, actualShipment: true });
  h.state.headVersion = '1';
  h.read.mockImplementation(async (_transaction, _world, commandId) =>
    commandId === facts.transfer.commandId ? facts.transfer : facts.shipment,
  );
  h.rebuild.mockResolvedValue({
    headWorldVersion: '1',
    headEventSequence: '1',
    ledgers: {
      inventory: {
        balances: [],
        appliedPostings: [
          {
            postingId: facts.posting.postingId,
            fingerprint: facts.posting.fingerprint,
          },
        ],
      },
    },
  } as unknown as Awaited<
    ReturnType<DurableV08LedgerLineageReader['rebuildFrom']>
  >);
  return { ...h, facts };
}

describe('durable command consumption — mocked mechanism, NOT native runtime acceptance', () => {
  it('does no I/O on construction/start; requires explicit lifecycle and does not restart after stop', async () => {
    const h = harness();
    expect(h.worker.preparationStatus).toBe(DURABLE_COMMAND_CONSUMPTION_STATUS);
    expect(h.worker.state()).toBe('PREPARED');
    expect(await h.worker.consumeOnce()).toMatchObject({
      reason: 'LIFECYCLE_PREPARED',
    });
    h.worker.startPreparation();
    expect(h.worker.state()).toBe('READY');
    expect(h.statements).toEqual([]);
    expect(() => h.worker.startPreparation()).toThrow();
    await h.worker.stop();
    expect(h.worker.state()).toBe('STOPPED');
    expect(await h.worker.consumeOnce()).toMatchObject({
      reason: 'LIFECYCLE_STOPPED',
    });
    expect(() => h.worker.startPreparation()).toThrow();
  });

  it('blocks an absent server clock without SQL or caller time fallback', async () => {
    const h = harness({ clock: null });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      reason: 'SERVER_CLOCK_NOT_BOUND',
    });
    expect(h.statements).toEqual([]);
    expect(h.reserveFactory).not.toHaveBeenCalled();
  });

  it('returns IDLE with one fixed-World deterministic due-row query', async () => {
    const h = harness();
    h.state.idle = true;
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toEqual({ status: 'IDLE' });
    expect(h.statements).toHaveLength(1);
    expect(h.statements[0]?.values).toEqual([WORLD, '10']);
    expect(h.statements[0]?.sql).toContain(
      'order by command_queue.available_at_sim_time, priority_rank, command_id limit 1',
    );
    expect(h.statements[0]?.sql).not.toContain('skip locked');
    expect(h.read).not.toHaveBeenCalled();
  });

  it('orders due ticks 2 before 10 numerically using the emitted selector in PGlite', async () => {
    const h = harness();
    h.state.idle = true;
    h.worker.startPreparation();
    try {
      expect(await h.worker.consumeOnce()).toEqual({ status: 'IDLE' });
    } finally {
      await h.worker.stop();
    }
    expect(h.statements).toHaveLength(1);
    const { sql, values } = h.statements[0]!;
    expect(values).toEqual([WORLD, '10']);
    // Execute the actual selector against the queue column types from 0003/0010.
    // These local rows exercise selection only, never claim or settlement.
    const { PGlite } = await import('@electric-sql/pglite');
    const db = new PGlite();
    try {
      await db.exec(`
        create schema world_v2;
        create table world_v2.command_queue (
          world_id text not null, command_id text not null,
          authority_kind text not null default 'VERSIONED_AUTOMATIC',
          queue_state text not null, available_at_sim_time bigint not null,
          priority_rank integer not null, claimed_by text, claim_fencing_token bigint,
          primary key (world_id, command_id)
        )`);
      await db.query(
        `insert into world_v2.command_queue
           (world_id, command_id, queue_state, available_at_sim_time, priority_rank)
         values ($1,'A_TEN','PENDING',10,0), ($1,'Z_TWO','PENDING',2,9),
                ($1,'DONE','FINALIZED',0,0), ('OTHER','ELSEWHERE','PENDING',1,0)`,
        [WORLD],
      );
      const head = async () => (await db.query(sql, [...values])).rows;
      const beforeIndex = await head();
      expect(beforeIndex).toMatchObject([
        { command_id: 'Z_TWO', available_at_sim_time: '2' },
      ]);
      const { readFile } = await import('node:fs/promises');
      const proposal = await readFile(
        new URL(
          '../../database/proposals/command-queue-active-head-index.sql',
          import.meta.url,
        ),
        'utf8',
      );
      await db.exec(proposal);
      expect(await head()).toEqual(beforeIndex);
      await db.query(
        `insert into world_v2.command_queue
           (world_id, command_id, queue_state, available_at_sim_time, priority_rank, claimed_by, claim_fencing_token)
         values ($1,'A_LATER_PRIORITY','PENDING',2,8,null,null),
                ($1,'B_TWO','PENDING',2,1,null,null),
                ($1,'A_TWO','CLAIMED',2,1,$2,1)`,
        [WORLD, HOLDER],
      );
      expect(await head()).toMatchObject([
        { command_id: 'A_TWO', queue_state: 'CLAIMED' },
      ]);
      await db.query(
        `update world_v2.command_queue set queue_state='FINALIZED'
         where world_id=$1 and available_at_sim_time=2`,
        [WORLD],
      );
      expect(await head()).toMatchObject([
        { command_id: 'A_TEN', available_at_sim_time: '10' },
      ]);
      expect((await db.query(sql, [WORLD, '9'])).rows).toEqual([]);
    } finally {
      await db.close();
    }
  });

  // Historical 5cac/25-case evidence retains MISSING_SQL_SHIP_PREPARATION_SOURCE.
  // Fixed F is now present: its fail-closed source regressions below replace
  // that obsolete absence expectation; unsupported-head assertions stay intact.
  it.each([['OTHER_COMMAND_V1', 'UNSUPPORTED_COMMAND']])(
    'blocks first due %s without skipping it, claiming or using an economic fallback',
    async (type, reason) => {
      const h = harness({ command: command(type) });
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toMatchObject({
        status: 'BLOCKED',
        reason,
        commandId: 'COMMAND_CONSUMPTION',
      });
      expect(h.statements).toHaveLength(1);
      expect(h.executeDelivery).not.toHaveBeenCalled();
      expect(h.executeReserve).not.toHaveBeenCalled();
      expect(h.executeShipment).not.toHaveBeenCalled();
    },
  );

  it.each([
    { authority: 'DISCRETIONARY_USER', command: command() },
    {
      authority: 'VERSIONED_AUTOMATIC',
      command: command('CORE_GOODS_TRANSFER_V1', 'TRADE'),
    },
    {
      authority: 'VERSIONED_AUTOMATIC',
      command: command('CORE_GOODS_DELIVERY_V1', 'TRADE'),
    },
    {
      authority: 'DISCRETIONARY_USER',
      command: command('CORE_GOODS_SHIPMENT_V1'),
    },
    {
      authority: 'VERSIONED_AUTOMATIC',
      command: command('CORE_GOODS_SHIPMENT_V1', 'TRADE'),
    },
  ])(
    'rejects command/queue authority mismatch before claim',
    async (options) => {
      const h = harness(options);
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toMatchObject({
        reason: 'COMMAND_QUEUE_AUTHORITY_MISMATCH',
      });
      expect(h.rebuild).not.toHaveBeenCalled();
    },
  );

  it.each(['CORE_GOODS_DELIVERY_V1', 'CORE_GOODS_SHIPMENT_V1'])(
    'selects %s with SHARE, then rehydrates and locks the claim in one UPDATE-mode SELECT before lease and queue',
    async (type) => {
      const h = harness({ command: command(type) });
      h.read.mockRestore();
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toMatchObject({
        status: 'PROCESSED',
      });
      const reads = h.statements.filter(({ sql }) =>
        sql.includes('from world_v2.command_submission'),
      );
      expect(reads).toHaveLength(2);
      for (const statement of reads) {
        expect(statement.values).toEqual([WORLD, 'COMMAND_CONSUMPTION']);
        expect(statement.sql).toContain(
          'canonical_payload as command_canonical_payload',
        );
        expect(statement.sql).toContain(
          'command_fingerprint as command_fingerprint',
        );
      }
      expect(reads[0]!.sql).toMatch(/for share$/iu);
      expect(reads[1]!.sql).toMatch(/for update$/iu);
      const lease = h.statements.findIndex(({ sql }) =>
        sql.includes('from world_v2.world_writer_lease'),
      );
      const queue = h.statements.findIndex(
        ({ sql }) =>
          sql.includes('from world_v2.command_queue') &&
          sql.includes('for update'),
      );
      const write = h.statements.findIndex(({ sql }) =>
        sql.startsWith('update world_v2.command_queue'),
      );
      expect(h.statements.indexOf(reads[1]!)).toBeLessThan(lease);
      expect(lease).toBeLessThan(queue);
      expect(queue).toBeLessThan(write);
      expect(h.transactions).toHaveLength(2);
      const [selector, claim] = h.transactions;
      expect(selector).not.toBe(h.database);
      expect(claim).not.toBe(h.database);
      expect(claim).not.toBe(selector);
      expect(reads[0]!.executor).toBe(selector);
      expect(reads[1]!.executor).toBe(claim);
      for (const index of [lease, queue, write])
        expect(h.statements[index]!.executor).toBe(claim);
      expect(h.rebuild.mock.calls[0]?.[0]).toBe(claim);
    },
  );

  it('rehydrates then claims one Delivery with SQL fence; binds the fixed SQL factory and existing executor', async () => {
    const h = harness();
    h.worker.startPreparation();
    const result = await h.worker.consumeOnce();
    expect(result).toEqual({
      status: 'PROCESSED',
      commandId: 'COMMAND_CONSUMPTION',
      source: 'EXISTING_FINAL',
      receipt: h.receipt,
    });
    expect(h.receipt.outcome).toBe('REJECTED');
    expect(h.sqlFactory).toHaveBeenCalledWith({
      database: h.database,
      workerId: HOLDER,
      sha256Hex: hash,
    });
    expect(h.executionFactory.mock.calls[0]?.[0].candidateFactory).toBe(
      h.sqlFactory.mock.results[0]?.value,
    );
    expect(h.executeDelivery).toHaveBeenCalledTimes(1);
    expect(h.executeDelivery.mock.calls[0]?.[0]).toMatchObject({
      authorityKind: 'VERSIONED_AUTOMATIC',
      command: command(),
      recordedAtReal: AT,
    });
    expect(h.read).toHaveBeenCalledExactlyOnceWith(
      h.transactions[0],
      WORLD,
      'COMMAND_CONSUMPTION',
    );
    expect(
      h.statements.filter(({ sql }) =>
        sql.includes('from world_v2.command_submission'),
      ),
    ).toEqual([
      {
        sql: expect.stringMatching(/for update$/iu),
        values: [WORLD, 'COMMAND_CONSUMPTION'],
        executor: h.transactions[1],
      },
    ]);
    const update = h.statements.filter(({ sql }) => sql.startsWith('update'));
    expect(update).toHaveLength(1);
    expect(update[0]?.values).toEqual([
      WORLD,
      'COMMAND_CONSUMPTION',
      HOLDER,
      AT,
      '7',
    ]);
    const positions = [
      'command_submission',
      'world_writer_lease',
      'command_queue where',
    ].map((name) => h.statements.findIndex(({ sql }) => sql.includes(name)));
    expect(positions[0]).toBeLessThan(positions[1]!);
    expect(positions[1]).toBeLessThan(positions[2]!);
    expect(
      h.statements.some(({ sql }) =>
        /insert|acquire_world_writer_lease|delete/u.test(sql),
      ),
    ).toBe(false);
  });

  it('routes Reserve to the unchanged durable-ID worker, never a supplied Command executor', async () => {
    const h = harness({
      command: command('CORE_GOODS_TRANSFER_V1', 'TRADE'),
      authority: 'DISCRETIONARY_USER',
    });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({ status: 'PROCESSED' });
    expect(h.reserveFactory).toHaveBeenCalledWith(
      expect.objectContaining({
        database: h.database,
        clock: h.clock,
        workerId: HOLDER,
      }),
    );
    expect(h.executeReserve).toHaveBeenCalledExactlyOnceWith({
      worldId: WORLD,
      commandId: 'COMMAND_CONSUMPTION',
    });
    expect(h.executeDelivery).not.toHaveBeenCalled();
    expect(h.executeShipment).not.toHaveBeenCalled();
    expect(h.statements.some(({ sql }) => sql.startsWith('update'))).toBe(
      false,
    );
  });

  it('routes exactly Ship to F fixed factory/executor after the unchanged fenced claim', async () => {
    const h = harness({ command: command('CORE_GOODS_SHIPMENT_V1') });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toEqual({
      status: 'PROCESSED',
      commandId: 'COMMAND_CONSUMPTION',
      source: 'EXISTING_FINAL',
      receipt: h.receipt,
    });
    expect(h.receipt.outcome).toBe('REJECTED');
    expect(h.sqlShipmentFactory).toHaveBeenCalledExactlyOnceWith({
      database: h.database,
      workerId: HOLDER,
      sha256Hex: hash,
    });
    expect(h.executionFactory.mock.calls[1]?.[0].candidateFactory).toBe(
      h.sqlShipmentFactory.mock.results[0]?.value,
    );
    expect(h.executeShipment).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        command: command('CORE_GOODS_SHIPMENT_V1'),
        authorityKind: 'VERSIONED_AUTOMATIC',
        recordedAtReal: AT,
      }),
    );
    expect(h.executeDelivery).not.toHaveBeenCalled();
    expect(h.executeReserve).not.toHaveBeenCalled();
    const update = h.statements.filter(({ sql }) => sql.startsWith('update'));
    expect(update).toHaveLength(1);
    expect(update[0]?.values).toEqual([
      WORLD,
      'COMMAND_CONSUMPTION',
      HOLDER,
      AT,
      '7',
    ]);
    const locks = h.statements
      .filter(
        ({ sql }) =>
          sql.includes('command_submission') ||
          sql.includes('world_writer_lease') ||
          sql.includes('command_queue where'),
      )
      .map(({ sql }) => sql);
    expect(locks[0]).toContain('command_submission');
    expect(locks[1]).toContain('world_writer_lease');
    expect(locks[2]).toContain('command_queue where');
    expect(
      h.statements.some(({ sql }) =>
        /insert|acquire_world_writer_lease|delete/u.test(sql),
      ),
    ).toBe(false);
  });

  it('replaces the historical missing-adapter Ship expectation with real fixed-source missing-transfer rejection', async () => {
    const h = harness({
      command: command('CORE_GOODS_SHIPMENT_V1'),
      actualShipment: true,
    });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      domainCode: 'TRANSITION_EVIDENCE_INVALID',
      detail: 'Original transfer ID is absent',
    });
    expect(h.loadShipment).toHaveBeenCalledExactlyOnceWith({
      shipmentCommand: command('CORE_GOODS_SHIPMENT_V1'),
      observedAtReal: AT,
    });
    expect(h.executeShipment).not.toHaveBeenCalled();
    expect(h.executeDelivery).not.toHaveBeenCalled();
  });

  it('passes actual fixed Ship source missing original committed Reserve rejection without a receipt fallback', async () => {
    const h = actualShipmentHarness();
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      domainCode: 'TRANSITION_EVIDENCE_INVALID',
      detail:
        'Committed original Reserve must resolve to exactly one durable record',
    });
    expect(h.loadShipment).toHaveBeenCalledTimes(1);
    expect(
      h.statements.some(({ sql }) =>
        sql.includes('join world_v2.command_receipt'),
      ),
    ).toBe(true);
    expect(h.executeShipment).not.toHaveBeenCalled();
    expect(h.executeDelivery).not.toHaveBeenCalled();
    expect(h.statements.some(({ sql }) => /insert|delete/u.test(sql))).toBe(
      false,
    );
  });

  it('passes actual fixed Ship source missing replayed RESERVED position rejection', async () => {
    const h = actualShipmentHarness();
    h.state.reserveProof = [h.facts.proof];
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      domainCode: 'TRANSITION_EVIDENCE_INVALID',
      detail:
        'Replayed original reserved position must resolve to exactly one durable record',
    });
    expect(h.loadShipment).toHaveBeenCalledTimes(1);
    expect(h.executeShipment).not.toHaveBeenCalled();
    expect(h.executeDelivery).not.toHaveBeenCalled();
  });

  it('blocks Ship with missing Opening before claim without bypassing the existing lineage reader', async () => {
    const h = actualShipmentHarness();
    h.rebuild.mockRejectedValue(
      new DomainError('OPENING_SEED_INVALID', 'Opening seed row is absent'),
    );
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      domainCode: 'OPENING_SEED_INVALID',
      detail: 'Opening seed row is absent',
    });
    expect(h.loadShipment).not.toHaveBeenCalled();
    expect(h.statements.some(({ sql }) => sql.startsWith('update'))).toBe(
      false,
    );
  });

  it('passes the exact missing opening/source rejection through and never claims or fabricates a receipt', async () => {
    const h = harness();
    h.rebuild.mockRejectedValue(
      new DomainError('OPENING_SEED_INVALID', 'Opening seed row is absent'),
    );
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toEqual({
      status: 'BLOCKED',
      reason: 'DURABLE_PRIMITIVE_REJECTED',
      commandId: 'COMMAND_CONSUMPTION',
      domainCode: 'OPENING_SEED_INVALID',
      detail: 'Opening seed row is absent',
    });
    expect(h.executeDelivery).not.toHaveBeenCalled();
    expect(h.statements.some(({ sql }) => sql.startsWith('update'))).toBe(
      false,
    );
  });

  it('keeps actual SQL economic source rejection, not the mocked executor, on an invalid Delivery payload', async () => {
    const h = harness({ actualDelivery: true });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      reason: 'DURABLE_PRIMITIVE_REJECTED',
      domainCode: 'TRANSITION_EVIDENCE_INVALID',
      detail: 'Delivery transfer Command ID must be a non-empty string',
    });
    expect(h.executeDelivery).not.toHaveBeenCalled();
    // Actual repository/candidate source is invoked, but SQL is scripted and
    // command economic payload invalid: this is NOT a successful transaction.
    expect(h.read).toHaveBeenCalledWith(
      h.transactions[0],
      WORLD,
      'COMMAND_CONSUMPTION',
    );
    expect(
      h.statements.filter(
        ({ sql }) =>
          sql.includes('from world_v2.command_submission') &&
          sql.includes('for update'),
      ),
    ).toHaveLength(1);
  });

  it('blocks future command SimTime without deriving a fallback clock', async () => {
    const h = harness({
      clock: { nowReal: () => AT, simTime: async () => '9' },
    });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      reason: 'COMMAND_NOT_DUE',
    });
    expect(h.rebuild).not.toHaveBeenCalled();
    expect(h.executeDelivery).not.toHaveBeenCalled();
  });

  it('rejects malformed server real time before any SQL or SimTime fallback', async () => {
    const simTime = vi.fn(async () => '10');
    const h = harness({
      clock: { nowReal: () => 'invalid-server-time', simTime },
    });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      detail: 'Worker requires canonical server-held real time',
    });
    expect(simTime).not.toHaveBeenCalled();
    expect(h.statements).toEqual([]);
  });

  it.each(['CORE_GOODS_DELIVERY_V1', 'CORE_GOODS_SHIPMENT_V1'])(
    'does not replay %s after a claim when commit acknowledgement is unknown',
    async (type) => {
      const h = harness({ command: command(type) });
      const execute =
        type === 'CORE_GOODS_SHIPMENT_V1'
          ? h.executeShipment
          : h.executeDelivery;
      execute.mockRejectedValue(
        new PostgresTransactionError({
          outcome: 'COMMIT_OUTCOME_UNKNOWN',
          cause: new Error('Lost acknowledgement'),
        }),
      );
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toMatchObject({
        status: 'FAILED',
        commandId: 'COMMAND_CONSUMPTION',
      });
      expect(h.worker.state()).toBe('FAULTED');
      expect(await h.worker.consumeOnce()).toMatchObject({
        reason: 'LIFECYCLE_FAULTED',
      });
      expect(execute).toHaveBeenCalledTimes(1);
      expect(
        h.statements.filter(({ sql }) => sql.startsWith('update')),
      ).toHaveLength(1);
    },
  );

  it.each(['CORE_GOODS_DELIVERY_V1', 'CORE_GOODS_SHIPMENT_V1'])(
    'rejects a %s durable identity change before the claim',
    async (type) => {
      const h = harness({ command: command(type) });
      h.state.lockedCommand = command('OTHER_COMMAND_V1');
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toMatchObject({
        detail: `${type === 'CORE_GOODS_SHIPMENT_V1' ? 'Shipment' : 'Delivery'} differs from durable canonical Command`,
      });
      expect(h.statements.some(({ sql }) => sql.startsWith('update'))).toBe(
        false,
      );
      expect(h.executeDelivery).not.toHaveBeenCalled();
      expect(h.executeShipment).not.toHaveBeenCalled();
    },
  );

  it.each(['CORE_GOODS_DELIVERY_V1', 'CORE_GOODS_SHIPMENT_V1'])(
    'does not claim %s with a missing lease or stale version',
    async (type) => {
      const h = harness({ command: command(type) });
      h.worker.startPreparation();
      h.state.lease = false;
      expect(await h.worker.consumeOnce()).toMatchObject({
        reason: 'DURABLE_PRIMITIVE_REJECTED',
        detail:
          'Existing active writer lease is required; no acquisition fallback',
      });
      h.state.lease = true;
      h.state.headVersion = '1';
      expect(await h.worker.consumeOnce()).toMatchObject({
        domainCode: 'VERSION_MISMATCH',
      });
      expect(h.statements.some(({ sql }) => sql.startsWith('update'))).toBe(
        false,
      );
      expect(h.executeDelivery).not.toHaveBeenCalled();
      expect(h.executeShipment).not.toHaveBeenCalled();
    },
  );

  it.each(['CORE_GOODS_DELIVERY_V1', 'CORE_GOODS_SHIPMENT_V1'])(
    'does not steal another %s claim; resumes own exact fence without a second claim',
    async (type) => {
      const h = harness({ command: command(type) });
      h.row.queue_state = 'CLAIMED';
      h.row.claimed_by = 'WORKER_OTHER';
      h.row.claim_fencing_token = '7';
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toMatchObject({
        reason: 'CLAIM_REQUIRES_REVIEWED_RECOVERY',
      });
      h.row.claimed_by = HOLDER;
      h.row.claim_fencing_token = '6';
      expect(await h.worker.consumeOnce()).toMatchObject({
        reason: 'DURABLE_PRIMITIVE_REJECTED',
      });
      h.row.claim_fencing_token = '7';
      expect(await h.worker.consumeOnce()).toMatchObject({
        status: 'PROCESSED',
      });
      expect(h.statements.some(({ sql }) => sql.startsWith('update'))).toBe(
        false,
      );
      expect(
        type === 'CORE_GOODS_SHIPMENT_V1'
          ? h.executeShipment
          : h.executeDelivery,
      ).toHaveBeenCalledTimes(1);
    },
  );

  it.each(['CORE_GOODS_DELIVERY_V1', 'CORE_GOODS_SHIPMENT_V1'])(
    'rejects a %s claim update that did not affect exactly one row',
    async (type) => {
      const h = harness({ command: command(type) });
      h.state.claimRows = 0;
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toMatchObject({
        reason: 'DURABLE_PRIMITIVE_REJECTED',
        detail: `${type === 'CORE_GOODS_SHIPMENT_V1' ? 'Shipment' : 'Delivery'} claim must update exactly one durable row`,
      });
      expect(h.executeDelivery).not.toHaveBeenCalled();
      expect(h.executeShipment).not.toHaveBeenCalled();
    },
  );

  it('never falls back from corrupt durable command identity', async () => {
    const h = harness();
    h.read.mockRejectedValue(
      new DomainError(
        'COMMAND_SCHEMA_INVALID',
        'Durable Command hash does not match',
      ),
    );
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      domainCode: 'COMMAND_SCHEMA_INVALID',
    });
    expect(h.statements).toHaveLength(1);
    expect(h.executeDelivery).not.toHaveBeenCalled();
  });

  it('serializes one step and stop drains rather than cancelling or closing host resources', async () => {
    let release!: (value: string) => void;
    const wait = new Promise<string>((resolve) => {
      release = resolve;
    });
    const h = harness({ clock: { nowReal: () => AT, simTime: () => wait } });
    h.state.idle = true;
    h.worker.startPreparation();
    const first = h.worker.consumeOnce();
    expect(await h.worker.consumeOnce()).toMatchObject({
      reason: 'STEP_ALREADY_RUNNING',
    });
    const stop = h.worker.stop();
    expect(h.worker.stop()).toBe(stop);
    expect(h.worker.state()).toBe('STOPPING');
    expect(await h.worker.consumeOnce()).toMatchObject({
      reason: 'LIFECYCLE_STOPPING',
    });
    release('10');
    expect(await first).toEqual({ status: 'IDLE' });
    await stop;
    expect(h.worker.state()).toBe('STOPPED');
    expect(h.statements).toHaveLength(1);
  });

  it.each(['COMMIT_OUTCOME_UNKNOWN', 'ROLLBACK_UNCONFIRMED'] as const)(
    'faults on %s, with no retry or made-up final receipt',
    async (outcome) => {
      const h = harness();
      h.state.failure = new PostgresTransactionError({
        outcome,
        cause: new DomainError(
          'OPENING_SEED_INVALID',
          'Unknown outcome cannot be semantic success',
        ),
      });
      h.worker.startPreparation();
      expect(await h.worker.consumeOnce()).toEqual({
        status: 'FAILED',
        reason: 'OPERATIONAL_FAILURE_REQUIRES_RECOVERY',
        commandId: null,
      });
      expect(h.worker.state()).toBe('FAULTED');
      expect(await h.worker.consumeOnce()).toMatchObject({
        reason: 'LIFECYCLE_FAULTED',
      });
      expect(h.statements).toHaveLength(1);
    },
  );

  it('preserves a semantic blocker only for a confirmed SQL rollback', async () => {
    const h = harness();
    h.state.failure = new PostgresTransactionError({
      outcome: 'ROLLED_BACK',
      cause: new DomainError('AUTHORIZATION_DENIED', 'Current scope revoked'),
    });
    h.worker.startPreparation();
    expect(await h.worker.consumeOnce()).toMatchObject({
      status: 'BLOCKED',
      domainCode: 'AUTHORIZATION_DENIED',
      detail: 'Current scope revoked',
    });
    expect(h.worker.state()).toBe('READY');
  });

  it('rejects production settings and non-canonical World/Worker IDs at construction', () => {
    const h = harness();
    const input = {
      database: h.database,
      environment: { ECONMIND_ENV: 'production' },
      workerId: HOLDER,
      worldId: WORLD,
      sha256Hex: hash,
      clock: null,
    };
    expect(() => createDurableCommandConsumptionPreparation(input)).toThrow(
      'local/CI only',
    );
    expect(() =>
      createDurableCommandConsumptionPreparation({
        ...input,
        environment: { ECONMIND_ENV: 'local', DATABASE_URL: 'forbidden' },
      }),
    ).toThrow('Production connection');
    expect(() =>
      createDurableCommandConsumptionPreparation({
        ...input,
        environment: { ECONMIND_ENV: 'local' },
        worldId: 'wrong-id',
      }),
    ).toThrow();
    expect(h.statements).toEqual([]);
  });
});
