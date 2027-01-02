/** One private lease period from an already replayed Core head. No lookup,
 * command, new charge or settlement authority is created by this projection. */
import { createHash } from 'node:crypto';
import {
  canonicalDecimal,
  canonicalSerialize,
  Money,
  readBeneficialRentStatement,
  type BeneficialRentPaidReceipt,
} from '@econmind/core';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function mismatch(): never {
  throw Error('BENEFICIAL_RENT_PERIOD_LEDGER_MISMATCH');
}

export function readBeneficialRentPeriodLedger(
  input: Parameters<typeof readBeneficialRentStatement>[0] & {
    readonly leaseId: string;
    readonly periodIndex: string;
  },
) {
  // Checks genuine receipt/state, current world version, the private journal
  // head (including cashless events), and every applied batch ID/fingerprint.
  const statement = readBeneficialRentStatement(input, sha);
  const { receipt, state, leaseId, periodIndex } = input;
  const lease = receipt.leases.find((l) => l.leaseId === leaseId);
  const terms = statement.leases.find((l) => l.leaseId === leaseId);
  if (
    !lease ||
    !terms ||
    typeof periodIndex !== 'string' ||
    !/^(0|[1-9]\d*)$/u.test(periodIndex)
  )
    throw Error('EXACT_LEASE_PERIOD_REQUIRED');
  const index = BigInt(periodIndex);
  const due =
    BigInt(lease.startTick) + (index + 1n) * BigInt(lease.periodTicks);
  if (due > BigInt(lease.endTick)) throw Error('EXACT_LEASE_PERIOD_REQUIRED');

  const matches = (
    item: Pick<BeneficialRentPaidReceipt, 'leaseId' | 'periodIndex'>,
  ) => item.leaseId === leaseId && item.periodIndex === periodIndex;
  const closing = state.paid.find(matches) ?? null;
  const entries = state.rentJournal?.filter(matches) ?? [];
  const first = entries[0];
  const recorded = index < BigInt(terms.recordedPeriods);
  const closed = index < BigInt(terms.closedPeriods);
  if (closed !== !!closing || recorded !== !!(first || closing)) mismatch();

  const principal = Money.from(terms.principal, terms.currency);
  let cash = Money.from('0', terms.currency);
  const payments: Readonly<
    BeneficialRentPaidReceipt & {
      recordedSimTime: string | null;
      outstandingAfter: string;
    }
  >[] = [];
  for (const entry of entries) {
    const payment = entry.payment;
    if (
      entry.obligationId !== first?.obligationId ||
      (entry === first
        ? entry.charge?.principal !== terms.principal ||
          entry.charge.dueSimTime !== String(due)
        : entry.charge !== null)
    )
      mismatch();
    if (payment) {
      if (
        !matches(payment) ||
        payment.commandFingerprint !== entry.commandFingerprint ||
        payment.transitionFingerprint !== entry.transitionFingerprint
      )
        mismatch();
      cash = cash.add(Money.from(payment.amount, terms.currency));
      payments.push(
        Object.freeze({
          ...payment,
          recordedSimTime: entry.recordedSimTime,
          outstandingAfter: entry.outstanding,
        }),
      );
    }
    if (entry.outstanding !== canonicalDecimal(principal.subtract(cash).amount))
      mismatch();
  }
  // V1 has just one full-payment receipt. V2's closing receipt is the last
  // journal installment and must never be added a second time.
  if (closing && !first) {
    cash = Money.from(closing.amount, terms.currency);
    // The V1 receipt records no payment time. Do not substitute its due date.
    payments.push(
      Object.freeze({
        ...closing,
        recordedSimTime: null,
        outstandingAfter: '0',
      }),
    );
  } else if (
    closing &&
    canonicalSerialize(closing) !== canonicalSerialize(entries.at(-1)!.payment)
  ) {
    mismatch();
  }
  const paid = canonicalDecimal(cash.amount);
  const expected = closed
    ? terms.principal
    : index === BigInt(terms.closedPeriods)
      ? terms.paidOnOldest
      : '0';
  if (paid !== expected) mismatch();
  const status = closed
    ? 'PAID'
    : payments.length
      ? 'PARTIALLY_PAID'
      : recorded
        ? 'ACCRUED_UNPAID'
        : index < BigInt(terms.maturedPeriods)
          ? 'DUE_UNRECORDED'
          : 'NOT_DUE';
  return Object.freeze({
    classification: 'PRIVATE_RENT_PERIOD_DATA_ONLY' as const,
    worldId: statement.worldId,
    countryId: statement.countryId,
    genesisReceiptFingerprint: statement.genesisReceiptFingerprint,
    worldVersion: statement.worldVersion,
    observedSimTime: statement.observedSimTime,
    leaseId,
    periodIndex,
    dueSimTime: String(due),
    contractState: terms.contractState,
    currency: terms.currency,
    scheduledPrincipal: terms.principal,
    status,
    charge: first
      ? Object.freeze({
          obligationId: first.obligationId,
          recordedSimTime: first.recordedSimTime,
          commandFingerprint: first.commandFingerprint,
          transitionFingerprint: first.transitionFingerprint,
          principal: terms.principal,
        })
      : null,
    payments: Object.freeze(payments),
    totalPaid: recorded ? paid : null,
    outstanding: recorded
      ? canonicalDecimal(principal.subtract(cash).amount)
      : null,
  });
}
