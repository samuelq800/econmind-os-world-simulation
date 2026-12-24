/** Pure machine config formatting, not enrollment or a credential store.
 * Production secrets are created and handled by the approved protected
 * operator. This helper never logs, writes files or returns the release
 * principal to the resident. */
import { preopenDatabaseConfig } from './registered-preopen-database-config.js';
const reference = 'vimksjrhaxdpnkvgsavz';
const host = 'aws-0-ap-northeast-1.pooler.supabase.com';
const roles = [
  'world_v2_preopen_release',
  'world_v2_preopen_writer',
  'world_v2_preopen_fact',
  'world_v2_preopen_state',
  'world_v2_preopen_query',
] as const;
type Role = (typeof roles)[number];
const runtime = {
  WORLD_NODE_READ_DATABASE_URL: 'world_v2_preopen_query',
  WORLD_NODE_PREOPEN_WRITER_DATABASE_URL: 'world_v2_preopen_writer',
  WORLD_NODE_PREOPEN_FACT_DATABASE_URL: 'world_v2_preopen_fact',
  WORLD_NODE_PREOPEN_STATE_DATABASE_URL: 'world_v2_preopen_state',
} as const;
export function renderPreopenResidentMachineEnvironment(
  input: Readonly<{
    projectRef: string;
    sessionHost: string;
    passwords: Readonly<Record<Role, string>>;
  }>,
): Readonly<Record<string, string>> {
  const p = input.passwords;
  if (
    input.projectRef !== reference ||
    input.sessionHost !== host ||
    !p ||
    Object.keys(p).sort().join(',') !== [...roles].sort().join(',') ||
    !roles.every(
      (r) => typeof p[r] === 'string' && /^[A-Za-z0-9_-]{43}$/u.test(p[r]),
    ) ||
    new Set(roles.map((r) => p[r])).size !== 5
  )
    throw Error('PREOPEN_MACHINE_ENV_EXACT_SCOPE_REQUIRED');
  const env: Record<string, string> = {
    WORLD_PREOPEN_DATABASE_TRANSPORT: 'linked-session-v1',
    WORLD_PREOPEN_EXPECTED_READ_LOGIN: 'world_v2_preopen_query',
  };
  for (const [name, role] of Object.entries(runtime)) {
    env[name] =
      'postgresql://' +
      encodeURIComponent(role + '.' + reference) +
      ':' +
      encodeURIComponent(p[role]) +
      '@' +
      host +
      ':5432/postgres';
  }
  // Existing actual production parser enforces host/login/tenant/TLS settings.
  const checked = preopenDatabaseConfig(env, reference);
  if (checked.length !== 4)
    throw Error('PREOPEN_MACHINE_ENV_VALIDATION_FAILED');
  return Object.freeze(env);
}
