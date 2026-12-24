// Disposable runtime review only; no registration, owner grant, SQL dispatch or real DB.
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { describe, it, expect } from 'vitest';
import {
  createSimulationScheduler,
  startSimulationSeason,
  scheduleSimulationEvent,
  scheduleEventInput,
  scheduledEventId,
  SimTime,
  completeDueSimulationEvent,
  serializeSimulationSchedulerState,
  canonicalSerialize,
} from '@econmind/core';
import { verifyCurrentV1CompletedArchive } from '../../apps/world-api/src/runtime/registered-continuous-schedule-compaction-review.js';
import { createRegisteredContinuousClockPort } from '../../apps/world-api/src/runtime/registered-continuous-clock.js';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const world = 'SYNTHETIC_WORLD';
type Port = ReturnType<typeof createRegisteredContinuousClockPort>;
type Observation = Parameters<Port['advanceAndStage']>[0];
type Lease = Parameters<Port['advanceAndStage']>[1];
type Head = Parameters<
  NonNullable<
    Parameters<
      typeof createRegisteredContinuousClockPort
    >[0]['compactCompletedSchedule']
  >
>[0];

async function fixture() {
  let s = startSimulationSeason(createSimulationScheduler());
  const ids: string[] = [];
  for (let n = 0; n < 65; n++) {
    const tok = String(n).padStart(3, '0');
    const id = scheduledEventId('EVENT_' + tok);
    ids.push(id);
    s = scheduleSimulationEvent(
      s,
      scheduleEventInput(
        id,
        'SYNTHETIC_EVENT',
        SimTime.fromTicks('0'),
        'KEY_' + tok,
      ),
    );
    s = completeDueSimulationEvent(s, id).state;
  }
  const beforeBytes = serializeSimulationSchedulerState(s);
  const original: unknown = JSON.parse(beforeBytes);
  const parsed = original as { scheduledEvents: unknown[] };
  const afterBytes = canonicalSerialize({
    ...parsed,
    scheduledEvents: parsed.scheduledEvents.slice(64),
  });
  const before = {
    startReceiptId: 'START_FIXTURE',
    revision: '65',
    observedAt: '2026-01-01T00:00:00.000Z',
    simTime: '0',
    schedulerBytes: beforeBytes,
    schedulerSha256: sha(beforeBytes),
    factSha256: sha('prior'),
  };
  const archived = ids
    .slice(0, 64)
    .map((eventId, i) => ({
      eventId,
      dueKey: sha('due' + i),
      receiptSha256: sha('receipt' + i),
    }));
  const after = {
    ...before,
    revision: '66',
    schedulerBytes: afterBytes,
    schedulerSha256: sha(afterBytes),
    factSha256: '',
  };
  const db = new PGlite();
  try {
    const { rows } = await db.query<{ fact: string }>(
      "select jsonb_build_array('season1-completed-prefix-archive-v1',$1::text,$2::text,$3::text,$4::text,$5::text,$6::text,$7::jsonb,$8::text)::text fact",
      [
        world,
        before.startReceiptId,
        after.revision,
        before.factSha256,
        before.observedAt,
        before.simTime,
        JSON.stringify(archived),
        after.schedulerSha256,
      ],
    );
    after.factSha256 = sha(rows[0]!.fact);
  } finally {
    await db.close();
  }
  return {
    before,
    after,
    archived,
    result: { state: 'COMPACTED', archived, checkpoint: after },
  };
}
const obs = {
  worldId: world,
  workerId: 'WORKER_FIXTURE',
  registrationRef: 'REG_FIXTURE',
  executionMode: 'CONTINUOUS',
  mode: 'RUNNING',
  recovery: 'CLEAR',
  revision: '65',
  intake: 'CLOSED',
  observedAtReal: '2026-01-01T00:00:00.000Z',
  checkInMs: 1000,
} as const satisfies Observation;
const lease = {
  worldId: world,
  holderId: 'WORKER_FIXTURE',
  fencingToken: '1',
} as unknown as Lease;
function mockPort(first: Head, second: Head, compact?: unknown) {
  let reads = 0,
    regs = 0,
    compacts = 0,
    stages = 0;
  const port = createRegisteredContinuousClockPort({
    worldId: world,
    workerId: 'WORKER_FIXTURE',
    registrationRef: 'REG_FIXTURE',
    fencingToken: '1',
    checkInMs: 1000,
    database: {
      async query<Row extends object>(sql: string) {
        expect(sql).toMatch(
          /^select world_v2.read_season1_runtime_clock_checkpoint/,
        );
        reads++;
        return {
          rows: [{ s: reads === 1 ? first : second } as unknown as Row],
        };
      },
    },
    ...(compact === undefined
      ? {}
      : {
          async compactCompletedSchedule(h: Head) {
            expect(h.factSha256).toBe(first.factSha256);
            compacts++;
            return compact;
          },
        }),
    async registerSchedule() {
      regs++;
      return 'REGISTERED';
    },
    async stageDue() {
      stages++;
      throw Error('unexpected stage');
    },
  });
  return { port, counters: () => ({ reads, regs, compacts, stages }) };
}

describe('review-only completed-prefix runtime verification', () => {
  it('uses the actual Core scheduler and disposable PG JSONB fact, rejects shape and fact tampering, and holds before registration', async () => {
    const { before, after, archived, result } = await fixture();
    expect(verifyCurrentV1CompletedArchive(world, before, result)).toEqual(
      after,
    );
    const changed = structuredClone(result);
    changed.archived[0]!.receiptSha256 = sha('changed');
    expect(() =>
      verifyCurrentV1CompletedArchive(world, before, changed),
    ).toThrow(/FACT_OR_CORE/);
    expect(() =>
      verifyCurrentV1CompletedArchive('OTHER_WORLD', before, result),
    ).toThrow(/FACT_OR_CORE/);
    expect(() =>
      verifyCurrentV1CompletedArchive(
        world,
        { ...before, revision: [65] },
        result,
      ),
    ).toThrow(/FIELD/);
    expect(() =>
      verifyCurrentV1CompletedArchive(world, before, {
        ...result,
        extra: true,
      }),
    ).toThrow(/SHAPE/);
    expect(() =>
      verifyCurrentV1CompletedArchive(world, before, { state: 'CURRENT' }),
    ).toThrow(/CURRENT/);
    expect(
      verifyCurrentV1CompletedArchive(world, after, { state: 'CURRENT' }),
    ).toBeNull();
    let getters = 0;
    const getterArray = [...archived];
    Object.defineProperty(getterArray, '0', {
      get() {
        getters++;
        return archived[0];
      },
      enumerable: true,
    });
    expect(() =>
      verifyCurrentV1CompletedArchive(world, before, {
        ...result,
        archived: getterArray,
      }),
    ).toThrow(/ARCHIVE/);
    const getterRow = { ...archived[0] };
    Object.defineProperty(getterRow, 'receiptSha256', {
      get() {
        getters++;
        return archived[0]?.receiptSha256;
      },
      enumerable: true,
    });
    expect(() =>
      verifyCurrentV1CompletedArchive(world, before, {
        ...result,
        archived: [getterRow, ...archived.slice(1)],
      }),
    ).toThrow(/SHAPE/);
    expect(getters).toBe(0);
    const extraArray = [...archived];
    Object.defineProperty(extraArray, 'extra', { value: 1 });
    expect(() =>
      verifyCurrentV1CompletedArchive(world, before, {
        ...result,
        archived: extraArray,
      }),
    ).toThrow(/ARCHIVE/);
    const hold = { state: 'HOLD', checkInMs: 1000 };
    let m = mockPort(before, after, result);
    expect(await m.port.advanceAndStage(obs, lease)).toEqual(hold);
    expect(m.counters()).toEqual({ reads: 2, regs: 0, compacts: 1, stages: 0 });
    m = mockPort(before, before, result);
    await expect(m.port.advanceAndStage(obs, lease)).rejects.toThrow(
      /READBACK_REQUIRED/,
    );
    await expect(m.port.advanceAndStage(obs, lease)).rejects.toThrow(
      /RECOVERY_REQUIRED/,
    );
    expect(m.counters()).toEqual({ reads: 2, regs: 0, compacts: 1, stages: 0 });
    m = mockPort(before, after, changed);
    await expect(m.port.advanceAndStage(obs, lease)).rejects.toThrow(
      /FACT_OR_CORE/,
    );
    expect(m.counters()).toEqual({ reads: 1, regs: 0, compacts: 1, stages: 0 });
    m = mockPort(before, before);
    expect(await m.port.advanceAndStage(obs, lease)).toEqual(hold);
    expect(m.counters()).toEqual({ reads: 1, regs: 1, compacts: 0, stages: 0 });
    m = mockPort(after, after, result);
    expect(await m.port.advanceAndStage(obs, lease)).toEqual(hold);
    expect(m.counters()).toEqual({ reads: 1, regs: 1, compacts: 0, stages: 0 });
  });
});
