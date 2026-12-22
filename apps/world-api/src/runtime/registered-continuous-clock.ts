/** Clock-only resident port, not a registration, admission, or consumer permit.
 * The already-bound CONTINUOUS host supplies real DB owner and due-work ports.
 * No local timer, caller date, OS decision, or PREOPEN lease can start a clock. */
import { createHash } from 'node:crypto';
import {
  advanceClockInput,
  advanceRunningSimulationScheduler,
  pendingDueSimulationEventsInOrder,
  restoreSimulationSchedulerState,
  serializeSimulationSchedulerState,
} from '@econmind/core';
import type { RegisteredResidentInput } from './registered-resident-consumer.js';

type Head = Readonly<{
  startReceiptId: string;
  revision: string;
  observedAt: string;
  simTime: string;
  schedulerBytes: string;
  schedulerSha256: string;
  factSha256: string;
}>;
type Turn = Parameters<RegisteredResidentInput['advanceAndStage']>;
type StageResult = Awaited<ReturnType<RegisteredResidentInput['advanceAndStage']>>;
type Database = {
  query<Row extends object>(sql: string, values: readonly unknown[]): Promise<{rows: Row[]}>;
};
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hash = /^[a-f0-9]{64}$/u;
const integer = /^(0|[1-9][0-9]{0,18})$/u;
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u;
const maximum = 9223372036854775807n;

function timestamp(s: string) {
  const n = Date.parse(s);
  if (!Number.isFinite(n) || new Date(n).toISOString() !== s)
    throw Error('CONTINUOUS_CLOCK_EXACT_DB_UTC_REQUIRED');
  return n;
}
function parseHead(value: unknown) {
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw Error('CONTINUOUS_CLOCK_HEAD_REQUIRED');
  const h = value as Head;
  if (!ref.test(h.startReceiptId) || !integer.test(h.revision) ||
      !integer.test(h.simTime) ||
      BigInt(h.revision) > maximum || BigInt(h.simTime) > maximum ||
      typeof h.schedulerBytes !== 'string' || Buffer.byteLength(h.schedulerBytes) > 262144 ||
      !hash.test(h.schedulerSha256) || !hash.test(h.factSha256) ||
      sha(h.schedulerBytes) !== h.schedulerSha256)
    throw Error('CONTINUOUS_CLOCK_ORIGINAL_REQUIRED');
  timestamp(h.observedAt);
  const state = restoreSimulationSchedulerState(h.schedulerBytes);
  if (state.seasonStatus !== 'RUNNING' ||
      state.clock.simTime.toCanonicalValue() !== h.simTime)
    throw Error('CONTINUOUS_CLOCK_RUNNING_STATE_REQUIRED');
  return { head: Object.freeze({...h}), state };
}

/** Actual Core validation at every readback. The owner must make START and
 * clock authority durable, but this port never creates those records. A
 * successor starts by reading committed head; it cannot create a new origin.
 * The due-stage adapter is separately bound to the real sole consumer and
 * stable due-key receipt protocol. Its absence is HOLD, even if clock writes
 * are valid. No completion is inferred from durable enqueue. */
export function createRegisteredContinuousClockPort(input: {
  readonly worldId: string;
  readonly workerId: string;
  readonly registrationRef: string;
  readonly fencingToken: string;
  readonly database: Database;
  readonly checkInMs: number;
  readonly stageDue?: (args: Readonly<{
    head: Head;
    due: ReturnType<typeof pendingDueSimulationEventsInOrder>;
    observation: Turn[0];
    lease: Turn[1];
  }>) => Promise<StageResult>;
}) {
  if (![input.worldId,input.workerId,input.registrationRef].every(x=>ref.test(x)) ||
      !/^[1-9][0-9]{0,18}$/u.test(input.fencingToken) ||
      !Number.isSafeInteger(input.checkInMs) || input.checkInMs<1 || input.checkInMs>5000)
    throw Error('CONTINUOUS_CLOCK_EXACT_SCOPE_REQUIRED');
  let halted=false, inFlight=false;
  async function head() {
    const r=await input.database.query<{s:unknown}>(
      'select world_v2.read_season1_runtime_clock_checkpoint($1,$2) s',
      [input.worldId,input.registrationRef],
    );
    if(r.rows.length!==1)throw Error('CONTINUOUS_CLOCK_HEAD_CARDINALITY');
    return parseHead(r.rows[0]!.s);
  }
  const advanceAndStage:RegisteredResidentInput['advanceAndStage']=async (observation,lease)=>{
    if(halted||inFlight)throw Error('CONTINUOUS_CLOCK_RECOVERY_REQUIRED');
    if (observation.worldId!==input.worldId || observation.workerId!==input.workerId ||
      observation.registrationRef!==input.registrationRef || observation.executionMode!=='CONTINUOUS' ||
      observation.mode!=='RUNNING' || observation.recovery!=='CLEAR' ||
      lease.worldId!==input.worldId || lease.holderId!==input.workerId ||
      lease.fencingToken!==input.fencingToken)
      throw Error('CONTINUOUS_CLOCK_UNBOUND');
    // Do not tick or open intake merely because PREOPEN had a lease.
    if(!input.stageDue)return {state:'HOLD',checkInMs:input.checkInMs};
    inFlight=true;
    try {
      const before=await head();
      const r=await input.database.query<{s:unknown}>(
        'select world_v2.advance_season1_runtime_clock($1,$2,$3,$4) s',
        [input.worldId,input.registrationRef,before.head.revision,before.head.factSha256],
      );
      if(r.rows.length!==1)throw Error('CONTINUOUS_CLOCK_WRITE_CARDINALITY');
      const after=parseHead(r.rows[0]!.s);
      const verified=await head();
      if(JSON.stringify(after.head)!==JSON.stringify(verified.head)||
        after.head.startReceiptId!==before.head.startReceiptId)
        throw Error('CONTINUOUS_CLOCK_READBACK_MISMATCH');
      const elapsed=timestamp(after.head.observedAt)-timestamp(before.head.observedAt);
      if(elapsed<0 || BigInt(after.head.revision)!==BigInt(before.head.revision)+(elapsed===0?0n:1n))
        throw Error('CONTINUOUS_CLOCK_REVISION_MISMATCH');
      const expected=advanceRunningSimulationScheduler(before.state,advanceClockInput(String(elapsed))).state;
      if(serializeSimulationSchedulerState(expected)!==after.head.schedulerBytes)
        throw Error('CONTINUOUS_CLOCK_CORE_DIFF');
      const due=pendingDueSimulationEventsInOrder(after.state);
      // Exact bound adapter must inspect/stage one stable due key under the
      // current receipt/lease. It owns queue ordering and economic completion.
      const outcome=await input.stageDue({head:after.head,due,observation,lease});
      if(!['CURRENT','BACKLOG','HOLD'].includes(outcome.state)||
        !Number.isSafeInteger(outcome.checkInMs)||outcome.checkInMs<1||outcome.checkInMs>input.checkInMs)
        throw Error('CONTINUOUS_CLOCK_DUE_UNCONFIRMED');
      return outcome;
    } catch(e){halted=true;throw e;} finally {inFlight=false;}
  };
  return Object.freeze({advanceAndStage});
}
