import { DomainError, DOMAIN_ERROR_CODES } from '@econmind/core';
import type { SqlExecutor } from './sql-database.js';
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

// Only for a new publication, after the original WORK lookup missed.
// The caller owns the Worker transaction through the nested publisher commit.
export async function readNewIndustryWageCutoffFrom(
  tx: SqlExecutor,
  world: string,
  clock: DurableConsumptionClock,
) {
  const scope = registeredWorldExecutionClockScope(clock);
  const h = await tx.query<{
    world_version: string;
    event_sequence: string;
  }>(
    'select world_version::text,event_sequence::text from world_v2.world_head where world_id=$1 for share',
    [world],
  );
  if (h.rows.length !== 1 || !h.rows[0])
    invalid('ACTUAL_PUBLICATION_HEAD_REQUIRED');
  const head = {
    worldVersion: h.rows[0].world_version,
    eventSequence: h.rows[0].event_sequence,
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
    row?.isolation !== 'read committed' ||
    typeof row.busy !== 'boolean'
  )
    invalid('MANUAL_QUEUE_CUTOFF_UNCONFIRMED');
  if (row.busy) invalid('MANUAL_QUEUE_BUSY');
  return { head, sim };
}
