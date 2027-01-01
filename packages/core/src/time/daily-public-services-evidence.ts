/**
 * Negative checks for phase 8. A matching declaration never issues a
 * budget entitlement, a paid/unpaid balance or a delivery receipt.
 */
import {
  readFinanceSocialReplayContinuation,
  type FinanceSocialReplayContinuation,
} from '../commands/finance-social-replay-continuation.js';
import type { FinancialPostingBatch } from '../finance/financial-ledger.js';
import { Money } from '../numeric/money.js';
import { canonicalDecimal } from '../numeric/world-decimal.js';
import { canonicalSerialize } from '../serialization/canonical.js';
import type { ExactMoney } from '../engine-kernels/common.js';
import type { UnpaidWelfare } from './daily-public-services-phase.js';

interface Treasury {
  readonly accountId: string;
  readonly governmentId: string;
}

/** Read the actual line, envelope and remaining commitment capacity. The
 * only current native programme is FINANCE self-administration. Its cap
 * encumbers treasury cash but cannot authorize another office's services. */
export function reviewPublicServiceAppropriation(
  continuation: FinanceSocialReplayContinuation,
  countryId: string,
  treasury: Treasury,
) {
  const view = readFinanceSocialReplayContinuation(continuation);
  const { budgetState, budgetEncumbrances } = view.result;
  // The continuation validates the entire last page at lookup. Read once
  // for this synchronous review, not once for every service or grant.
  const lines = new Map(
    budgetState.envelopes.flatMap((envelope) =>
      envelope.lines.map((line) => [line.lineRef, { line, envelope }] as const),
    ),
  );
  const holds = new Map(budgetEncumbrances.map((r) => [r.envelopeRef, r]));
  return (lineRef: string, requested: Money) => {
    const item = lines.get(lineRef),
      envelope = item?.envelope,
      line = item?.line;
    const reservation = envelope && holds.get(envelope.scope.envelopeRef);
    if (
      !view.complete ||
      !line ||
      !envelope ||
      !reservation ||
      budgetState.worldVersion !== view.head.worldVersion ||
      budgetState.eventSequence !== view.head.eventSequence ||
      envelope.scope.worldId !== view.worldId ||
      envelope.scope.countryId !== countryId ||
      envelope.scope.entityRef !== treasury.governmentId ||
      envelope.currency !== requested.currency ||
      reservation.accountId !== treasury.accountId ||
      reservation.governmentEntityId !== treasury.governmentId ||
      reservation.countryId !== countryId ||
      reservation.currency !== envelope.currency ||
      reservation.amount !== envelope.cap ||
      reservation.effectivePeriodRef !== envelope.scope.effectivePeriodRef
    )
      return 'SOCIAL_APPROPRIATION_ORIGINAL_REQUIRED' as const;
    const local = (amount: string) => Money.from(amount, envelope.currency);
    const remaining = local(line.appropriation)
      .subtract(local(line.paid))
      .subtract(local(line.outstandingCommitments))
      .subtract(local(line.reserved));
    if (remaining.amount.lessThan(requested.amount))
      return 'INSUFFICIENT_COMMITMENT_CAPACITY' as const;
    return 'FINANCE_SELF_ADMINISTRATION_NOT_SOCIAL' as const;
  };
}

/** Optional comparison material, never an authoritative closure. The closed
 * publication owner is not part of the registered mixed replay yet. */
export interface PriorPublicServiceReview {
  readonly boundaryIndex: string;
  readonly worldVersion: string;
  readonly eventSequence: string;
  readonly closedHeadFactSha256: string;
  readonly waiting: readonly Readonly<{ serviceId: string; waiting: string }>[];
  readonly receiptRefs: readonly string[];
  readonly materialAllocationRefs: readonly string[];
  readonly obligations: readonly Readonly<{
    claim: UnpaidWelfare;
    payeeAccountId: string;
  }>[];
  readonly payments: readonly Readonly<{
    claimRef: string;
    paymentRequestRef: string;
    commandId: string;
    batchId: string;
    batchFingerprint: string;
    amount: ExactMoney;
  }>[];
}
function invalid(reason: string): never {
  throw Error('DAILY_PUBLIC_SERVICES_' + reason);
}

/** Reconcile a *proposed* carry to the preceding close minus exact, current
 * ledger payments. Only the mixed owner's last verified page is available.
 * Missing earlier pages cannot be inferred from an equal reported amount.
 * A matched cash leg alone is not welfare purpose or closure proof. */
export function checkPublicServiceCarry(input: {
  continuation: FinanceSocialReplayContinuation;
  treasury: Treasury;
  countryId: string;
  previous: PriorPublicServiceReview;
  outstanding: readonly UnpaidWelfare[];
  currency: string;
}) {
  const { previous, currency } = input;
  const view = readFinanceSocialReplayContinuation(input.continuation);
  const claims = new Map(
    previous.obligations.map((o) => [o.claim.claimRef, o]),
  );
  const remaining = new Map<string, Money>(),
    requests = new Set<string>(),
    used = new Set<string>();
  function amount(m: ExactMoney) {
    const value = Money.from(m.amount, m.currency);
    if (
      m.currency !== currency ||
      !value.amount.greaterThan(0) ||
      canonicalDecimal(value.amount) !== m.amount
    )
      invalid('WELFARE_EXACT_AMOUNT_REQUIRED');
    return value;
  }
  for (const { claim, payeeAccountId } of previous.obligations) {
    if (
      !payeeAccountId ||
      payeeAccountId === input.treasury.accountId ||
      !claim.claimRef ||
      !claim.paymentRequestRef ||
      claim.state !== 'APPROVED_UNPAID' ||
      remaining.has(claim.claimRef) ||
      requests.has(claim.paymentRequestRef) ||
      BigInt(claim.committedSimDay) > BigInt(previous.boundaryIndex)
    )
      invalid('PRIOR_CLAIM_REQUIRED');
    requests.add(claim.paymentRequestRef);
    remaining.set(claim.claimRef, amount(claim.amount));
  }
  for (const p of previous.payments) {
    const owed = claims.get(p.claimRef);
    const frame = view.lastPage.frames.find(
      (f) => f.command.commandId === p.commandId,
    );
    const batch = frame?.financialPostingBatches.find(
      (b) => (b as FinancialPostingBatch).batchId === p.batchId,
    ) as FinancialPostingBatch | undefined;
    const paid = amount(p.amount);
    if (
      !owed ||
      owed.claim.paymentRequestRef !== p.paymentRequestRef ||
      used.has(p.batchId) ||
      !frame ||
      frame.command.countryId !== input.countryId ||
      frame.receipt.outcome !== 'COMMITTED' ||
      BigInt(frame.events[0]!.sequence) <= BigInt(previous.eventSequence) ||
      BigInt(frame.transition.worldVersionAfter) <=
        BigInt(previous.worldVersion) ||
      !batch ||
      batch.fingerprint !== p.batchFingerprint ||
      batch.causationCommandId !== p.commandId ||
      !view.result.financialState?.appliedBatches.some(
        (b) => b.batchId === p.batchId && b.fingerprint === batch.fingerprint,
      )
    )
      invalid('WELFARE_PAYMENT_ORIGINAL_REQUIRED');
    const leg = (id: string, direction: 'CREDIT' | 'DEBIT') =>
      batch.legs.filter(
        (l) =>
          l.account.accountId === id &&
          l.direction === direction &&
          l.amount.currency === currency &&
          l.amount.amount.equals(paid.amount),
      );
    if (
      leg(input.treasury.accountId, 'CREDIT').length !== 1 ||
      leg(owed.payeeAccountId, 'DEBIT').length !== 1
    )
      invalid('WELFARE_PAYMENT_LEGS_REQUIRED');
    used.add(p.batchId);
    const residual = remaining.get(p.claimRef)!.subtract(paid);
    if (residual.amount.isNegative()) invalid('WELFARE_OVERPAYMENT');
    remaining.set(p.claimRef, residual);
  }
  const expected = [...claims.values()].flatMap(({ claim }) => {
    const balance = remaining.get(claim.claimRef)!;
    return balance.amount.isZero()
      ? []
      : [{ ...claim, amount: balance.toCanonicalValue() }];
  });
  const ordered = (a: UnpaidWelfare, b: UnpaidWelfare) =>
    a.claimRef < b.claimRef ? -1 : a.claimRef > b.claimRef ? 1 : 0;
  if (
    canonicalSerialize(expected.sort(ordered)) !==
    canonicalSerialize([...input.outstanding].sort(ordered))
  )
    invalid('WELFARE_CARRY_MISMATCH');
}
