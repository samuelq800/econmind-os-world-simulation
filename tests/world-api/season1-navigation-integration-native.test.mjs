import test from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startSeason1NavigationRehearsal } from '../support/season1-navigation-rehearsal.mjs';
const { enterConfirmedSeason1Country } = await import(
  pathToFileURL(
    resolve(
      process.env.SEASON1_REHEARSAL_BUILD_ROOT,
      'apps/world-web/src/season1-entry/confirmed-country-client.js',
    ),
  ).href
);

async function login(host, alias = 'member-a') {
  const response = await fetch(host.origin + '/__fixture/login/' + alias, {
    method: 'POST',
  });
  assert.equal(response.status, 200);
  return {
    ...(await response.json()),
    cookie: response.headers.get('set-cookie').split(';')[0],
  };
}
function provider(value) {
  return {
    currentSession: () => value.session,
    getAccessToken: async () => value.accessToken,
    subscribe: () => () => {},
  };
}
async function country(host, token, suffix = '', extraHeaders = {}) {
  return fetch(host.origin + '/v1/season1/my-country' + suffix, {
    headers: { authorization: 'Bearer ' + token, ...extraHeaders },
  });
}
async function fixture(fn) {
  const host = await startSeason1NavigationRehearsal();
  try {
    await fn(host);
  } finally {
    await host.stop();
  }
}

test('synthetic HTTP login → real signature verification → current membership/final source → country navigation', async () =>
  fixture(async (host) => {
    for (const [alias, code] of [
      ['member-a', '67'],
      ['teammate-a', '67'],
      ['member-b', '12'],
    ]) {
      const session = await login(host, alias),
        navigations = [];
      const result = await enterConfirmedSeason1Country({
        origin: host.origin,
        auth: provider(session),
        fetch,
        replace: (url) => navigations.push(url),
      });
      assert.deepEqual(result, { kind: 'NAVIGATED', countryCode: code });
      assert.deepEqual(navigations, [
        host.origin + '/?atlas=explorer&country=' + code,
      ]);
    }
    assert.equal(host.reads(), 3);
  }));
test('saved browser fixture session survives reload and re-login resolves consistently', async () =>
  fixture(async (host) => {
    const first = await login(host);
    const restored = await (
      await fetch(host.origin + '/__fixture/session', {
        headers: { cookie: first.cookie },
      })
    ).json();
    assert.deepEqual(restored.session, first.session);
    const before = await (await country(host, restored.accessToken)).json();
    assert.equal(before.kind, 'BOUND');
    await fetch(host.origin + '/__fixture/logout', {
      method: 'POST',
      headers: { cookie: first.cookie },
    });
    const signedOut = await (
      await fetch(host.origin + '/__fixture/session', {
        headers: { cookie: first.cookie },
      })
    ).json();
    assert.equal(signedOut.session, null);
    const second = await login(host);
    assert.deepEqual(
      await (await country(host, second.accessToken)).json(),
      before,
    );
  }));

test('a browser requires its own origin before asking for a session or country', async () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    value: { location: { origin: 'https://player.example' } },
    configurable: true,
  });
  try {
    const unreachable = () =>
      assert.fail('foreign origin reached an authorized operation');
    const result = await enterConfirmedSeason1Country({
      origin: 'https://other.example',
      auth: {
        currentSession: unreachable,
        getAccessToken: unreachable,
        subscribe: unreachable,
      },
      fetch: unreachable,
      replace: unreachable,
    });
    assert.deepEqual(result, { kind: 'BLOCKED', reason: 'INVALID_ORIGIN' });
  } finally {
    if (original) Object.defineProperty(globalThis, 'window', original);
    else delete globalThis.window;
  }
});

test('browser fetch is invoked without rebinding its receiver to configuration', async () =>
  fixture(async (host) => {
    const session = await login(host),
      navigations = [];
    async function browserLikeFetch(...args) {
      assert.equal(this, undefined);
      assert.equal(args[1].mode, 'same-origin');
      return fetch(...args);
    }
    const result = await enterConfirmedSeason1Country({
      origin: host.origin,
      auth: provider(session),
      fetch: browserLikeFetch,
      replace: (url) => navigations.push(url),
    });
    assert.equal(result.kind, 'NAVIGATED');
    assert.deepEqual(navigations, [
      host.origin + '/?atlas=explorer&country=67',
    ]);
  }));
test('unbound, draft-only and removed members never receive a country default', async () =>
  fixture(async (host) => {
    for (const alias of ['unbound', 'draft', 'removed']) {
      const session = await login(host, alias),
        navigations = [];
      const result = await enterConfirmedSeason1Country({
        origin: host.origin,
        auth: provider(session),
        fetch,
        replace: (url) => navigations.push(url),
      });
      assert.deepEqual(result, {
        kind: 'BLOCKED',
        reason: 'NO_CONFIRMED_COUNTRY',
      });
      assert.deepEqual(navigations, []);
    }
  }));
test('unsigned, expired, forged and wrong-audience tokens fail before the membership source', async () =>
  fixture(async (host) => {
    const now = Math.floor(Date.now() / 1000),
      valid = host.issueToken(host.user(1));
    const parts = valid.split('.');
    const changed = [...parts];
    changed[1] = Buffer.from(
      JSON.stringify({
        sub: host.user(3),
        iss: 'changed',
        aud: 'authenticated',
        iat: now - 10,
        exp: now + 600,
      }),
    ).toString('base64url');
    for (const token of [
      'unsigned.fixture.value',
      changed.join('.'),
      host.issueToken(host.user(1), { exp: now - 1 }),
      host.issueToken(host.user(1), { aud: 'other-audience' }),
      host.issueToken(host.user(1), { iss: 'https://wrong.invalid' }),
    ])
      assert.equal((await country(host, token)).status, 401);
    assert.equal(host.reads(), 0);
  }));
test('requester selectors, cookies-only and other origins do not override the verified subject', async () =>
  fixture(async (host) => {
    const session = await login(host);
    assert.equal(
      (await country(host, session.accessToken, '?country=12')).status,
      400,
    );
    assert.equal(
      (await country(host, session.accessToken, '?teamId=other')).status,
      400,
    );
    assert.equal(
      (
        await fetch(host.origin + '/v1/season1/my-country', {
          headers: { cookie: session.cookie },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await country(host, session.accessToken, '', {
          origin: 'https://other.invalid',
        })
      ).status,
      403,
    );
    const own = await country(host, session.accessToken, '', {
      'x-user-id': host.user(3),
    });
    assert.equal((await own.json()).countryCode, '67');
    assert.equal(own.headers.get('access-control-allow-origin'), null);
    assert.equal(own.headers.get('cache-control'), 'private, no-store');
    assert.equal(own.headers.get('vary'), 'Authorization');
  }));
test('duplicate bearer headers and unsupported methods are refused', async () =>
  fixture(async (host) => {
    const token = host.issueToken(host.user(1));
    const status = await new Promise((done, reject) => {
      const req = request(
        host.origin + '/v1/season1/my-country',
        {
          headers: [
            'Host',
            new URL(host.origin).host,
            'authorization',
            'Bearer ' + token,
            'authorization',
            'Bearer ' + token,
          ],
        },
        (res) => {
          res.resume();
          res.on('end', () => done(res.statusCode));
        },
      );
      req.on('error', reject);
      req.end();
    });
    assert.equal(status, 401);
    assert.equal(
      (await fetch(host.origin + '/v1/season1/my-country', { method: 'POST' }))
        .status,
      405,
    );
    assert.equal(host.reads(), 0);
  }));

test('extra source fields cannot replace the cryptographically verified subject or server scope', async () =>
  fixture(async (host) => {
    const session = await login(host);
    host.facts.verifiedSubject = host.user(3);
    host.facts.worldId = 'OTHER_WORLD';
    host.facts.seasonId = 'OTHER_SEASON';
    const response = await country(host, session.accessToken);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).countryCode, '67');
  }));
test('current membership removal and allocation release apply on the next request without cached identity', async () =>
  fixture(async (host) => {
    const { accessToken } = await login(host);
    assert.equal(
      (await (await country(host, accessToken)).json()).kind,
      'BOUND',
    );
    host.facts.memberships = host.facts.memberships.filter(
      (m) => m.userId !== host.user(1),
    );
    assert.equal(
      (await (await country(host, accessToken)).json()).kind,
      'UNBOUND',
    );
    const teammate = host.issueToken(host.user(2));
    host.facts.allocations[0].status = 'RELEASED';
    assert.equal(
      (await (await country(host, teammate)).json()).kind,
      'UNBOUND',
    );
  }));
test('missing formal source, source outage and conflicting countries fail without redirect', async () =>
  fixture(async (host) => {
    const session = await login(host),
      navigations = [];
    host.sourceAvailable(false);
    assert.equal((await country(host, session.accessToken)).status, 503);
    host.sourceAvailable(true);
    const saved = host.facts.allocations;
    host.facts.allocations = null;
    assert.equal((await country(host, session.accessToken)).status, 503);
    host.facts.allocations = [
      ...saved,
      { ...saved[0], teamId: saved[1].teamId },
    ];
    assert.equal((await country(host, session.accessToken)).status, 409);
    const result = await enterConfirmedSeason1Country({
      origin: host.origin,
      auth: provider(session),
      fetch,
      replace: (url) => navigations.push(url),
    });
    assert.equal(result.kind, 'BLOCKED');
    assert.deepEqual(navigations, []);
  }));
test('an account switch during the HTTP request cannot navigate the old member country', async () =>
  fixture(async (host) => {
    const session = await login(host);
    let listener,
      current = session.session;
    const navigations = [];
    const auth = {
      currentSession: () => current,
      getAccessToken: async () => session.accessToken,
      subscribe: (fn) => {
        listener = fn;
        return () => {};
      },
    };
    const result = await enterConfirmedSeason1Country({
      origin: host.origin,
      auth,
      fetch: async (...args) => {
        const response = await fetch(...args);
        assert.equal(response.status, 200);
        current = null;
        listener();
        return response;
      },
      replace: (url) => navigations.push(url),
    });
    assert.deepEqual(result, { kind: 'BLOCKED', reason: 'SESSION_CHANGED' });
    assert.deepEqual(navigations, []);
  }));
test('the client rejects external redirects or authority grants and never places a token in a URL', async () =>
  fixture(async (host) => {
    const session = await login(host),
      navigations = [];
    for (const body of [
      {
        ok: true,
        kind: 'BOUND',
        countryCode: '67',
        href: 'https://other.invalid/',
        worldAuthorityGranted: false,
      },
      {
        ok: true,
        kind: 'BOUND',
        countryCode: '67',
        href: '/?atlas=explorer&country=67',
        worldAuthorityGranted: true,
      },
    ]) {
      const result = await enterConfirmedSeason1Country({
        origin: host.origin,
        auth: provider(session),
        fetch: async (url, init) => {
          assert.equal(url, host.origin + '/v1/season1/my-country');
          assert.equal(new URL(url).search, '');
          assert.equal(init.credentials, 'omit');
          assert.equal(
            init.headers.authorization,
            'Bearer ' + session.accessToken,
          );
          return Response.json(body);
        },
        replace: (url) => navigations.push(url),
      });
      assert.equal(result.kind, 'BLOCKED');
    }
    assert.deepEqual(navigations, []);
    assert.equal(
      (await fetch(host.origin + '/v1/commands', { method: 'POST' })).status,
      404,
    );
  }));
