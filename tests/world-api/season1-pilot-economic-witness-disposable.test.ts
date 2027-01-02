/** Isolated PGlite business proof ONLY; no real administrator authorization. */
import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import {
  createWorldWriterCommitAssertion,
  parseWorldWriterLease,
  parseCanonicalCommand,
  parseAuthoritativeEvent,
  createAuthoritativeTransition,
  createFinalCommandReceipt,
  SimTime,
  canonicalSerialize,
  countryId as parseCountry,
  officeId as parseOffice,
  type OfficeDecisionResult,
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
import { officePrivateReadProjectionScopeKey } from '../../apps/world-worker/src/projections/current-authorization-entitlement-publisher.js';
import { createSupabaseJwksSignatureVerifier } from '../../apps/world-api/src/integration/supabase-jwks-signature-verifier.js';
import { parseSupabaseAuthSubject } from '../../apps/world-api/src/integration/identity.js';
import {
  createSeason1PilotEconomicWitnessCandidate,
  verifyHeldSeason1PilotWitness,
} from '../../apps/world-api/src/integration/season1-pilot-economic-witness.js';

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

it('TEST_ONLY committed Rhea event, actual posting counts, published projection and separate signed witness identity agree in read-only transaction', async () => {
  const f = await positiveFixture('COUNTRY_70', false);
  const { worldId, commandId } = f.request;
  const scope = officePrivateReadProjectionScopeKey({
    countryId: parseCountry('COUNTRY_70'),
    officeId: parseOffice('CAPTAIN'),
  });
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
    const actualCounts = await f.counts();
    expect(actualCounts).toMatchObject({
      command_submission: 1,
      command_queue: 1,
      command_receipt: 1,
      authoritative_event: 1,
      financial_posting_batch: 0,
      inventory_posting: 0,
    });
    async function getHeld() {
      await f.db.exec('reset role');
      await f.db.exec('begin isolation level repeatable read read only');
      try {
        const data = await f.db.query<{
          s: Readonly<{
            actor_id: string;
            auth_subject: string;
            command_id: string;
            command_type: string;
            correlation_id: string;
            country_id: string;
            expected_world_version: string | null;
            idempotency_key: string | null;
            office_id: string | null;
            canonical_payload: string;
            schema_version: string;
            sim_time: string;
            submitted_at_real: string;
            world_id: string;
            command_fingerprint: string;
            payload_sha256: string;
          }>;
          r: Readonly<
            Record<string, unknown> & {
              world_version_before: string;
              world_version_after: string;
              sim_time: string;
              recorded_at_real: string;
            }
          >;
          e: Readonly<{
            schema_version: string;
            event_id: string;
            event_type: string;
            world_id: string;
            causation_command_id: string;
            correlation_id: string;
            world_version: string;
            event_sequence: string;
            sim_time: string;
            recorded_at_real: string;
            corrects_event_id: string | null;
            canonical_payload: string;
            event_fingerprint: string;
            payload_sha256: string;
          }>;
          world_version: string;
          event_sequence: string;
          projection: OfficeDecisionResult;
          q: string;
          a: string;
          n: string;
          fp: string;
          ip: string;
        }>(
          `select
          to_jsonb(s)||jsonb_build_object('sim_time',s.sim_time::text,'expected_world_version',s.expected_world_version::text) as s,
          to_jsonb(r)||jsonb_build_object('sim_time',r.sim_time::text,'world_version_before',r.world_version_before::text,'world_version_after',r.world_version_after::text) as r,
          to_jsonb(e)||jsonb_build_object('sim_time',e.sim_time::text,'world_version',e.world_version::text,'event_sequence',e.event_sequence::text) as e,
          h.world_version::text,h.event_sequence::text,
          p.payload->'decisionResult' as projection,
          (select count(*)::text from world_v2.command_queue q where q.world_id=s.world_id and q.command_id=s.command_id and q.queue_state='FINALIZED' and q.authority_kind='DISCRETIONARY_USER') q,
          (select count(*)::text from world_v2.authoritative_commit_authorization a where a.world_id=s.world_id and a.command_id=s.command_id and a.auth_subject=s.auth_subject and a.actor_id=s.actor_id and a.country_id=s.country_id and a.office_id=s.office_id and a.authority_kind='DISCRETIONARY_USER') a,
          (select count(*)::text from world_v2.authoritative_event a where a.world_id=s.world_id and a.causation_command_id=s.command_id) n,
          (select count(*)::text from world_v2.financial_posting_batch b where b.world_id=s.world_id and b.causation_command_id=s.command_id) fp,
          (select count(*)::text from world_v2.inventory_posting b where b.world_id=s.world_id and b.causation_command_id=s.command_id) ip
          from world_v2.command_submission s join world_v2.command_receipt r using(world_id,command_id)
          join world_v2.authoritative_event e on e.world_id=s.world_id and e.causation_command_id=s.command_id
          join world_v2.world_head h on h.world_id=s.world_id
          join world_v2.read_projection p on p.world_id=s.world_id and p.classification='OFFICE_PRIVATE' and p.scope_key=$3 and p.world_version=h.world_version and p.event_sequence=h.event_sequence
          where s.world_id=$1 and s.command_id=$2 and s.country_id='COUNTRY_70' and s.office_id='CAPTAIN' limit 2`,
          [worldId, commandId, scope],
        );
        expect(data.rows).toHaveLength(1);
        const row = data.rows[0]!,
          { s, r, e } = row;
        const command = parseCanonicalCommand(
          {
            actorId: s.actor_id,
            authSubject: s.auth_subject,
            commandId: s.command_id,
            commandType: s.command_type,
            correlationId: s.correlation_id,
            countryId: s.country_id,
            expectedWorldVersion: s.expected_world_version,
            idempotencyKey: s.idempotency_key,
            officeId: s.office_id,
            payload: JSON.parse(s.canonical_payload),
            schemaVersion: s.schema_version,
            simTime: s.sim_time,
            submittedAtReal: new Date(s.submitted_at_real).toISOString(),
            worldId: s.world_id,
          },
          sha,
        );
        expect(command.fingerprint).toBe(s.command_fingerprint);
        expect(command.payloadHash).toBe(s.payload_sha256);
        const event = parseAuthoritativeEvent(
          {
            schemaVersion: e.schema_version,
            eventId: e.event_id,
            eventType: e.event_type,
            worldId: e.world_id,
            causationCommandId: e.causation_command_id,
            correlationId: e.correlation_id,
            worldVersion: e.world_version,
            sequence: e.event_sequence,
            simTime: e.sim_time,
            recordedAtReal: new Date(e.recorded_at_real).toISOString(),
            correctsEventId: e.corrects_event_id,
            payload: JSON.parse(e.canonical_payload),
          },
          sha,
        );
        expect(event.fingerprint).toBe(e.event_fingerprint);
        expect(event.payloadHash).toBe(e.payload_sha256);
        const transition = createAuthoritativeTransition({
          command,
          events: [event],
          worldVersionBefore: r.world_version_before,
          worldVersionAfter: r.world_version_after,
        });
        const receipt = createFinalCommandReceipt({
          command,
          transition,
          outcome: 'COMMITTED',
          reasonCode: null,
          simTime: SimTime.fromTicks(r.sim_time),
          recordedAtReal: new Date(r.recorded_at_real).toISOString(),
        });
        expect(r).toMatchObject({
          world_id: receipt.worldId,
          command_id: receipt.commandId,
          command_fingerprint: receipt.commandFingerprint,
          idempotency_key: receipt.idempotencyKey,
          outcome: receipt.outcome,
          reason_code: receipt.reasonCode,
          transition_id: receipt.transitionId,
          schema_version: receipt.schemaVersion,
          event_ids: receipt.eventIds,
        });
        return {
          command,
          transition,
          receipt,
          committedQueueRows: Number(row.q),
          committedAuthorityRows: Number(row.a),
          totalCommandEvents: Number(row.n),
          financialPostingCount: Number(row.fp),
          inventoryPostingCount: Number(row.ip),
          head: {
            worldVersion: row.world_version,
            eventSequence: row.event_sequence,
          },
          projection: row.projection,
        };
      } finally {
        await f.db.exec('rollback');
      }
    }
    const jwtToken = 'Bearer ' + f.token(witness);
    let captured: Awaited<ReturnType<typeof getHeld>> | undefined;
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
      currentExactWitnessApproval: async (p) =>
        canonicalSerialize(p) === canonicalSerialize(approvedPin),
      readIndependentHeldPilot: async () => (captured = await getHeld()),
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
    expect(checked).toMatchObject({
      status: 'OBSERVED',
      result: {
        worldId,
        commandId,
        commandFingerprint: approvedPin.commandFingerprint,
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
    expect(captured).toBeDefined();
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
}, 120000);
