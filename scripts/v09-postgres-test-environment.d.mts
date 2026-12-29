/** Same read-only result as the disposable PostgreSQL test guard in the
 * matching .mjs file. Invalid environments throw before returning a target.
 */
export declare function assertV09PostgresTestEnvironment(
  environment?: NodeJS.ProcessEnv,
): Readonly<{
  connectionString: string;
  environment: 'local' | 'ci';
  fingerprint: 'world-v2-v09-test-local' | 'world-v2-v09-test-ci';
}>;
