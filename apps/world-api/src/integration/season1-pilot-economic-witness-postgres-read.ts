/** Isolated native read candidate. No production binding, routes or grants. */
import { createHash } from 'node:crypto';
import {
  SimTime,
  canonicalSerialize,
  parseCanonicalCommand,
  parseAuthoritativeEvent,
  createAuthoritativeTransition,
  createFinalCommandReceipt,
  type OfficeDecisionResult,
} from '@econmind/core';
import {
  validateSeason1PilotWitnessPin,
  type FixedPilot,
  type HeldPilot,
} from './season1-pilot-economic-witness.js';

/** This port must be implemented by the owner of the formal approved witness
 * registry. The result is checked against the frozen pin, before and after a
 * read. Neither an OS launch-admin boolean nor a player entitlement suffices.
 * No such production binding/reader is installed by this source candidate. */
export type CurrentSeason1PilotWitnessBinding = Readonly<{
  pin: FixedPilot;
  approvalReceiptRef: string;
  readerRole: string;
}>;
export interface IndependentSeason1WitnessReadSession {
  query(
    text: string,
    values?: string[],
  ): Promise<Readonly<{ rows: readonly unknown[] }>>;
  /** A failed transaction must be discarded, not lent to another borrower. */
  release(error?: Error): void;
}
export interface IndependentSeason1WitnessReadPool {
  connect(): Promise<IndependentSeason1WitnessReadSession>;
}

const roleName = /^[a-z_][a-z0-9_]{0,62}$/u;
const integer = /^(?:0|[1-9][0-9]{0,18})$/u;
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const same = (a: unknown, b: unknown) =>
  canonicalSerialize(a) === canonicalSerialize(b);
const pilotOfficeScope =
  'OFFICE_' +
  Buffer.from('COUNTRY_70').toString('hex').toUpperCase() +
  '_' +
  Buffer.from('CAPTAIN').toString('hex').toUpperCase();
const readIdentity = `select current_user::text as reader_role,
  session_user::text as session_role,
  current_setting('transaction_read_only') as read_only,
  current_setting('transaction_isolation') as isolation`;

/** The only data query. All selectors are frozen server-owned pins; no raw SQL
 * or selectors come from HTTP. The query returns private raw rows only to the
 * internal canonical decoder, never to the witness response. */
const readHeld = `select
  to_jsonb(s)||jsonb_build_object('sim_time',s.sim_time::text,'expected_world_version',s.expected_world_version::text) as s,
  to_jsonb(r)||jsonb_build_object('sim_time',r.sim_time::text,'world_version_before',r.world_version_before::text,'world_version_after',r.world_version_after::text) as r,
  to_jsonb(e)||jsonb_build_object('sim_time',e.sim_time::text,'world_version',e.world_version::text,'event_sequence',e.event_sequence::text) as e,
  h.world_version::text,h.event_sequence::text,p.payload->'decisionResult' as projection,
  (select count(*)::text from world_v2.command_queue q where q.world_id=s.world_id and q.command_id=s.command_id and q.queue_state='FINALIZED' and q.authority_kind='DISCRETIONARY_USER') q,
  (select count(*)::text from world_v2.authoritative_commit_authorization a where a.world_id=s.world_id and a.command_id=s.command_id and a.auth_subject=s.auth_subject and a.actor_id=s.actor_id and a.country_id=s.country_id and a.office_id=s.office_id and a.authority_kind='DISCRETIONARY_USER') a,
  (select count(*)::text from world_v2.authoritative_event a where a.world_id=s.world_id and a.causation_command_id=s.command_id) n,
  (select count(*)::text from world_v2.financial_posting_batch b where b.world_id=s.world_id and b.causation_command_id=s.command_id) fp,
  (select count(*)::text from world_v2.inventory_posting b where b.world_id=s.world_id and b.causation_command_id=s.command_id) ip
  from world_v2.command_submission s join world_v2.command_receipt r using(world_id,command_id)
  join world_v2.authoritative_event e on e.world_id=s.world_id and e.causation_command_id=s.command_id
  join world_v2.world_head h on h.world_id=s.world_id
  join world_v2.read_projection p on p.world_id=s.world_id and p.classification='OFFICE_PRIVATE' and p.scope_key=$3 and p.world_version=h.world_version and p.event_sequence=h.event_sequence
  where s.world_id=$1 and s.command_id=$2 and s.country_id='COUNTRY_70' and s.office_id='CAPTAIN'
    and s.command_type='CAPTAIN_POLITICAL_CAPITAL_ALLOCATE_V1'
    and s.command_fingerprint=$4 and s.expected_world_version=$5::bigint
    and s.sim_time=$6::bigint and s.auth_subject<>$7::uuid
    and r.outcome='COMMITTED' and h.world_version=$8::bigint and h.event_sequence=$9::bigint
  limit 2`;

function need(ok: unknown): asserts ok {
  if (!ok) throw Error('NATIVE_PILOT_WITNESS_HOLD');
}
function record(value: unknown): Record<string, unknown> {
  need(value && typeof value === 'object' && !Array.isArray(value));
  return value as Record<string, unknown>;
}
function str(value: unknown) {
  need(typeof value === 'string' && value.length > 0);
  return value;
}
function canonicalPayload(value: unknown) {
  const raw = str(value);
  // The current single-pilot source is deliberately bounded. Unsupported
  // larger originals require separate reviewed read support.
  need(Buffer.byteLength(raw, 'utf8') <= 1_000_000);
  const parsed = JSON.parse(raw) as unknown;
  need(canonicalSerialize(parsed) === raw);
  return parsed;
}
function iso(value: unknown) {
  return new Date(str(value)).toISOString();
}
function count(value: unknown) {
  const v = str(value);
  need(integer.test(v) && BigInt(v) <= BigInt(Number.MAX_SAFE_INTEGER));
  return Number(v);
}
function decode(value: unknown): HeldPilot {
  const row = record(value),
    s = record(row.s),
    r = record(row.r),
    e = record(row.e);
  const command = parseCanonicalCommand(
    {
      actorId: s.actor_id,
      authSubject: s.auth_subject,
      commandId: s.command_id,
      commandType: s.command_type,
      correlationId: s.correlation_id,
      countryId: s.country_id,
      expectedWorldVersion: s.expected_world_version,
      idempotencyKey: s.idempotency_key,
      officeId: s.office_id,
      payload: canonicalPayload(s.canonical_payload),
      schemaVersion: s.schema_version,
      simTime: s.sim_time,
      submittedAtReal: iso(s.submitted_at_real),
      worldId: s.world_id,
    },
    sha,
  );
  need(
    command.fingerprint === s.command_fingerprint &&
      command.payloadHash === s.payload_sha256,
  );
  const event = parseAuthoritativeEvent(
    {
      schemaVersion: e.schema_version,
      eventId: e.event_id,
      eventType: e.event_type,
      worldId: e.world_id,
      causationCommandId: e.causation_command_id,
      correlationId: e.correlation_id,
      worldVersion: e.world_version,
      sequence: e.event_sequence,
      simTime: e.sim_time,
      recordedAtReal: iso(e.recorded_at_real),
      correctsEventId: e.corrects_event_id,
      payload: canonicalPayload(e.canonical_payload),
    },
    sha,
  );
  need(
    event.fingerprint === e.event_fingerprint &&
      event.payloadHash === e.payload_sha256,
  );
  const transition = createAuthoritativeTransition({
    command,
    events: [event],
    worldVersionBefore: str(r.world_version_before),
    worldVersionAfter: str(r.world_version_after),
  });
  const receipt = createFinalCommandReceipt({
    command,
    transition,
    outcome: 'COMMITTED',
    reasonCode: null,
    simTime: SimTime.fromTicks(str(r.sim_time)),
    recordedAtReal: iso(r.recorded_at_real),
  });
  need(
    r.world_id === receipt.worldId &&
      r.command_id === receipt.commandId &&
      r.command_fingerprint === receipt.commandFingerprint &&
      r.idempotency_key === receipt.idempotencyKey &&
      r.outcome === receipt.outcome &&
      r.reason_code === receipt.reasonCode &&
      r.transition_id === receipt.transitionId &&
      r.schema_version === receipt.schemaVersion &&
      same(r.event_ids, receipt.eventIds),
  );
  // The candidate's existing pure verifier checks the actual projection, scope,
  // receipt, event, exact watermark and all counts; no duplicate business replay.
  return Object.freeze({
    command,
    transition,
    receipt,
    committedQueueRows: count(row.q),
    committedAuthorityRows: count(row.a),
    totalCommandEvents: count(row.n),
    financialPostingCount: count(row.fp),
    inventoryPostingCount: count(row.ip),
    head: Object.freeze({
      worldVersion: str(row.world_version),
      eventSequence: str(row.event_sequence),
    }),
    projection: record(
      row.projection,
    ) as unknown as Readonly<OfficeDecisionResult>,
  });
}
function matches(
  binding: CurrentSeason1PilotWitnessBinding | null,
  pin: FixedPilot,
) {
  return (
    binding !== null &&
    same(binding.pin, pin) &&
    binding.approvalReceiptRef === pin.decisionRef &&
    roleName.test(binding.readerRole)
  );
}

/** Source-only native port for the candidate. A narrow, independently verified
 * read-only role/pool binding must be provided by a separately reviewed owner
 * integration. Existing broader application or player pools are not a substitute.
 * With no registry or pool configured, return HOLD without connecting. */
export function createIndependentSeason1PilotPostgresReader(input: {
  readonly approvedPin: FixedPilot;
  readonly pool?: IndependentSeason1WitnessReadPool;
  readonly readCurrentWitnessBinding?: (
    pin: FixedPilot,
    signal: AbortSignal,
  ) => Promise<CurrentSeason1PilotWitnessBinding | null>;
}): (pin: FixedPilot, signal: AbortSignal) => Promise<HeldPilot | null> {
  const fixed = validateSeason1PilotWitnessPin(input.approvedPin);
  const { pool, readCurrentWitnessBinding } = input;
  return async (pin, signal) => {
    if (!pool || !readCurrentWitnessBinding || signal.aborted) return null;
    let binding: CurrentSeason1PilotWitnessBinding | null;
    try {
      if (!same(validateSeason1PilotWitnessPin(pin), fixed)) return null;
      binding = await readCurrentWitnessBinding(fixed, signal);
      if (!matches(binding, fixed) || !binding || signal.aborted) return null;
      binding = Object.freeze({ ...binding, pin: fixed });
    } catch {
      return null;
    }
    let client: IndependentSeason1WitnessReadSession | undefined;
    let begun = false,
      held: HeldPilot | null = null,
      failed = false;
    const check = () => need(!signal.aborted);
    try {
      client = await pool.connect();
      check();
      begun = true;
      await client.query('begin isolation level repeatable read read only');
      check();
      await client.query("set local statement_timeout = '5000ms'");
      check();
      const identity = await client.query(readIdentity);
      need(identity.rows.length === 1);
      const id = record(identity.rows[0]);
      need(
        id.reader_role === binding.readerRole &&
          id.session_role === binding.readerRole &&
          id.read_only === 'on' &&
          id.isolation === 'repeatable read',
      );
      check();
      const rows = await client.query(readHeld, [
        fixed.worldId,
        fixed.commandId,
        pilotOfficeScope,
        fixed.commandFingerprint,
        fixed.beforeVersion,
        fixed.simTime,
        fixed.witnessSubject,
        (BigInt(fixed.beforeVersion) + 1n).toString(),
        (BigInt(fixed.beforeSequence) + 1n).toString(),
      ]);
      check();
      if (rows.rows.length === 1) held = decode(rows.rows[0]);
    } catch {
      failed = true;
    } finally {
      if (client) {
        if (begun) {
          try {
            await client.query('rollback');
          } catch {
            failed = true;
          }
        }
        try {
          client.release(failed ? Error('PILOT_READ_DISCARD') : undefined);
        } catch {
          failed = true;
        }
      }
    }
    if (failed || !held || signal.aborted) return null;
    try {
      const latest = await readCurrentWitnessBinding(fixed, signal);
      return !signal.aborted && matches(latest, fixed) && same(latest, binding)
        ? held
        : null;
    } catch {
      return null;
    }
  };
}
