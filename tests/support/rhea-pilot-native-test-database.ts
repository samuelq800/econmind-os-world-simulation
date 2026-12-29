// Disposable TEST_ONLY pilot round-trip. Keep one session so the existing
// fixture's role changes and transactions have the same lifetime as PGlite.
import { Client } from 'pg';
import { assertV09PostgresTestEnvironment } from '../../scripts/v09-postgres-test-environment.mjs';

export interface ManualOfficeTestDatabase {
  exec(sql: string): Promise<unknown>;
  query<Row extends object = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Row[]; affectedRows?: number }>;
  close(): Promise<void>;
}

export async function openNativeRheaTestDatabase(): Promise<ManualOfficeTestDatabase> {
  const { connectionString } = assertV09PostgresTestEnvironment();
  const database = 'econmind_v09_rhea_rehearsal';
  if (new URL(connectionString).pathname !== '/' + database)
    throw new Error('RHEA_REHEARSAL_REQUIRES_DEDICATED_TEST_DATABASE');
  const client = new Client({
    connectionString,
    connectionTimeoutMillis: 5000,
  });
  await client.connect();
  try {
    const ready = await client.query(
      `select current_database() = $1
          and to_regnamespace('world_v2') is null
          and current_setting('server_version_num')::integer between 170000 and 179999
          as fresh`,
      [database],
    );
    if (ready.rows[0]?.fresh !== true)
      throw new Error('RHEA_REHEARSAL_REQUIRES_FRESH_POSTGRES_17');
    return {
      exec: (sql) => client.query(sql),
      async query<Row extends object>(sql: string, values?: unknown[]) {
        const result = await client.query<Row>(sql, values);
        return {
          rows: result.rows,
          affectedRows: result.rowCount ?? result.rows.length,
        };
      },
      close: () => client.end(),
    };
  } catch (error) {
    await client.end();
    throw error;
  }
}
