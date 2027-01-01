// Disposable TEST_ONLY pilot. One fixture/writer session mirrors PGlite.
// The opt-in six-seat exercise also borrows bounded, read-only sessions.
import { Client, Pool, type PoolClient } from 'pg';
import { assertV09PostgresTestEnvironment } from '../../scripts/v09-postgres-test-environment.mjs';

export interface ManualOfficeTestDatabase {
  exec(sql: string): Promise<unknown>;
  query<Row extends object = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Row[]; affectedRows?: number }>;
  // Only a previously empty, disposable Rhea PG17 fixture has these.
  openTeamReader?(): Promise<{ client: PoolClient; backend: number }>;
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
    // A lazy pool for the six-seat test only. The original fixture session
    // remains the sole writer, and is never lent to another subject.
    const readers = new Pool({
      connectionString,
      max: 6,
      connectionTimeoutMillis: 5000,
    });
    return {
      async openTeamReader() {
        const member = await readers.connect();
        try {
          await member.query('set role g_test_only_office_reader');
          const { rows } = await member.query<{ ok: boolean; backend: number }>(
            "select current_user='g_test_only_office_reader' and current_database()=$1 as ok, pg_backend_pid() as backend",
            [database],
          );
          const active = rows[0];
          if (!active?.ok || !Number.isSafeInteger(active.backend))
            throw Error('RHEA_TEST_READER_REQUIRED');
          return { client: member, backend: active.backend };
        } catch (error) {
          member.release(true);
          throw error;
        }
      },
      exec: (sql) => client.query(sql),
      async query<Row extends object>(sql: string, values?: unknown[]) {
        const result = await client.query<Row>(sql, values);
        return {
          rows: result.rows,
          affectedRows: result.rowCount ?? result.rows.length,
        };
      },
      async close() {
        try {
          await readers.end();
        } finally {
          await client.end();
        }
      },
    };
  } catch (error) {
    await client.end();
    throw error;
  }
}
