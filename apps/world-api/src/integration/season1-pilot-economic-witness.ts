/** DRAFT/CANDIDATE ONLY: no HTTP, grant, database binding or publication. */
import { createHash } from 'node:crypto';
import {
  CAPTAIN_POLITICAL_CAPITAL_EVENT,
  Quantity,
  canonicalSerialize,
  parseCanonicalCommand,
  replayCaptainPoliticalCapitalAllocation,
  validateAuthoritativeEvent,
  validateAuthoritativeTransition,
  validateCanonicalCommand,
  validateFinalReceiptForCommand,
  type AuthoritativeTransition,
  type CanonicalCommand,
  type CaptainPoliticalCapitalSourceSnapshot,
  type FinalCommandReceipt,
  type OfficeDecisionResult,
} from '@econmind/core';
import {
  parseSupabaseAuthSubject,
  verifySupabaseJwtClaims,
  type JwtClaimsPolicy,
  type JwtSignatureVerifier,
  type SupabaseAuthSubject,
} from './identity.js';

export type FixedPilot = Readonly<{
  decisionRef: string;
  witnessSubject: SupabaseAuthSubject;
  worldId: string;
  commandId: string;
  commandFingerprint: string;
  beforeVersion: string;
  beforeSequence: string;
  simTime: string;
}>;
/** This is a trusted internal port contract, never parsed from the request.
 * The actual implementing reader must separately be approved: one independently
 * authorized transaction, REPEATABLE READ READ ONLY, single exact scope,
 * canonical command/event/receipt decoded from durable SQL, no synthetic rows.
 * The isolated SQL adapter does not provide this approval or any privilege. */
export type HeldPilot = Readonly<{
  command: CanonicalCommand;
  transition: AuthoritativeTransition;
  receipt: FinalCommandReceipt;
  committedQueueRows: number;
  committedAuthorityRows: number;
  totalCommandEvents: number;
  financialPostingCount: number;
  inventoryPostingCount: number;
  head: Readonly<{ worldVersion: string; eventSequence: string }>;
  projection: Readonly<OfficeDecisionResult>;
}>;
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const same = (a: unknown, b: unknown) =>
  canonicalSerialize(a) === canonicalSerialize(b);
const integer = /^(0|[1-9][0-9]{0,18})$/u;
const canonicalId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u;
const hash = /^sha256:[0-9a-f]{64}$/u;
function need(ok: unknown): asserts ok {
  if (!ok) throw Error('PILOT_WITNESS_HOLD');
}
export function validateSeason1PilotWitnessPin(input: FixedPilot): FixedPilot {
  parseSupabaseAuthSubject(input.witnessSubject);
  need(canonicalId.test(input.decisionRef));
  need(canonicalId.test(input.worldId) && canonicalId.test(input.commandId));
  need(hash.test(input.commandFingerprint));
  need(
    [input.beforeVersion, input.beforeSequence, input.simTime].every(
      (v) => integer.test(v) && BigInt(v) <= 9_223_372_036_854_775_807n,
    ),
  );
  return Object.freeze({ ...input });
}

/** Independently recompute the existing Captain result from the real event;
 * compare with the player's published decision result. This is not a current
 * balance, approval, authority, or six-domain readiness statement. */
export function verifyHeldSeason1PilotWitness(p: FixedPilot, held: HeldPilot) {
  p = validateSeason1PilotWitnessPin(p);
  const { command, transition, receipt, projection, head } = held;
  const event = transition.events[0];
  need(
    event && transition.events.length === 1 && held.totalCommandEvents === 1,
  );
  validateCanonicalCommand(command, sha);
  validateAuthoritativeTransition(transition);
  validateFinalReceiptForCommand({ command, transition, receipt });
  validateAuthoritativeEvent(event, sha);
  need(
    command.worldId === p.worldId &&
      command.commandId === p.commandId &&
      command.fingerprint === p.commandFingerprint &&
      command.countryId === 'COUNTRY_70' &&
      command.officeId === 'CAPTAIN' &&
      command.commandType === 'CAPTAIN_POLITICAL_CAPITAL_ALLOCATE_V1' &&
      String(command.authSubject) !== String(p.witnessSubject) &&
      command.expectedWorldVersion === p.beforeVersion &&
      command.simTime.toCanonicalValue() === p.simTime &&
      transition.worldVersionBefore === p.beforeVersion &&
      transition.worldVersionAfter ===
        (BigInt(p.beforeVersion) + 1n).toString() &&
      receipt.outcome === 'COMMITTED' &&
      receipt.reasonCode === null &&
      event.eventType === CAPTAIN_POLITICAL_CAPITAL_EVENT &&
      event.correctsEventId === null &&
      event.causationCommandId === command.commandId &&
      event.correlationId === command.correlationId &&
      event.worldId === p.worldId &&
      event.worldVersion === transition.worldVersionAfter &&
      event.sequence === (BigInt(p.beforeSequence) + 1n).toString() &&
      event.simTime.toCanonicalValue() === p.simTime &&
      receipt.simTime.toCanonicalValue() === p.simTime &&
      same(receipt.eventIds, [event.eventId]) &&
      held.committedQueueRows === 1 &&
      held.committedAuthorityRows === 1 &&
      held.financialPostingCount === 0 &&
      held.inventoryPostingCount === 0 &&
      head.worldVersion === transition.worldVersionAfter &&
      head.eventSequence === event.sequence,
  );
  const payload = JSON.parse(event.canonicalPayload) as {
    command: unknown;
    source: CaptainPoliticalCapitalSourceSnapshot;
  };
  const embedded = parseCanonicalCommand(payload.command, sha);
  need(
    embedded.fingerprint === command.fingerprint &&
      embedded.commandId === command.commandId,
  );
  const source = payload.source;
  const rerun = replayCaptainPoliticalCapitalAllocation({
    state: {
      worldId: command.worldId,
      countryId: command.countryId,
      worldVersion: transition.worldVersionBefore,
      lastEventSequence: p.beforeSequence,
      capital: source.capitalFact.payload,
      applied: [],
    },
    event,
    sha256Hex: sha,
  });
  const metrics = source.capitalFact.payload.buckets.map((before, i) => {
    const after = rerun.capital.buckets[i]!;
    need(before.bucket === after.bucket);
    const a = Quantity.from(before.balance.amount, before.balance.unit);
    const b = Quantity.from(after.balance.amount, after.balance.unit);
    need(a.toCanonicalValue().amount === before.balance.amount);
    need(b.toCanonicalValue().amount === after.balance.amount);
    return Object.freeze({
      key: `POLITICAL_CAPITAL.${before.bucket}`,
      unit: before.balance.unit,
      status: 'EXACT_CHANGE' as const,
      before: before.balance.amount,
      delta: b.subtract(a).toCanonicalValue().amount,
      after: after.balance.amount,
    });
  });
  need(metrics.length === 7);
  need(
    projection.classification === 'OFFICE_PRIVATE' &&
      projection.countryId === command.countryId &&
      projection.officeId === 'CAPTAIN' &&
      projection.semantics === 'COMMITTED_EVENT_RESULT_NOT_CURRENT_POSITION' &&
      projection.status === 'COMMITTED' &&
      projection.businessState === 'APPLIED' &&
      same(projection.sourceHead, { worldId: p.worldId, ...head }) &&
      same(projection.cause, {
        commandId: command.commandId,
        commandFingerprint: command.fingerprint,
        eventId: event.eventId,
        eventFingerprint: event.fingerprint,
        eventType: event.eventType,
        eventSequence: event.sequence,
        worldVersionBefore: transition.worldVersionBefore,
        worldVersionAfter: transition.worldVersionAfter,
        simTime: p.simTime,
        planCommandId: null,
      }) &&
      same(projection.metrics, metrics),
  );
  return Object.freeze({
    schemaVersion: 'season1-pilot-economic-witness-v1' as const,
    classification: 'PILOT_RESULT_ONLY_NOT_CURRENT_LEDGER_OR_APPROVAL' as const,
    decisionRef: p.decisionRef,
    worldId: p.worldId,
    countryId: 'COUNTRY_70',
    commandId: command.commandId,
    commandFingerprint: command.fingerprint,
    eventId: event.eventId,
    eventFingerprint: event.fingerprint,
    eventSequence: event.sequence,
    worldVersionBefore: transition.worldVersionBefore,
    worldVersionAfter: transition.worldVersionAfter,
    simTime: p.simTime,
    metrics: Object.freeze(metrics),
    financialPostingCount: held.financialPostingCount,
    inventoryPostingCount: held.inventoryPostingCount,
  });
}

/** No request body carries selectors, scope, privileges or participant token.
 * The first check is existing OS get_season1_world_launch_access on the same
 * signed administrator Bearer; the second is separate actual approval of the
 * witness subject/scope, independently read back at request time. */
export function createSeason1PilotEconomicWitnessCandidate(input: {
  readonly approvedPin: FixedPilot;
  readonly verifier: JwtSignatureVerifier;
  readonly currentJwtPolicy: () => JwtClaimsPolicy;
  readonly currentExistingOsAdmin: (
    authorization: string,
    signal: AbortSignal,
  ) => Promise<boolean>;
  readonly currentExactWitnessApproval: (
    p: FixedPilot,
    signal: AbortSignal,
  ) => Promise<boolean>;
  readonly readIndependentHeldPilot: (
    p: FixedPilot,
    signal: AbortSignal,
  ) => Promise<HeldPilot | null>;
}) {
  const p = validateSeason1PilotWitnessPin(input.approvedPin);
  return Object.freeze({
    async read(authorization: unknown, signal: AbortSignal) {
      if (
        typeof authorization !== 'string' ||
        authorization.length > 8199 ||
        !/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/u.test(
          authorization,
        ) ||
        signal.aborted
      )
        return Object.freeze({ status: 'FORBIDDEN' as const });
      try {
        const claims = await verifySupabaseJwtClaims({
          token: authorization.slice(7),
          verifier: input.verifier,
          policy: input.currentJwtPolicy(),
          signal,
        });
        if (
          claims.authSubject !== p.witnessSubject ||
          signal.aborted ||
          (await input.currentExistingOsAdmin(authorization, signal)) !==
            true ||
          (await input.currentExactWitnessApproval(p, signal)) !== true ||
          signal.aborted
        )
          return Object.freeze({ status: 'FORBIDDEN' as const });
        const held = await input.readIndependentHeldPilot(p, signal);
        if (held === null || signal.aborted)
          return Object.freeze({ status: 'HOLD' as const });
        const result = verifyHeldSeason1PilotWitness(p, held);
        // Recheck live approval and same administrator before disclosure.
        if (
          (await input.currentExistingOsAdmin(authorization, signal)) !==
            true ||
          (await input.currentExactWitnessApproval(p, signal)) !== true ||
          signal.aborted
        )
          return Object.freeze({ status: 'FORBIDDEN' as const });
        return Object.freeze({ status: 'OBSERVED' as const, result });
      } catch {
        return Object.freeze({ status: 'HOLD' as const });
      }
    },
  });
}
