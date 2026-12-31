import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as C from '@econmind/core';
import { createBeneficialHousingRentChildCoreFixture } from './beneficial-housing-rent-child-test-only.ts';
const sha = (s) => createHash('sha256').update(s).digest('hex');
test('Core counts derive all genuine country leases and require actual immutable paid effects', () => {
  const f = createBeneficialHousingRentChildCoreFixture(70);
  const financial = C.rebuildV08LedgersFromLineage({
    seed: f.seed,
    sha256Hex: sha,
  }).financial;
  const values = f.receipts.map((receipt) => ({
    receipt,
    state: C.createBeneficialHousingRentState(receipt),
  }));
  const initial = C.deriveGenuineBeneficialRentPaidCounts(
    { financial, values },
    sha,
  );
  assert.equal(initial.length, 70);
  assert.ok(initial.every((x) => x.paidPeriodCount === '0'));
  assert.throws(
    () =>
      C.deriveGenuineBeneficialRentPaidCounts(
        { financial, values: [values[0], values[0]] },
        sha,
      ),
    /unique/,
  );
  assert.throws(
    () =>
      C.deriveGenuineBeneficialRentPaidCounts(
        {
          financial,
          values: [
            { receipt: values[0].receipt, state: { ...values[0].state } },
          ],
        },
        sha,
      ),
    /genuine/,
  );
  const { receipt, state } = values[0],
    leaseId = receipt.leases[0].leaseId,
    periodIndex = '0',
    simTime = C.SimTime.fromTicks('11');
  const draft = C.prepareBeneficialHousingRent(
    {
      receipt,
      state,
      financialBefore: financial,
      leaseId,
      periodIndex,
      simTime,
    },
    sha,
  );
  const command = C.parseCanonicalCommand(
    {
      schemaVersion: C.COMMAND_SCHEMA_VERSION,
      worldId: receipt.worldId,
      countryId: receipt.countryId,
      actorId: 'ACTOR_TEST_ONLY_RENT_WORKER',
      authSubject: '00000000-0000-4000-8000-000000000001',
      commandId: 'COMMAND_RENT_COUNT',
      commandType: C.BENEFICIAL_HOUSING_RENT_COMMAND,
      correlationId: 'CORRELATION_RENT_COUNT',
      expectedWorldVersion: financial.worldVersion,
      idempotencyKey: draft.idempotencyKey,
      officeId: null,
      payload: draft.commandPayload,
      simTime: simTime.toCanonicalValue(),
      submittedAtReal: '2026-10-28T00:00:00.000Z',
    },
    sha,
  );
  const event = C.parseAuthoritativeEvent(
    {
      schemaVersion: C.EVENT_SCHEMA_VERSION,
      worldId: receipt.worldId,
      eventId: 'EVENT_RENT_COUNT',
      eventType: C.BENEFICIAL_HOUSING_RENT_EVENT,
      sequence: '1',
      worldVersion: '1',
      simTime: simTime.toCanonicalValue(),
      causationCommandId: command.commandId,
      correlationId: command.correlationId,
      correctsEventId: null,
      payload: draft.eventPayload,
      recordedAtReal: '2026-10-28T00:00:00.000Z',
    },
    sha,
  );
  const transition = C.createAuthoritativeTransition({
    command,
    worldVersionBefore: '0',
    worldVersionAfter: '1',
    events: [event],
  });
  const paid = C.settleBeneficialHousingRent(
    {
      receipt,
      state,
      financialBefore: financial,
      command,
      transition,
      leaseId,
      periodIndex,
    },
    sha,
  );
  assert.equal(paid.outcome, 'APPLIED');
  assert.throws(
    () =>
      C.deriveGenuineBeneficialRentPaidCounts(
        { financial: paid.financial, values },
        sha,
      ),
    /unrecorded actual rent/,
  );
  const current = C.deriveGenuineBeneficialRentPaidCounts(
    {
      financial: paid.financial,
      values: [{ receipt, state: paid.state }, ...values.slice(1)],
    },
    sha,
  );
  assert.equal(current.length, 70);
  assert.equal(current.find((v) => v.leaseId === leaseId).paidPeriodCount, '1');
  assert.equal(current.filter((v) => v.paidPeriodCount === '0').length, 69);
});
