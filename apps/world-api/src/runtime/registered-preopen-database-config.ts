import type { ClientConfig } from 'pg';

// These two public identifiers must be updated by review together. A host
// obtained from a client request or from the connection URL is not a trust pin.
const linkedProject = 'vimksjrhaxdpnkvgsavz';
const linkedSessionPooler = 'aws-0-ap-northeast-1.pooler.supabase.com';

const names = [
  'WORLD_NODE_READ_DATABASE_URL',
  'WORLD_NODE_PREOPEN_WRITER_DATABASE_URL',
  'WORLD_NODE_PREOPEN_FACT_DATABASE_URL',
  'WORLD_NODE_PREOPEN_STATE_DATABASE_URL',
] as const;
export function preopenDatabaseConfig(
  env: NodeJS.ProcessEnv,
  projectRef: string,
): readonly ClientConfig[] {
  const transport = env.WORLD_PREOPEN_DATABASE_TRANSPORT ?? 'direct';
  if (transport !== 'direct' && transport !== 'linked-session-v1')
    throw Error('PREOPEN_UNKNOWN_DATABASE_TRANSPORT');
  const pooled = transport === 'linked-session-v1';
  const readLogin = env.WORLD_PREOPEN_EXPECTED_READ_LOGIN;
  if (
    pooled &&
    (projectRef !== linkedProject ||
      !readLogin ||
      !/^[a-z][a-z0-9_]{0,62}$/.test(readLogin) ||
      /^(?:pg_|supabase_)/.test(readLogin))
  )
    throw Error('PREOPEN_REVIEWED_SESSION_BINDINGS_REQUIRED');
  const seen = new Set<string>();
  return names.map((name, i) => {
    let u: URL;
    try {
      u = new URL(env[name] ?? '');
    } catch {
      throw Error('PREOPEN_DATABASE_BINDING_REQUIRED:' + name);
    }
    const username = decodeURIComponent(u.username);
    const tenantSuffix = '.' + projectRef;
    const login = pooled
      ? username.endsWith(tenantSuffix)
        ? username.slice(0, -tenantSuffix.length)
        : ''
      : username;
    if (
      !['postgres:', 'postgresql:'].includes(u.protocol) ||
      u.hostname !==
        (pooled ? linkedSessionPooler : 'db.' + projectRef + '.supabase.co') ||
      (pooled &&
        (u.pathname !== '/postgres' ||
          !!u.hash ||
          !/^[a-z][a-z0-9_]{0,62}$/.test(login))) ||
      (pooled && i === 0 && login !== readLogin) ||
      u.port !== '5432' ||
      !login ||
      !u.password ||
      u.pathname.length <= 1 ||
      [...u.searchParams.keys()].length !== 0 ||
      seen.has(login) ||
      (i > 0 &&
        login !==
          [
            '',
            'world_v2_preopen_writer',
            'world_v2_preopen_fact',
            'world_v2_preopen_state',
          ][i]) ||
      ['postgres', 'service_role', 'anon', 'authenticated'].includes(login)
    )
      throw Error(
        (pooled
          ? 'PREOPEN_VERIFIED_SESSION_DATABASE_REQUIRED:'
          : 'PREOPEN_VERIFIED_DIRECT_DATABASE_REQUIRED:') + name,
      );
    seen.add(login);
    return {
      connectionString: env[name]!,
      ssl: { rejectUnauthorized: true },
      application_name: 'econmind-preopen-resident',
    };
  });
}

export function samePreopenIdentity(
  a: Record<string, unknown>,
  b: Record<string, unknown>,
  expected: string,
): boolean {
  return (
    a.login === expected &&
    a.effective_login === expected &&
    a.auth === 'scram-sha-256:' + expected &&
    typeof a.login_oid === 'string' &&
    /^[1-9][0-9]*$/.test(a.login_oid) &&
    typeof a.session_pid === 'number' &&
    Number.isSafeInteger(a.session_pid) &&
    a.session_pid > 0 &&
    typeof a.backend_start === 'string' &&
    a.backend_start.length > 0 &&
    typeof a.server_start === 'string' &&
    a.server_start.length > 0 &&
    [
      'login',
      'effective_login',
      'auth',
      'login_oid',
      'session_pid',
      'backend_start',
      'server_start',
      'read_only',
    ].every((key) => a[key] === b[key])
  );
}
