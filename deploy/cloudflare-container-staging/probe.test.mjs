import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleStagingContainerProbe } from './probe.mjs';

const request = (path, method = 'GET') =>
  new Request('https://staging.test' + path, { method });

test('reachable staging image stays HOLD and cannot report runtime ready', async () => {
  const health = await handleStagingContainerProbe(
    request('/healthz'),
    () => true,
  );
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    runtimeMode: 'HOLD',
    databaseConnected: false,
    authoritativeCommandsEnabled: false,
    clockEnabled: false,
    transport: 'container-reachable',
  });
  const ready = await handleStagingContainerProbe(
    request('/readyz'),
    () => true,
  );
  assert.equal(ready.status, 503);
  assert.equal(ready.headers.get('x-world-runtime-mode'), 'HOLD');
});

test('startup failure is 503 and HEAD carries no body', async () => {
  const result = await handleStagingContainerProbe(
    request('/healthz', 'HEAD'),
    () => {
      throw Error('private provider detail');
    },
  );
  assert.equal(result.status, 503);
  assert.equal(await result.text(), '');
});

test('commands, arbitrary paths and query strings do not wake the container', async () => {
  let calls = 0;
  const check = () => ++calls;
  for (const [path, method, code] of [
    ['/readyz', 'POST', 405],
    ['/api/commands', 'POST', 404],
    ['/healthz?debug=1', 'GET', 404],
  ]) {
    assert.equal(
      (await handleStagingContainerProbe(request(path, method), check)).status,
      code,
    );
  }
  assert.equal(calls, 0);
});
