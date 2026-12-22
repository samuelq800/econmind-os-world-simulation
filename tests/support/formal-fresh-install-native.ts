/** TEST_ONLY native adapter for the companion's canonical fresh-install path.
 * No old database, DSN, opening seed, Clock, command or historical receipt is read.
 * Supabase provider tables below are explicitly minimal local SQL prerequisites,
 * not evidence of hosted Auth/Storage/Realtime service compatibility. */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { PostgresSqlDatabase } from '../../apps/world-worker/src/persistence/postgres-sql-database.js';
import { startGOwnedPg16Cluster } from './g-owned-pg16-cluster.js';
import { snapshotStorageFixtureSql } from './snapshot-storage-fixture.js';

const exec = promisify(execFile);
const worldRoot = path.resolve(import.meta.dirname, '../..');
interface FunctionContract {
  qualifiedSignature: string;
  owner: string;
  securityDefiner: boolean;
  searchPath: string;
  publicExecute: boolean;
  executeRoles: readonly string[];
}
interface InstallationPlan {
  readonly contracts: readonly FunctionContract[];
  readonly steps: readonly {
    readonly id: string;
    readonly path: string;
    readonly sha256: string;
    readonly kind: string;
    readonly sql: string;
  }[];
  readonly [key: string]: unknown;
}
interface Installer {
  loadPostwarFreshInstallationPlan(input: {
    sourceRoot: string;
    candidateSha: string;
    includeOfflineSourcePolicy?: boolean;
  }): Promise<InstallationPlan>;
  installPostwarFreshDatabase(input: {
    plan: InstallationPlan;
    database: Pick<Pool, 'query'>;
    receipt: (value: unknown) => Promise<void>;
  }): Promise<unknown>;
}
interface FormalInstallationInput {
  companionRoot: string;
  companionSha: string;
  worldSha: string;
  evidenceDirectory: string;
  includeOfflineSourcePolicy?: boolean;
}

export async function installFormalSchemaIntoOwnedDatabase(
  input: FormalInstallationInput & { pool: Pick<Pool, 'query'> },
): Promise<readonly { path: string; sha256: string }[]> {
  assert.equal(process.env.ECONMIND_FORMAL_FRESH_INSTALL_NATIVE, '1');
  for (const sha of [input.worldSha, input.companionSha])
    assert.match(sha, /^[0-9a-f]{40}$/u);
  assert(path.isAbsolute(input.companionRoot));
  assert(
    input.evidenceDirectory.startsWith('/workspace/.cloud-setup/evidence/'),
  );
  for (const [directory, expected] of [
    [worldRoot, input.worldSha],
    [input.companionRoot, input.companionSha],
  ] as const) {
    const head = await exec('git', ['rev-parse', 'HEAD'], { cwd: directory });
    assert.equal(head.stdout.trim(), expected, 'EXACT_PAIRED_HEAD_REQUIRED');
    const status = await exec('git', ['status', '--porcelain'], {
      cwd: directory,
    });
    assert.equal(status.stdout.trim(), '', 'CLEAN_PAIRED_CANDIDATE_REQUIRED');
  }
  await mkdir(input.evidenceDirectory, { recursive: true });
  const installer = (await import(
    pathToFileURL(
      path.join(
        input.companionRoot,
        'scripts/world-v2-postwar-installation-plan.mjs',
      ),
    ).href
  )) as Installer;
  const plan = await installer.loadPostwarFreshInstallationPlan({
    sourceRoot: worldRoot,
    candidateSha: input.worldSha,
    ...(input.includeOfflineSourcePolicy === undefined
      ? {}
      : { includeOfflineSourcePolicy: input.includeOfflineSourcePolicy }),
  });
  const report: Record<string, unknown> = {
    classification: 'TEST_ONLY_EMPTY_NATIVE_PG_FORMAL_INSTALL_NOT_PRODUCTION',
    worldSha: input.worldSha,
    companionSha: input.companionSha,
    historicalDatabaseRead: false,
    historicalCommandsReplayed: false,
    clockObserved: false,
    providerPrerequisites: 'MINIMAL_LOCAL_STORAGE_SQL_NOT_HOSTED_SERVICES',
    status: 'PREPARING',
    receipts: [] as unknown[],
  };
  const save = () =>
    writeFile(
      path.join(input.evidenceDirectory, 'formal-install.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
  // Refuse to overwrite an earlier/uncertain installation receipt.
  await writeFile(
    path.join(input.evidenceDirectory, 'formal-install.json'),
    JSON.stringify(report, null, 2) + '\n',
    { flag: 'wx' },
  );
  try {
    report.installation = await installer.installPostwarFreshDatabase({
      plan,
      database: input.pool,
      receipt: async (receipt) => {
        (report.receipts as unknown[]).push(receipt);
        await save();
      },
    });
    report.status = 'CHECKING_FINAL_CATALOG';
    await save();
    report.functionContracts = await readFormalInstalledFunctionContracts(
      input.pool,
      plan.contracts,
    );
    report.status = 'INSTALLED_NO_BUSINESS_DATA';
    report.steps = plan.steps.map(({ path: file, sha256 }) => ({
      path: file,
      sha256,
    }));
    await save();
    return plan.steps.map(({ path: file, sha256 }) => ({ path: file, sha256 }));
  } catch (error) {
    report.status =
      report.status === 'CHECKING_FINAL_CATALOG'
        ? 'FAILED_FINAL_CATALOG'
        : 'FAILED_INSTALLATION';
    report.error = String(error);
    await save();
    throw error;
  }
}

/** Actual post-install catalog evidence; ordinary ACL regression, no grants. */
export async function readFormalInstalledFunctionContracts(
  pool: Pick<Pool, 'query'>,
  contracts: readonly FunctionContract[],
) {
  assert(contracts.length > 0, 'COMPLETE_FINAL_FUNCTION_CONTRACTS_REQUIRED');
  const actual: unknown[] = [];
  for (const expected of contracts) {
    const result = await pool.query<{
      owner: string;
      security_definer: boolean;
      configuration: string[] | null;
      public_execute: boolean;
      execute_roles: string[];
    }>(
      `select pg_get_userbyid(p.proowner) owner,p.prosecdef security_definer,
        p.proconfig configuration,
        exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          where a.grantee=0 and a.privilege_type='EXECUTE') public_execute,
        coalesce((select array_agg(pg_get_userbyid(a.grantee)::text order by pg_get_userbyid(a.grantee))
          from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
          where a.grantee<>0 and a.grantee<>p.proowner and a.privilege_type='EXECUTE'),array[]::text[]) execute_roles
       from pg_proc p where p.oid=to_regprocedure($1)`,
      [expected.qualifiedSignature],
    );
    assert.equal(result.rows.length, 1, expected.qualifiedSignature);
    const row = result.rows[0]!;
    assert.equal(row.owner, expected.owner, expected.qualifiedSignature);
    assert.equal(
      row.security_definer,
      expected.securityDefiner,
      expected.qualifiedSignature,
    );
    assert.deepEqual(
      row.configuration,
      ['search_path=' + expected.searchPath],
      expected.qualifiedSignature,
    );
    assert.equal(
      row.public_execute,
      expected.publicExecute,
      expected.qualifiedSignature,
    );
    assert.deepEqual(
      row.execute_roles,
      [...expected.executeRoles].sort(),
      expected.qualifiedSignature,
    );
    actual.push({ qualifiedSignature: expected.qualifiedSignature, ...row });
  }
  return actual;
}

export async function createFormalFreshInstalledDatabase(
  input: FormalInstallationInput,
) {
  assert.equal(process.env.ECONMIND_FORMAL_FRESH_INSTALL_NATIVE, '1');
  await mkdir(input.evidenceDirectory, { recursive: false });
  const report: Record<string, unknown> = {
    status: 'PREPARING_NATIVE_CLUSTER',
  };
  const save = () =>
    writeFile(
      path.join(input.evidenceDirectory, 'native-cluster.json'),
      JSON.stringify(report, null, 2) + '\n',
    );
  const owned = await startGOwnedPg16Cluster();
  report.ownership = owned.ownership;
  const connection = {
    host: owned.socket,
    port: owned.port,
    user: 'g_test_only_cluster_admin',
    database: 'econmind_install_fresh_test',
  };
  let pool: Pool | undefined;
  let stopped: Promise<void> | undefined;
  async function stopPreserving() {
    return (stopped ??= (async () => {
      const errors: unknown[] = [];
      try {
        await pool?.end();
      } catch (error) {
        errors.push(error);
      }
      try {
        await owned.stopPreserving();
      } catch (error) {
        errors.push(error);
      }
      report.cleanupErrors = errors.map(String);
      report.stopped = errors.length === 0;
      await save();
      if (errors.length)
        throw new AggregateError(errors, 'FORMAL_FRESH_STOP_UNCONFIRMED');
    })());
  }
  try {
    await owned.admin.query('create database econmind_install_fresh_test');
    pool = new Pool({ ...connection, max: 2 });
    pool.on('error', (error) => {
      report.idleError = String(error);
    });
    await pool.query(snapshotStorageFixtureSql);
    await pool.query(
      'create role service_role nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication',
    );
    const steps = await installFormalSchemaIntoOwnedDatabase({
      ...input,
      pool,
    });
    report.steps = steps;
    report.status = 'INSTALLED_NO_BUSINESS_DATA';
    await save();
    const installedPool = pool;
    return {
      pool: installedPool,
      database: new PostgresSqlDatabase(installedPool),
      connection,
      ownership: owned.ownership,
      steps,
      report,
      save,
      stopPreserving,
      async assertHealthy() {
        owned.assertHealthy();
        assert.equal(report.idleError, undefined);
      },
    };
  } catch (error) {
    report.status = 'FAILED_INSTALLATION';
    report.error = String(error);
    await save();
    try {
      await stopPreserving();
    } catch (cleanup) {
      throw new AggregateError(
        [error, cleanup],
        'FORMAL_FRESH_INSTALL_FAILED',
        { cause: cleanup },
      );
    }
    throw error;
  }
}
