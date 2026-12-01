// Private, disposable database used only by the isolated due-rent acceptance.
// When local PG16 is provided, establish a separate actual session for the worker.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { Pool } from 'pg';
import { PostgresSqlDatabase } from '../../apps/world-worker/src/persistence/postgres-sql-database.js';
import type {
  SqlDatabase,
  SqlExecutor,
} from '../../apps/world-worker/src/persistence/sql-database.js';
import {
  initializeLocalReference,
  startLocalReference,
  stopLocalReference,
} from './local-reference-pg.js';

export interface RentSetupDatabase {
  exec(statement: string): Promise<unknown>;
  query<Row extends object = Record<string, unknown>>(
    statement: string,
    parameters?: unknown[],
  ): Promise<{ rows: Row[] }>;
  close(): Promise<void>;
}

const worker = 'fixture_rent_due_worker';
export async function openRentDueStore() {
  const root = await mkdtemp('/tmp/rent-due-test-');
  const nonce = randomUUID();
  const parent = '/tmp/econmind-install-pg-' + nonce;
  const ref = {
    nonce,
    socket: join(root, 'socket'),
    dataDirectory: join(parent, 'PGDATA'),
    port: 5432,
  };
  const native = Boolean(process.env.ECONMIND_TEST_REFERENCE_PG_ROOT);
  let embedded: PGlite | undefined;
  let adminPool: Pool | undefined;
  let workerPool: Pool | undefined;
  const pools = () => {
    const cfg = {
      host: ref.socket,
      port: ref.port,
      database: 'postgres',
      max: 1,
      connectionTimeoutMillis: 5000,
    };
    adminPool = new Pool({ ...cfg, user: 'postgres' });
    workerPool = new Pool({ ...cfg, user: worker });
  };
  if (native) {
    await mkdir(ref.socket, { mode: 0o700 });
    await initializeLocalReference(ref);
    pools();
  } else {
    embedded = new PGlite(join(root, 'data'));
    await embedded.waitReady;
  }
  const db: RentSetupDatabase = {
    async exec(statement) {
      if (adminPool) return adminPool.query(statement);
      return embedded!.exec(statement);
    },
    async query<Row extends object>(
      statement: string,
      parameters: unknown[] = [],
    ) {
      if (adminPool)
        return {
          rows: (await adminPool.query(statement, parameters)).rows as Row[],
        };
      return embedded!.query<Row>(statement, parameters);
    },
    async close() {
      if (native) {
        await Promise.all([adminPool!.end(), workerPool!.end()]);
        await stopLocalReference(ref);
        await rm(parent, { recursive: true });
      } else await embedded!.close();
      await rm(root, { recursive: true });
    },
  };
  function connectWorker(): SqlDatabase {
    if (workerPool) return new PostgresSqlDatabase(workerPool);
    const connection = embedded!;
    const tx: SqlExecutor = {
      async query<Row extends object>(
        statement: string,
        values: readonly unknown[] = [],
      ) {
        const r = await connection.query<Row>(statement, [...values]);
        return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
      },
    };
    return {
      async query<Row extends object>(
        sql: string,
        values: readonly unknown[] = [],
      ) {
        return this.transaction((tr) => tr.query<Row>(sql, values));
      },
      async transaction(fn) {
        // Embedded regression has no protocol sessions. Only the native leg proves login.
        await connection.exec('set session authorization ' + worker);
        try {
          await connection.exec('begin');
          const result = await fn(tx);
          await connection.exec('commit');
          return result;
        } catch (e) {
          await connection.exec('rollback');
          throw e;
        } finally {
          await connection.exec('reset session authorization');
        }
      },
    };
  }
  async function restart() {
    if (native) {
      await Promise.all([adminPool!.end(), workerPool!.end()]);
      await stopLocalReference(ref);
      await startLocalReference(ref);
      pools();
    } else {
      await embedded!.close();
      embedded = new PGlite(join(root, 'data'));
      await embedded.waitReady;
    }
  }
  async function coldRecovery(packet: unknown) {
    if (!native)
      throw Error('Native PostgreSQL is required for process recovery');
    const handoff = join(root, 'recovery.json');
    await writeFile(handoff, JSON.stringify(packet), {
      flag: 'wx',
      mode: 0o600,
    });
    // Start a new Node + Vitest worker. It receives only the isolated socket and
    // original synthetic evidence and cannot initialize, enqueue or advance time.
    const env = { ...process.env, ECONMIND_TEST_RENT_COLD_PACKET: handoff };
    const { stdout, stderr } = await promisify(execFile)(
      process.execPath,
      [
        fileURLToPath(
          new URL('vitest.mjs', import.meta.resolve('vitest/package.json')),
        ),
        'run',
        'tests/world-core/postwar-beneficial-housing-rent-runtime.test.ts',
        '-t',
        'reads the original due rent in a new Node process',
      ],
      { env, timeout: 60000, maxBuffer: 1024 * 1024 },
    );
    try {
      return JSON.parse(
        await readFile(join(root, 'node-recovery.json'), 'utf8'),
      );
    } catch (cause) {
      throw Error(
        'Cold Node did not verify the original rent: ' +
          (stdout + stderr).slice(-1200),
        { cause },
      );
    }
  }
  return { native, db, worker, connectWorker, restart, coldRecovery };
}

export async function openColdRentWorker(handoff: string) {
  if (!/^\/tmp\/rent-due-test-[a-zA-Z0-9]{6}\/recovery\.json$/.test(handoff))
    throw Error('Owned private test socket required');
  const dir = dirname(handoff);
  const [directory, file] = await Promise.all([lstat(dir), lstat(handoff)]);
  if (
    !directory.isDirectory() ||
    !file.isFile() ||
    directory.uid !== process.getuid?.() ||
    file.uid !== directory.uid ||
    ((directory.mode | file.mode) & 0o077) !== 0
  )
    throw Error('Invalid private test handoff');
  const packet = JSON.parse(await readFile(handoff, 'utf8'));
  const pool = new Pool({
    host: join(dir, 'socket'),
    port: 5432,
    database: 'postgres',
    user: worker,
    max: 1,
    connectionTimeoutMillis: 5000,
  });
  return {
    packet,
    database: new PostgresSqlDatabase(pool),
    worker,
    markRecovered: () =>
      writeFile(
        join(dir, 'node-recovery.json'),
        JSON.stringify({
          nodePid: process.pid,
          parentPid: packet.parentPid,
          status: 'FINAL_VERIFIED',
        }),
        { flag: 'wx', mode: 0o600 },
      ),
    close: () => pool.end(),
  };
}
