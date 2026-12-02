// Separate opt-in entry for a disposable Unix-socket cluster. No HTTP routes,
// credentials, command selectors, clock ticks or publication grants are inputs.
import { createHash } from 'node:crypto';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { Pool } from 'pg';
import { parseOpeningSeed } from '@econmind/core';
import { PostgresSqlDatabase } from '../persistence/postgres-sql-database.js';
import { createIsolatedRentRecoveryClock } from '../persistence/isolated-rent-recovery.js';
import { createPostwarBeneficialHousingRentRuntime } from '../persistence/postwar-beneficial-housing-rent-runtime.js';
import {
  isolatedRentRecoveryEnvironment,
  runIsolatedRentRecoveryHost,
} from './isolated-rent-recovery-host.js';

export async function runConfiguredIsolatedRentRecovery(
  manifestPath: string,
  signal: AbortSignal,
) {
  const environment = isolatedRentRecoveryEnvironment(process.env);
  if (!/^\/tmp\/rent-due-test-[A-Za-z0-9]{6}\/host\.json$/u.test(manifestPath))
    throw Error('PRIVATE_ISOLATED_RENT_MANIFEST_REQUIRED');
  const directory = dirname(manifestPath);
  const socket = join(directory, 'socket');
  for (const path of [directory, socket, manifestPath]) {
    const file = await lstat(path);
    if (
      file.uid !== process.getuid?.() ||
      (file.mode & 0o077) !== 0 ||
      !(path === manifestPath ? file.isFile() : file.isDirectory())
    )
      throw Error('PRIVATE_ISOLATED_RENT_FILES_REQUIRED');
  }
  const config = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (
    !config ||
    Object.keys(config).sort().join('|') !==
      'clockBindingRef|parentSeed|receipts|seed|workerId|workerRole|worldId' ||
    typeof config.workerRole !== 'string' ||
    !/^[a-z][a-z0-9_]{0,62}$/u.test(config.workerRole)
  )
    throw Error('EXACT_ISOLATED_RENT_CONFIGURATION_REQUIRED');

  const sha = (bytes: string) =>
    createHash('sha256').update(bytes).digest('hex');
  const parentSeed = parseOpeningSeed(config.parentSeed, sha);
  const seed = parseOpeningSeed(config.seed, sha);
  if (
    !seed.worldId.startsWith('WORLD_TEST_ONLY_') ||
    seed.worldId !== config.worldId
  )
    throw Error('ISOLATED_TEST_WORLD_REQUIRED');
  const pool = new Pool({
    host: socket,
    port: 5432,
    database: 'postgres',
    user: config.workerRole,
    password: async () => '',
    ssl: false,
    max: 1,
    connectionTimeoutMillis: 5000,
    application_name: 'isolated-rent-recovery',
  });
  let runtime:
    ReturnType<typeof createPostwarBeneficialHousingRentRuntime> | undefined;
  try {
    const server = await pool.query(
      `select current_setting('server_version_num')::int / 10000 = 16
         and inet_server_addr() is null and current_setting('listen_addresses') = ''
         and current_user = session_user and current_user::text = $1 as isolated`,
      [config.workerRole],
    );
    if (server.rows[0]?.isolated !== true)
      throw Error('ISOLATED_PG16_LOGIN_REQUIRED');
    const scope = {
      database: new PostgresSqlDatabase(pool),
      worldId: seed.worldId,
      workerRole: config.workerRole,
      clockBindingRef: config.clockBindingRef,
      environment,
    };
    const clock = createIsolatedRentRecoveryClock(scope);
    runtime = createPostwarBeneficialHousingRentRuntime({
      ...scope,
      workerId: config.workerId,
      clock,
    });
    await runtime.prepare({ parentSeed, seed, receipts: config.receipts });
    await runIsolatedRentRecoveryHost({
      runtime,
      environment: process.env,
      signal,
      reportScan(status, candidate) {
        console.log(
          JSON.stringify({
            event: 'RENT_RECOVERY_SCAN_COMPLETE',
            status,
            ...candidate,
          }),
        );
      },
    });
  } finally {
    try {
      await runtime?.close();
    } finally {
      await pool.end();
    }
  }
}
