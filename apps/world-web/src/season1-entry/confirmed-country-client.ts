/** Structurally compatible with the existing FormalAuthProvider. A real World
 * login provider must supply it on the World origin; OS localStorage sessions
 * are not copied across origins. Tokens remain in call memory.
 */
export interface NavigationAuthProvider {
  currentSession(): {
    readonly subject: string;
    readonly sessionRef: string;
    readonly expiresAtEpochSeconds: number;
  } | null;
  getAccessToken(): Promise<string | null>;
  subscribe(listener: () => void): () => void;
}

export async function enterConfirmedSeason1Country(input: {
  readonly origin: string;
  readonly auth: NavigationAuthProvider;
  readonly fetch: typeof fetch;
  readonly replace: (url: string) => void;
}): Promise<
  | { readonly kind: 'NAVIGATED'; readonly countryCode: string }
  | { readonly kind: 'BLOCKED'; readonly reason: string }
> {
  const blocked = (reason: string) => ({ kind: 'BLOCKED' as const, reason });
  let origin: URL;
  try {
    origin = new URL(input.origin);
  } catch {
    return blocked('INVALID_ORIGIN');
  }
  if (
    origin.origin !== input.origin ||
    (typeof window !== 'undefined' &&
      window.location.origin !== origin.origin) ||
    (origin.protocol !== 'https:' &&
      !(origin.protocol === 'http:' && origin.hostname === '127.0.0.1'))
  )
    return blocked('INVALID_ORIGIN');
  const initial = input.auth.currentSession();
  if (!initial || initial.expiresAtEpochSeconds <= Date.now() / 1_000)
    return blocked('SIGN_IN_REQUIRED');
  const expected = { ...initial };
  const abort = new AbortController();
  let changed = false;
  const stop = input.auth.subscribe(() => {
    changed = true;
    abort.abort();
  });
  const current = () => {
    const value = input.auth.currentSession();
    return (
      !changed &&
      value?.subject === expected.subject &&
      value.sessionRef === expected.sessionRef &&
      value.expiresAtEpochSeconds === expected.expiresAtEpochSeconds &&
      value.expiresAtEpochSeconds > Date.now() / 1_000
    );
  };
  const timer = setTimeout(() => abort.abort(), 5_000);
  try {
    const token = await input.auth.getAccessToken();
    if (!current()) return blocked('SESSION_CHANGED');
    if (!token || token.length > 8_192 || !/^[A-Za-z0-9._~-]+$/u.test(token))
      return blocked('SIGN_IN_REQUIRED');
    // Browser-native fetch must not be called with the options object as this.
    const requestFetch = input.fetch;
    const response = await requestFetch(
      new URL('/v1/season1/my-country', origin).href,
      {
        method: 'GET',
        mode: 'same-origin',
        headers: { authorization: `Bearer ${token}` },
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: abort.signal,
      },
    );
    if (!current()) return blocked('SESSION_CHANGED');
    if (!response.ok) return blocked('LOOKUP_UNAVAILABLE');
    const payload = await response.text();
    if (payload.length > 4_096) return blocked('INVALID_RESPONSE');
    const body: unknown = JSON.parse(payload);
    if (!body || typeof body !== 'object' || Array.isArray(body))
      return blocked('INVALID_RESPONSE');
    const data = body as Record<string, unknown>;
    if (data.ok !== true || data.worldAuthorityGranted !== false)
      return blocked('INVALID_RESPONSE');
    if (data.kind === 'UNBOUND') return blocked('NO_CONFIRMED_COUNTRY');
    if (
      data.kind !== 'BOUND' ||
      Object.keys(data).sort().join(',') !==
        'countryCode,href,kind,ok,worldAuthorityGranted' ||
      typeof data.countryCode !== 'string' ||
      !/^(0[1-9]|[1-6][0-9]|70)$/u.test(data.countryCode) ||
      data.href !== `/?atlas=explorer&country=${data.countryCode}`
    )
      return blocked('INVALID_RESPONSE');
    if (!current()) return blocked('SESSION_CHANGED');
    input.replace(new URL(data.href as string, origin).href);
    return { kind: 'NAVIGATED', countryCode: data.countryCode };
  } catch {
    return blocked(changed ? 'SESSION_CHANGED' : 'LOOKUP_UNAVAILABLE');
  } finally {
    clearTimeout(timer);
    stop();
  }
}
