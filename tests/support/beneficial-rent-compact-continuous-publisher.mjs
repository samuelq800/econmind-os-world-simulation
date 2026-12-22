import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as C from '@econmind/core';
import { createRegisteredBeneficialRentDuePublisher as create } from '../../apps/world-api/src/runtime/registered-continuous-beneficial-rent-publisher.ts';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const worldId = 'WORLD_TEST_ONLY_RENT',
  registrationRef = 'REGISTRATION_TEST_RENT',
  countryId = 'COUNTRY_01',
  leaseId = 'LEASE_1',
  periodIndex = '0',
  genesisReceiptFingerprint = 'sha256:' + 'a'.repeat(64);
const expectedIdempotencyKey =
  'BENEFICIAL_RENT_' +
  C.canonicalSha256(
    C.canonicalHashInput({
      receipt: genesisReceiptFingerprint,
      leaseId,
      periodIndex,
    }),
    sha,
  )
    .slice(7, 55)
    .toUpperCase();
const head = { revision: '1', factSha256: 'b'.repeat(64), simTime: '11' };
const due = {
  kind: 'BENEFICIAL_RENT',
  countryId,
  leaseId,
  periodIndex,
  genesisReceiptFingerprint,
  expectedIdempotencyKey,
  dueSimTime: '11',
  lockedSimTime: '11',
  expectedWorldVersion: '0',
};
function command(overrides = {}) {
  return C.parseCanonicalCommand(
    {
      schemaVersion: C.COMMAND_SCHEMA_VERSION,
      worldId,
      countryId,
      actorId: 'ACTOR_TEST_ONLY_RENT',
      authSubject: '00000000-0000-4000-8000-000000000001',
      commandId: 'COMMAND_TEST_RENT',
      commandType: C.BENEFICIAL_HOUSING_RENT_COMMAND,
      correlationId: 'CORRELATION_TEST_RENT',
      expectedWorldVersion: '0',
      idempotencyKey: expectedIdempotencyKey,
      officeId: null,
      payload: {
        schemaVersion: 'beneficial-housing-rent-command.v1',
        genesisReceiptFingerprint,
        leaseId,
        periodIndex,
      },
      simTime: '11',
      submittedAtReal: '2026-10-28T00:00:00.000Z',
      ...overrides,
    },
    sha,
  );
}
function harness(value, make = command) {
  const calls = [],
    scope = [];
  const database = {
    transaction: async (fn) =>
      fn({
        query: async (sql, args) => {
          calls.push({ sql, args });
          return sql.startsWith('set ')
            ? { rows: [] }
            : { rows: [{ s: value }] };
        },
      }),
  };
  const run = create({
    worldId,
    registrationRef,
    database,
    publish: async (s) => {
      scope.push(s);
      return make();
    },
  });
  return { run, calls, scope };
}
test('exact registered read-only snapshot and actual canonical Core publication scope', async () => {
  const h = harness(due);
  await h.run(head);
  assert.equal(
    h.calls[0].sql,
    'set transaction isolation level repeatable read read only',
  );
  assert.deepEqual(h.calls[1].args, [
    worldId,
    registrationRef,
    head.revision,
    head.factSha256,
  ]);
  assert.equal(h.scope.length, 1);
  assert.equal(h.scope[0].expectedIdempotencyKey, expectedIdempotencyKey);
  assert.equal(h.scope[0].expectedWorldVersion, '0');
  assert.equal(h.scope[0].lockedSimTime, '11');
  const none = harness(null);
  await none.run(head);
  assert.equal(none.scope.length, 0);
});
test('wrong key fails closed before publisher; wrong canonical command latches HOLD', async () => {
  const key = harness({ ...due, expectedIdempotencyKey: 'BAD_KEY' });
  await assert.rejects(key.run(head), /CONTINUOUS_RENT_DUE_KEY/);
  assert.equal(key.scope.length, 0);
  const wrong = harness(due, () => command({ countryId: 'COUNTRY_02' }));
  await assert.rejects(wrong.run(head), /PUBLISHER_ORIGINAL_SCOPE/);
  assert.equal(wrong.scope.length, 1);
  await assert.rejects(wrong.run(head), /RECOVERY_REQUIRED/);
  assert.equal(wrong.scope.length, 1);
});
