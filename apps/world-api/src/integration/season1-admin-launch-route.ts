import type { IncomingMessage, ServerResponse } from 'node:http';

const OS_ORIGIN = 'https://econmind.group';
const PROJECT = 'vimksjrhaxdpnkvgsavz';
export const SEASON1_ADMIN_STATUS = '/v1/admin/season-1/status';
export const SEASON1_ADMIN_START = '/v1/admin/season-1/start';
const VERSION = /^[A-Za-z0-9._:-]{1,256}$/u;
const KEY = /^[A-Za-z0-9._:-]{16,128}$/u;
const HASH = /^[a-f0-9]{64}$/u;
const TOKEN = /^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u;
const own = (v: object, names: readonly string[]) =>
  Object.keys(v).sort().join('|') === [...names].sort().join('|');

export interface Season1AdminLaunchConfiguration {
  readonly origin: string;
  readonly publishableKey: string;
}
export type Season1StartReceipt = Readonly<{
  id: string;
  sha256: string;
  committedAt: string;
}>;
type LaunchStatus =
  | { status: 'hold'; readinessVersion: null }
  | { status: 'ready'; readinessVersion: string }
  | { status: 'started'; readinessVersion: null; receipt: Season1StartReceipt };

function publicSupabaseKey(key: string) {
  if (/^sb_publishable_[A-Za-z0-9_-]{16,}$/u.test(key)) return true;
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(key))
    return false;
  try {
    const payload = JSON.parse(
      Buffer.from(key.split('.')[1]!, 'base64url').toString('utf8'),
    );
    return (
      payload.role === 'anon' &&
      (payload.ref === undefined || payload.ref === PROJECT)
    );
  } catch {
    return false;
  }
}

export function readSeason1AdminLaunchConfiguration(
  environment: NodeJS.ProcessEnv,
): Season1AdminLaunchConfiguration | undefined {
  const flag = environment.WORLD_SEASON1_ADMIN_API_ENABLED;
  const key = environment.WORLD_SEASON1_ADMIN_SUPABASE_PUBLISHABLE_KEY;
  if ((flag === undefined || flag === 'false') && key === undefined)
    return undefined;
  if (
    flag !== 'true' ||
    environment.ECONMIND_ENV !== 'production' ||
    environment.WORLD_LAUNCH_PRODUCTION_PROJECT_REF !== PROJECT ||
    !key ||
    key.length > 4096 ||
    !publicSupabaseKey(key)
  ) {
    throw Error('SEASON1_ADMIN_EXACT_PRODUCTION_PUBLIC_KEY_REQUIRED');
  }
  return Object.freeze({
    origin: `https://${PROJECT}.supabase.co`,
    publishableKey: key,
  });
}

function statusValue(value: unknown): LaunchStatus {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw Error('CONTRACT');
  const v = value as Record<string, unknown>;
  if (
    v.status === 'hold' &&
    v.readinessVersion === null &&
    own(v, ['status', 'readinessVersion'])
  )
    return { status: 'hold', readinessVersion: null };
  if (
    v.status === 'ready' &&
    typeof v.readinessVersion === 'string' &&
    VERSION.test(v.readinessVersion) &&
    own(v, ['status', 'readinessVersion'])
  )
    return { status: 'ready', readinessVersion: v.readinessVersion };
  if (
    v.status === 'started' &&
    v.readinessVersion === null &&
    own(v, ['status', 'readinessVersion', 'receipt']) &&
    v.receipt &&
    typeof v.receipt === 'object' &&
    !Array.isArray(v.receipt)
  ) {
    const r = v.receipt as Record<string, unknown>;
    if (
      own(r, ['id', 'sha256', 'committedAt']) &&
      typeof r.id === 'string' &&
      VERSION.test(r.id) &&
      typeof r.sha256 === 'string' &&
      HASH.test(r.sha256) &&
      typeof r.committedAt === 'string' &&
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u.test(r.committedAt) &&
      Number.isFinite(Date.parse(r.committedAt)) &&
      new Date(Date.parse(r.committedAt)).toISOString() === r.committedAt
    )
      return {
        status: 'started',
        readinessVersion: null,
        receipt: { id: r.id, sha256: r.sha256, committedAt: r.committedAt },
      };
  }
  throw Error('CONTRACT');
}

async function requestJson(
  request: IncomingMessage,
  signal: AbortSignal,
): Promise<unknown> {
  const length = request.headers['content-length'];
  if (
    request.headers['transfer-encoding'] !== undefined ||
    typeof length !== 'string' ||
    !/^[1-9][0-9]{0,3}$/u.test(length) ||
    Number(length) > 1024 ||
    request.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
  )
    throw Error('BODY');
  const bytes: Buffer[] = [];
  let size = 0;
  const cancel = () => request.destroy();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    for await (const part of request) {
      const b = Buffer.isBuffer(part) ? part : Buffer.from(part);
      size += b.length;
      if (size > 1024) throw Error('BODY');
      bytes.push(b);
    }
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  if (size !== Number(length)) throw Error('BODY');
  return JSON.parse(Buffer.concat(bytes).toString('utf8'));
}

function singleHeader(request: IncomingMessage, key: string) {
  const count = request.rawHeaders.filter(
    (_, index) =>
      index % 2 === 0 && request.rawHeaders[index]?.toLowerCase() === key,
  ).length;
  const h = request.headers[key];
  return count === 1 && typeof h === 'string' ? h : null;
}

function reply(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  body: object,
) {
  if (response.destroyed || response.writableEnded) return;
  const bytes = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(bytes),
    'cache-control': 'private, no-store',
    'x-content-type-options': 'nosniff',
    vary: 'Origin, Authorization',
    ...(request.headers.origin === OS_ORIGIN
      ? { 'access-control-allow-origin': OS_ORIGIN }
      : {}),
  });
  response.end(request.method === 'HEAD' ? undefined : bytes);
}

class RemoteError extends Error {
  constructor(readonly status: number) {
    super('REMOTE_FAILURE');
  }
}

export function createSeason1AdminLaunchRoute(
  configuration: Season1AdminLaunchConfiguration | undefined,
  requestFetch: typeof fetch = fetch,
  locallyReady: () => boolean = () => false,
  readHostClock?: () => Promise<Season1StartReceipt | null>,
) {
  let inFlight = 0;
  async function rpc(
    name:
      | 'get_season1_world_launch_access'
      | 'get_world_season1_runtime_status'
      | 'start_world_season1_runtime',
    authorization: string,
    body: object,
    signal: AbortSignal,
  ) {
    if (
      !configuration ||
      configuration.origin !== `https://${PROJECT}.supabase.co` ||
      !publicSupabaseKey(configuration.publishableKey)
    )
      throw new RemoteError(503);
    const res = await requestFetch(
      configuration.origin + '/rest/v1/rpc/' + name,
      {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal,
        headers: {
          apikey: configuration.publishableKey,
          authorization,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) {
      await res.body?.cancel();
      throw new RemoteError(
        res.status === 401
          ? 401
          : res.status === 403
            ? 403
            : res.status === 409
              ? 409
              : 503,
      );
    }
    const reader = res.body?.getReader();
    if (!reader) throw new RemoteError(503);
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 8192) throw new RemoteError(503);
        chunks.push(value);
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
  }
  return async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    const fail = (s: number, code: string) =>
      reply(request, response, s, { ok: false, error: { code } });
    const path = request.url?.split('?', 1)[0];
    const start = path === SEASON1_ADMIN_START;
    if (request.url !== path) return fail(400, 'PARAMETERS_NOT_ALLOWED');
    if (
      request.headers.origin !== undefined &&
      request.headers.origin !== OS_ORIGIN
    )
      return fail(403, 'ORIGIN_FORBIDDEN');
    if (request.method === 'OPTIONS') {
      if (
        request.headers.origin !== OS_ORIGIN ||
        request.headers['access-control-request-method'] !==
          (start ? 'POST' : 'GET')
      )
        return fail(403, 'PREFLIGHT_FORBIDDEN');
      const headers = String(
        request.headers['access-control-request-headers'] ?? '',
      )
        .toLowerCase()
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean);
      if (
        headers.some(
          (h) =>
            !['authorization', 'content-type', 'idempotency-key'].includes(h),
        )
      )
        return fail(403, 'PREFLIGHT_FORBIDDEN');
      response.writeHead(204, {
        'access-control-allow-origin': OS_ORIGIN,
        'access-control-allow-methods': start ? 'POST' : 'GET',
        'access-control-allow-headers':
          'authorization, content-type, idempotency-key',
        'cache-control': 'no-store',
        vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
      });
      response.end();
      return;
    }
    if (
      start
        ? request.method !== 'POST'
        : request.method !== 'GET' && request.method !== 'HEAD'
    ) {
      response.setHeader(
        'allow',
        start ? 'POST, OPTIONS' : 'GET, HEAD, OPTIONS',
      );
      return fail(405, 'METHOD_NOT_ALLOWED');
    }
    if (!configuration) return fail(503, 'SEASON1_START_NOT_REGISTERED');
    const bearer = singleHeader(request, 'authorization');
    if (!bearer || bearer.length > 8199 || !TOKEN.test(bearer))
      return fail(401, 'UNAUTHENTICATED');
    if (inFlight >= 4) return fail(429, 'RATE_LIMITED');
    inFlight++;
    const abort = new AbortController();
    const cancelled = () => {
      if (!response.writableEnded) abort.abort();
    };
    response.once('close', cancelled);
    const timer = setTimeout(() => abort.abort(), 10000);
    timer.unref();
    let submitted = false;
    try {
      const allowed = await rpc(
        'get_season1_world_launch_access',
        bearer,
        {},
        abort.signal,
      );
      if (allowed !== true) return fail(403, 'FORBIDDEN');
      if (!locallyReady() || !readHostClock)
        return fail(503, 'SEASON1_RUNTIME_NOT_READY');
      const hostBefore = await readHostClock();
      if (!start) {
        if (
          request.headers['transfer-encoding'] !== undefined ||
          (request.headers['content-length'] !== undefined &&
            request.headers['content-length'] !== '0')
        )
          return fail(400, 'PARAMETERS_NOT_ALLOWED');
        const current = statusValue(
          await rpc(
            'get_world_season1_runtime_status',
            bearer,
            {},
            abort.signal,
          ),
        );
        if (
          current.status === 'started'
            ? JSON.stringify(current.receipt) !== JSON.stringify(hostBefore)
            : hostBefore !== null
        )
          throw new RemoteError(503);
        return reply(request, response, 200, current);
      }
      const key = singleHeader(request, 'idempotency-key');
      if (!key || !KEY.test(key)) return fail(400, 'IDEMPOTENCY_KEY_REQUIRED');
      let body: unknown;
      try {
        body = await requestJson(request, abort.signal);
      } catch {
        return fail(400, 'INVALID_REQUEST');
      }
      if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        !own(body, ['readinessVersion'])
      )
        return fail(400, 'INVALID_REQUEST');
      const version = (body as { readinessVersion?: unknown }).readinessVersion;
      if (typeof version !== 'string' || !VERSION.test(version))
        return fail(400, 'READINESS_VERSION_REQUIRED');
      submitted = true;
      const committed = statusValue(
        await rpc(
          'start_world_season1_runtime',
          bearer,
          { p_readiness_version: version, p_idempotency_key: key },
          abort.signal,
        ),
      );
      if (committed.status !== 'started') throw new RemoteError(503);
      // PostgREST only responds after commit. Re-read immutable original through
      // a separate request; any uncertain response is never retried automatically.
      const readback = statusValue(
        await rpc('get_world_season1_runtime_status', bearer, {}, abort.signal),
      );
      if (
        readback.status !== 'started' ||
        JSON.stringify(readback.receipt) !== JSON.stringify(committed.receipt)
      )
        throw new RemoteError(503);
      const hostCommitted = await readHostClock();
      if (JSON.stringify(hostCommitted) !== JSON.stringify(readback.receipt))
        throw new RemoteError(503);
      reply(request, response, 200, readback);
    } catch (error) {
      const status = error instanceof RemoteError ? error.status : 503;
      fail(
        status,
        status === 401
          ? 'UNAUTHENTICATED'
          : status === 403
            ? 'FORBIDDEN'
            : status === 409
              ? 'READINESS_CONFLICT'
              : submitted
                ? 'START_OUTCOME_UNKNOWN'
                : 'SEASON1_RUNTIME_UNAVAILABLE',
      );
    } finally {
      clearTimeout(timer);
      response.removeListener('close', cancelled);
      inFlight--;
    }
  };
}
