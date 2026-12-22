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

/** Validate both actual dedicated publisher logins before any socket opens.
 * Existing generic projection, read, intake, source and rent principals
 * cannot stand in for the two independent source-publisher sessions. */
export function continuousDomainPublisherDirectConfigs(input: {
  readonly environment: NodeJS.ProcessEnv;
  readonly projectRef: string;
  readonly workerRole: string;
  readonly industryRole: string;
  readonly socialRole: string;
}): readonly ClientConfig[] {
  const vars = [
    'WORLD_NODE_INDUSTRY_PUBLICATION_DATABASE_URL',
    'WORLD_NODE_SOCIAL_MATCH_PUBLICATION_DATABASE_URL',
  ] as const;
  const roles = [input.industryRole, input.socialRole] as const;
  const otherRoles = [
    input.workerRole,
    'world_v2_preopen_writer',
    'world_v2_preopen_fact',
    'world_v2_preopen_state',
    'world_v2_industry_source_publisher',
    'world_v2_social_source_publisher',
  ];
  for (const name of [
    'WORLD_NODE_READ_DATABASE_URL',
    'WORLD_NODE_INTAKE_DATABASE_URL',
    'WORLD_NODE_SOURCE_DATABASE_URL',
    'WORLD_NODE_PUBLICATION_DATABASE_URL',
    'WORLD_NODE_BENEFICIAL_RENT_PUBLICATION_DATABASE_URL',
  ]) {
    const raw = input.environment[name];
    if (raw) {
      try {
        otherRoles.push(decodeURIComponent(new URL(raw).username));
      } catch {
        throw Error('CONTINUOUS_DOMAIN_DISTINCT_DATABASE_SCOPE_REQUIRED');
      }
    }
  }
  return Object.freeze(
    vars.map((name, i) =>
      continuousWorkerDirectConfig({
        environment: {
          WORLD_NODE_WORKER_DATABASE_URL: input.environment[name],
        },
        projectRef: input.projectRef,
        role: roles[i]!,
        excludedRoles: [...otherRoles, roles[1 - i]!],
      }),
    ),
  );
}
