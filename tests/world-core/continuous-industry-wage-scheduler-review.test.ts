import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import {
  canonicalSha256,
  parseCanonicalCommand,
} from '../../packages/core/src/commands/command.js';
import { canonicalSerialize } from '../../packages/core/src/serialization/canonical.js';
import { SimTime } from '../../packages/core/src/numeric/sim-time.js';
import { advanceClockInput } from '../../packages/core/src/time/simulation-clock.js';
import {
  scheduledEventId,
  schedulerPriorityId,
} from '../../packages/core/src/ids.js';
import {
  advanceRunningSimulationScheduler,
  createSimulationScheduler,
  startSimulationSeason,
  scheduleEventInput,
  scheduleSimulationEvent,
  pendingDueSimulationEventsInOrder,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
} from '../../packages/core/src/time/simulation-scheduler.js';
import {
  parseContinuousWageDueSource,
  assertContinuousWagePublication,
} from '../../apps/world-api/src/runtime/registered-continuous-wage-source.js';
const digest = (s: string) => createHash('sha256').update(s).digest('hex');
const fp = 'sha256:' + 'a'.repeat(64);
const policy = 'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2';
const seed = 'sha256:' + 'b'.repeat(64);
const key =
  'INDUSTRY_WAGE_' +
  canonicalSha256(canonicalSerialize(['WORLD_TEST', seed, fp, policy]), digest)
    .slice(7)
    .toUpperCase();
const scope = {
  countryId: 'COUNTRY_01',
  facilityId: 'FACILITY_1',
  runId: 'RUN_1',
  workCommandId: 'WORK_COMMAND',
  workCommandFingerprint: fp,
  workEventId: 'WORK_EVENT',
  workEventFingerprint: fp,
  sourceRef: 'SOURCE_1',
  seedFingerprint: seed,
  admissionRef: 'ADMISSION_' + 'A'.repeat(64),
  expectedCommandId: 'COMMAND_' + key,
  idempotencyKey: key,
};
const payload = {
  schemaVersion: 'industry-operating-wage-payment-v1',
  workEventId: scope.workEventId,
  workEventFingerprint: scope.workEventFingerprint,
  policyVersion: policy,
};
// Same Core constructor used by the Worker for both new and recovered publications.
function command(overrides: Record<string, unknown> = {}) {
  return parseCanonicalCommand(
    {
      schemaVersion: 'command-v1',
      worldId: 'WORLD_TEST',
      commandId: scope.expectedCommandId,
      commandType: 'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1',
      countryId: scope.countryId,
      officeId: null,
      idempotencyKey: scope.idempotencyKey,
      actorId: 'ACTOR_WORK_1',
      authSubject: '11111111-1111-4111-8111-111111111111',
      correlationId: 'CORR_WORK_1',
      expectedWorldVersion: '7',
      simTime: '60000',
      submittedAtReal: '2026-12-24T00:00:00.000Z',
      payload,
      ...overrides,
    },
    digest,
  );
}
describe('continuous wage scheduler source timing and exact publisher handoff', () => {
  it('registers actual wage intent at current sim time, no second clock advance or altered priority', () => {
    const current = advanceRunningSimulationScheduler(
      startSimulationSeason(createSimulationScheduler()),
      advanceClockInput('6000'),
    ).state;
    const now = current.clock.simTime.toCanonicalValue();
    const event = scheduleEventInput(
      scheduledEventId('WORK_COMMAND_1'),
      'INDUSTRY_OPERATING_WAGE_DUE_V1',
      SimTime.fromTicks(now),
      'INDUSTRY_WAGE_FIXTURE_KEY',
      schedulerPriorityId('ORDER_PRIORITY_000'),
    );
    const scheduled = scheduleSimulationEvent(current, event);
    expect(scheduled.clock.simTime.toCanonicalValue()).toBe(now);
    expect(
      pendingDueSimulationEventsInOrder(scheduled).map((x) => x.eventType),
    ).toEqual(['INDUSTRY_OPERATING_WAGE_DUE_V1']);
    expect(scheduleSimulationEvent(scheduled, event)).toBe(scheduled);
    expect(
      serializeSimulationSchedulerState(
        restoreSimulationSchedulerState(
          serializeSimulationSchedulerState(scheduled),
        ),
      ),
    ).toBe(serializeSimulationSchedulerState(scheduled));
    expect(() =>
      scheduleSimulationEvent(
        current,
        scheduleEventInput(
          scheduledEventId('WORK_COMMAND_2'),
          'INDUSTRY_OPERATING_WAGE_DUE_V1',
          SimTime.fromTicks((BigInt(now) - 1n).toString()),
          'OTHER_KEY',
          schedulerPriorityId('ORDER_PRIORITY_000'),
        ),
      ),
    ).toThrow();
  });
  it.each(['QUEUED', 'FINAL'] as const)(
    'accepts the Core command returned by a %s wage publication',
    (status) => {
      const source = parseContinuousWageDueSource(scope);
      const actual = command();
      expect(actual).not.toHaveProperty('payload');
      expect(JSON.parse(actual.canonicalPayload)).toEqual(payload);
      expect(() =>
        assertContinuousWagePublication('WORLD_TEST', source, {
          status,
          command: actual,
        }),
      ).not.toThrow();
    },
  );
  it('retains source shape and command scope checks', () => {
    const source = parseContinuousWageDueSource(scope);
    expect(() =>
      parseContinuousWageDueSource({ ...scope, expectedCommandId: 'OTHER' }),
    ).toThrow();
    expect(() =>
      parseContinuousWageDueSource({ ...scope, extra: true }),
    ).toThrow();
    expect(() =>
      parseContinuousWageDueSource({ ...scope, workEventFingerprint: 'wrong' }),
    ).toThrow();
    for (const change of [
      { commandType: 'OTHER' },
      { worldId: 'WORLD_OTHER' },
      { countryId: 'COUNTRY_02' },
      { commandId: 'OTHER' },
      { officeId: 'INDUSTRY' },
      { idempotencyKey: 'OTHER_KEY' },
      { payload: { ...payload, workEventId: 'OTHER' } },
      { payload: { ...payload, workEventFingerprint: seed } },
      { payload: { ...payload, policyVersion: 'OTHER' } },
      { payload: { ...payload, schemaVersion: 'OTHER' } },
      { payload: { ...payload, extra: true } },
    ]) {
      const other = command(change);
      expect(() =>
        assertContinuousWagePublication('WORLD_TEST', source, {
          status: 'QUEUED',
          command: other,
        }),
      ).toThrow();
    }
    expect(() =>
      assertContinuousWagePublication('WORLD_TEST', source, {
        status: 'UNKNOWN',
        command: command(),
      }),
    ).toThrow();
  });
  it('does not accept an unparsed payload or an extra conflicting copy', () => {
    const source = parseContinuousWageDueSource(scope);
    const actual = command();
    const raw = { ...actual, payload, canonicalPayload: undefined };
    const conflict = {
      ...actual,
      payload: { ...payload, workEventId: 'OTHER' },
    };
    for (const invalid of [
      raw,
      conflict,
      { ...actual, canonicalPayload: '{}' },
      { ...actual, canonicalPayload: 'invalid' },
      { ...actual, fingerprint: 'bad' },
    ]) {
      expect(() =>
        assertContinuousWagePublication('WORLD_TEST', source, {
          status: 'FINAL',
          command: invalid,
        }),
      ).toThrow();
    }
  });
  it('does not associate another opening with the same work event', () => {
    const source = parseContinuousWageDueSource({
      ...scope,
      seedFingerprint: fp,
    });
    expect(() =>
      assertContinuousWagePublication('WORLD_TEST', source, {
        status: 'FINAL',
        command: command(),
      }),
    ).toThrow();
  });
});
