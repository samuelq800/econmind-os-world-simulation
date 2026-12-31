// TEST_ONLY PG17. The harness owns a fresh loopback cluster and its teardown.
// Exercise the transaction boundary only. No wage issuance or synthetic receipt.
import { readFile } from 'node:fs/promises';
import { Client, Pool } from 'pg';
import { expect, it } from 'vitest';
import { assertV09PostgresTestEnvironment } from '../../scripts/v09-postgres-test-environment.mjs';
import { PostgresSqlDatabase } from '../../apps/world-worker/src/persistence/postgres-sql-database.js';
import { createPostwarIndustryIntakeAuthorizationPool } from '../../apps/world-worker/src/persistence/postwar-industry-intake-authorization.js';
import {
  readNewIndustryWageCutoffFrom,
  withNewIndustryWageCutoff,
} from '../../apps/world-worker/src/persistence/postwar-industry-wage-publication-cutoff.js';
import {
  createPostwarSocialPositionRuntimeDatabase,
  requirePostwarSocialSourceRevocationFence,
} from '../../apps/world-worker/src/persistence/postwar-social-position-runtime.js';
import type { SqlExecutor } from '../../apps/world-worker/src/persistence/sql-database.js';
import { captainTestOnlyCommand } from '../support/g-dispatch-captain-test-only-fixture.js';

const name = 'econmind_v09_wage_handoff_test';
const workerRole = 'wage_test_worker';
const intakeRole = 'wage_test_intake';
const exclusive =
  'select world_id from world_v2.world_head where world_id=$1 for update nowait';

function singlePool(
  connectionString: string,
  role: typeof workerRole | typeof intakeRole,
) {
  const options = {
    connectionString,
    max: 1,
    connectionTimeoutMillis: 3000,
    statement_timeout: 3000,
    async onConnect(client: Client) {
      await client.query('set session authorization ' + role);
      const result = await client.query(
        'select current_user as role, session_user as login',
      );
      expect(result.rows).toEqual([{ role, login: role }]);
    },
  };
  return new Pool(options);
}

async function install(admin: Client, worldId: string) {
  const fresh = await admin.query(
    `select current_database()=$1 and host(inet_server_addr()) in ('127.0.0.1','::1')
       and current_setting('server_version_num')::int between 170000 and 179999
       and to_regnamespace('world_v2') is null
       and not exists (select from pg_class where relnamespace='public'::regnamespace)
       and not exists (select from pg_roles where rolname='world_v2_revocation_fence_owner')
       as safe`,
    [name],
  );
  expect(fresh.rows).toEqual([{ safe: true }]);
  const apply = async (file: string) =>
    admin.query(
      await readFile(
        new URL('../../database/' + file, import.meta.url),
        'utf8',
      ),
    );
  for (const file of [
    '0001_world_v2_namespace.sql',
    '0002_world_v2_command_event_ledger.sql',
    '0003_world_v2_command_receipts_outbox.sql',
  ])
    await apply('migrations/artifacts/' + file);
  await admin.query('insert into world_v2.world_head(world_id) values ($1)', [
    worldId,
  ]);
  await admin.query(`
    create role world_v2_social_source_reader nologin;
    create role world_v2_social_source_owner nologin;
    create role world_v2_social_source_publisher nologin;
    create role ${workerRole} nologin noinherit;
    create role ${intakeRole} nologin noinherit;
    grant world_v2_social_source_reader to ${workerRole};
    grant usage on schema world_v2 to ${workerRole}, ${intakeRole}, world_v2_social_source_reader;
    grant select, update(world_version) on world_v2.world_head to ${workerRole}, ${intakeRole};
    grant select on world_v2.command_submission,world_v2.command_queue to ${workerRole};
  `);
  await apply('proposals/postwar-source-revocation-fence.sql');
}

it.skipIf(process.env.WORLD_WAGE_HANDOFF_NATIVE === undefined)(
  'PG17 transfers the head lock into a fresh fenced RR Worker and observes a competing manual commit',
  async () => {
    expect(process.env.WORLD_WAGE_HANDOFF_NATIVE).toBe('1');
    const { connectionString } = assertV09PostgresTestEnvironment();
    expect(new URL(connectionString).pathname).toBe('/' + name);
    const command = captainTestOnlyCommand();
    const { worldId } = command;
    const clock = {
      nowReal: () => command.submittedAtReal,
      simTime: async () => command.simTime.toCanonicalValue(),
    };
    const admin = new Client({
      connectionString,
      connectionTimeoutMillis: 3000,
      statement_timeout: 5000,
    });
    const worker = singlePool(connectionString, workerRole);
    const intake = singlePool(connectionString, intakeRole);
    try {
      await admin.connect();
      await install(admin, worldId);
      const database = createPostwarSocialPositionRuntimeDatabase(
        new PostgresSqlDatabase(worker),
        { workerRole },
      );
      requirePostwarSocialSourceRevocationFence(database, worldId);
      const intakePool = createPostwarIndustryIntakeAuthorizationPool(intake);
      expect(
        (
          await intake.query(`select current_user as role,
          has_table_privilege(current_user,'world_v2.command_queue','SELECT') as queue_read,
          has_table_privilege(current_user,'world_v2.command_submission','SELECT') as submissions_read`)
        ).rows,
      ).toEqual([
        { role: intakeRole, queue_read: false, submissions_read: false },
      ]);
      const input = { worldId, clock, database, intakePool };
      let prepared: SqlExecutor | undefined;
      let publishes = 0;
      const attempt = () =>
        withNewIndustryWageCutoff(
          input,
          async (tx, at) => {
            // The intake lock must cover the already established RR snapshot,
            // before the Worker obtains its own lock in the cutoff helper.
            await expect(
              admin.query(exclusive, [worldId]),
            ).rejects.toMatchObject({ code: '55P03' });
            prepared = tx;
            expect(at).toBe(command.submittedAtReal);
            expect(
              (
                await tx.query(
                  "select current_user as role, current_setting('transaction_isolation') as isolation",
                )
              ).rows,
            ).toEqual([{ role: workerRole, isolation: 'repeatable read' }]);
          },
          async (tx, cutoff) => {
            publishes++;
            expect(tx).toBe(prepared);
            // The sole intake connection must already be free. Its own FOR UPDATE
            // fails only while another session still holds the head.
            const contender = await intake.connect();
            try {
              await expect(
                contender.query(exclusive, [worldId]),
              ).rejects.toMatchObject({ code: '55P03' });
            } finally {
              contender.release();
            }
            await expect(
              admin.query(
                'select world_id from world_v2.postwar_source_revocation_fence where world_id=$1 for update nowait',
                [worldId],
              ),
            ).rejects.toMatchObject({ code: '55P03' });
            return cutoff;
          },
        );
      const rolledBack = (reason: string) => ({
        outcome: 'ROLLED_BACK',
        cause: { message: 'INDUSTRY_OPERATING_WAGE_RUNTIME:' + reason },
      });

      await expect(
        database.transaction((tx) =>
          readNewIndustryWageCutoffFrom(tx, worldId, clock),
        ),
      ).rejects.toMatchObject(rolledBack('MANUAL_QUEUE_CUTOFF_UNCONFIRMED'));
      expect(await attempt()).toEqual({
        head: { worldVersion: '0', eventSequence: '0' },
        sim: '16000',
        at: command.submittedAtReal,
      });
      expect((await intake.query(exclusive, [worldId])).rowCount).toBe(1);
      expect(publishes).toBe(1);

      // One competing session takes the actual intake lock, then commits only
      // a canonical TEST_ONLY manual submission and queue row at unchanged v0.
      await admin.query('begin isolation level read committed');
      expect((await admin.query(exclusive, [worldId])).rowCount).toBe(1);
      await expect(attempt()).rejects.toMatchObject({ code: '55P03' });
      expect(publishes).toBe(1);
      await admin.query(
        `insert into world_v2.command_submission(
           world_id,command_id,idempotency_key,command_type,schema_version,canonical_payload,payload_sha256,
           command_fingerprint,auth_subject,actor_id,country_id,office_id,expected_world_version,sim_time,correlation_id,submitted_at_real)
         values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
        [
          worldId,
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
      await admin.query(
        `insert into world_v2.command_queue(world_id,command_id,authority_kind,available_at_sim_time)
          values($1,$2,'DISCRETIONARY_USER',$3)`,
        [worldId, command.commandId, command.simTime.toCanonicalValue()],
      );
      await admin.query('commit');
      await expect(attempt()).rejects.toMatchObject(
        rolledBack('MANUAL_QUEUE_BUSY'),
      );
      expect(publishes).toBe(1);
      expect((await intake.query(exclusive, [worldId])).rowCount).toBe(1);
      expect(
        (
          await admin.query(
            'select command_id,queue_state from world_v2.command_queue',
          )
        ).rows,
      ).toEqual([{ command_id: command.commandId, queue_state: 'PENDING' }]);
      expect(
        (await admin.query('select 1 from world_v2.command_receipt')).rowCount,
      ).toBe(0);
    } finally {
      await Promise.all([admin.end(), worker.end(), intake.end()]);
    }
  },
  30000,
);
