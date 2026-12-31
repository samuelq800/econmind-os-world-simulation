import type { Pool } from 'pg';
import { DomainError, DOMAIN_ERROR_CODES } from '@econmind/core';
import type { SqlDatabase, SqlExecutor } from './sql-database.js';
import type { DurableConsumptionClock } from '../preparation/durable-command-consumption.js';
import {
  registeredWorldExecutionClockScope,
  readRegisteredWorldExecutionFrom,
} from '../time/registered-world-execution-state.js';

function invalid(s: string): never {
  throw new DomainError(
    DOMAIN_ERROR_CODES.TRANSITION_EVIDENCE_INVALID,
    'INDUSTRY_OPERATING_WAGE_RUNTIME:' + s,
  );
}

type LockedHead = { world_version: string; event_sequence: string };
type Reservation = LockedHead & { pid: number; vxid: string };

const headQuery =
  'select world_version::text,event_sequence::text from world_v2.world_head where world_id=$1';

// The historical standalone read is valid at READ COMMITTED only. A Worker
// snapshot is older than its head lock unless we reserved that head BEFORE
// starting the transaction. Never infer a reservation from isolation alone.
export function readNewIndustryWageCutoffFrom(
  tx: SqlExecutor,
  world: string,
  clock: DurableConsumptionClock,
) {
  return readCutoff(tx, world, clock);
}

async function readCutoff(
  tx: SqlExecutor,
  world: string,
  clock: DurableConsumptionClock,
  reservation?: Reservation,
) {
  const scope = registeredWorldExecutionClockScope(clock);
  const h = reservation
    ? await tx.query<LockedHead>(
        headQuery +
          ` and exists (
             select 1 from pg_catalog.pg_locks l
              where l.pid=$2 and l.pid<>pg_backend_pid() and l.virtualtransaction=$3
                and l.locktype='relation' and l.mode='RowShareLock' and l.granted
                and l.database=(select oid from pg_catalog.pg_database where datname=current_database())
                and l.relation='world_v2.world_head'::regclass
           ) for share nowait`,
        [world, reservation.pid, reservation.vxid],
      )
    : await tx.query<LockedHead>(headQuery + ' for share', [world]);
  const locked = h.rows[0];
  if (
    h.rows.length !== 1 ||
    !locked ||
    (reservation &&
      (locked.world_version !== reservation.world_version ||
        locked.event_sequence !== reservation.event_sequence))
  )
    invalid('ACTUAL_PUBLICATION_HEAD_REQUIRED');
  const head = {
    worldVersion: locked.world_version,
    eventSequence: locked.event_sequence,
  };
  const state = scope
      ? await readRegisteredWorldExecutionFrom(tx, clock)
      : null,
    sim = state ? state.simTime : await clock.simTime(world);
  // Intake takes FOR UPDATE on this World head. Read in a separate statement
  // after FOR SHARE: an intake that made us wait can have just committed.
  // Never downgrade an existing snapshot or infer availability from stale data.
  const pending = await tx.query<{ isolation: string; busy: boolean }>(
    `select current_setting('transaction_isolation') as isolation, exists (
       select 1 from world_v2.command_queue q
        where q.world_id=$1 and q.authority_kind='DISCRETIONARY_USER'
          and q.queue_state in ('PENDING','CLAIMED')
          and (q.queue_state='CLAIMED' or q.available_at_sim_time <= $2::bigint
               or not exists (
                 select 1 from world_v2.command_submission s
                  where s.world_id=q.world_id and s.command_id=q.command_id
                    and s.expected_world_version > $3::bigint
               ))
     ) as busy`,
    [world, sim, head.worldVersion],
  );
  const row = pending.rows[0];
  if (
    pending.rows.length !== 1 ||
    row?.isolation !== (reservation ? 'repeatable read' : 'read committed') ||
    typeof row.busy !== 'boolean'
  )
    invalid('MANUAL_QUEUE_CUTOFF_UNCONFIRMED');
  if (row.busy) invalid('MANUAL_QUEUE_BUSY');
  return { head, sim };
}

// Existing publications are recovered before entering here. A manual intake
// locks this same row FOR UPDATE. Take a short, non-writing SHARE lock on the
// separate intake pool before a Worker snapshot exists. This avoids reentering
// Trade/clock wrappers or borrowing a second connection from a one-slot Worker.
// Only the original Worker reads the queue, derives the wage and guards COMMIT.
export async function withNewIndustryWageCutoff<T>(
  input: {
    readonly database: SqlDatabase;
    readonly intakePool: Pick<Pool, 'connect'>;
    readonly worldId: string;
    readonly clock: DurableConsumptionClock;
  },
  prepare: (tx: SqlExecutor, at: string) => Promise<void>,
  publish: (
    tx: SqlExecutor,
    cutoff: Awaited<ReturnType<typeof readCutoff>> & { at: string },
  ) => Promise<T>,
): Promise<T> {
  const client = await input.intakePool.connect();
  let released = false;
  let lost = false;
  const onError = () => {
    lost = true;
  };
  client.on('error', onError);
  const release = (discard: boolean) => {
    if (released) return;
    released = true;
    client.removeListener('error', onError);
    client.release(discard);
  };
  try {
    await client.query('begin isolation level read committed');
    // Bound both acquiring the lock and holding it while the Worker is busy.
    // On expiry PostgreSQL closes this session; never continue on another one.
    await client.query(
      "select set_config('statement_timeout','5000',true),set_config('idle_in_transaction_session_timeout','5000',true)",
    );
    const result = await client.query<Reservation>(
      `select world_version::text,event_sequence::text,pg_backend_pid() as pid,
              (select virtualtransaction from pg_catalog.pg_locks
                where pid=pg_backend_pid() and locktype='virtualxid'
                  and mode='ExclusiveLock' and granted) as vxid
         from world_v2.world_head where world_id=$1 for share nowait`,
      [input.worldId],
    );
    const reservation = result.rows[0];
    if (result.rows.length !== 1 || !reservation || !reservation.vxid || lost)
      invalid('ACTUAL_PUBLICATION_HEAD_REQUIRED');
    return await input.database.transaction(async (tx) => {
      if (lost) invalid('MANUAL_QUEUE_CUTOFF_UNCONFIRMED');
      const at = input.clock.nowReal();
      await prepare(tx, at);
      const cutoff = await readCutoff(
        tx,
        input.worldId,
        input.clock,
        reservation,
      );
      // Require a confirmed handoff. The Worker keeps its own SHARE lock
      // through the separate publisher commit, even after returning intake.
      if (lost) invalid('MANUAL_QUEUE_CUTOFF_UNCONFIRMED');
      const ended = await client.query('rollback');
      if (lost || ended.command !== 'ROLLBACK')
        invalid('MANUAL_QUEUE_CUTOFF_UNCONFIRMED');
      release(false);
      return publish(tx, { ...cutoff, at });
    });
  } finally {
    release(true);
  }
}
