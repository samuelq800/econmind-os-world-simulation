/** SYNTHETIC LOOPBACK REHEARSAL ONLY. No production sessions, database, keys,
 * Supabase accounts, seats, grants, economic routes or deployment calls.
 */
import { createServer } from 'node:http';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const buildRoot = process.env.SEASON1_REHEARSAL_BUILD_ROOT;
if (!buildRoot) throw new Error('EXPLICIT_REHEARSAL_BUILD_ROOT_REQUIRED');
const moduleUrl = (file) => pathToFileURL(resolve(buildRoot, file)).href;
const { createSeason1ConfirmedCountryRoute, SEASON1_CONFIRMED_COUNTRY_PATH } =
  await import(
    moduleUrl(
      'apps/world-api/src/integration/season1-confirmed-country-route.js',
    )
  );
const { createSupabaseJwksSignatureVerifier } = await import(
  moduleUrl(
    'apps/world-api/src/integration/supabase-jwks-signature-verifier.js',
  )
);
const { createSeason1LobbySupabaseMyTeamReader } = await import(
  moduleUrl('apps/world-api/src/integration/season1-lobby-supabase-reader.js')
);
const { createSeason1ConfirmedManifestSource } = await import(
  moduleUrl(
    'apps/world-api/src/integration/season1-confirmed-manifest-source.js',
  )
);
const { resolveConfirmedCountryNavigation } = await import(
  moduleUrl(
    'apps/world-api/src/integration/season1-confirmed-country-navigation.js',
  )
);

export async function startSeason1NavigationRehearsal() {
  const project = 'abcdefghijklmnopqrst';
  const issuer = `https://${project}.supabase.co/auth/v1`;
  const jwksUrl = issuer + '/.well-known/jwks.json';
  const { privateKey, publicKey } = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
  });
  const jwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid: 'RehearsalKey',
    alg: 'ES256',
    use: 'sig',
  };
  const verifier = createSupabaseJwksSignatureVerifier({
    projectRef: project,
    expectedIssuer: issuer,
    jwksUrl,
    fetch: async (url) => {
      if (url !== jwksUrl) throw new Error('UNEXPECTED_SYNTHETIC_JWKS_REQUEST');
      const response = Response.json({ keys: [jwk] });
      // Synthetic upstream response retains the exact pinned transport URL;
      // the real verifier intentionally rejects URL-less or redirected JWKS.
      Object.defineProperty(response, 'url', { value: jwksUrl });
      return response;
    },
  });
  const seasonId = '20000000-0000-4000-8000-000000000001';
  const worldId = 'WORLD_REHEARSAL';
  const team = (n) => `30000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const user = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const aliases = {
    'member-a': user(1),
    'teammate-a': user(2),
    'member-b': user(3),
    unbound: user(4),
    draft: user(5),
    removed: user(6),
    expired: user(1),
  };
  const membership = (n, teamNumber) => ({
    seasonId,
    teamId: team(teamNumber),
    userId: user(n),
    accountActive: true,
    teamActive: true,
  });
  const allocation = (teamNumber, code, status = 'CONFIRMED') => ({
    seasonId,
    worldId,
    teamId: team(teamNumber),
    countryCode: code,
    worldCountryId: `COUNTRY_REHEARSAL_${code}`,
    status,
    confirmedAt: '2026-11-29T00:00:00Z',
    confirmationRef: `SYNTHETIC_CONFIRMATION_${teamNumber}`,
  });
  const facts = {
    memberships: [
      membership(1, 1),
      membership(2, 1),
      membership(3, 2),
      membership(4, 3),
      membership(5, 4),
    ],
    allocations: [
      allocation(1, '67'),
      allocation(2, '12'),
      allocation(4, '52', 'DRAFT'),
    ],
  };
  let reads = 0,
    sourceAvailable = true;
  const sessions = new Map();
  const issueToken = (subject, overrides = {}) => {
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub: subject,
      iss: issuer,
      aud: 'authenticated',
      iat: now - 10,
      exp: now + 600,
      ...overrides,
    };
    const data = [
      Buffer.from(
        JSON.stringify({ alg: 'ES256', kid: 'RehearsalKey', typ: 'JWT' }),
      ).toString('base64url'),
      Buffer.from(JSON.stringify(claims)).toString('base64url'),
    ].join('.');
    return (
      data +
      '.' +
      sign('sha256', Buffer.from(data), {
        key: privateKey,
        dsaEncoding: 'ieee-p1363',
      }).toString('base64url')
    );
  };
  const json = (res, status, value) => {
    res.writeHead(status, {
      'content-type': 'application/json',
      'cache-control': 'private, no-store',
    });
    res.end(JSON.stringify(value));
  };
  const cookieSession = (req) =>
    sessions.get(
      /(?:^|;\s*)season1_fixture=([a-f0-9-]+)/u.exec(
        req.headers.cookie ?? '',
      )?.[1],
    );
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Season 1 synthetic navigation rehearsal</title>
    <h1>Season 1 navigation rehearsal</h1><p>SYNTHETIC DATA ONLY — no production login or economic permissions.</p>
    <p id="status" role="status">Checking formal country…</p>
    <p>World-origin fixture sign-in (not a real account):</p>
    <div>${Object.keys(aliases)
      .map((name) => `<button data-login="${name}">Sign in ${name}</button>`)
      .join(' ')}</div>
    <p><button id="logout">Sign out fixture</button> <a href="/season1/entry/">Enter World</a></p>
    <p>Only the existing public geography route is selected. No Office or command route is mounted.</p>
    <script type="module" src="/__fixture/page.js"></script></html>`;
  const pageScript = `import {enterConfirmedSeason1Country} from '/__fixture/client.js';
    const status = document.querySelector('#status');
    let session = null, token = null; const listeners = new Set();
    const changed = () => {for (const listener of listeners) listener();};
    const auth = {currentSession:()=>session,getAccessToken:async()=>token,subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);}};
    async function run(){
      status.textContent='Checking formal country…';
      const result=await enterConfirmedSeason1Country({origin:location.origin,auth,fetch,replace:url=>{if(url!==location.href) location.replace(url);}});
      if(result.kind==='BLOCKED'&&(location.pathname!=='/season1/entry/'||location.search))history.replaceState(null,'','/season1/entry/');
      status.textContent=result.kind==='NAVIGATED'?'Assigned country '+result.countryCode+' · SYNTHETIC geography only':'Blocked: '+result.reason;
    }
    for(const button of document.querySelectorAll('[data-login]')) button.addEventListener('click',async()=>{
      const response=await fetch('/__fixture/login/'+button.dataset.login,{method:'POST'});
      const data=await response.json();changed();session=data.session;token=data.accessToken;await run();
    });
    document.querySelector('#logout').addEventListener('click',async()=>{
      await fetch('/__fixture/logout',{method:'POST'});changed();session=null;token=null;
      if(location.pathname!=='/season1/entry/'||location.search)location.replace('/season1/entry/');else await run();
    });
    const response=await fetch('/__fixture/session',{cache:'no-store'});const data=await response.json();
    session=data.session;token=data.accessToken;await run();`;
  let origin, route;
  const server = createServer((req, res) => {
    void (async () => {
      const path = new URL(req.url, 'http://127.0.0.1').pathname;
      if (path === SEASON1_CONFIRMED_COUNTRY_PATH) return route(req, res);
      if (path.startsWith('/__fixture/login/') && req.method === 'POST') {
        if (req.headers.origin && req.headers.origin !== origin)
          return json(res, 403, { error: 'ORIGIN' });
        const alias = path.slice('/__fixture/login/'.length);
        if (!Object.hasOwn(aliases, alias))
          return json(res, 404, { error: 'UNKNOWN_FIXTURE' });
        const now = Math.floor(Date.now() / 1000),
          subject = aliases[alias];
        const accessToken = issueToken(
          subject,
          alias === 'expired' ? { exp: now - 1 } : {},
        );
        const session = {
          subject,
          sessionRef: randomUUID(),
          expiresAtEpochSeconds: alias === 'expired' ? now - 1 : now + 600,
        };
        const id = randomUUID();
        sessions.set(id, { session, accessToken });
        res.setHeader(
          'set-cookie',
          'season1_fixture=' + id + '; HttpOnly; SameSite=Strict; Path=/',
        );
        return json(res, 200, { session, accessToken });
      }
      if (path === '/__fixture/logout' && req.method === 'POST') {
        if (req.headers.origin && req.headers.origin !== origin)
          return json(res, 403, { error: 'ORIGIN' });
        const id = /(?:^|;\s*)season1_fixture=([a-f0-9-]+)/u.exec(
          req.headers.cookie ?? '',
        )?.[1];
        sessions.delete(id);
        res.setHeader(
          'set-cookie',
          'season1_fixture=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0',
        );
        return json(res, 200, { ok: true });
      }
      if (path === '/__fixture/session' && req.method === 'GET')
        return json(
          res,
          200,
          cookieSession(req) ?? { session: null, accessToken: null },
        );
      if (path === '/__fixture/page.js' || path === '/__fixture/client.js') {
        res.writeHead(200, {
          'content-type': 'text/javascript',
          'cache-control': 'no-store',
        });
        return res.end(
          path.endsWith('page.js')
            ? pageScript
            : await readFile(
                resolve(
                  buildRoot,
                  'apps/world-web/src/season1-entry/confirmed-country-client.js',
                ),
              ),
        );
      }
      if (
        req.method === 'GET' &&
        ['/', '/season1/entry/', '/os/season1/my-team/'].includes(path)
      ) {
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy':
            "default-src 'none'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
        });
        return res.end(html);
      }
      return json(res, 404, {
        error: 'NOT_MOUNTED',
        worldAuthorityGranted: false,
      });
    })().catch(() => {
      if (!res.headersSent) json(res, 503, { error: 'REHEARSAL_UNAVAILABLE' });
      else res.end();
    });
  });
  await new Promise((resolveListen) =>
    server.listen(0, '127.0.0.1', resolveListen),
  );
  origin = `http://127.0.0.1:${server.address().port}`;
  route = createSeason1ConfirmedCountryRoute({
    browserOrigin: origin,
    expectedIssuer: issuer,
    audience: 'authenticated',
    seasonId,
    verifier,
    source: {
      async readCountry(request) {
        reads++;
        if (!sourceAvailable) throw new Error('SYNTHETIC_SOURCE_UNAVAILABLE');
        const snapshot = structuredClone(facts);
        const reader = createSeason1LobbySupabaseMyTeamReader({
          configuration: {
            projectRef: project,
            origin: `https://${project}.supabase.co`,
            publishableKey: 'sb_publishable_synthetic_rehearsal_123456',
          },
          fetch: async (url, init) => {
            if (
              url !==
                `https://${project}.supabase.co/rest/v1/rpc/get_world_preseason_my_team` ||
              init.body !== '{}'
            )
              throw new Error('UNEXPECTED_FIXTURE_RPC');
            const token = new Headers(init.headers)
              .get('authorization')
              .slice(7);
            const claims = await verifier.verify(token);
            const own = snapshot.memberships.find(
              (m) => m.userId === claims.sub,
            );
            if (!own)
              return Response.json({
                team: null,
                membership: null,
                members: [],
              });
            if (!own.accountActive)
              return Response.json(
                { error: 'SYNTHETIC_ACCOUNT_INACTIVE' },
                { status: 403 },
              );
            const peers = snapshot.memberships.filter(
                (m) => m.teamId === own.teamId,
              ),
              captain = user(90 + Number(own.teamId.slice(-2)));
            return Response.json({
              team: {
                id: own.teamId,
                name: 'Synthetic team',
                code: 'SYNTHETIC_TEAM',
                description: '',
                capacity: 6,
                status: own.teamActive ? 'recruiting' : 'frozen',
                recruitmentLocked: true,
                recruitmentMode: 'open',
                preferredLanguage: 'English',
                teamStyle: 'balanced',
                captainUserId: captain,
              },
              membership: { memberRole: 'member', isReady: false },
              members: [
                {
                  userId: captain,
                  displayName: 'Synthetic captain',
                  schoolName: null,
                  memberRole: 'captain',
                  rolePreferences: [],
                  isReady: false,
                  joinedAt: '2026-11-01T00:00:00Z',
                },
                ...peers.map((m) => ({
                  userId: m.userId,
                  displayName: 'Synthetic member',
                  schoolName: null,
                  memberRole: 'member',
                  rolePreferences: [],
                  isReady: false,
                  joinedAt: '2026-11-01T00:00:00Z',
                })),
              ],
            });
          },
        });
        const source = createSeason1ConfirmedManifestSource({
          reader,
          seasonId,
          worldId,
          allocations: snapshot.allocations,
        });
        const resolved = await source.readSnapshot({ ...request, worldId });
        return resolveConfirmedCountryNavigation({
          verifiedSubject: request.verifiedSubject,
          seasonId,
          worldId,
          memberships: resolved.memberships,
          allocations: resolved.allocations,
        });
      },
    },
  });
  return {
    origin,
    facts,
    issueToken,
    user,
    reads: () => reads,
    sourceAvailable: (value) => {
      sourceAvailable = value;
    },
    stop: () => new Promise((done) => server.close(done)),
  };
}

if (process.argv.includes('--serve')) {
  const rehearsal = await startSeason1NavigationRehearsal();
  console.log(
    JSON.stringify({
      mode: 'SYNTHETIC_LOOPBACK_ONLY',
      origin: rehearsal.origin,
      entry: rehearsal.origin + '/season1/entry/',
    }),
  );
}
