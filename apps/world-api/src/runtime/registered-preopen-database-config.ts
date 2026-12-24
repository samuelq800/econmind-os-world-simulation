import type { ClientConfig, Pool } from 'pg';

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

/** Read-role startup witness for the opt-in linked session pooler only.
 * No write, grant, credential provisioning, lease, or service startup here. */

export function requirePreopenReadPin(
  env: NodeJS.ProcessEnv,
  reviewedReaderRole: string,
): boolean {
  const linked = env.WORLD_PREOPEN_DATABASE_TRANSPORT === 'linked-session-v1';
  if (
    linked &&
    (env.WORLD_PREOPEN_EXPECTED_READ_LOGIN !== reviewedReaderRole ||
      !/^[a-z][a-z0-9_]{0,62}$/.test(reviewedReaderRole) ||
      /^(?:pg_|supabase_)/.test(reviewedReaderRole) ||
      ['postgres', 'service_role', 'anon', 'authenticated'].includes(
        reviewedReaderRole,
      ))
  )
    throw Error('PREOPEN_REVIEWED_READER_IDENTITY_REQUIRED');
  return linked;
}

const witness = `SELECT session_user::text AS login,
 current_user::text AS effective_login, system_user AS auth,
 r.oid::text AS login_oid, pg_backend_pid() AS session_pid,
 a.backend_start::text AS backend_start,
 pg_postmaster_start_time()::text AS server_start,
 current_setting('transaction_read_only') AS read_only,
 current_setting('default_transaction_read_only') AS default_read_only,
 r.rolcanlogin,r.rolsuper,r.rolbypassrls,r.rolcreaterole,r.rolcreatedb,r.rolreplication
 FROM pg_catalog.pg_roles r
 JOIN pg_catalog.pg_stat_activity a ON a.usesysid=r.oid
 WHERE r.rolname=session_user AND a.pid=pg_backend_pid()`;

// Used only in explicit publisher-disabled PREOPEN. No grants or data reads.
const disabledPublisherWitness = witness.replace(
  ' FROM pg_catalog.pg_roles r',
  `,
 NOT has_schema_privilege(current_user,'world_v2','CREATE') AND NOT EXISTS(
   SELECT FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
   WHERE n.nspname='world_v2' AND c.relkind IN ('r','p','v','m','f') AND
   (has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
    OR has_any_column_privilege(current_user,c.oid,'INSERT,UPDATE,REFERENCES'))
 ) AS no_raw_mutation,
 NOT EXISTS (
   SELECT FROM pg_catalog.pg_roles p
   WHERE pg_has_role(current_user,p.oid,'MEMBER')
     AND (has_table_privilege(p.oid,'world_v2.runtime_read_seat','INSERT')
       OR has_any_column_privilege(p.oid,'world_v2.runtime_read_seat','INSERT'))
 ) AS no_seat_publisher_membership
 FROM pg_catalog.pg_roles r`,
);

function safeReader(row: Record<string, unknown>): boolean {
  return (
    row.read_only === 'on' &&
    row.default_read_only === 'on' &&
    row.rolcanlogin === true &&
    row.rolsuper === false &&
    row.rolbypassrls === false &&
    row.rolcreaterole === false &&
    row.rolcreatedb === false &&
    row.rolreplication === false
  );
}

export async function verifyPreopenReadPool(
  pool: Pick<Pool, 'connect'>,
  expected: string,
  publisherDisabled = false,
): Promise<void> {
  const client = await pool.connect();
  let accepted = false;
  try {
    // Two separate autocommit observations must remain on the same real
    // read-only authenticated backend. Never carry an unverified client.
    const sql = publisherDisabled ? disabledPublisherWitness : witness;
    const first = await client.query(sql);
    const second = await client.query(sql);
    if (
      first.rowCount !== 1 ||
      second.rowCount !== 1 ||
      !safeReader(first.rows[0]) ||
      !safeReader(second.rows[0]) ||
      !samePreopenIdentity(first.rows[0], second.rows[0], expected)
    )
      throw Error('PREOPEN_VERIFIED_READER_SESSION_REQUIRED');
    if (publisherDisabled) {
      if (
        first.rows[0]?.no_raw_mutation !== true ||
        first.rows[0]?.no_seat_publisher_membership !== true ||
        second.rows[0]?.no_raw_mutation !== true ||
        second.rows[0]?.no_seat_publisher_membership !== true
      )
        throw Error('PREOPEN_DISABLED_PUBLISHER_READER_ACL_REQUIRED');
    }
    accepted = true;
  } finally {
    client.release(!accepted);
  }
}
