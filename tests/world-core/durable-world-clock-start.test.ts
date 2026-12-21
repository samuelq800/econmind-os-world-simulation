// Synthetic journal replay only. Fixture references confer no authority.
import { describe, expect, it } from 'vitest';
import {
  createSimulationScheduler,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
  scheduleEventInput,
  scheduleSimulationEvent,
  scheduledEventId,
  SimTime,
} from '@econmind/core';
import {
  clockDigest,
  deriveClockRecord,
  replayClockRecords,
  type ClockHead,
} from '../../apps/world-worker/src/time/clock-contracts.js';
import {
  fixtureBinding,
  fixtureIntent,
  fixtureObservation,
} from '../support/isolated-world-clock-fixture.js';

const world = 'CLOCK_ISOLATED_START_250';
const operation = 'START_TEST_' + clockDigest('fixture intent').toUpperCase();
const source = 'OBS_START_' + clockDigest('fixture observation').toUpperCase();
const preopen = scheduleSimulationEvent(
  createSimulationScheduler(),
  scheduleEventInput(
    scheduledEventId('FIXED_EVENT_A'),
    'TEST_OBLIGATION',
    SimTime.fromTicks('100'),
    'FIXED_PENDING',
  ),
);

function journal(scope = world, state = preopen) {
  const bindingBytes = fixtureBinding(scope, {
    baseSchedulerBytes: serializeSimulationSchedulerState(state),
  });
  const leaseObservedAtReal = '2026-01-01T00:00:00.000Z';
  const init = deriveClockRecord({
    bindingBytes,
    intentBytes: fixtureIntent(bindingBytes, 'INIT', 'INIT', null),
    sourceBytes: fixtureObservation(bindingBytes, 'SOURCE_INIT', '1000'),
    previous: null,
    leaseObservedAtReal,
  });
  function start(previous: ClockHead, id = operation, sourceRef = source) {
    return deriveClockRecord({
      bindingBytes,
      intentBytes: fixtureIntent(
        bindingBytes,
        id,
        'TEST_ONLY_START',
        previous,
        { sourceRef },
      ),
      sourceBytes: fixtureObservation(bindingBytes, sourceRef, '501000'),
      previous,
      leaseObservedAtReal,
    });
  }
  return { bindingBytes, init, start };
}

describe('isolated PREOPEN start record', () => {
  it('replays the exact record without accruing preopen time or consuming the pending event', () => {
    const { bindingBytes, init, start } = journal();
    const first = start(init.head);
    const bytes = [init.originalBytes, first.originalBytes];
    expect(replayClockRecords(bindingBytes, bytes.slice(0, 1))).toEqual([init]);
    expect(replayClockRecords(bindingBytes, bytes)).toEqual([init, first]);
    expect(
      restoreSimulationSchedulerState(init.head.stateBytes).seasonStatus,
    ).toBe('PREOPEN');
    expect(JSON.parse(first.head.stateBytes)).toEqual({
      ...JSON.parse(init.head.stateBytes),
      seasonStatus: 'RUNNING',
    });
    expect(JSON.parse(first.originalBytes)).toMatchObject({
      classification: 'TEST_ONLY_NOT_AUTHORITY',
      revision: '2',
      activeRealMilliseconds: '0',
      predecessorHash: init.recordHash,
    });
    expect(first.head.anchorRealMs).toBe('501000');
    expect(first.recordHash).toBe(clockDigest(first.originalBytes));
    expect(() =>
      replayClockRecords(bindingBytes, [...bytes, first.originalBytes]),
    ).toThrow('CLOCK_PREDECESSOR_CONFLICT');
    expect(() => start(first.head)).toThrow('CLOCK_TEST_START_SCOPE');
  });

  it.each([
    ['foreign world', 'CLOCK_ISOLATED_OTHER', operation, source],
    ['unscoped intent', world, 'OTHER', source],
    ['unscoped observation', world, operation, 'OTHER'],
  ] as const)('refuses %s', (_, scope, id, ref) => {
    const { init, start } = journal(scope);
    expect(() => start(init.head, id, ref)).toThrow('CLOCK_TEST_START_SCOPE');
  });

  it('preserves the Core transition rule for an already running initial state', () => {
    const { init, start } = journal();
    const running = restoreSimulationSchedulerState(
      start(init.head).head.stateBytes,
    );
    const other = journal(world, running);
    expect(() => other.start(other.init.head)).toThrow(
      'Cannot transition RUNNING to RUNNING',
    );
  });
});
