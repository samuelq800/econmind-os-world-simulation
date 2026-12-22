import type { ClientConfig } from 'pg';
const nonprivileged = /^[a-z][a-z0-9_]{0,62}$/u;

export function continuousWorkerDirectConfig(input: {
  environment: NodeJS.ProcessEnv;
  projectRef: string;
  role: string;
  excludedRoles: readonly string[];
}): ClientConfig {
  const value = input.environment.WORLD_NODE_WORKER_DATABASE_URL;
  let url: URL, role: string;
  try {
    url = new URL(value ?? '');
    role = decodeURIComponent(url.username);
  } catch {
    throw Error('CONTINUOUS_WORKER_DIRECT_DATABASE_REQUIRED');
  }
  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== 'db.' + input.projectRef + '.supabase.co' ||
    url.port !== '5432' ||
    !url.password ||
    url.pathname.length <= 1 ||
    url.hash !== '' ||
    [...url.searchParams.keys()].length !== 0 ||
    !nonprivileged.test(role) ||
    role.startsWith('pg_') ||
    [
      'postgres',
      'supabase_admin',
      'anon',
      'authenticated',
      'service_role',
    ].includes(role) ||
    input.excludedRoles.includes(role) ||
    role !== input.role
  )
    throw Error('CONTINUOUS_WORKER_EXACT_DIRECT_DATABASE_REQUIRED');
  return {
    connectionString: value!,
    ssl: { rejectUnauthorized: true },
    application_name: 'econmind-continuous-pinned-worker',
  };
}
