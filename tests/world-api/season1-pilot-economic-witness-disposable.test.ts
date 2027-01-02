/** TEST_ONLY PGlite or disposable PG17. No real administrator authorization. */
import { readAuthenticatedPostgresFinalCommandReceipt } from '../../apps/world-api/src/integration/postgres-final-receipt-reader.js';
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import {
  createWorldWriterCommitAssertion,
  parseWorldWriterLease,
  canonicalSerialize,
  type CaptainPoliticalCapitalSourceSnapshot,
} from '@econmind/core';
import { createManualOfficeIntakeRuntime } from '../../apps/world-worker/dist/intake/postgres-office-command-intake.js';
import { createAuthenticatedOfficeCommandService } from '../../apps/world-api/src/integration/authenticated-office-command-service.js';
import type { ManualOfficeRuntimeReaders } from '../../apps/world-worker/dist/preparation/manual-office-command-composition.js';
import type {
  SqlDatabase,
  SqlExecutor,
} from '../../apps/world-worker/src/persistence/sql-database.js';
import {
  captainTestOnlyCommand,
  captainTestOnlySnapshot,
} from '../support/g-dispatch-captain-test-only-fixture.js';
import {
  fixture,
  SUBJECT,
  INTAKE,
  sha,
} from '../support/g-manual-office-api-test-only-fixture.js';
import { AuthoritativeActivityReadProjectionPublisher } from '../../apps/world-worker/src/projections/authoritative-activity-read-projection-publisher.js';
import { createSupabaseJwksSignatureVerifier } from '../../apps/world-api/src/integration/supabase-jwks-signature-verifier.js';
import { parseSupabaseAuthSubject } from '../../apps/world-api/src/integration/identity.js';
import {
  createSeason1PilotEconomicWitnessCandidate,
  verifyHeldSeason1PilotWitness,
  type HeldPilot,
} from '../../apps/world-api/src/integration/season1-pilot-economic-witness.js';

import {
  createIndependentSeason1PilotPostgresReader,
  type CurrentSeason1PilotWitnessBinding,
  type IndependentSeason1WitnessReadPool,
} from '../../apps/world-api/src/integration/season1-pilot-economic-witness-postgres-read.js';

async function positiveFixture(country = 'COUNTRY_01', nativePilot = false) {
  const cap = captainTestOnlyCommand({ countryId: country });
  const f = await fixture(0, true, cap.worldId, country, nativePilot);
  f.server.simTime = '16000';
  const request = {
    ...f.request,
    payload: JSON.parse(cap.canonicalPayload) as unknown,
  };
  const manifest = JSON.parse(
    await readFile(
      new URL('../../database/migrations/manifest.json', import.meta.url),
      'utf8',
    ),
  ) as { migrations: Array<{ path: string; release_order: number }> };
  const loaded = [1, 2, 3, 7, 11, 13, 16];
  for (const m of manifest.migrations.filter(
    (m) => m.release_order <= 17 && !loaded.includes(m.release_order),
  )) {
    await f.db.exec('reset role');
    await f.db.exec(
      await readFile(new URL('../../' + m.path, import.meta.url), 'utf8'),
    );
  }
  await f.admin(
    'create table g_test_only_manual_domain_source(payload text not null)',
  );
  await f.admin('insert into g_test_only_manual_domain_source values($1)', [
    JSON.stringify(captainTestOnlySnapshot(country)),
  ]);
  const workerId = 'WORKER_TEST_ONLY_POSITIVE_INTAKE';
  await f.admin(
    'select * from world_v2.acquire_world_writer_lease($1,$2,$3::timestamptz,60000)',
    [cap.worldId, workerId, cap.submittedAtReal],
  );
  // TEST_ONLY grants support existing lock convention. No formal provisioning
  // migration/grant is introduced; these column UPDATE privileges are not a
  // production least-privilege decision or a default writer-role grant.
  await f.db.exec('reset role');
  await f.db
    .exec(`grant insert on world_v2.command_submission,world_v2.command_queue to ${INTAKE};
    grant update(command_id) on world_v2.command_submission to ${INTAKE};
    grant update(world_version) on world_v2.world_head to ${INTAKE};
    grant update(active) on world_v2.current_commit_authorization,world_v2.projection_entitlement to ${INTAKE};
    create policy g_test_only_entitlement_lock on world_v2.projection_entitlement for update to ${INTAKE}
      using(auth_subject::text=current_setting('request.jwt.claim.sub',true));`);
  const serverSql = async <T>(operation: () => Promise<T>): Promise<T> => {
    const role = (
      await f.db.query<{ role: string }>('select current_user as role')
    ).rows[0]!.role;
    if (!/^[a-z][a-z0-9_]*$/u.test(role))
      throw new Error('TEST_ONLY_ROLE_INVALID');
    await f.db.exec('reset role');
    try {
      return await operation();
    } finally {
      await f.db.exec('set role ' + role);
    }
  };
  const executor: SqlExecutor = {
    async query<Row extends object>(text: string, values?: readonly unknown[]) {
      const r = await f.db.query(text, values ? [...values] : undefined);
      return {
        rows: r.rows as Row[],
        rowCount: r.affectedRows ?? r.rows.length,
      };
    },
  };
  const database: SqlDatabase = {
    query: (text, values) => serverSql(() => executor.query(text, values)),
    transaction: (operation) =>
      serverSql(async () => {
        await f.db.exec('begin');
        try {
          const result = await operation(executor);
          await f.db.exec('commit');
          return result;
        } catch (error) {
          await f.db.exec('rollback');
          throw error;
        }
      }),
  };
  let reads = 0;
  const sourceHooks: { afterRead?: () => Promise<void> } = {};
  const captain = {
    async read() {
      return serverSql(async () => {
        reads++;
        const data = await f.db.query<{ payload: string }>(
          'select payload from g_test_only_manual_domain_source',
        );
        if (!data.rows[0])
          return {
            kind: 'MISSING' as const,
            missing: ['POLITICAL_CAPITAL_EVENT_LINEAGE'] as const,
          };
        const r = (
          await f.db.query<{
            world_id: string;
            holder_id: string;
            fencing_token: string;
            acquired_at_real: Date;
            renewed_at_real: Date;
            lease_expires_at_real: Date;
          }>(
            'select world_id,holder_id,fencing_token::text,acquired_at_real,renewed_at_real,lease_expires_at_real from world_v2.world_writer_lease',
          )
        ).rows[0]!;
        await sourceHooks.afterRead?.();
        return {
          kind: 'READ' as const,
          snapshot: JSON.parse(
            data.rows[0].payload,
          ) as CaptainPoliticalCapitalSourceSnapshot,
          lease: parseWorldWriterLease({
            schemaVersion: 'world-writer-lease-v1',
            worldId: r.world_id,
            holderId: r.holder_id,
            fencingToken: r.fencing_token,
            acquiredAtReal: r.acquired_at_real.toISOString(),
            renewedAtReal: r.renewed_at_real.toISOString(),
            expiresAtReal: r.lease_expires_at_real.toISOString(),
          }),
        };
      });
    },
  };
  const construct = (readers: ManualOfficeRuntimeReaders = { captain }) =>
    createManualOfficeIntakeRuntime({
      intakePool: f.config.writerPool,
      workerDatabase: database,
      worldId: cap.worldId,
      workerId,
      clock: f.config.clock,
      environment: { ECONMIND_ENV: 'ci' },
      sha256Hex: sha,
      readers,
    });
  const runtime = construct();
  const service = createAuthenticatedOfficeCommandService({
    ...f.config,
    runtime,
  });
  const call = (r: unknown = request) =>
    service.handle({
      authorization: `Bearer ${f.token()}`,
      request: f.envelope(r),
    });
  const counts = async () => {
    const result: Record<string, number> = {};
    for (const table of [
      'command_submission',
      'command_queue',
      'authoritative_event',
      'command_receipt',
      'financial_posting_batch',
      'inventory_posting',
    ])
      result[table] = Number(
        (
          (await f.admin(`select count(*)::text as n from world_v2.${table}`))
            .rows[0] as { n: string }
        ).n,
      );
    return result;
  };
  return {
    ...f,
    database,
    request,
    runtime,
    service,
    call,
    counts,
    construct,
    sourceHooks,
    readCount: () => reads,
    async publishHeldDecision(worldVersion: string) {
      const current = await captain.read();
      if (current.kind !== 'READ') throw Error('TEST_ONLY_LEASE_REQUIRED');
      return new AuthoritativeActivityReadProjectionPublisher({
        database,
        workerId,
      }).replace({
        assertion: createWorldWriterCommitAssertion(
          current.lease,
          worldVersion,
        ),
        observedAtReal: f.config.clock.nowReal(),
      });
    },
  };
}

async function openRheaFixture() {
  const native = process.env.WORLD_RHEA_WITNESS_NATIVE === '1';
  const f = await positiveFixture('COUNTRY_70', native);
  if (native) expect(f.db.openWitnessReader).toBeTypeOf('function');
  return f;
}

async function checkWitness(expireDuringRead: boolean) {
  const f = await openRheaFixture();
  const { worldId, commandId } = f.request;
  expect(await f.call()).toMatchObject({ httpStatus: 202 });
  const before = (
    await f.admin(
      'select command_fingerprint,sim_time::text,expected_world_version::text from world_v2.command_submission where world_id=$1 and command_id=$2',
      [worldId, commandId],
    )
  ).rows[0] as {
    command_fingerprint: string;
    sim_time: string;
    expected_world_version: string;
  };
  const hbefore = (
    await f.admin(
      'select world_version::text,event_sequence::text from world_v2.world_head where world_id=$1',
      [worldId],
    )
  ).rows[0] as { world_version: string; event_sequence: string };
  const witness = parseSupabaseAuthSubject(
    '33333333-3333-4333-8333-333333333333',
  );
  const approvedPin = {
    decisionRef: 'TEST_ONLY_WITNESS',
    witnessSubject: witness,
    worldId,
    commandId,
    commandFingerprint: before.command_fingerprint,
    beforeVersion: hbefore.world_version,
    beforeSequence: hbefore.event_sequence,
    simTime: before.sim_time,
  };
  expect(before.expected_world_version).toBe(approvedPin.beforeVersion);
  f.runtime.consumer.startPreparation();
  try {
    expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
      status: 'PROCESSED',
      receipt: { outcome: 'COMMITTED' },
    });
    await f.publishHeldDecision('1');
    // Read the player's durable receipt independently of the witness.
    const player = await readAuthenticatedPostgresFinalCommandReceipt({
      executor: { query: ({ text, values }) => f.admin(text, [...values]) },
      identity: {
        worldId,
        commandId,
        idempotencyKey: f.request.idempotencyKey,
      },
      authSubject: parseSupabaseAuthSubject(SUBJECT),
    });
    if (!player) throw Error('TEST_ONLY_PLAYER_RECEIPT_REQUIRED');
    expect(player.outcome).toBe('COMMITTED');
    expect(player.commandFingerprint).toBe(approvedPin.commandFingerprint);
    expect(player.eventIds).toHaveLength(1);
    const actualCounts = await f.counts();
    expect(actualCounts).toMatchObject({
      command_submission: 1,
      command_queue: 1,
      command_receipt: 1,
      authoritative_event: 1,
      financial_posting_batch: 0,
      inventory_posting: 0,
    });
    // Disposable existing fixture owner only; this is not a registered
    // production witness role and creates no new grants. A wrong role must be
    // refused by the real native adapter. Every query below goes through that
    // module, not a second fixture query or business verifier.
    await f.db.exec('reset role');
    const roles = await f.db.query<{
      reader_role: string;
      session_role: string;
    }>(
      'select current_user::text reader_role, session_user::text session_role',
    );
    expect(roles.rows).toHaveLength(1);
    const role = roles.rows[0]!;
    expect(role.reader_role).toBe(role.session_role);
    const current: CurrentSeason1PilotWitnessBinding = {
      pin: approvedPin,
      approvalReceiptRef: approvedPin.decisionRef,
      readerRole: role.reader_role,
    };
    let connections = 0,
      releases = 0,
      discards = 0,
      bindingChecks = 0;
    const statements: string[] = [];
    const pool: IndependentSeason1WitnessReadPool = {
      async connect() {
        const backend = await f.db.openWitnessReader?.();
        connections++;
        return {
          async query(text, values) {
            statements.push(text);
            const result = backend
              ? await backend.query(text, values)
              : await f.db.query(text, values);
            return { rows: result.rows };
          },
          release(error) {
            backend?.release(error);
            releases++;
            if (error) discards++;
          },
        };
      },
    };
    const signal = new AbortController().signal;
    const absent = createIndependentSeason1PilotPostgresReader({
      approvedPin,
      pool,
    });
    expect(await absent(approvedPin, signal)).toBeNull();
    expect(connections).toBe(0);
    const noGrant = createIndependentSeason1PilotPostgresReader({
      approvedPin,
      pool,
      readCurrentWitnessBinding: async () => null,
    });
    expect(await noGrant(approvedPin, signal)).toBeNull();
    expect(connections).toBe(0);
    const wrongRole = createIndependentSeason1PilotPostgresReader({
      approvedPin,
      pool,
      readCurrentWitnessBinding: async () => ({
        ...current,
        readerRole: 'test_only_unmatched_role',
      }),
    });
    expect(await wrongRole(approvedPin, signal)).toBeNull();
    expect(connections).toBe(1);
    expect(releases).toBe(1);
    expect(discards).toBe(1);
    expect(statements).toHaveLength(4);
    expect(statements[0]).toBe(
      'begin isolation level repeatable read read only',
    );
    expect(statements[3]).toBe('rollback');
    // Revoked in the authoritative binding between read and disclosure.
    let first = true;
    const revoked = createIndependentSeason1PilotPostgresReader({
      approvedPin,
      pool,
      readCurrentWitnessBinding: async () => {
        if (!first) return null;
        first = false;
        return current;
      },
    });
    expect(await revoked(approvedPin, signal)).toBeNull();
    expect(connections).toBe(2);
    expect(releases).toBe(2);
    expect(statements.slice(4)).toHaveLength(5);
    expect(statements.at(-1)).toBe('rollback');
    const getHeld = createIndependentSeason1PilotPostgresReader({
      approvedPin,
      pool,
      readCurrentWitnessBinding: async () => {
        bindingChecks++;
        return current;
      },
    });
    expect(
      await getHeld({ ...approvedPin, commandId: 'WRONG_COMMAND' }, signal),
    ).toBeNull();
    expect(bindingChecks).toBe(0);
    expect(connections).toBe(2);
    const jwtToken = 'Bearer ' + f.token(witness);
    let captured: HeldPilot | null | undefined;
    let valid = true;
    const decisions: boolean[] = [];
    let snapshotReads = 0;
    const candidate = createSeason1PilotEconomicWitnessCandidate({
      approvedPin,
      verifier: createSupabaseJwksSignatureVerifier(f.config.auth),
      currentJwtPolicy: () => ({
        expectedIssuer: f.config.auth.expectedIssuer,
        expectedAudience: f.config.auth.audience,
        nowEpochSeconds: Math.floor(Date.now() / 1000),
      }),
      // TEST_ONLY separate administrator/scope approval simulated, no actual production grant.
      currentExistingOsAdmin: async (bearer) => bearer === jwtToken,
      currentExactWitnessApproval: async (p) => {
        const approved =
          valid && canonicalSerialize(p) === canonicalSerialize(approvedPin);
        decisions.push(approved);
        return approved;
      },
      readIndependentHeldPilot: async (p, signal) => {
        snapshotReads++;
        captured = await getHeld(p, signal);
        if (expireDuringRead) valid = false;
        return captured;
      },
    });
    expect(
      await candidate.read(
        'Bearer ' + f.token(SUBJECT),
        new AbortController().signal,
      ),
    ).toEqual({ status: 'FORBIDDEN' });
    const checked = await candidate.read(
      jwtToken,
      new AbortController().signal,
    );
    expect(snapshotReads).toBe(1);
    if (expireDuringRead) {
      expect(decisions).toEqual([true, false]);
      expect(bindingChecks).toBe(2);
      expect(captured).toBeTruthy();
      expect(checked).toEqual({ status: 'FORBIDDEN' });
      expect(checked).not.toHaveProperty('result');
      expect(await f.counts()).toEqual(actualCounts);
      return;
    }
    expect(decisions).toEqual([true, true]);
    expect(checked).toMatchObject({
      status: 'OBSERVED',
      result: {
        worldId,
        commandId,
        commandFingerprint: player.commandFingerprint,
        eventId: player.eventIds[0],
        worldVersionBefore: player.worldVersionBefore,
        worldVersionAfter: player.worldVersionAfter,
        simTime: player.simTime,
        financialPostingCount: 0,
        inventoryPostingCount: 0,
        metrics: [
          {
            key: 'POLITICAL_CAPITAL.FISCAL_REFORM',
            before: '11.5',
            delta: '-2.75',
            after: '8.75',
          },
          {
            key: 'POLITICAL_CAPITAL.INDUSTRIAL_STRATEGY',
            before: '6.25',
            delta: '2.75',
            after: '9',
          },
          ...Array(5).fill(expect.objectContaining({ delta: '0' })),
        ],
      },
    });
    expect(captured).not.toBeNull();
    expect(captured).toBeDefined();
    expect(bindingChecks).toBe(2);
    expect(connections).toBe(3);
    expect(releases).toBe(3);
    expect(discards).toBe(1);
    expect(statements.slice(9)).toHaveLength(5);
    expect(statements.at(-1)).toBe('rollback');
    expect(() =>
      verifyHeldSeason1PilotWitness(approvedPin, {
        ...captured!,
        financialPostingCount: 1,
      }),
    ).toThrow();
    expect(() =>
      verifyHeldSeason1PilotWitness(approvedPin, {
        ...captured!,
        inventoryPostingCount: 1,
      }),
    ).toThrow();
    expect(() =>
      verifyHeldSeason1PilotWitness(approvedPin, {
        ...captured!,
        committedAuthorityRows: 0,
      }),
    ).toThrow();
    expect(() =>
      verifyHeldSeason1PilotWitness(approvedPin, {
        ...captured!,
        head: { ...captured!.head, eventSequence: '2' },
      }),
    ).toThrow();
    expect(await f.counts()).toEqual(actualCounts);
  } finally {
    await f.runtime.consumer.stop();
  }
}

it('TEST_ONLY committed Rhea event, actual posting counts, published projection and separate signed witness identity agree in read-only transaction', async () => {
  await checkWitness(false);
}, 120000);

it('TEST_ONLY exact witness approval expires after the read and before the result', async () => {
  await checkWitness(true);
}, 120000);

it('TEST_ONLY Rhea retries an identical request after losing its pending acknowledgement', async () => {
  const f = await openRheaFixture();
  const request = structuredClone(f.request);
  // The service accepts the submission. The client loses the response and
  // retries from the original request alone, without any returned values.
  const sendAndLoseAcknowledgement = async () => {
    expect(await f.call(structuredClone(request))).toMatchObject({
      httpStatus: 202,
      body: {
        ok: true,
        state: { status: 'QUEUED', source: 'NEW', submitted: true },
      },
    });
    throw new Error('TEST_ONLY_ACK_LOST');
  };
  await expect(sendAndLoseAcknowledgement()).rejects.toThrow(
    'TEST_ONLY_ACK_LOST',
  );
  const pending = await f.counts();
  expect(pending).toEqual({
    command_submission: 1,
    command_queue: 1,
    authoritative_event: 0,
    command_receipt: 0,
    financial_posting_batch: 0,
    inventory_posting: 0,
  });
  f.server.simTime = '32000';
  const retry = await f.call(structuredClone(request));
  expect(retry).toMatchObject({
    httpStatus: 200,
    body: {
      ok: true,
      state: { status: 'QUEUED', source: 'EXISTING', submitted: false },
    },
  });
  expect(retry.body).not.toHaveProperty('receipt');
  expect(f.server.clockCalls).toBe(1);
  expect(f.readCount()).toBe(1);
  expect(await f.counts()).toEqual(pending);
  f.runtime.consumer.startPreparation();
  try {
    expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
      status: 'PROCESSED',
      receipt: { outcome: 'COMMITTED' },
    });
    expect(await f.runtime.consumer.consumeOnce()).toEqual({ status: 'IDLE' });
    expect(await f.counts()).toEqual({
      ...pending,
      authoritative_event: 1,
      command_receipt: 1,
    });
  } finally {
    await f.runtime.consumer.stop();
  }
}, 120000);

it('TEST_ONLY Rhea retry after finalization retains one causal event and the original receipt', async () => {
  const f = await openRheaFixture();
  const request = structuredClone(f.request);
  const { worldId, commandId, idempotencyKey } = request;
  const playerReceipt = () =>
    readAuthenticatedPostgresFinalCommandReceipt({
      executor: { query: ({ text, values }) => f.admin(text, [...values]) },
      identity: { worldId, commandId, idempotencyKey },
      authSubject: parseSupabaseAuthSubject(SUBJECT),
    });
  const causalEvents = async () =>
    (
      await f.admin(
        'select event_id, event_fingerprint, event_sequence::text, world_version::text from world_v2.authoritative_event where world_id=$1 and causation_command_id=$2',
        [worldId, commandId],
      )
    ).rows;
  expect(await f.call(structuredClone(request))).toMatchObject({
    httpStatus: 202,
  });
  f.runtime.consumer.startPreparation();
  try {
    expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
      status: 'PROCESSED',
      receipt: { outcome: 'COMMITTED' },
    });
    const original = await playerReceipt();
    if (!original) throw Error('TEST_ONLY_FINAL_REQUIRED');
    expect(original).toMatchObject({
      worldId,
      commandId,
      idempotencyKey,
      outcome: 'COMMITTED',
      worldVersionBefore: '0',
      worldVersionAfter: '1',
    });
    expect(original.eventIds).toHaveLength(1);
    const events = await causalEvents();
    expect(events).toMatchObject([
      {
        event_id: original.eventIds[0],
        event_sequence: '1',
        world_version: '1',
      },
    ]);
    const counts = await f.counts();
    expect(counts).toEqual({
      command_submission: 1,
      command_queue: 1,
      command_receipt: 1,
      authoritative_event: 1,
      financial_posting_batch: 0,
      inventory_posting: 0,
    });
    const retry = await f.call(structuredClone(request));
    expect(retry).toMatchObject({
      httpStatus: 200,
      body: {
        ok: true,
        state: { status: 'FINALIZED', source: 'EXISTING', submitted: false },
      },
    });
    expect(retry.body).not.toHaveProperty('receipt');
    expect(await f.runtime.consumer.consumeOnce()).toEqual({ status: 'IDLE' });
    expect(await playerReceipt()).toEqual(original);
    expect(await causalEvents()).toEqual(events);
    expect(await f.counts()).toEqual(counts);
  } finally {
    await f.runtime.consumer.stop();
  }
}, 120000);
