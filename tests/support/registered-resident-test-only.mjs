// TEST_ONLY. IPC preloader for the private Unix socket created by our test.
// This fake control source is not registered execution authority. No release bindings.
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import pg from 'pg';
import { bindRegisteredResidentHost } from '../../apps/world-api/dist/runtime/registered-resident-entry.js';
import { createLocalStagedNarrowTransferBridge } from '../../apps/world-api/dist/integration/staged-narrow-transfer-composition.js';
import { startLocalNonproductionWorldHttpBridge } from '../../apps/world-api/dist/integration/local-nonproduction-http-bridge.js';
import { createDurableCommandConsumptionPreparation } from '../../apps/world-worker/dist/preparation/durable-command-consumption.js';
import { PostgresSqlDatabase } from '../../apps/world-worker/dist/persistence/postgres-sql-database.js';
assert.equal(process.env.NODE_ENV, 'test');
assert.equal(process.env.ECONMIND_ENV, 'local');
assert.equal(process.argv[3], '--consume-resident');
assert.ok(process.connected);
const envelope = once(process, 'message');
const file = process.argv[2];
const socket = realpathSync(process.env.TEST_ONLY_RESIDENT_SOCKET);
assert.match(socket, /^\/tmp\/world-resident\.[A-Za-z0-9]{8}$/);
assert.equal(file, socket + '/host.json');
assert.equal(statSync(socket).mode & 0o777, 0o700);
assert.equal(statSync(socket).uid, process.getuid());
const cfg = JSON.parse(readFileSync(file, 'utf8'));
assert.equal(cfg.scope, 'TEST_ONLY');
assert.equal(cfg.worldId, 'WORLD_STAGED_HTTP_244');
assert.equal(cfg.workerId, 'WORKER_HTTP_RESERVATION');
assert.equal(cfg.registrationRef, 'TEST_ONLY_P2_P4');
assert.equal(cfg.simTicks, '10000');
const database = 'econmind_v09_resident';
const pool = new pg.Pool({
  host: socket,
  port: 5432,
  user: 'postgres',
  database,
  max: 5,
  connectionTimeoutMillis: 1500,
  statement_timeout: 4000,
  lock_timeout: 1600,
});
const meta = (
  await pool.query(
    "select current_setting('data_directory') as dir,inet_server_addr() is null as local,current_setting('listen_addresses') as listen,system_identifier::text as gen from pg_control_system()",
  )
).rows[0];
assert.deepEqual(meta, {
  dir: socket + '/data',
  local: true,
  listen: '',
  gen: cfg.generation,
});
const gen = meta.gen;
const {
  worldId,
  workerId,
  registrationRef,
  fencingToken,
  simTicks,
  actors,
  issuer,
} = cfg;
const [msg] = await envelope;
const secret = Buffer.from(msg.key);
assert.equal(secret.length, 32);
const out = (kind, data = {}) => {
  const o = { kind, ...data, utc: new Date().toISOString(), pid: process.pid };
  console.log('HOST ' + JSON.stringify(o));
};
const sha256Hex = (t) => createHash('sha256').update(t).digest('hex');
const db = new PostgresSqlDatabase(pool);
const scope = { worldId, workerId, registrationRef, fencingToken };
const sql = `SELECT c.control_mode,c.revision::text,c.revoked,c.world_id,c.holder,c.registration_ref,c.fence::text,
 c.paused,c.ticks::text, c.not_after>clock_timestamp() AS current_control, clock_timestamp() AS observed,
 l.holder_id,l.fencing_token::text,l.acquired_at_real,l.renewed_at_real,l.lease_expires_at_real,
 l.lease_expires_at_real>clock_timestamp() AS live, pg_backend_pid() AS backend
 FROM public.p4_test_only_control c JOIN world_v2.world_writer_lease l USING (world_id)
 WHERE c.world_id=$1 and c.registration_ref=$2 and c.holder=$3 and c.fence=$4::bigint`;
let last,
  drained = false,
  turns = 0,
  inFlight = 0,
  maximum = 0,
  lastMode,
  guardedWrites = 0;
async function current(tx, lock = false) {
  const { rows } = await tx.query(sql + (lock ? ' for share of c,l' : ''), [
    worldId,
    registrationRef,
    workerId,
    fencingToken,
  ]);
  const d = rows[0];
  if (
    rows.length !== 1 ||
    !d ||
    d.control_mode !== 'CONTINUOUS' ||
    !d.current_control ||
    d.revoked ||
    d.ticks !== simTicks ||
    !d.live ||
    d.holder_id !== workerId ||
    d.fencing_token !== fencingToken
  )
    throw Error('TEST_CONTROL_LOST');
  return d;
}
const emitControl = async () => {
  const d = await current(db);
  last = {
    schemaVersion: 'world-writer-lease-v1',
    worldId,
    holderId: workerId,
    fencingToken,
    acquiredAtReal: d.acquired_at_real.toISOString(),
    renewedAtReal: d.renewed_at_real.toISOString(),
    expiresAtReal: d.lease_expires_at_real.toISOString(),
  };
  const mode = d.paused ? 'PAUSED' : 'RUNNING';
  if (lastMode !== mode)
    out('OBSERVED', {
      mode,
      revision: d.revision,
      dbtime: d.observed,
      backend: d.backend,
      fence: d.fence,
      live: d.live,
    });
  lastMode = mode;
  return {
    worldId,
    workerId,
    registrationRef,
    executionMode: d.control_mode,
    revision: d.revision,
    mode,
    intake: d.paused ? 'CLOSED' : 'ELIGIBLE',
    recovery: 'CLEAR',
    observedAtReal: d.observed.toISOString(),
    checkInMs: 2400,
  };
};
const localControl = {
  ...scope,
  observe: emitControl,
  idleMinMs: 60,
  idleMaxMs: 300,
  renewBeforeMs: 1000,
  lease: {
    status() {
      return { ready: !drained, lastConfirmedLease: last };
    },
    async renew() {
      throw Error('TEST_NO_RENEW_OR_TAKEOVER');
    },
    async drain() {
      drained = true;
      out('DRAIN', { turns, inFlight, maximum, guardedWrites });
    },
  },
};
// The fixture's own, separate authority. No alteration to the app or grants.
function guardedDb(worker, held) {
  return {
    query: db.query.bind(db),
    transaction: (op) =>
      db.transaction(async (tx) => {
        let checked = false;
        async function check() {
          if (!worker && held()) {
            out('INTAKE_CLOSED', { held: true, turns });
            throw Error('TEST_ONLY_HOLD');
          }
          const ro =
            (await tx.query('show transaction_read_only')).rows[0]
              .transaction_read_only === 'on';
          const d = await current(tx, !ro);
          if (d.paused || d.revoked || (!worker && held()))
            throw Error('TEST_ONLY_HOLD');
          checked = true;
        }
        const value = await op({
          query: async (q, p) => {
            const business = !/^\s*set\s+transaction\b/i.test(q);
            const write = /^\s*(insert|update|delete)\b/i.test(q);
            if (!checked && ((business && worker) || write)) await check();
            if (write && worker) guardedWrites++;
            return tx.query(q, p);
          },
        });
        if (checked) await check();
        return value;
      }),
  };
}
bindRegisteredResidentHost({
  configurationPath: file,
  control: localControl,
  async checkQueue(o, lease) {
    const d = await current(db);
    return {
      state:
        !d.paused && o.revision === d.revision && lease.fencingToken === d.fence
          ? 'CURRENT'
          : 'HOLD',
      checkInMs: 2000,
    };
  },
  async open({ signal, commandRecoveryRequired }) {
    const clock = {
      nowReal: () => new Date().toISOString(),
      simTime: async (w) => {
        assert.equal(w, worldId);
        return simTicks;
      },
    };
    const worker = createDurableCommandConsumptionPreparation({
      worldId,
      workerId,
      sha256Hex,
      clock,
      environment: process.env,
      database: guardedDb(true, commandRecoveryRequired),
    });
    const bridge = createLocalStagedNarrowTransferBridge({
      database: guardedDb(false, commandRecoveryRequired),
      approvalPool: pool,
      environment: process.env,
      expectedIssuer: issuer,
      expectedAudience: 'authenticated',
      verifier: {
        async verify(value) {
          const [header, payload, signature, extra] = value.split('.');
          if (!header || !payload || !signature || extra)
            throw Error('BAD_TEST_TOKEN');
          const digest = createHmac('sha256', secret)
            .update(header + '.' + payload)
            .digest();
          const sent = Buffer.from(signature, 'base64url');
          if (digest.length !== sent.length || !timingSafeEqual(digest, sent))
            throw Error('BAD_TEST_SIGNATURE');
          return JSON.parse(Buffer.from(payload, 'base64url').toString());
        },
      },
      resolveActorId: async (sub) =>
        actors.find((a) => a.sub === sub)?.id ?? null,
      clock,
    });
    worker.startPreparation();
    const server = await startLocalNonproductionWorldHttpBridge({
      bridge,
      port: 0,
    });
    let closed = false;
    out('OPEN', {
      worldId,
      workerId,
      fencingToken,
      entry: process.argv[1].split('/').slice(-4).join('/'),
      arg: process.argv[3],
      execArg: process.execArgv[0],
      origin: server.origin,
      held: commandRecoveryRequired(),
      simTicks,
      gen,
    });
    return {
      ...scope,
      port: server.port,
      ready: () => !closed,
      consumer: {
        async consumeOnce() {
          maximum = Math.max(maximum, ++inFlight);
          turns++;
          try {
            const step = await worker.consumeOnce();
            out('STEP', {
              turns,
              status: step.status,
              source: step.source,
              commandId: step.commandId,
              reason: step.reason,
              domain: step.domainCode,
              gate: commandRecoveryRequired(),
              outcome: step.receipt?.outcome,
              v: step.receipt?.worldVersionAfter,
            });
            return step;
          } finally {
            inFlight--;
          }
        },
      },
      async shutdown() {
        closed = true;
        await server.shutdown();
        await worker.stop();
        await pool.end();
        out('SHUTDOWN', {
          aborted: signal.aborted,
          held: commandRecoveryRequired(),
          drained,
          turns,
          inFlight,
          maximum,
        });
        if (process.connected) process.disconnect();
      },
    };
  },
});
