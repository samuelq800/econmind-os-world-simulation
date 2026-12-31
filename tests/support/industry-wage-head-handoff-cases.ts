// Offline protocol checks only. The native suite covers PostgreSQL locking.
import { EventEmitter } from 'node:events';
import type { Pool } from 'pg';
import { expect, it, vi } from 'vitest';
import { withNewIndustryWageCutoff } from '../../apps/world-worker/src/persistence/postwar-industry-wage-publication-cutoff.js';
import type {
  SqlDatabase,
  SqlExecutor,
} from '../../apps/world-worker/src/persistence/sql-database.js';

const unconfirmed = 'MANUAL_QUEUE_CUTOFF_UNCONFIRMED';
const failures = [
  ['sequence drift', 'ACTUAL_PUBLICATION_HEAD_REQUIRED'],
  ['wrong isolation', unconfirmed],
  ['busy queue', 'MANUAL_QUEUE_BUSY'],
  ['intake lost during queue read', unconfirmed],
  ['intake lost during rollback', unconfirmed],
  ['unconfirmed rollback', unconfirmed],
] as const;

function fixture(fault?: (typeof failures)[number][0]) {
  const worldId = 'test-world';
  const at = '2026-01-01T00:00:00.000Z';
  const clock = { nowReal: () => at, simTime: async () => '16000' };
  const head = { world_version: '7', event_sequence: '42' };
  const steps: string[] = [];
  const events = new EventEmitter();
  const client = Object.assign(events, {
    release: vi.fn((discard: boolean) => {
      expect(events.listenerCount('error')).toBe(0);
      steps.push(discard ? 'discard' : 'release');
    }),
    async query(sql: string, args?: unknown[]) {
      if (sql.startsWith('begin ')) return { rows: [] };
      if (sql.includes('set_config')) return { rows: [] };
      if (sql === 'rollback') {
        steps.push('rollback');
        if (fault === 'intake lost during rollback')
          events.emit('error', new Error('lost'));
        return { command: fault === 'unconfirmed rollback' ? '' : 'ROLLBACK' };
      }
      expect(sql).toContain('world_v2.world_head');
      expect(args).toEqual([worldId]);
      steps.push('reserve');
      return { rows: [{ ...head, pid: 13, vxid: '3/8' }] };
    },
  });
  const connect = async () => client;
  const intakePool = { connect } as unknown as Pick<Pool, 'connect'>;
  const tx: SqlExecutor = {
    async query<Row extends object>(sql: string, args?: readonly unknown[]) {
      let row: object;
      if (sql.includes('world_v2.world_head')) {
        steps.push('head');
        expect(args).toEqual([worldId, 13, '3/8']);
        row =
          fault === 'sequence drift' ? { ...head, event_sequence: '43' } : head;
      } else {
        expect(sql).toContain('world_v2.command_queue');
        expect(args).toEqual([worldId, '16000', '7']);
        steps.push('queue');
        if (fault === 'intake lost during queue read')
          events.emit('error', new Error('lost'));
        row = {
          isolation:
            fault === 'wrong isolation' ? 'read committed' : 'repeatable read',
          busy: fault === 'busy queue',
        };
      }
      return { rows: [row as Row], rowCount: 1 };
    },
  };
  const database: SqlDatabase = {
    query: async () => {
      throw new Error('outside transaction');
    },
    async transaction(operation) {
      steps.push('transaction');
      const result = await operation(tx);
      steps.push('return');
      return result;
    },
  };
  const prepare = vi.fn(async (executor: SqlExecutor, time: string) => {
    expect(executor).toBe(tx);
    expect(time).toBe(at);
    steps.push('prepare');
  });
  const publish = vi.fn(async (executor: SqlExecutor, cutoff: unknown) => {
    expect(executor).toBe(tx);
    steps.push('publish');
    return cutoff;
  });
  const input = { worldId, clock, database, intakePool };
  const run = () => withNewIndustryWageCutoff(input, prepare, publish);
  return { run, client, publish, steps, at };
}

export function industryWageHeadHandoffCases() {
  it.each(failures)(
    'discards intake without publishing on %s',
    async (fault, reason) => {
      const { run, client, publish } = fixture(fault);
      await expect(run()).rejects.toMatchObject({
        message: 'INDUSTRY_OPERATING_WAGE_RUNTIME:' + reason,
      });
      expect(publish).not.toHaveBeenCalled();
      expect(client.release.mock.calls).toEqual([[true]]);
      expect(client.listenerCount('error')).toBe(0);
    },
  );

  it('hands off to the same Worker transaction only after confirmed intake rollback', async () => {
    const { run, client, steps, at } = fixture();
    await expect(run()).resolves.toEqual({
      head: { worldVersion: '7', eventSequence: '42' },
      sim: '16000',
      at,
    });
    expect(steps.join(' ')).toBe(
      'reserve transaction prepare head queue rollback release publish return',
    );
    expect(client.release.mock.calls).toEqual([[false]]);
    expect(client.listenerCount('error')).toBe(0);
  });
}
