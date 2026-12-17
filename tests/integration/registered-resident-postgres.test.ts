/** Opt-in private PG regression. Test-only staged transfer; no Office, lease
 * renewal, continuous control registration, due producer, or production claim.
 * Invoke scripts/test-registered-resident.sh after building the three packages. */
import { fork } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFile, realpath, stat, writeFile } from 'node:fs/promises';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import path from 'node:path';
import { Client, Pool } from 'pg';
import { expect, it } from 'vitest';
import { PostgresSqlDatabase } from '../../apps/world-worker/src/persistence/postgres-sql-database.js';
import { snapshotStorageFixtureSql } from '../support/snapshot-storage-fixture.js';
import { createV10TwoCountryTestFixture } from '../support/v10-two-country-fixture.js';
import {
  CURRENT_REPLAY_BINDING,
  OPENING_SEED_SCHEMA_VERSION,
  OPENING_SOURCE_SCHEMA_VERSION,
  createOpeningSeed,
  createOpeningSource,
  createInventoryAccount,
  createFinancialAccount,
  openingSeedId,
  openingSourceId,
  worldId,
  Quantity,
} from '@econmind/core';
import { WorldOpeningSeedStore } from '../../apps/world-worker/src/persistence/opening-seed-store.js';
import { DurableV08LedgerLineageReader } from '../../apps/world-worker/src/persistence/durable-v08-ledger-lineage-reader.js';
const root = path.resolve(import.meta.dirname, '../..');
const fixture = createV10TwoCountryTestFixture();
const actors = fixture.officeActors;
type Seat = keyof typeof actors;
const secret = randomBytes(32);
const issuer = 'https://staged.local.test';
const schemaVersion = 'world-staged-transfer-v1';
const route = '/local/v1/staged-narrow-transfer';
const sha256Hex = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const socket = process.env.TEST_ONLY_RESIDENT_SOCKET;
const checkOnly = process.env.TEST_ONLY_RESIDENT_CHECK === 'host';
const name = checkOnly
  ? 'host preparation only, no commands'
  : 'compiled CLI retains one Worker over independently empty queue and two unique FINALs';
it.skipIf(!socket)(
  name,
  async () => {
    const tmp = await realpath(socket!);
    expect(tmp).toMatch(/^\/tmp\/world-resident\.[A-Za-z0-9]{8}$/);
    const dir = await stat(tmp);
    expect(dir.mode & 0o777).toBe(0o700);
    expect(dir.uid).toBe(process.getuid!());
    expect(process.env.ECONMIND_ENV).toBe('local');
    for (const variable of [
      'DATABASE_URL',
      'WORLD_DATABASE_URL',
      'V09_TEST_DATABASE_URL',
      'PGHOST',
      'PGDATABASE',
      'PGUSER',
      'PGPASSWORD',
    ]) {
      expect(process.env[variable] === undefined).toBe(true);
    }
    const params = {
      host: tmp,
      port: 5432,
      user: 'postgres',
      database: 'econmind_v09_resident',
      connectionTimeoutMillis: 1500,
      statement_timeout: 5000,
    };
    const admin = new Client({ ...params, database: 'postgres' });
    await admin.connect();
    let gen: string;
    try {
      const x = (
        await admin.query(
          "select current_setting('listen_addresses') as listen,current_setting('unix_socket_directories') as socket,current_setting('data_directory') as dir, current_setting('server_version_num') as pg,inet_server_addr() is null as local,system_identifier::text as generation from pg_control_system()",
        )
      ).rows[0];
      expect(x).toMatchObject({
        listen: '',
        socket: tmp,
        dir: tmp + '/data',
        pg: '160015',
        local: true,
      });
      gen = x.generation;
      await admin.query(
        'create database econmind_v09_resident template template0',
      );
    } finally {
      await admin.end();
    }
    const world = 'WORLD_STAGED_HTTP_244',
      ordinal = 244,
      simTicks = '10000';
    const pool = new Pool({ ...params, max: 4 });
    const db = new PostgresSqlDatabase(pool);
    const reader = new Client({ ...params, user: 'resident_test_observer' });
    let leg = 'A';
    let real: string;
    let running: { origin: string };
    const token = (seat: Seat) => {
      const seconds = Math.floor(Date.parse(real) / 1000);
      const data = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: actors[seat].principal.authSubject, iss: issuer, aud: 'authenticated', iat: seconds - 1, exp: seconds + 3600 })).toString('base64url')}`;
      return `${data}.${createHmac('sha256', secret).update(data).digest('base64url')}`;
    };
    function body(
      action: string,
      seat: Seat = 'sellerTrade',
      extra: Record<string, unknown> = {},
    ) {
      return {
        schemaVersion,
        action,
        worldId: world,
        commandId: 'COMMAND_P4_' + leg,
        idempotencyKey: 'KEY_P4_' + leg,
        countryId: actors[seat].membership.countryId,
        officeId: actors[seat].officeId,
        ...extra,
      };
    }
    function intent() {
      const source = fixture.inventoryAccounts.sellerAvailable;
      return {
        expectedWorldVersion: leg === 'B' ? '1' : '0',
        buyerCountryId: fixture.countries.buyer,
        quantity: { amount: '2', unit: source.unit },
        price: { amount: '3', currency: 'GCU', perUnit: source.unit },
        assetSource: {
          batchId: source.batchId,
          physicalLocationId: source.physicalLocationId,
          titleHolderId: source.titleHolderId,
          riskBearerId: source.riskBearerId,
          economicRecognitionId: source.economicRecognitionId,
        },
        expiresAtReal: new Date(Date.parse(real) + 600_000).toISOString(),
      };
    }
    async function call(
      request: object,
      seat: Seat = 'sellerTrade',
      bearer = token(seat),
    ) {
      const response = await fetch(`${running.origin}${route}`, {
        signal: AbortSignal.timeout(4000),
        redirect: 'error',
        method: 'POST',
        headers: {
          authorization: `Bearer ${bearer}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(request),
      });
      return {
        http: response.status,
        json: (await response.json()) as {
          ok: boolean;
          state?: Record<string, unknown>;
          error?: { code: string };
        },
      };
    }
    async function register() {
      const request = body('REGISTER', 'sellerTrade', { intent: intent() });
      const result = await call(request);
      expect(result.http).toBe(200);
      expect(result.json.state?.status).toBe('PENDING_APPROVAL_OR_ENQUEUE');
      const inspected = await call(body('INSPECT'));
      return {
        request,
        fingerprint: inspected.json.state?.commandFingerprint as string,
      };
    }
    async function sign(fingerprint: string, finance = true) {
      for (const [action, seat] of [
        ['SIGN_SELLER', 'sellerTrade'],
        ['SIGN_BUYER_TRADE', 'buyerTrade'],
        ...(finance ? [['SIGN_BUYER_FINANCE', 'buyerFinance']] : []),
      ] as [string, Seat][]) {
        const inspected = await call(body('INSPECT', seat), seat);
        expect(inspected.json.state).toMatchObject({
          status: 'INTENT',
          commandFingerprint: fingerprint,
        });
        expect(
          (
            await call(
              body(action, seat, { commandFingerprint: fingerprint }),
              seat,
            )
          ).json.state?.status,
        ).toBe('SIGNATURE_RECORDED');
      }
    }
    async function counts() {
      return (
        await db.query(
          `select
      (select count(*)::int from world_v2.command_submission where world_id=$1) commands,
      (select count(*)::int from world_v2.narrow_transfer_approval_signature where world_id=$1) signatures,
      (select count(*)::int from world_v2.narrow_transfer_approval_reference where world_id=$1) refs,
      (select count(*)::int from world_v2.command_queue where world_id=$1) queues,
      (select count(*)::int from world_v2.command_receipt where world_id=$1) receipts,
      (select count(*)::int from world_v2.authoritative_event where world_id=$1) events,
      world_version::text as version from world_v2.world_head where world_id=$1`,
          [world],
        )
      ).rows[0];
    }
    async function enqueue() {
      const { fingerprint } = await register();
      await sign(fingerprint);
      const reference = (
        await call(
          body('BIND_REFERENCE', 'buyerFinance', {
            commandFingerprint: fingerprint,
          }),
          'buyerFinance',
        )
      ).json.state?.approvalRef;
      expect(
        (
          await call(
            body('ENQUEUE', 'sellerTrade', {
              commandFingerprint: fingerprint,
              approvalRef: reference,
            }),
          )
        ).json.state?.status,
      ).toBe('QUEUED');
    }
    async function bootstrap(amount = '4') {
      // Fresh disposable test dataset, not conversion/adoption of the V10
      // TEST_FIXTURE source into production provenance. Reuses only test numbers.
      const source = createOpeningSource(
        {
          schemaVersion: OPENING_SOURCE_SCHEMA_VERSION,
          sourceId: openingSourceId(`SOURCE_HTTP_NONPRODUCTION_${ordinal}`),
          sourceKind: 'AUTHORITATIVE_DATASET',
          locator: 'dataset://test-only/http-reservation',
          sourceVersion: 'TEST_ONLY_NOT_OFFICIAL',
          payload: {
            testOnly: true,
            productionFallback: false,
            numericalFixture: fixture.fixtureVersion,
          },
        },
        sha256Hex,
      );
      const seed = createOpeningSeed(
        {
          schemaVersion: OPENING_SEED_SCHEMA_VERSION,
          seedId: openingSeedId(`SEED_HTTP_NONPRODUCTION_${ordinal}`),
          worldId: worldId(world),
          openingWorldVersion: '0',
          replayBinding: CURRENT_REPLAY_BINDING,
          sources: [source],
          inventoryEntries: fixture.openingSeed.inventoryEntries.map(
            (entry) => ({
              ...entry,
              sourceId: source.sourceId,
              account: createInventoryAccount({
                ...entry.account,
                worldId: worldId(world),
              }),
              quantity: Quantity.from(amount, entry.quantity.unit),
            }),
          ),
          financialBatches: fixture.openingSeed.financialBatches.map(
            (batch) => ({
              ...batch,
              sourceId: source.sourceId,
              legs: batch.legs.map((leg) => ({
                ...leg,
                account: createFinancialAccount({
                  ...leg.account,
                  worldId: worldId(world),
                }),
              })),
            }),
          ),
        },
        sha256Hex,
      );
      await new WorldOpeningSeedStore({ database: db, sha256Hex }).bootstrap({
        seed,
        bootstrappedAtReal: real,
      });
    }
    const workerId = 'WORKER_HTTP_RESERVATION';
    const trace = (kind: string, data: object) =>
      console.log(
        'OBS ' +
          JSON.stringify({
            kind,
            pid: process.pid,
            at: new Date().toISOString(),
            ...data,
          }),
      );
    const observe = async (kind: string) => {
      await reader.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      try {
        const {
          rows: [h],
        } = await reader.query(
          `
        SELECT session_user::text as login,pg_backend_pid() AS reader_pid,current_setting('transaction_read_only') AS read_only,
        clock_timestamp() AS db_utc,h.world_version::text AS v, h.event_sequence::text AS e,
        l.holder_id AS holder, l.fencing_token::text AS generation, l.lease_expires_at_real > clock_timestamp() AS live,
        (SELECT count(*)::int FROM world_v2.command_queue WHERE world_id=$1 AND queue_state='PENDING') AS pending,
        (SELECT count(*)::int FROM world_v2.command_queue WHERE world_id=$1 AND queue_state='CLAIMED') AS claimed,
        (SELECT count(*)::int FROM world_v2.command_queue WHERE world_id=$1 AND queue_state='FINALIZED') AS finalized,
        (SELECT count(*)::int FROM world_v2.command_receipt WHERE world_id=$1) AS receipts,
        (SELECT count(*)::int FROM world_v2.authoritative_event WHERE world_id=$1) AS events,
        (SELECT count(*)::int FROM world_v2.inventory_posting WHERE world_id=$1) AS inventory,
        (SELECT count(*)::int FROM world_v2.notification_outbox WHERE world_id=$1) AS outbox
        FROM world_v2.world_head h JOIN world_v2.world_writer_lease l USING(world_id)
        WHERE h.world_id=$1`,
          [world],
        );
        const { rows } = await reader.query(
          `SELECT q.command_id AS id,s.idempotency_key AS key, s.expected_world_version::text AS expected,
        q.queue_state AS q, q.attempt_count::text AS attempts, q.available_at_sim_time<=$2::bigint AS due,
        q.available_at_sim_time::text AS ticks, r.outcome AS result,
        (SELECT count(*)::int FROM world_v2.authoritative_event a WHERE a.world_id=q.world_id AND a.causation_command_id=q.command_id) AS original_events,
        (SELECT count(*)::int FROM world_v2.command_receipt a WHERE a.world_id=q.world_id AND a.command_id=q.command_id AND a.idempotency_key=s.idempotency_key AND a.command_fingerprint=s.command_fingerprint) AS bound_final,r.world_version_after::text AS after, to_jsonb(r)::text AS receipt
        FROM world_v2.command_queue q JOIN world_v2.command_submission s USING(world_id,command_id)
        LEFT JOIN world_v2.command_receipt r USING(world_id,command_id) WHERE world_id=$1 ORDER BY q.command_id`,
          [world, simTicks],
        );
        const compact = rows.map(({ receipt, ...row }) => ({
          ...row,
          receiptSHA256: receipt ? sha256Hex(receipt) : null,
        }));
        trace(kind, { world, ...h, rows: compact });
        expect(h).toMatchObject({
          login: 'resident_test_observer',
          read_only: 'on',
          holder: workerId,
          live: true,
          generation: '1',
        });
        return { h, rows: compact };
      } finally {
        await reader.query('ROLLBACK');
      }
    };
    type EventData = {
      kind?: string;
      event?: string;
      pid?: number;
      mode?: string;
      status?: string;
      commandId?: string;
      origin?: string;
      held?: boolean;
      entry?: string;
      gate?: boolean;
    };
    const events: EventData[] = [];
    let child: ReturnType<typeof fork> | undefined,
      exitCode: number | null | undefined,
      exited: Promise<void> | undefined;
    const sleep = (n: number) => new Promise<void>((r) => setTimeout(r, n));
    async function waitUntil(reason: string, p: () => boolean) {
      const until = Date.now() + 5500;
      while (!p()) {
        if (exitCode !== undefined)
          throw Error('unexpected child exit: ' + reason);
        if (Date.now() > until) throw Error('timeout: ' + reason);
        await sleep(5);
      }
    }
    async function waitConsumed(id: string) {
      await waitUntil('Worker ' + id, () =>
        events.some(
          (x) =>
            x.kind === 'STEP' && x.commandId === id && x.status === 'PROCESSED',
        ),
      );
      const k = events.findIndex(
        (x) => x.kind === 'STEP' && x.commandId === id,
      );
      expect(events[k]).toMatchObject({
        source: 'NEW_FINAL',
        outcome: 'COMMITTED',
        gate: false,
      });
      await waitUntil(
        'IDLE after ' + id,
        () =>
          events
            .slice(k + 1)
            .filter((x) => x.kind === 'STEP' && x.status === 'IDLE').length >=
          3,
      );
    }
    const send = async () => {
      const was = leg;
      trace('INTENT_BEGIN', { leg: was, world });
      await enqueue();
      trace('ENQUEUE_ACK', { leg: was, world, status: 'QUEUED' });
    };
    const finalRead = async (legName: string) => {
      leg = legName;
      const result = await call(body('READ'));
      trace('FINAL_HTTP', {
        leg,
        http: result.http,
        status: result.json.state?.status,
      });
      expect(result.http).toBe(200);
      expect(result.json.state?.status).toBe('FINAL');
    };
    try {
      const generation = await db.query<{ gen: string; wp: number }>(
        'select system_identifier::text as gen,pg_backend_pid() as wp from pg_control_system()',
      );
      const wp = generation.rows[0]!.wp;
      expect(generation.rows[0]!.gen).toBe(gen);
      const manifest = JSON.parse(
        await readFile(
          path.join(root, 'database/migrations/manifest.json'),
          'utf8',
        ),
      ) as { migrations: { path: string }[] };
      await pool.query(snapshotStorageFixtureSql);
      for (const m of manifest.migrations)
        await pool.query(await readFile(path.join(root, m.path), 'utf8'));
      await pool.query(`create role resident_test_observer login nosuperuser nobypassrls nocreatedb nocreaterole noreplication;
    alter role resident_test_observer set default_transaction_read_only=on;
    grant usage on schema world_v2 to resident_test_observer;
    grant select on world_v2.world_head,world_v2.world_writer_lease,world_v2.command_queue,world_v2.command_submission,world_v2.command_receipt,world_v2.authoritative_event,world_v2.inventory_posting,world_v2.notification_outbox to resident_test_observer;`);
      await reader.connect();
      const rp = (await reader.query('select pg_backend_pid() as pid')).rows[0]
        .pid;
      expect(wp).not.toBe(rp);
      real = new Date().toISOString();
      await db.query('insert into world_v2.world_head (world_id) values ($1)', [
        world,
      ]);
      for (const actor of Object.values(actors))
        await db.query(
          `insert into world_v2.current_commit_authorization (world_id, auth_subject, country_id, office_id, capability, team_id, authorization_version, active, refreshed_at_real)
       values ($1,$2::uuid,$3,$4,$5,$6,$7,true,$8::timestamptz)`,
          [
            world,
            actor.principal.authSubject,
            actor.membership.countryId,
            actor.officeId,
            actor.capability,
            actor.membership.teamId,
            actor.membership.authorizationVersion,
            real,
          ],
        );
      await bootstrap();
      await db.query(
        'select * from world_v2.acquire_world_writer_lease($1,$2,$3::timestamptz,60000)',
        [world, workerId, real],
      );
      await db.query(
        'create table public.p4_test_only_control(world_id text primary key, holder text,registration_ref text, fence bigint, revision bigint, paused boolean, revoked boolean, ticks bigint,control_mode text,not_after timestamptz)',
      );
      await db.query(
        "insert into public.p4_test_only_control values($1,$2,'TEST_ONLY_P2_P4',1,1,true,false,$3,'CONTINUOUS',clock_timestamp()+interval '50 seconds')",
        [world, workerId, simTicks],
      );
      const host = path.join(
        root,
        'tests/support/registered-resident-test-only.mjs',
      );
      const entry = path.join(root, 'apps/world-api/dist/registered-main.js');
      const file = path.join(tmp, 'host.json');
      await writeFile(
        file,
        JSON.stringify({
          scope: 'TEST_ONLY',
          worldId: world,
          workerId,
          registrationRef: 'TEST_ONLY_P2_P4',
          fencingToken: '1',
          simTicks,
          issuer,
          generation: gen,
          actors: Object.values(actors).map((a) => ({
            id: a.actorId,
            sub: a.principal.authSubject,
          })),
        }),
        { flag: 'wx', mode: 0o600 },
      );
      const env = {
        HOME: tmp,
        PATH: process.env.PATH,
        TMPDIR: tmp,
        TZ: 'UTC',
        LANG: 'C.UTF-8',
        NODE_ENV: 'test',
        ECONMIND_ENV: 'local',
        TEST_ONLY_RESIDENT_SOCKET: tmp,
      };
      const processHandle = fork(entry, [file, '--consume-resident'], {
        execArgv: ['--import', host],
        cwd: root,
        silent: true,
        env,
      });
      child = processHandle;
      exited = new Promise<void>((resolve) =>
        processHandle.on('close', (code, signal) => {
          exitCode = code;
          trace('EXIT', { child: processHandle.pid, code, signal });
          resolve();
        }),
      );
      for (const stream of [child.stdout!, child.stderr!]) {
        createInterface({ input: stream }).on('line', (line) => {
          if (line.startsWith('HOST ') || line.startsWith('{"event":')) {
            const x = JSON.parse(line.replace(/^HOST /, ''));
            events.push(x);
            console.log('CHILD ' + JSON.stringify(x));
          }
        });
      }
      trace('SPAWN', {
        workerPid: child.pid,
        wp,
        rp,
        generation: gen,
        world,
        simTicks,
        argv: 'node --import <TEST_ONLY prebound host> apps/world-api/dist/registered-main.js <local fixture path> --consume-resident',
      });
      child.send({ key: [...secret] });
      await waitUntil('control PAUSED', () =>
        events.some((x) => x.kind === 'OBSERVED' && x.mode === 'PAUSED'),
      );
      const open = events.find((x) => x.kind === 'OPEN');
      if (!open?.origin) throw Error('TEST_ONLY_LISTENER_REQUIRED');
      expect(open.pid).toBe(child.pid);
      expect(open.held).toBe(true);
      expect(open.entry).toBe('apps/world-api/dist/registered-main.js');
      expect(new URL(open.origin).hostname).toBe('127.0.0.1');
      running = { origin: open.origin };
      expect(events.filter((x) => x.kind === 'STEP')).toHaveLength(0);
      leg = 'PAUSED';
      const stopped = await call(
        body('REGISTER', 'sellerTrade', { intent: intent() }),
      );
      trace('PAUSE_HTTP', {
        http: stopped.http,
        status: stopped.json.state?.status,
      });
      expect(stopped.http).toBe(200);
      expect(stopped.json.state?.status).toBe('UNKNOWN');
      expect(events.filter((x) => x.kind === 'INTAKE_CLOSED')).toHaveLength(1);
      expect(await counts()).toMatchObject({
        commands: 0,
        signatures: 0,
        queues: 0,
        events: 0,
        receipts: 0,
      });
      if (checkOnly) {
        const paused = await observe('PAUSED_PREPARATION');
        expect(paused.h).toMatchObject({
          pending: 0,
          claimed: 0,
          finalized: 0,
          receipts: 0,
          events: 0,
        });
        expect(paused.rows).toHaveLength(0);
        child.kill('SIGTERM');
        await exited;
        expect(exitCode).toBe(0);
        expect(events.some((e) => e.kind === 'STEP')).toBe(false);
        trace('PREPARED_ONLY', { child: child.pid });
        return;
      }
      await db.query(
        'update public.p4_test_only_control set paused=false,revision=2 where world_id=$1',
        [world],
      );
      await waitUntil('authorized empty', () =>
        events.some(
          (x) => x.kind === 'STEP' && x.status === 'IDLE' && x.gate === false,
        ),
      );
      leg = 'A';
      await send();
      await waitConsumed('COMMAND_P4_A');
      await finalRead('A');
      const empty = await observe('AFTER_A_IDLE');
      expect(await counts()).toMatchObject({ signatures: 3 });
      expect(empty.h).toMatchObject({
        v: '1',
        e: '1',
        pending: 0,
        claimed: 0,
        finalized: 1,
        receipts: 1,
        events: 1,
        inventory: 1,
        outbox: 1,
      });
      expect(empty.rows).toHaveLength(1);
      expect(empty.rows[0]).toMatchObject({
        id: 'COMMAND_P4_A',
        key: 'KEY_P4_A',
        expected: '0',
        q: 'FINALIZED',
        attempts: '1',
        after: '1',
        bound_final: 1,
        original_events: 1,
        result: 'COMMITTED',
      });
      leg = 'B';
      await send();
      const bQ = await observe('B_ARRIVAL');
      expect(bQ.rows[1]).toMatchObject({
        id: 'COMMAND_P4_B',
        key: 'KEY_P4_B',
        expected: '1',
        due: true,
        ticks: simTicks,
      });
      await waitConsumed('COMMAND_P4_B');
      await finalRead('B');
      const after = await observe('AFTER_B_IDLE');
      expect(await counts()).toMatchObject({ signatures: 6 });
      expect(after.h).toMatchObject({
        v: '2',
        e: '2',
        pending: 0,
        claimed: 0,
        finalized: 2,
        receipts: 2,
        events: 2,
        inventory: 2,
        outbox: 2,
      });
      expect(after.rows).toHaveLength(2);
      expect(after.rows[0]).toEqual(empty.rows[0]);
      expect(after.rows[1]).toMatchObject({
        id: 'COMMAND_P4_B',
        q: 'FINALIZED',
        attempts: '1',
        after: '2',
        bound_final: 1,
        original_events: 1,
        result: 'COMMITTED',
      });
      expect(after.rows[0]!.receiptSHA256).not.toBe(
        after.rows[1]!.receiptSHA256,
      );
      expect(
        events
          .filter((e) => e.kind === 'STEP' && e.status === 'PROCESSED')
          .map((e) => e.commandId),
      ).toEqual(['COMMAND_P4_A', 'COMMAND_P4_B']);
      expect(
        events.filter((e) => e.event === 'REGISTERED_CONSUMER_BATCH_FINISHED'),
      ).toHaveLength(0);
      expect(
        events
          .filter((x) => x.kind === 'STEP')
          .every((e) => e.pid === processHandle.pid),
      ).toBe(true);
      const lineage = await new DurableV08LedgerLineageReader({
        database: db,
        sha256Hex,
      }).rebuild(world);
      const reserved = lineage.inventory.balances
        .filter((x) => x.account.bucket === 'RESERVED')
        .map((x) => x.quantity.toCanonicalValue().amount);
      trace('REPLAY', { reserved });
      expect(reserved).toEqual(['2', '2']);
      await db.query(
        'update public.p4_test_only_control set revoked=true,revision=3 where world_id=$1',
        [world],
      );
      await waitUntil('revoked', () =>
        events.some((x) => x.event === 'REGISTERED_NODE_CONSUMER_STOPPED'),
      );
      const steps = events.filter((x) => x.kind === 'STEP').length;
      leg = 'REVOKED';
      const stop2 = await call(
        body('REGISTER', 'sellerTrade', {
          intent: { ...intent(), expectedWorldVersion: '2' },
        }),
      );
      trace('REVOKE_HTTP', {
        http: stop2.http,
        status: stop2.json.state?.status,
      });
      expect(stop2.http).toBe(200);
      expect(stop2.json.state?.status).toBe('UNKNOWN');
      expect(events.filter((x) => x.kind === 'INTAKE_CLOSED')).toHaveLength(2);
      await finalRead('A');
      await finalRead('B');
      expect(await counts()).toMatchObject({
        commands: 2,
        signatures: 6,
        queues: 2,
        events: 2,
        receipts: 2,
      });
      expect((await observe('REVOKED')).rows).toEqual(after.rows);
      expect(events.filter((x) => x.kind === 'STEP')).toHaveLength(steps);
      child.kill('SIGTERM');
      await exited;
      expect(exitCode).toBe(1);
      expect(events.filter((x) => x.kind === 'DRAIN')).toHaveLength(1);
      expect(events.find((x) => x.kind === 'DRAIN')).toMatchObject({
        maximum: 1,
        inFlight: 0,
      });
      expect(events.find((x) => x.kind === 'SHUTDOWN')).toMatchObject({
        aborted: true,
        held: true,
        drained: true,
        inFlight: 0,
        maximum: 1,
      });
      const final = await observe('AFTER_CLI_EXIT');
      expect(final.rows).toEqual(after.rows);
      trace('DONE', {
        entry: 'compiled registered-main.js',
        workerPid: child.pid,
        receiptCount: final.h.receipts,
      });
    } finally {
      if (child && exitCode === undefined) {
        child.kill('SIGTERM');
        await Promise.race([exited, sleep(3000)]);
        if (exitCode === undefined) child.kill('SIGKILL');
      }
      await Promise.allSettled([reader.end(), pool.end()]);
    }
  },
  30000,
);
