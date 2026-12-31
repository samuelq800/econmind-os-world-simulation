/** Only the sole registered Worker can settle a command. This bounded read
 * prevents advancing past a pending manual command at the last verified
 * checkpoint. No new role, write, local admission record, or queue rewrite. */
import { POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND } from '@econmind/core/authenticated-office-command-contract';
import type { readPostwarFinanceSocialRuntimeBinding } from '@econmind/world-worker/finance-social-runtime-connection';

type WorkerDatabase = ReturnType<
  typeof readPostwarFinanceSocialRuntimeBinding
>['database'];
type Decision = 'CLEAR' | 'DRAIN' | 'HOLD';

export function createRegisteredManualQueueCheck(input: {
  readonly worldId: string;
  readonly database: Pick<WorkerDatabase, 'query'>;
}) {
  const { worldId, database } = input;
  if (!/^[A-Z][A-Z0-9_-]{0,255}$/u.test(worldId))
    throw Error('CONTINUOUS_MANUAL_WORLD_REQUIRED');
  return async (head: Readonly<{ simTime: string }>): Promise<Decision> => {
    if (
      !/^(0|[1-9][0-9]{0,18})$/u.test(head.simTime) ||
      BigInt(head.simTime) > 9223372036854775807n
    )
      throw Error('CONTINUOUS_MANUAL_CHECKPOINT_REQUIRED');
    // One pass with constant aggregate state. The Worker still picks the
    // exact FIFO entry. Each active row has at most one matching original.
    // Return one decision and no payloads. An automatic item already due,
    // claimed or bound to this same version must never be overtaken. Future
    // work for a different version is independent. Retain the original FX
    // consumer's ability to finalize an already superseded quote.
    const result = await database.query<{ decision: unknown }>(
      `select case when a.manual_count=0 then 'CLEAR'
            when a.conflict or (a.manual_count>1 and a.ordinary) then 'HOLD'
            else 'DRAIN' end as decision
       from world_v2.world_head h
       cross join lateral (
         select count(*) filter (where q.authority_kind='DISCRETIONARY_USER') as manual_count,
           bool_or(q.authority_kind='DISCRETIONARY_USER' and s.command_type<>$3) as ordinary,
           bool_or(q.queue_state='CLAIMED' or s.command_id is null or
             case when q.authority_kind='VERSIONED_AUTOMATIC' then
               q.available_at_sim_time <= $2::bigint or s.expected_world_version=h.world_version
             else
               q.available_at_sim_time > $2::bigint or s.sim_time<>q.available_at_sim_time
               or s.expected_world_version is null or s.expected_world_version>h.world_version
               or (s.expected_world_version<>h.world_version and s.command_type<>$3)
               or exists (
                 select 1 from world_v2.command_receipt r
                  where r.world_id=q.world_id and r.command_id=q.command_id
               )
             end) as conflict
         from world_v2.command_queue q
         left join lateral (
           select command_id,sim_time,expected_world_version,command_type
           from world_v2.command_submission
           where world_id=q.world_id and command_id=q.command_id limit 1
         ) s on true
         where q.world_id=h.world_id and q.queue_state in ('PENDING','CLAIMED')
       ) a
       where h.world_id=$1`,
      [worldId, head.simTime, POSTWAR_DAY_ONE_TREASURY_FX_SPOT_COMMAND],
    );
    const d = result.rows[0]?.decision;
    if (
      result.rows.length !== 1 ||
      (d !== 'CLEAR' && d !== 'DRAIN' && d !== 'HOLD')
    )
      throw Error('CONTINUOUS_MANUAL_QUEUE_UNCONFIRMED');
    return d;
  };
}
