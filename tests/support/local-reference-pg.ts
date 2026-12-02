/** Optional version-pinned PG16 host for disposable test clusters. No external DSN. */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFile, lstat, mkdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

const run = promisify(execFile);
function expectedReferenceVersion(): '16.15' | '16.16' {
  const version = process.env.ECONMIND_TEST_REFERENCE_PG_VERSION ?? '16.15';
  if (version !== '16.15' && version !== '16.16')
    throw Error('REFERENCE_PG_VERSION_UNSUPPORTED');
  return version;
}

interface LocalReference {
  dataDirectory: string;
  socket: string;
  nonce: string;
  port: number;
  superuser?: string;
}
function locations(ref: LocalReference) {
  const root = process.env.ECONMIND_TEST_REFERENCE_PG_ROOT;
  if (
    !root ||
    !path.isAbsolute(root) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/u.test(ref.nonce) ||
    ref.dataDirectory !== `/tmp/econmind-install-pg-${ref.nonce}/PGDATA` ||
    !path.isAbsolute(ref.socket) ||
    path.normalize(ref.socket) !== ref.socket ||
    !Number.isInteger(ref.port) ||
    ref.port < 1 ||
    ref.port > 65535
  )
    throw Error('LOCAL_REFERENCE_LOCATION_DENIED');
  return {
    bin: path.join(root, 'usr/lib/postgresql/16/bin'),
    share: path.join(root, 'usr/share/postgresql/16'),
    lib: path.join(root, 'usr/lib/postgresql/16/lib'),
    parent: path.dirname(ref.dataDirectory),
  };
}
const env = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C', TZ: 'UTC' };
async function privateDirectory(dir: string) {
  const s = await lstat(dir);
  if (
    !s.isDirectory() ||
    s.uid !== process.getuid?.() ||
    (s.mode & 0o077) !== 0
  )
    throw Error('LOCAL_REFERENCE_PRIVATE_DIRECTORY_REQUIRED');
}
async function verifyFiles(ref: LocalReference) {
  const { parent } = locations(ref);
  await privateDirectory(parent);
  await privateDirectory(ref.dataDirectory);
  await privateDirectory(ref.socket);
  if (
    (await realpath(ref.dataDirectory)) !== ref.dataDirectory ||
    (
      await readFile(path.join(ref.dataDirectory, 'PG_VERSION'), 'utf8')
    ).trim() !== '16'
  )
    throw Error('LOCAL_REFERENCE_DATA_DIRECTORY_CHANGED');
}
export async function verifyLocalReference(ref: LocalReference) {
  await verifyFiles(ref);
  const pool = new Pool({
    host: ref.socket,
    port: ref.port,
    database: 'postgres',
    user: ref.superuser ?? 'postgres',
    ssl: false,
    max: 1,
    connectionTimeoutMillis: 4000,
    password: async () => '',
  });
  try {
    const {
      rows: [r],
    } = await pool.query(
      "select current_setting('cluster_name') as nonce,current_setting('server_version_num') as version,current_setting('data_directory') as dir,current_setting('listen_addresses') as listeners,current_setting('unix_socket_directories') as socket, current_setting('unix_socket_permissions') as mode, system_identifier::text as id from pg_control_system()",
    );
    const saved = (
      await run(
        path.join(locations(ref).bin, 'pg_controldata'),
        [ref.dataDirectory],
        { env },
      )
    ).stdout.match(/^Database system identifier:\s*(\d+)$/mu)?.[1];
    if (
      !saved ||
      r.id !== saved ||
      r.nonce !== ref.nonce ||
      r.version !== expectedReferenceVersion().replace('.', '00') ||
      r.dir !== ref.dataDirectory ||
      r.listeners !== '' ||
      r.socket !== ref.socket ||
      Number.parseInt(r.mode, 8) !== 0o700
    )
      throw Error('LOCAL_REFERENCE_ACTUAL_SERVER_MISMATCH');
  } finally {
    await pool.end();
  }
}
export async function initializeLocalReference(ref: LocalReference) {
  const { bin, share, lib, parent } = locations(ref);
  const expectedVersion = expectedReferenceVersion();
  const version = await run(path.join(bin, 'postgres'), ['--version'], { env });
  if (version.stdout.match(/\b(16\.\d+)(?:\s|$)/u)?.[1] !== expectedVersion)
    throw Error('REFERENCE_PG_VERSION_MISMATCH');
  await privateDirectory(ref.socket);
  await mkdir(parent, { mode: 0o700 });
  await run(
    path.join(bin, 'initdb'),
    [
      '-D',
      ref.dataDirectory,
      '-U',
      ref.superuser ?? 'postgres',
      '-L',
      share,
      '-E',
      'UTF8',
      '--no-locale',
      '--auth-local=trust',
      '--auth-host=reject',
    ],
    { env },
  );
  const conf = (v: string) =>
    "'" + v.replaceAll('\\', '\\\\').replaceAll("'", "''") + "'";
  await appendFile(
    path.join(ref.dataDirectory, 'postgresql.conf'),
    `\nlisten_addresses = ''\nunix_socket_directories = ${conf(ref.socket)}\nunix_socket_permissions = 0700\nport = ${ref.port}\ncluster_name = ${conf(ref.nonce)}\ndynamic_library_path = ${conf(lib)}\nshared_buffers = '64MB'\nmax_connections = 40\ntimezone = 'UTC'\n`,
  );
  await startLocalReference(ref);
}
export async function startLocalReference(ref: LocalReference) {
  const { bin, parent } = locations(ref);
  await verifyFiles(ref);
  await run(
    path.join(bin, 'pg_ctl'),
    [
      '-D',
      ref.dataDirectory,
      '-l',
      path.join(parent, 'server.log'),
      '-w',
      '-t',
      '40',
      'start',
    ],
    { env },
  );
  await verifyLocalReference(ref);
}
export async function stopLocalReference(ref: LocalReference) {
  await verifyLocalReference(ref);
  const pid = (
    await readFile(path.join(ref.dataDirectory, 'postmaster.pid'), 'utf8')
  ).split('\n');
  if (pid[1] !== ref.dataDirectory || pid[3] !== String(ref.port))
    throw Error('LOCAL_REFERENCE_POSTMASTER_CHANGED');
  await run(
    path.join(locations(ref).bin, 'pg_ctl'),
    ['-D', ref.dataDirectory, '-m', 'fast', '-w', 'stop'],
    { env },
  );
}
