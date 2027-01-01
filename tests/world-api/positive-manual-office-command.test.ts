import { industryWageHeadHandoffCases } from '../support/industry-wage-head-handoff-cases.js';
import { readNewIndustryWageCutoffFrom } from '../../apps/world-worker/src/persistence/postwar-industry-wage-publication-cutoff.js';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { createAuthenticatedCurrentSeatService } from '../../apps/world-api/src/integration/authenticated-current-seat-service.js';
import { readConfig } from '../support/G-executor-slices-fixture.js';
import { describe, expect, it, vi } from 'vitest';
import { AUTHENTICATED_OFFICE_COMMAND_PATH } from '@econmind/core/authenticated-office-command-contract';
import { createBoundedAuthenticatedOfficeCommandService } from '../../apps/world-api/src/integration/bounded-authenticated-office-command-service.js';
import { createPostwarOfficeCommandFetchHandler } from '../../apps/world-api/src/runtime/postwar-office-command-fetch-handler.js';
import * as boundedBindings from '../../apps/world-api/src/integration/bounded-office-command-binding.js';
import { createPostgresServerReadBindingProvider } from '../../apps/world-api/src/integration/postgres-full-read-provider.js';
import { createRegisteredContinuousClockPort } from '../../apps/world-api/src/runtime/registered-continuous-clock.js';
import { createRegisteredManualQueueCheck } from '../../apps/world-api/src/runtime/registered-continuous-manual-queue.js';
import { createRegisteredResident } from '../../apps/world-api/src/runtime/registered-resident-consumer.js';
import {
  advanceClockInput,
  AUTHENTICATED_CURRENT_SEAT_SCHEMA,
  CANONICAL_OFFICE_IDS,
  OFFICE_DEFINITIONS,
  advanceRunningSimulationScheduler,
  createSimulationScheduler,
  scheduleEventInput,
  scheduledEventId,
  scheduleSimulationEvent,
  schedulerPriorityId,
  serializeSimulationSchedulerState,
  SimTime,
  startSimulationSeason,
  parseWorldWriterLease,
  validatePoliticalCapitalSnapshot,
  type CaptainPoliticalCapitalSourceSnapshot,
} from '@econmind/core';
import {
  createManualOfficeIntakeRuntime,
  manualOfficeCommandCapability,
  type ManualOfficeIntakeRuntime,
} from '../../apps/world-worker/dist/intake/postgres-office-command-intake.js';
import { createAuthenticatedOfficeCommandService } from '../../apps/world-api/src/integration/authenticated-office-command-service.js';
import { parseSupabaseAuthSubject } from '../../apps/world-api/src/integration/identity.js';
import { readAuthenticatedPostgresFinalCommandReceipt } from '../../apps/world-api/src/integration/postgres-final-receipt-reader.js';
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

/** True JWT/current restricted SQL binding + TEST_ONLY SQL domain fixture +
 * actual private server consumer construction. Not official genesis/host route. */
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
  };
}

describe(
  'Manual intake and fenced industry WAGE head handoff',
  industryWageHeadHandoffCases,
);

describe('SHARED1 conditional positive manual intake: real server composition + SQL once sink', () => {
  it('actual source/sole consumer registers one command/queue and JWT retry retains stored server clock', async () => {
    const f = await positiveFixture();
    const first = await f.call();
    expect(first).toMatchObject({
      httpStatus: 202,
      body: {
        ok: true,
        state: {
          status: 'QUEUED',
          source: 'NEW',
          submitted: true,
          queued: true,
        },
      },
    });
    expect(first.body).not.toHaveProperty('receipt');
    expect(f.runtime.consumer.state()).toBe('PREPARED');
    expect(f.service.workerActivationAllowed).toBe(false);
    f.server.simTime = '32000';
    const second = await f.call();
    expect(second).toMatchObject({
      httpStatus: 200,
      body: {
        ok: true,
        state: {
          status: 'QUEUED',
          source: 'EXISTING',
          submitted: false,
          queued: true,
        },
      },
    });
    expect(f.server.clockCalls).toBe(1);
    expect(f.readCount()).toBe(1);
    expect(await f.counts()).toEqual({
      command_submission: 1,
      command_queue: 1,
      authoritative_event: 0,
      command_receipt: 0,
      financial_posting_batch: 0,
      inventory_posting: 0,
    });
    expect(
      (
        await f.admin(
          'select sim_time::text,actor_id,auth_subject::text from world_v2.command_submission',
        )
      ).rows[0],
    ).toEqual({
      sim_time: '16000',
      actor_id: 'ACTOR_TEST_ONLY_MANUAL',
      auth_subject: '11111111-1111-4111-8111-111111111111',
    });
  });
  it('accepted queue reaches the already existing genuine authoritative consumer once', async () => {
    const f = await positiveFixture();
    expect((await f.call()).body.ok).toBe(true);
    f.runtime.consumer.startPreparation();
    expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
      status: 'PROCESSED',
      receipt: { outcome: 'COMMITTED' },
    });
    expect(await f.runtime.consumer.consumeOnce()).toEqual({ status: 'IDLE' });
    const retry = await f.call();
    expect(retry).toMatchObject({
      httpStatus: 200,
      body: {
        ok: true,
        state: { status: 'FINALIZED', source: 'EXISTING', submitted: false },
      },
    });
    expect(retry.body).not.toHaveProperty('receipt');
    expect(await f.counts()).toMatchObject({
      command_submission: 1,
      command_queue: 1,
      authoritative_event: 1,
      command_receipt: 1,
    });
    await f.runtime.consumer.stop();
  });
  it('overlaps requests from six distinct teammates and settles one Captain decision exactly once', async () => {
    const f = await positiveFixture();
    const { worldId, countryId, commandId, idempotencyKey } = f.request;
    const team = (
      [
        ['CAPTAIN', 'CAPTAIN_POLITICAL_CAPITAL_ALLOCATE_V1', 'CAPTAIN_CABINET'],
        [
          'CENTRAL_BANK',
          'CORE_CENTRAL_BANK_OMO_V1',
          'CENTRAL_BANK_MONETARY_POLICY',
        ],
        ['FINANCE', 'CORE_FINANCE_BUDGET_APPROPRIATION_V1', 'FINANCE_BUDGET'],
        ['INDUSTRY', 'CORE_INDUSTRY_RUN_SCHEDULE_V1', 'INDUSTRY_PRODUCTION'],
        ['SOCIAL', 'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1', 'SOCIAL_LABOUR'],
        ['TRADE', 'CORE_GOODS_TRANSFER_V1', 'TRADE_CONTRACTS'],
      ] as const
    ).map(([officeId, commandType, capability]) => ({
      officeId,
      commandType,
      capability,
      subject: officeId === 'CAPTAIN' ? SUBJECT : randomUUID(),
      actor: 'ACTOR_TEST_ONLY_' + officeId,
    }));
    expect(team.map((m) => m.officeId).sort()).toEqual(
      [...CANONICAL_OFFICE_IDS].sort(),
    );
    const actors = new Map<string, string>(
      team.map((m) => [m.subject, m.actor]),
    );
    expect(actors.size).toBe(6);
    for (const { subject, officeId, commandType, capability } of team) {
      expect(manualOfficeCommandCapability({ officeId, commandType })).toBe(
        capability,
      );
      expect(OFFICE_DEFINITIONS[officeId].capabilities).toContain(capability);
      if (officeId !== 'CAPTAIN')
        await f.addTeamSeat(
          subject,
          officeId,
          capability,
          'SEAT_TEST_ONLY_' + officeId,
        );
    }
    expect(
      (
        await f.admin(
          `select team_id, count(distinct auth_subject)::int as members
       from world_v2.runtime_read_seat where world_id=$1 and country_id=$2 group by team_id`,
          [worldId, countryId],
        )
      ).rows,
    ).toEqual([{ team_id: 'TEAM_TEST_ONLY', members: 6 }]);

    const seats = createAuthenticatedCurrentSeatService(readConfig(f.config));
    // The service verifies each JWT before its first binding read. Hold all
    // six requests there, then lend PGlite's single session to one request
    // at a time. This exercises overlapping requests, not six SQL connections.
    const waiting: Array<() => void> = [];
    const barrier = Promise.withResolvers<void>();
    let collecting = true;
    const commands = createAuthenticatedOfficeCommandService({
      ...f.config,
      readPool: {
        async connect() {
          if (collecting)
            await new Promise<void>((resume) => {
              waiting.push(resume);
              if (waiting.length === team.length) barrier.resolve();
            });
          return f.config.readPool.connect();
        },
      },
      runtime: f.runtime,
      resolveActorId: async (subject) => actors.get(subject) ?? null,
    });
    const submit = (subject: string, request = f.request) =>
      commands.handle({
        authorization: 'Bearer ' + f.token(subject),
        request: { ...f.envelope(request), requestId: randomUUID() },
      });
    const receipt = (subject: string) =>
      readAuthenticatedPostgresFinalCommandReceipt({
        executor: { query: ({ text, values }) => f.admin(text, [...values]) },
        identity: { worldId, commandId, idempotencyKey },
        authSubject: parseSupabaseAuthSubject(subject),
      });
    try {
      for (const { subject, officeId } of team) {
        expect(
          await seats.handle({
            authorization: 'Bearer ' + f.token(subject),
            request: {
              schemaVersion: AUTHENTICATED_CURRENT_SEAT_SCHEMA,
              requestId: randomUUID(),
            },
          }),
        ).toMatchObject({
          httpStatus: 200,
          body: {
            ok: true,
            session: { authSubjectId: subject },
            bindings: [
              {
                identity: {
                  authSubjectId: subject,
                  worldId,
                  countryId,
                  officeId,
                },
              },
            ],
          },
        });
      }
      const batch = team.map(async ({ subject, officeId }) => {
        try {
          return { officeId, response: await submit(subject) };
        } finally {
          // An early rejection must fail the overlap count, not hang the test.
          if (collecting) barrier.resolve();
          else waiting.shift()?.();
        }
      });
      await barrier.promise;
      const overlapping = waiting.length;
      collecting = false;
      waiting.shift()?.();
      const responses = await Promise.all(batch);
      expect(overlapping).toBe(6);
      for (const { officeId, response } of responses) {
        if (officeId === 'CAPTAIN') {
          expect(response).toMatchObject({
            httpStatus: 202,
            body: { ok: true, state: { status: 'QUEUED', source: 'NEW' } },
          });
        } else {
          expect(response).toMatchObject({
            httpStatus: 403,
            body: {
              ok: false,
              error: { code: 'CURRENT_SEAT_OR_ADMISSION_REQUIRED' },
            },
          });
        }
      }
      expect(await submit(SUBJECT)).toMatchObject({
        httpStatus: 200,
        body: {
          state: { status: 'QUEUED', source: 'EXISTING', submitted: false },
        },
      });
      expect(
        await submit(SUBJECT, {
          ...f.request,
          commandId: 'COMMAND_OTHER_DECISION',
          idempotencyKey: 'KEY_OTHER_DECISION',
          payload: {
            ...(f.request.payload as object),
            amount: { amount: '1.25', unit: 'political_capital' },
          },
        }),
      ).toMatchObject({
        httpStatus: 409,
        body: { error: { code: 'OFFICE_QUEUE_BUSY', retryable: false } },
      });
      expect(await receipt(SUBJECT)).toBeNull();
      f.runtime.consumer.startPreparation();
      expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
        status: 'PROCESSED',
        receipt: { outcome: 'COMMITTED' },
      });
      expect(await submit(SUBJECT)).toMatchObject({
        httpStatus: 200,
        body: {
          state: { status: 'FINALIZED', source: 'EXISTING', submitted: false },
        },
      });
      expect(await f.runtime.consumer.consumeOnce()).toEqual({
        status: 'IDLE',
      });
      const final = await receipt(SUBJECT);
      expect(final?.eventIds).toHaveLength(1);
      expect(final).toMatchObject({
        worldId,
        commandId,
        idempotencyKey,
        outcome: 'COMMITTED',
        worldVersionBefore: '0',
        worldVersionAfter: '1',
      });
      for (const member of team)
        if (member.officeId !== 'CAPTAIN')
          expect(await receipt(member.subject)).toBeNull();
      const balance = (amount: string) => ({
        amount,
        unit: 'political_capital',
      });
      expect(
        (
          await f.admin(
            `select s.auth_subject::text,s.actor_id,s.office_id,s.command_fingerprint,
                q.queue_state,q.attempt_count::int,e.event_id,e.event_type,
                e.canonical_payload::jsonb->'capitalAfter' as capital
           from world_v2.command_submission s join world_v2.command_queue q using(world_id,command_id)
           join world_v2.authoritative_event e on e.world_id=s.world_id and e.causation_command_id=s.command_id
          where s.world_id=$1 and s.command_id=$2`,
            [worldId, commandId],
          )
        ).rows,
      ).toEqual([
        {
          auth_subject: SUBJECT,
          actor_id: 'ACTOR_TEST_ONLY_CAPTAIN',
          office_id: 'CAPTAIN',
          command_fingerprint: final?.commandFingerprint,
          queue_state: 'FINALIZED',
          attempt_count: 1,
          event_id: final?.eventIds[0],
          event_type: 'CAPTAIN_POLITICAL_CAPITAL_ALLOCATED_V1',
          capital: expect.objectContaining({
            countryRef: countryId,
            total: balance('42'),
            // One transfer of 2.75 from 11.5 to 6.25, even after retry.
            buckets: expect.arrayContaining([
              { bucket: 'FISCAL_REFORM', balance: balance('8.75') },
              { bucket: 'INDUSTRIAL_STRATEGY', balance: balance('9') },
            ]),
          }),
        },
      ]);
      expect(await f.counts()).toEqual({
        command_submission: 1,
        command_queue: 1,
        command_receipt: 1,
        authoritative_event: 1,
        financial_posting_batch: 0,
        inventory_posting: 0,
      });
    } finally {
      await f.runtime.consumer.stop();
    }
  });

  const nativePilot = process.env.WORLD_RHEA_PILOT_NATIVE === '1';
  it(`recovers one Rhea Captain decision and reconciles its durable allocation after retry / ${nativePilot ? 'native PostgreSQL 17' : 'PGlite'}`, async () => {
    // Synthetic seat, TEST_ONLY source and disposable local database. No release
    // authority, real player session, production write or clock activation.
    const f = await positiveFixture('COUNTRY_70', nativePilot);
    const { worldId, commandId, idempotencyKey } = f.request;
    const identity = { worldId, commandId, idempotencyKey };
    expect(await f.call()).toMatchObject({
      httpStatus: 202,
      body: { ok: true, state: { status: 'QUEUED', source: 'NEW' } },
    });

    // Capture the command accepted by the server before any Worker runs.
    // Never derive the expected command from the receipt under test.
    const submissions = await f.admin(
      `select command_fingerprint, country_id, office_id, sim_time::text
        from world_v2.command_submission
        where world_id = $1 and command_id = $2 and idempotency_key = $3`,
      [worldId, commandId, idempotencyKey],
    );
    expect(submissions.rows).toEqual([
      {
        command_fingerprint: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u),
        country_id: 'COUNTRY_70',
        office_id: 'CAPTAIN',
        sim_time: '16000',
      },
    ]);
    const commandFingerprint = (
      submissions.rows[0] as { command_fingerprint: string }
    ).command_fingerprint;
    const recover = () =>
      readAuthenticatedPostgresFinalCommandReceipt({
        executor: { query: ({ text, values }) => f.admin(text, [...values]) },
        identity,
        authSubject: parseSupabaseAuthSubject(SUBJECT),
        season1Pilot: {
          officeId: 'CAPTAIN',
          commandFingerprint,
          notBefore: '2026-10-08T00:00:00.000000Z',
          openingSimTime: '16000',
          openingWorldVersion: '0',
        },
      });
    expect(await recover()).toBeNull();
    f.runtime.consumer.startPreparation();
    try {
      expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
        status: 'PROCESSED',
        receipt: { outcome: 'COMMITTED' },
      });
      const final = await recover();
      expect(final).toMatchObject({
        ...identity,
        commandFingerprint,
        outcome: 'COMMITTED',
        worldVersionBefore: '0',
        worldVersionAfter: '1',
        simTime: '16000',
      });
      expect(final?.eventIds).toHaveLength(1);

      // Re-submit exactly the same request and independently read back the
      // authoritative record. A queue status by itself cannot satisfy this.
      expect(await f.call()).toMatchObject({
        httpStatus: 200,
        body: {
          ok: true,
          state: { status: 'FINALIZED', source: 'EXISTING', submitted: false },
        },
      });
      expect(await f.runtime.consumer.consumeOnce()).toEqual({
        status: 'IDLE',
      });
      expect(await recover()).toEqual(final);
      expect(await f.counts()).toEqual({
        command_submission: 1,
        command_queue: 1,
        authoritative_event: 1,
        command_receipt: 1,
        financial_posting_batch: 0,
        inventory_posting: 0,
      });
      const events = await f.admin(
        `select e.event_id, e.event_type, e.canonical_payload,
          h.world_version::text, h.event_sequence::text
         from world_v2.authoritative_event e join world_v2.world_head h
           on h.world_id = e.world_id and h.world_version = e.world_version
             and h.event_sequence = e.event_sequence
         where e.world_id = $1 and e.causation_command_id = $2`,
        [worldId, commandId],
      );
      expect(events.rows).toEqual([
        {
          event_id: final?.eventIds[0],
          event_type: 'CAPTAIN_POLITICAL_CAPITAL_ALLOCATED_V1',
          canonical_payload: expect.any(String),
          world_version: '1',
          event_sequence: '1',
        },
      ]);
      const event = JSON.parse(
        (events.rows[0] as { canonical_payload: string }).canonical_payload,
      );
      expect(event.commandFingerprint).toBe(commandFingerprint);
      const capital = validatePoliticalCapitalSnapshot(event.capitalAfter);
      expect(capital.countryRef).toBe('COUNTRY_70');
      // The fixture moves 2.75 from 11.5 to 6.25. All other balances stay put.
      expect(capital.buckets.map((b) => [b.bucket, b.balance.amount])).toEqual([
        ['FISCAL_REFORM', '8.75'],
        ['INDUSTRIAL_STRATEGY', '9'],
        ['TRADE_NEGOTIATIONS', '4'],
        ['SOCIAL_REFORM_PROTECTION', '5'],
        ['STRATEGIC_PROJECT_SUPPORT', '3'],
        ['CRISIS_RESPONSE', '2'],
        ['UNALLOCATED_CRISIS_RESERVE', '6.25'],
      ]);
      expect(capital.total.amount).toBe('42');
      expect(capital.available.amount).toBe('38');
      expect(capital.spent.amount).toBe('4');
    } finally {
      await f.runtime.consumer.stop();
    }
  });
  it('fake READY object or copied real constructor token never enables the sink', async () => {
    const f = await positiveFixture();
    for (const runtime of [
      { ready: true, consumer: f.runtime.consumer },
      { ...f.runtime },
    ] as unknown as ManualOfficeIntakeRuntime[]) {
      const service = createAuthenticatedOfficeCommandService({
        ...f.config,
        runtime,
      });
      expect(
        await service.handle({
          authorization: `Bearer ${f.token()}`,
          request: f.envelope(f.request),
        }),
      ).toMatchObject({
        httpStatus: 503,
        body: { ok: false, error: { code: 'SOURCE_RUNTIME_UNAVAILABLE' } },
      });
    }
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
    });
  });
  it('bound missing source refuses before submission/queue insert', async () => {
    const f = await positiveFixture();
    await f.admin('delete from g_test_only_manual_domain_source');
    expect(await f.call()).toMatchObject({
      httpStatus: 503,
      body: { ok: false, error: { code: 'SOURCE_RUNTIME_UNAVAILABLE' } },
    });
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
      authoritative_event: 0,
    });
  });
  it.each(['revocation', 'head', 'entitlement'] as const)(
    '%s during actual source read is refused by source/pre-commit cutoff with zero effects',
    async (kind) => {
      const f = await positiveFixture();
      f.sourceHooks.afterRead = async () => {
        await f.db.exec(
          kind === 'revocation'
            ? "update world_v2.current_commit_authorization set active=false where capability='CAPTAIN_CABINET'"
            : kind === 'head'
              ? 'update world_v2.world_head set world_version=1,event_sequence=1'
              : 'update world_v2.projection_entitlement set active=false,revoked_at=now()',
        );
      };
      expect(await f.call()).toMatchObject({
        httpStatus: kind === 'head' ? 409 : 403,
        body: {
          ok: false,
          error: {
            code: kind === 'head' ? 'VERSION_MISMATCH' : 'AUTHORIZATION_DENIED',
          },
        },
      });
      expect(await f.counts()).toMatchObject({
        command_submission: 0,
        command_queue: 0,
        authoritative_event: 0,
        command_receipt: 0,
      });
    },
  );
  it('different intent or identity cannot reuse stored canonical fingerprint', async () => {
    const f = await positiveFixture();
    expect((await f.call()).body.ok).toBe(true);
    for (const request of [
      { ...f.request, commandId: 'COMMAND_OTHER' },
      {
        ...f.request,
        payload: {
          ...(f.request.payload as object),
          amount: { amount: '1', unit: 'political_capital' },
        },
      },
    ])
      expect(await f.call(request)).toMatchObject({
        httpStatus: 409,
        body: { ok: false, error: { code: 'IDEMPOTENCY_CONFLICT' } },
      });
    expect(await f.counts()).toMatchObject({
      command_submission: 1,
      command_queue: 1,
    });
  });
  it('bounded HTTP reports a confirmed busy decision and keeps a failed rollback uncertain', async () => {
    const f = await positiveFixture('COUNTRY_70', false);
    const origin = 'https://test-only.invalid';
    // This TEST_ONLY fixture implements the original persisted SQL binding,
    // not the postwar projection header. Substitute only its binding reader
    // while constructing the handler. The actual request, SQL intake,
    // transaction, error mapping and HTTP response remain under test.
    const createHandler = () => {
      const provider = vi
        .spyOn(boundedBindings, 'createBoundedOfficeCommandBindingProvider')
        .mockImplementation(createPostgresServerReadBindingProvider);
      try {
        const commands = createBoundedAuthenticatedOfficeCommandService({
          ...f.config,
          runtime: f.runtime,
        });
        return createPostwarOfficeCommandFetchHandler({
          captain: {
            environment: 'ci',
            status: 'EXPLICIT_MANUAL_CAPTAIN_CONNECTION',
            transportOrigins: [origin],
            handleCommand: commands.handle,
            async recover() {
              throw new Error('UNEXPECTED_RECOVERY_REQUEST');
            },
            async stop() {
              commands.invalidateSessionKeyCache();
            },
          },
        });
      } finally {
        provider.mockRestore();
      }
    };
    let handler: ReturnType<typeof createHandler> | undefined;
    try {
      const route = createHandler();
      handler = route;
      const send = async (input: unknown) => {
        const response = await route.handle(
          new Request(origin + AUTHENTICATED_OFFICE_COMMAND_PATH, {
            method: 'POST',
            headers: {
              origin,
              authorization: `Bearer ${f.token()}`,
              'content-type': 'application/json',
            },
            body: JSON.stringify(f.envelope(input)),
          }),
        );
        if (!response) throw new Error('OFFICE_ROUTE_NOT_HANDLED');
        return response;
      };
      const other = {
        ...f.request,
        commandId: 'COMMAND_TEST_ONLY_NEXT',
        idempotencyKey: 'KEY_TEST_ONLY_NEXT',
        payload: {
          ...(f.request.payload as object),
          amount: { amount: '1.25', unit: 'political_capital' },
        },
      };
      const first = await send(f.request);
      expect(first.status).toBe(202);
      expect(await first.json()).toMatchObject({
        ok: true,
        state: { source: 'NEW', status: 'QUEUED' },
      });
      const busy = await send(other);
      const body: unknown = await busy.json();
      expect({ status: busy.status, body }, JSON.stringify(body)).toEqual({
        status: 409,
        body: {
          schemaVersion: f.envelope(other).schemaVersion,
          requestId: f.envelope(other).requestId,
          ok: false,
          error: { code: 'OFFICE_QUEUE_BUSY', retryable: false },
        },
      });
      const same = await send(f.request);
      expect(same.status).toBe(200);
      expect(await same.json()).toMatchObject({
        ok: true,
        state: { source: 'EXISTING', status: 'QUEUED', submitted: false },
      });
      f.hooks.loseRollback = true;
      const uncertain = await send(other);
      expect(uncertain.status).toBe(503);
      expect(await uncertain.json()).toMatchObject({
        ok: false,
        error: { code: 'UPSTREAM_UNAVAILABLE' },
      });
      expect(await f.counts()).toMatchObject({
        command_submission: 1,
        command_queue: 1,
        command_receipt: 0,
        authoritative_event: 0,
      });
    } finally {
      f.hooks.loseRollback = false;
      try {
        await handler?.stop();
      } finally {
        await f.runtime.consumer.stop();
      }
    }
  });
  it('blocks a new wage at the held head until the prior manual command is final', async () => {
    const f = await positiveFixture();
    const check = () =>
      f.database.transaction((tx) =>
        readNewIndustryWageCutoffFrom(tx, f.request.worldId, f.config.clock),
      );
    try {
      expect((await check()).head.worldVersion).toBe('0');
      expect(await f.call()).toMatchObject({ httpStatus: 202 });
      for (const tick of ['16000', '16010']) {
        f.server.simTime = tick;
        await expect(check()).rejects.toThrow(
          'INDUSTRY_OPERATING_WAGE_RUNTIME:MANUAL_QUEUE_BUSY',
        );
      }
      expect(await f.call()).toMatchObject({
        httpStatus: 200,
        body: { state: { status: 'QUEUED', source: 'EXISTING' } },
      });
      expect(await f.counts()).toMatchObject({
        command_submission: 1,
        command_queue: 1,
        command_receipt: 0,
        authoritative_event: 0,
      });
      f.runtime.consumer.startPreparation();
      expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
        status: 'PROCESSED',
        receipt: { outcome: 'COMMITTED' },
      });
      expect(await check()).toEqual({
        head: { worldVersion: '1', eventSequence: '1' },
        sim: '16010',
      });
      expect(await f.runtime.consumer.consumeOnce()).toEqual({
        status: 'IDLE',
      });
      expect(await f.counts()).toMatchObject({
        command_submission: 1,
        command_queue: 1,
        command_receipt: 1,
        authoritative_event: 1,
      });
    } finally {
      await f.runtime.consumer.stop();
    }
  });
  // TEST_ONLY queue shape at the intake cutoff. No publisher, economic result or
  // receipt is inferred from these two pre-existing test rows.
  async function queueAutomatic(
    f: Awaited<ReturnType<typeof positiveFixture>>,
    id: string,
    tick: string,
    version: string,
  ) {
    await f.admin(
      `insert into world_v2.command_submission(
        world_id,command_id,idempotency_key,command_type,schema_version,canonical_payload,
        payload_sha256,command_fingerprint,auth_subject,actor_id,country_id,office_id,
        expected_world_version,sim_time,correlation_id,submitted_at_real)
      values ($1,$2,$2,'TEST_ONLY_AUTOMATIC_DUE','command-v1','{}',$3,$4,$5,
        'ACTOR_TEST_ONLY_AUTOMATIC',$6,null,$8,$7,$2,'2026-01-01T00:00:00.000Z')`,
      [
        f.request.worldId,
        id,
        'sha256:' + sha('{}'),
        'sha256:' + sha(id),
        SUBJECT,
        f.request.countryId,
        tick,
        version,
      ],
    );
    await f.admin(
      `insert into world_v2.command_queue(world_id,command_id,authority_kind,available_at_sim_time)
       values($1,$2,'VERSIONED_AUTOMATIC',$3)`,
      [f.request.worldId, id, tick],
    );
  }

  // TEST_ONLY. Keep the original authenticated Captain path and sole Worker.
  // Only the clock owner and due publisher are fixtures. Reaching a WAGE
  // boundary here never issues a payment or claims a production receipt.
  it.each([false, true])(
    'drains accepted manual before WAGE (replace runtime: %s)',
    async (restart) => {
      const f = await positiveFixture('COUNTRY_70', false);
      const { worldId, commandId } = f.request;
      const scope = {
        worldId,
        workerId: 'WORKER_TEST_ONLY_POSITIVE_INTAKE',
        registrationRef: 'REG_TEST_ONLY_WAGE_ORDER',
        fencingToken: '1',
        checkInMs: 3000,
      };
      const at = f.config.clock.nowReal();
      const lease = parseWorldWriterLease({
        schemaVersion: 'world-writer-lease-v1',
        worldId,
        holderId: scope.workerId,
        fencingToken: scope.fencingToken,
        acquiredAtReal: at,
        renewedAtReal: at,
        expiresAtReal: new Date(Date.parse(at) + 60_000).toISOString(),
      });
      const advance = (
        s: ReturnType<typeof createSimulationScheduler>,
        ms: string,
      ) => advanceRunningSimulationScheduler(s, advanceClockInput(ms)).state;
      const wage = 'INDUSTRY_OPERATING_WAGE_DUE_V1';
      const plan = scheduleSimulationEvent(
        advance(startSimulationSeason(createSimulationScheduler()), '1600'),
        scheduleEventInput(
          scheduledEventId('WORK_TEST_ONLY'),
          wage,
          SimTime.fromTicks('16010'),
          'TEST_ONLY_FUTURE_WAGE',
          schedulerPriorityId('ORDER_PRIORITY_000'),
        ),
      );
      const checkpoint = (
        state: typeof plan,
        revision: string,
        observedAt: string,
      ) => {
        const schedulerBytes = serializeSimulationSchedulerState(state);
        return {
          startReceiptId: 'START_TEST_ONLY',
          revision,
          observedAt,
          schedulerBytes,
          schedulerSha256: sha(schedulerBytes),
          simTime: state.clock.simTime.toCanonicalValue(),
          factSha256: sha(revision + schedulerBytes),
        };
      };
      const before = checkpoint(plan, '1', at);
      const after = checkpoint(
        advance(plan, '1'),
        '2',
        new Date(Date.parse(at) + 1).toISOString(),
      );
      const queue = () =>
        createRegisteredManualQueueCheck({ worldId, database: f.database });
      const seen: string[] = [];
      let runtime = f.runtime,
        head = before;
      try {
        const first = queue();
        expect(await first(head)).toBe('CLEAR');
        expect(await f.call()).toMatchObject({
          httpStatus: 202,
          body: { ok: true, state: { status: 'QUEUED', source: 'NEW' } },
        });
        if (restart) {
          await runtime.consumer.stop();
          runtime = f.construct();
        }
        const checkManualQueue = restart ? queue() : first;
        const database = {
          async query<Row extends object>(
            sql: string,
            params: readonly unknown[],
          ) {
            if (sql.includes('read_season1_runtime_clock_checkpoint')) {
              seen.push('read:' + head.simTime);
            } else {
              expect(sql).toContain('advance_season1_runtime_clock');
              expect(params).toEqual([
                worldId,
                scope.registrationRef,
                before.revision,
                before.factSha256,
              ]);
              const result = await f.database.query(
                `select q.queue_state,q.attempt_count::text,r.outcome,r.sim_time::text,
            r.world_version_before::text,r.world_version_after::text from world_v2.command_queue q
            join world_v2.command_receipt r using(world_id,command_id) where q.world_id=$1 and q.command_id=$2`,
                [worldId, commandId],
              );
              expect(result.rows).toEqual([
                {
                  queue_state: 'FINALIZED',
                  attempt_count: '1',
                  outcome: 'COMMITTED',
                  sim_time: '16000',
                  world_version_before: '0',
                  world_version_after: '1',
                },
              ]);
              seen.push('advance');
              head = after;
              f.server.simTime = head.simTime;
            }
            return { rows: [{ s: head } as unknown as Row] };
          },
        };
        const clock = createRegisteredContinuousClockPort({
          ...scope,
          database,
          checkManualQueue,
          async stageDue({ head: checked, due }) {
            if (due.length === 0) {
              expect(checked).toEqual(before);
              seen.push('verify:CURRENT');
              return { state: 'CURRENT', checkInMs: scope.checkInMs };
            }
            expect(checked).toEqual(after);
            expect(due.map((e) => e.eventType)).toEqual([wage]);
            seen.push('WAGE');
            return { state: 'HOLD', checkInMs: scope.checkInMs };
          },
        });
        const abort = new AbortController();
        let turns = 0;
        const resident = createRegisteredResident({
          ...scope,
          idleMinMs: 1,
          idleMaxMs: 1,
          renewBeforeMs: 100,
          lease: {
            status: () => ({ ready: true, lastConfirmedLease: lease }),
            async renew() {
              throw Error('unexpected renewal');
            },
            async drain() {},
          },
          async observe() {
            if (++turns === 3) abort.abort();
            return {
              ...scope,
              revision: '1',
              observedAtReal: head.observedAt,
              mode: 'RUNNING',
              intake: 'ELIGIBLE',
              recovery: 'CLEAR',
              executionMode: 'CONTINUOUS',
            };
          },
          advanceAndStage: clock.advanceAndStage,
        });
        runtime.consumer.startPreparation();
        await resident.run({
          worldId,
          signal: abort.signal,
          ready: () => true,
          consumer: {
            async consumeOnce() {
              expect(resident.commandRecoveryRequired()).toBe(true);
              expect(head).toEqual(before);
              return runtime.consumer.consumeOnce();
            },
          },
          report(step) {
            expect(step).toMatchObject({
              status: 'PROCESSED',
              commandId,
              recoveryRequired: false,
            });
            expect(resident.commandRecoveryRequired()).toBe(true);
            seen.push('committed');
          },
        });
        expect(seen).toEqual([
          'read:16000',
          'verify:CURRENT',
          'committed',
          'read:16000',
          'advance',
          'read:16010',
          'WAGE',
        ]);
        expect(await f.counts()).toMatchObject({
          command_submission: 1,
          command_queue: 1,
          command_receipt: 1,
          authoritative_event: 1,
        });
      } finally {
        await runtime.consumer.stop();
      }
    },
  );

  it('holds an already bound automatic and manual pair at the original version', async () => {
    const f = await positiveFixture();
    try {
      expect((await f.call()).httpStatus).toBe(202);
      await queueAutomatic(f, 'COMMAND_TEST_ONLY_ALREADY_BOUND', '16010', '0');
      const check = createRegisteredManualQueueCheck({
        worldId: f.request.worldId,
        database: f.database,
      });
      expect(await check({ simTime: '16000' })).toBe('HOLD');
      expect(await check({ simTime: '16010' })).toBe('HOLD');
      expect(await f.counts()).toMatchObject({
        command_submission: 2,
        command_queue: 2,
        command_receipt: 0,
        authoritative_event: 0,
      });
    } finally {
      await f.runtime.consumer.stop();
    }
  });

  it.each([
    ['COMMAND_Z_TEST_ONLY_DUE', '16000'],
    ['COMMAND_A_TEST_ONLY_DUE', '15999'],
    ['COMMAND_AFTER_CLOCK_STEP', '16001'],
  ] as const)(
    'defers a distinct manual request behind automatic work on the same World head (%s)',
    async (id, tick) => {
      const f = await positiveFixture();
      try {
        await queueAutomatic(f, id, tick, '0');
        expect(await f.call()).toMatchObject({
          httpStatus: 409,
          body: {
            ok: false,
            error: { code: 'OFFICE_QUEUE_BUSY', retryable: false },
          },
        });
        expect(await f.counts()).toMatchObject({
          command_submission: 1,
          command_queue: 1,
          command_receipt: 0,
          authoritative_event: 0,
        });
        expect(
          (
            await f.admin(
              'select command_id,queue_state,attempt_count::text from world_v2.command_queue',
            )
          ).rows,
        ).toEqual([
          { command_id: id, queue_state: 'PENDING', attempt_count: '0' },
        ]);
      } finally {
        await f.runtime.consumer.stop();
      }
    },
  );
  it('preserves future work for a later version and the original manual receipt path', async () => {
    const f = await positiveFixture();
    try {
      await queueAutomatic(f, 'COMMAND_TEST_ONLY_FUTURE', '16001', '1');
      expect(await f.call()).toMatchObject({
        httpStatus: 202,
        body: { ok: true, state: { source: 'NEW', status: 'QUEUED' } },
      });
      const check = createRegisteredManualQueueCheck({
        worldId: f.request.worldId,
        database: f.database,
      });
      expect(await check({ simTime: '16000' })).toBe('DRAIN');
      expect(await check({ simTime: '16001' })).toBe('HOLD');
      f.server.simTime = '16001';
      expect(await f.call()).toMatchObject({
        httpStatus: 200,
        body: {
          ok: true,
          state: { source: 'EXISTING', status: 'QUEUED', submitted: false },
        },
      });
      expect(await f.counts()).toMatchObject({
        command_submission: 2,
        command_queue: 2,
        command_receipt: 0,
        authoritative_event: 0,
      });
    } finally {
      await f.runtime.consumer.stop();
    }
  });
  it('admits only the original manual decision while the same head is busy and never parks the second', async () => {
    const f = await positiveFixture();
    const another = {
      ...f.request,
      commandId: 'COMMAND_ANOTHER_OFFICE_DECISION',
      idempotencyKey: 'IDEM_ANOTHER_OFFICE_DECISION',
      payload: {
        ...(f.request.payload as object),
        amount: { amount: '1.25', unit: 'political_capital' },
      },
    };
    try {
      expect((await f.call()).httpStatus).toBe(202);
      for (const state of ['QUEUED', 'EXECUTING'] as const) {
        if (state === 'EXECUTING') {
          // Simulate a pause after the lease-bound claim, before economic work.
          await f.admin(
            `update world_v2.command_queue q set queue_state='CLAIMED',
            claimed_by=l.holder_id, claim_fencing_token=l.fencing_token,
            claimed_at_real=l.renewed_at_real, attempt_count=1
            from world_v2.world_writer_lease l
            where q.world_id=l.world_id and q.command_id=$1`,
            [f.request.commandId],
          );
        }
        const check = createRegisteredManualQueueCheck({
          worldId: f.request.worldId,
          database: f.database,
        });
        expect(await check({ simTime: '16000' })).toBe(
          state === 'EXECUTING' ? 'HOLD' : 'DRAIN',
        );
        expect(await f.call(another)).toMatchObject({
          httpStatus: 409,
          body: {
            ok: false,
            error: { code: 'OFFICE_QUEUE_BUSY', retryable: false },
          },
        });
        expect(await f.call()).toMatchObject({
          httpStatus: 200,
          body: {
            ok: true,
            state: { source: 'EXISTING', status: state, submitted: false },
          },
        });
        expect(await f.counts()).toMatchObject({
          command_submission: 1,
          command_queue: 1,
          command_receipt: 0,
          authoritative_event: 0,
        });
      }
      f.runtime.consumer.startPreparation();
      expect(await f.runtime.consumer.consumeOnce()).toMatchObject({
        status: 'PROCESSED',
        receipt: { outcome: 'COMMITTED', worldVersionAfter: '1' },
      });
      expect(await f.runtime.consumer.consumeOnce()).toEqual({
        status: 'IDLE',
      });
      expect(await f.call(another)).toMatchObject({
        httpStatus: 409,
        body: { ok: false, error: { code: 'VERSION_MISMATCH' } },
      });
      expect(await f.counts()).toMatchObject({
        command_submission: 1,
        command_queue: 1,
        command_receipt: 1,
        authoritative_event: 1,
      });
    } finally {
      await f.runtime.consumer.stop();
    }
  });
  it('does not turn an unconfirmed rollback into a definitive busy response', async () => {
    const f = await positiveFixture();
    try {
      expect((await f.call()).httpStatus).toBe(202);
      f.hooks.loseRollback = true;
      expect(
        await f.call({
          ...f.request,
          commandId: 'COMMAND_SECOND',
          idempotencyKey: 'IDEM_SECOND',
        }),
      ).toMatchObject({
        httpStatus: 503,
        body: { ok: false, error: { code: 'UPSTREAM_UNAVAILABLE' } },
      });
      expect(await f.counts()).toMatchObject({
        command_submission: 1,
        command_queue: 1,
        command_receipt: 0,
        authoritative_event: 0,
      });
    } finally {
      f.hooks.loseRollback = false;
      await f.runtime.consumer.stop();
    }
  });
  it('queue insert failure rolls back the actual command insert in the same transaction', async () => {
    const f = await positiveFixture();
    await f.db.exec('reset role');
    await f.db
      .exec(`create function g_test_only_queue_failure() returns trigger language plpgsql as $$begin raise exception 'TEST_ONLY_QUEUE_INSERT_FAILED';end;$$;
      create trigger g_test_only_queue_failure before insert on world_v2.command_queue for each row execute function g_test_only_queue_failure();`);
    expect(await f.call()).toMatchObject({
      httpStatus: 503,
      body: { ok: false, error: { code: 'UPSTREAM_UNAVAILABLE' } },
    });
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
      authoritative_event: 0,
    });
  });
  it('recovers a confirmed queued command after lost acknowledgement and runtime replacement', async () => {
    const f = await positiveFixture('COUNTRY_70', false);
    const { worldId, commandId, idempotencyKey } = f.request;
    const identity = { worldId, commandId, idempotencyKey };
    try {
      f.hooks.loseCommit = true;
      expect(await f.call()).toMatchObject({
        httpStatus: 503,
        body: {
          ok: false,
          error: { code: 'WRITE_OUTCOME_UNKNOWN', retryable: false },
        },
      });
    } finally {
      f.hooks.loseCommit = false;
      await f.runtime.consumer.stop();
    }

    // Verify durable admission before making any further call. Never replay an
    // unknown submission on the assumption that its transaction rolled back.
    const prior = await f.admin(
      'select command_fingerprint from world_v2.command_submission ' +
        'where world_id = $1 and command_id = $2 and idempotency_key = $3',
      [worldId, commandId, idempotencyKey],
    );
    expect(prior.rows).toEqual([
      { command_fingerprint: expect.stringMatching(/^sha256:[a-f0-9]{64}$/u) },
    ]);
    const fingerprint = (prior.rows[0] as { command_fingerprint: string })
      .command_fingerprint;
    const readFinal = () =>
      readAuthenticatedPostgresFinalCommandReceipt({
        executor: { query: ({ text, values }) => f.admin(text, [...values]) },
        identity,
        authSubject: parseSupabaseAuthSubject(SUBJECT),
      });
    expect(await readFinal()).toBeNull();
    expect(await f.counts()).toEqual({
      command_submission: 1,
      command_queue: 1,
      authoritative_event: 0,
      command_receipt: 0,
      financial_posting_batch: 0,
      inventory_posting: 0,
    });

    const runtime = f.construct();
    try {
      const service = createAuthenticatedOfficeCommandService({
        ...f.config,
        runtime,
      });
      const readExisting = () =>
        service.handle({
          authorization: 'Bearer ' + f.token(),
          request: f.envelope(f.request),
        });
      expect(await readExisting()).toMatchObject({
        httpStatus: 200,
        body: {
          ok: true,
          state: { status: 'QUEUED', source: 'EXISTING', submitted: false },
        },
      });
      runtime.consumer.startPreparation();
      expect(await runtime.consumer.consumeOnce()).toMatchObject({
        status: 'PROCESSED',
        receipt: { outcome: 'COMMITTED' },
      });
      const final = await readFinal();
      expect(final).toMatchObject({
        ...identity,
        commandFingerprint: fingerprint,
        outcome: 'COMMITTED',
        worldVersionBefore: '0',
        worldVersionAfter: '1',
      });
      expect(final?.eventIds).toHaveLength(1);
      expect(await readExisting()).toMatchObject({
        httpStatus: 200,
        body: {
          ok: true,
          state: { status: 'FINALIZED', source: 'EXISTING', submitted: false },
        },
      });
      expect(await readFinal()).toEqual(final);
      expect(await runtime.consumer.consumeOnce()).toEqual({ status: 'IDLE' });
      expect(await f.counts()).toEqual({
        command_submission: 1,
        command_queue: 1,
        authoritative_event: 1,
        command_receipt: 1,
        financial_posting_batch: 0,
        inventory_posting: 0,
      });
      for (const table of ['command_submission', 'command_queue']) {
        expect(
          f.queries.filter((q) =>
            q.sql.startsWith('insert into world_v2.' + table),
          ),
        ).toHaveLength(1);
      }
    } finally {
      await runtime.consumer.stop();
    }
  });
  it('lost actual local COMMIT acknowledgement reports UNKNOWN and never blindly replays writes', async () => {
    const f = await positiveFixture();
    f.hooks.loseCommit = true;
    expect(await f.call()).toMatchObject({
      httpStatus: 503,
      body: {
        ok: false,
        error: { code: 'WRITE_OUTCOME_UNKNOWN', retryable: false },
      },
    });
    expect(
      f.queries.filter((q) =>
        q.sql.startsWith('insert into world_v2.command_submission'),
      ),
    ).toHaveLength(1);
    expect(await f.counts()).toMatchObject({
      command_submission: 1,
      command_queue: 1,
    });
    f.hooks.loseCommit = false;
    expect(await f.call()).toMatchObject({
      httpStatus: 200,
      body: { ok: true, state: { source: 'EXISTING', submitted: false } },
    });
    expect(
      f.queries.filter((q) =>
        q.sql.startsWith('insert into world_v2.command_submission'),
      ),
    ).toHaveLength(1);
  });
  it('production environment is still rejected by the actual sole consumer construction', async () => {
    const f = await positiveFixture();
    expect(() =>
      createManualOfficeIntakeRuntime({
        intakePool: f.config.writerPool,
        workerDatabase: {} as SqlDatabase,
        worldId: f.request.worldId,
        workerId: 'WORKER_TEST_ONLY',
        clock: f.config.clock,
        environment: { ECONMIND_ENV: 'production' },
        sha256Hex: sha,
        readers: {},
      }),
    ).toThrow(/local\/CI only/u);
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
    });
  });
  it('real constructed consumer with no source still returns SOURCE_RUNTIME_UNAVAILABLE without lock/write privileges', async () => {
    const f = await positiveFixture();
    await f.admin(
      `revoke update on world_v2.command_submission,world_v2.world_head from ${INTAKE}`,
    );
    const runtime = f.construct({});
    const service = createAuthenticatedOfficeCommandService({
      ...f.config,
      runtime,
    });
    expect(
      await service.handle({
        authorization: `Bearer ${f.token()}`,
        request: f.envelope(f.request),
      }),
    ).toMatchObject({
      httpStatus: 503,
      body: { ok: false, error: { code: 'SOURCE_RUNTIME_UNAVAILABLE' } },
    });
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
    });
  });
  it('rollback acknowledgement loss after actual write cannot become a definite semantic rejection', async () => {
    const f = await positiveFixture();
    f.hooks.beforeSql = async (sql) => {
      if (sql.startsWith('insert into world_v2.command_queue'))
        throw new Error('TEST_ONLY_QUEUE_QUERY_FAILURE');
    };
    f.hooks.loseRollback = true;
    expect(await f.call()).toMatchObject({
      httpStatus: 503,
      body: {
        ok: false,
        error: { code: 'WRITE_OUTCOME_UNKNOWN', retryable: false },
      },
    });
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
    });
  });
  it('current manual revocation still denies an exact historical retry', async () => {
    const f = await positiveFixture();
    expect((await f.call()).body.ok).toBe(true);
    await f.admin(
      "update world_v2.current_commit_authorization set active=false where capability='CAPTAIN_CABINET'",
    );
    expect(await f.call()).toMatchObject({
      httpStatus: 403,
      body: { ok: false, error: { code: 'AUTHORIZATION_DENIED' } },
    });
    expect(await f.counts()).toMatchObject({
      command_submission: 1,
      command_queue: 1,
    });
  });
  it('consumer stopped during actual source preflight remains SOURCE_RUNTIME_UNAVAILABLE before writes', async () => {
    const f = await positiveFixture();
    f.sourceHooks.afterRead = async () => {
      await f.runtime.consumer.stop();
    };
    expect(await f.call()).toMatchObject({
      httpStatus: 503,
      body: { ok: false, error: { code: 'SOURCE_RUNTIME_UNAVAILABLE' } },
    });
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
    });
  });
  it('actual source event sequence must match the durable head', async () => {
    const f = await positiveFixture();
    await f.admin('update world_v2.world_head set event_sequence=1');
    expect(await f.call()).toMatchObject({
      httpStatus: 409,
      body: { ok: false, error: { code: 'VERSION_MISMATCH' } },
    });
    expect(await f.counts()).toMatchObject({
      command_submission: 0,
      command_queue: 0,
    });
  });
});
