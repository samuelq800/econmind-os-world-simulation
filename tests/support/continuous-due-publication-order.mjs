// Isolated contract test: when an actual durable link or receipt already
// exists the resident does not reread the now advanced paid frontier.
import assert from 'node:assert/strict';
import { createRegisteredContinuousDueStage } from '../../apps/world-api/dist/runtime/registered-continuous-clock.js';
const h = { revision: '1', factSha256: 'a'.repeat(64) };
const due = [{ scheduledEventId: 'BENEFICIAL_RENT_TEST' }];
const backlog = {
  state: 'BACKLOG',
  dueKey: 'b'.repeat(64),
  commandId: 'CMD_TEST',
};
async function check(output, expected, expectedCalls, expectedOrder) {
  const order = [];
  const results = [...output];
  const stage = createRegisteredContinuousDueStage({
    worldId: 'WORLD_TEST',
    registrationRef: 'REG_TEST',
    checkInMs: 100,
    database: {
      async query() {
        order.push('READ_DURABLE');
        assert(results.length);
        return { rows: [{ d: results.shift() }] };
      },
    },
    async publishDomainDue() {
      order.push('PUBLISH_REAL_PORT');
    },
  });
  assert.deepEqual(await stage({ head: h, due }), {
    state: expected,
    checkInMs: 100,
  });
  assert.equal(
    order.filter((x) => x === 'PUBLISH_REAL_PORT').length,
    expectedCalls,
  );
  assert.deepEqual(order, expectedOrder);
}
await check([backlog], 'BACKLOG', 0, ['READ_DURABLE']);
await check([{ state: 'HOLD' }], 'HOLD', 0, ['READ_DURABLE']);
await check(
  [{ state: 'HOLD', needsPublication: true }, backlog],
  'BACKLOG',
  1,
  ['READ_DURABLE', 'PUBLISH_REAL_PORT', 'READ_DURABLE'],
);
await check(
  [
    { state: 'HOLD', needsPublication: true },
    { state: 'HOLD', needsPublication: true },
  ],
  'HOLD',
  1,
  ['READ_DURABLE', 'PUBLISH_REAL_PORT', 'READ_DURABLE'],
);
console.log('TEST_ONLY_EXISTING_DUE_LINK_NO_REPUBLISH_PASS');
