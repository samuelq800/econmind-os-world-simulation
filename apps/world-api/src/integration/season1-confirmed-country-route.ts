import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  verifySupabaseJwtClaims,
  type JwtSignatureVerifier,
} from './identity.js';
import type {
  CountryNavigationMembership,
  ConfirmedCountryAllocation,
} from './season1-confirmed-country-navigation.js';

export const SEASON1_CONFIRMED_COUNTRY_PATH = '/v1/season1/my-country';

/** Server-owned snapshot port. Implementations must read current membership,
 * account/team status and formally allocated countries in ONE snapshot. Never
 * implement this port with registration preferences or browser-supplied rows.
 */
export interface Season1CountryFactsSource {
  readSnapshot(input: {
    readonly verifiedSubject: string;
    readonly seasonId: string;
    readonly worldId: string;
    /** Ephemeral validated bearer, forwarded only to the pinned same-user RPC. */
    readonly accessToken: string;
    readonly signal: AbortSignal;
  }): Promise<{
    readonly memberships: readonly CountryNavigationMembership[];
    readonly allocations: readonly ConfirmedCountryAllocation[] | null;
  }>;
}

export interface Season1CountryNavigationSource {
  readCountry(input: {
    readonly verifiedSubject: string;
    readonly seasonId: string;
    readonly accessToken: string;
    readonly signal: AbortSignal;
  }): Promise<
    | {
        readonly kind: 'BOUND';
        readonly countryCode: string;
        readonly worldAuthorityGranted: false;
      }
    | {
        readonly kind: 'UNBOUND';
        readonly reason: string;
        readonly worldAuthorityGranted: false;
      }
  >;
}

function reply(response: ServerResponse, status: number, body: object) {
  if (response.destroyed) return;
  const data = JSON.stringify(body);
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(data),
    'cache-control': 'private, no-store',
    vary: 'Authorization',
    'x-content-type-options': 'nosniff',
  });
  response.end(data);
}

/** Shared lookup for the explicitly mounted Node and Fetch transports.
 * Intended for a same-origin API proxy. No CORS grant or cookie fallback.
 */
type CountryRouteConfiguration = {
  readonly browserOrigin: string | readonly string[];
  readonly expectedIssuer: string;
  readonly audience: string;
  readonly seasonId: string;
  readonly verifier: JwtSignatureVerifier;
  readonly source: Season1CountryNavigationSource;
};

function createCountryLookup(input: CountryRouteConfiguration) {
  const origins = new Set(
    typeof input.browserOrigin === 'string'
      ? [input.browserOrigin]
      : input.browserOrigin,
  );
  if (!origins.size) throw new Error('INVALID_NAVIGATION_ORIGIN');
  for (const value of origins) {
    const origin = new URL(value);
    if (
      origin.origin !== value ||
      (origin.protocol !== 'https:' &&
        !(origin.protocol === 'http:' && origin.hostname === '127.0.0.1'))
    )
      throw new Error('INVALID_NAVIGATION_ORIGIN');
  }
  let inFlight = 0;
  return async (request: {
    method: string | undefined;
    path: string | undefined;
    hasBody: boolean;
    origin: string | undefined;
    authorization: string | undefined;
    signal: AbortSignal;
  }) => {
    const fail = (status: number, code: string) => ({
      status,
      body: { ok: false, error: { code }, worldAuthorityGranted: false },
    });
    if (request.method !== 'GET') return fail(405, 'METHOD_NOT_ALLOWED');
    if (request.path !== SEASON1_CONFIRMED_COUNTRY_PATH || request.hasBody)
      return fail(400, 'PARAMETERS_NOT_ALLOWED');
    if (request.origin !== undefined && !origins.has(request.origin))
      return fail(403, 'ORIGIN_NOT_ALLOWED');
    const { authorization } = request;
    if (
      typeof authorization !== 'string' ||
      authorization.length > 8_199 ||
      !/^Bearer [A-Za-z0-9._~-]+$/u.test(authorization)
    )
      return fail(401, 'UNAUTHENTICATED');
    if (inFlight >= 4) return fail(429, 'RATE_LIMITED');
    inFlight++;
    const abort = new AbortController();
    const cancel = () => abort.abort();
    request.signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 5_000);
    timer.unref?.();
    // Bound even a faulty source port which ignores cancellation.
    const cancelled = new Promise<never>((_, reject) => {
      abort.signal.addEventListener(
        'abort',
        () => reject(new Error('LOOKUP_CANCELLED')),
        { once: true },
      );
    });
    if (request.signal.aborted) cancel();
    try {
      let subject: string;
      let expiresAt: number;
      try {
        const claims = await Promise.race([
          verifySupabaseJwtClaims({
            token: authorization.slice(7),
            verifier: input.verifier,
            policy: {
              expectedIssuer: input.expectedIssuer,
              expectedAudience: input.audience,
              nowEpochSeconds: Math.floor(Date.now() / 1_000),
            },
            signal: abort.signal,
          }),
          cancelled,
        ]);
        subject = claims.authSubject;
        expiresAt = claims.expiresAtEpochSeconds;
      } catch {
        return fail(abort.signal.aborted ? 503 : 401, 'AUTHENTICATION_INVALID');
      }
      const result = await Promise.race([
        input.source.readCountry({
          verifiedSubject: subject,
          seasonId: input.seasonId,
          accessToken: authorization.slice(7),
          signal: abort.signal,
        }),
        cancelled,
      ]);
      if (abort.signal.aborted) return fail(503, 'SOURCE_UNAVAILABLE');
      if (expiresAt <= Date.now() / 1_000)
        return fail(401, 'AUTHENTICATION_INVALID');
      if (result.worldAuthorityGranted !== false)
        return fail(409, 'INVALID_NAVIGATION_SOURCE');
      if (result.kind === 'UNBOUND') {
        if (result.reason === 'FINAL_ALLOCATION_SOURCE_UNAVAILABLE')
          return fail(503, result.reason);
        if (
          result.reason === 'INVALID_CONTEXT' ||
          result.reason === 'MEMBERSHIP_CONFLICT' ||
          result.reason === 'ALLOCATION_CONFLICT'
        )
          return fail(409, result.reason);
        if (
          !['NO_ACTIVE_MEMBERSHIP', 'NO_CONFIRMED_ALLOCATION'].includes(
            result.reason,
          )
        )
          return fail(503, 'INVALID_NAVIGATION_SOURCE');
        return {
          status: 200,
          body: {
            ok: true,
            kind: 'UNBOUND',
            reason: result.reason,
            worldAuthorityGranted: false,
          },
        };
      }
      if (!/^(0[1-9]|[1-6][0-9]|70)$/u.test(result.countryCode))
        return fail(409, 'INVALID_NAVIGATION_SOURCE');
      // Existing geography selector. No role, token, subject or capability in URL.
      return {
        status: 200,
        body: {
          ok: true,
          kind: 'BOUND',
          countryCode: result.countryCode,
          href: `/?atlas=explorer&country=${result.countryCode}`,
          worldAuthorityGranted: false,
        },
      };
    } catch {
      return fail(503, 'SOURCE_UNAVAILABLE');
    } finally {
      clearTimeout(timer);
      request.signal.removeEventListener('abort', cancel);
      inFlight--;
    }
  };
}

export function createSeason1ConfirmedCountryRoute(
  input: CountryRouteConfiguration,
) {
  const lookup = createCountryLookup(input);
  return async (request: IncomingMessage, response: ServerResponse) => {
    const abort = new AbortController();
    const cancel = () => abort.abort();
    response.once('close', cancel);
    try {
      const authorizationCount = request.rawHeaders.filter(
        (header, index) =>
          index % 2 === 0 && header.toLowerCase() === 'authorization',
      ).length;
      const length = request.headers['content-length'];
      const hasBody =
        request.headers['transfer-encoding'] !== undefined ||
        (length !== undefined && length !== '0');
      if (
        request.method !== 'GET' ||
        hasBody ||
        request.url !== SEASON1_CONFIRMED_COUNTRY_PATH
      )
        request.resume();
      const result = await lookup({
        method: request.method,
        path: request.url,
        hasBody,
        origin: request.headers.origin,
        authorization:
          authorizationCount === 1 ? request.headers.authorization : undefined,
        signal: abort.signal,
      });
      reply(response, result.status, result.body);
    } finally {
      response.off('close', cancel);
    }
  };
}

export function createSeason1ConfirmedCountryFetchHandler(
  input: CountryRouteConfiguration,
) {
  const lookup = createCountryLookup(input);
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const length = request.headers.get('content-length');
    const result = await lookup({
      method: request.method,
      path: url.href.slice(url.origin.length),
      hasBody:
        request.body !== null ||
        request.headers.has('transfer-encoding') ||
        (length !== null && length !== '0'),
      origin: request.headers.get('origin') ?? undefined,
      authorization: request.headers.get('authorization') ?? undefined,
      signal: request.signal,
    });
    return Response.json(result.body, {
      status: result.status,
      headers: {
        'cache-control': 'private, no-store',
        vary: 'Authorization',
        'x-content-type-options': 'nosniff',
      },
    });
  };
}
