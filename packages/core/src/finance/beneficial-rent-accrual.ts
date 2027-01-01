/** The contractual accrual schedule is independent of cash. No code here
 * creates a tenancy, changes occupancy or infers a new price. A charge is
 * tied to a real period of a genuine receipt checked by the Core caller. */
import type {
  BeneficialHousingReclassificationReceipt,
  BeneficialHousingRentState,
  BeneficialRentPaidReceipt,
} from './beneficial-housing-rent.js';
import type { CanonicalSha256 } from '../commands/command.js';
import { Money } from '../numeric/money.js';
import { canonicalDecimal } from '../numeric/world-decimal.js';

export interface BeneficialRentCharge {
  readonly obligationId: string;
  readonly leaseId: string;
  readonly periodIndex: string;
  readonly dueSimTime: string;
  readonly genesisRightsRef: string;
  readonly tenantGroupId: string;
  readonly landlordGroupId: string;
  readonly tenantAccountId: string;
  readonly landlordAccountId: string;
  readonly principal: string;
  readonly currency: string;
}

/** Every entry is backed by an exact command and an event. Only a new
 * principal carries a charge. Only actual cash has a posting receipt. */
export interface BeneficialRentEntry {
  readonly obligationId: string;
  readonly leaseId: string;
  readonly periodIndex: string;
  readonly recordedSimTime: string;
  readonly commandFingerprint: CanonicalSha256;
  readonly transitionFingerprint: CanonicalSha256;
  readonly charge: BeneficialRentCharge | null;
  readonly payment: BeneficialRentPaidReceipt | null;
  readonly outstanding: string;
}

// One pass over history and one per lease. An arbitrarily late observation
// does not materialize a list per elapsed tick or per unpaid day.
export function rentTermsAt(
  receipt: BeneficialHousingReclassificationReceipt,
  state: BeneficialHousingRentState,
  ticks: bigint,
) {
  const byLease = new Map<
    string,
    { closed: bigint; recorded: bigint; partial: string }
  >();
  for (const lease of receipt.leases)
    byLease.set(lease.leaseId, { closed: 0n, recorded: 0n, partial: '0' });
  for (const paid of state.paid) {
    const cursor = byLease.get(paid.leaseId)!;
    cursor.closed++;
    cursor.recorded++;
  }
  for (const entry of state.rentJournal ?? []) {
    if (BigInt(entry.recordedSimTime) > ticks)
      throw Error('BENEFICIAL_RENT_OBSERVATION_REGRESSED');
    const cursor = byLease.get(entry.leaseId)!;
    // Closed periods, including V2, are already in the contiguous prefix.
    if (BigInt(entry.periodIndex) < cursor.closed) continue;
    if (entry.charge) cursor.recorded++;
    if (entry.payment && BigInt(entry.periodIndex) === cursor.closed) {
      const currency = receipt.originalAccount.currency;
      cursor.partial = canonicalDecimal(
        Money.from(cursor.partial, currency).add(
          Money.from(entry.payment.amount, currency),
        ).amount,
      );
    }
  }
  return receipt.leases.map((lease) => {
    const start = BigInt(lease.startTick);
    const end = BigInt(lease.endTick);
    const period = BigInt(lease.periodTicks);
    const through = ticks < end ? ticks : end;
    const matured = through <= start ? 0n : (through - start) / period;
    const { closed, recorded, partial } = byLease.get(lease.leaseId)!;
    if (closed > recorded || recorded > matured)
      throw Error('BENEFICIAL_RENT_PERIOD_HISTORY_AHEAD_OF_CLOCK');
    const currency = lease.currency;
    const principal = Money.from(
      canonicalDecimal(
        Money.from(lease.rentPerHouseholdPerPeriod, currency).amount.times(
          lease.households,
        ),
      ),
      currency,
    );
    const total = (periods: bigint) =>
      Money.from(
        canonicalDecimal(principal.amount.times(periods.toString())),
        currency,
      );
    const due = total(matured);
    const actual = total(closed).add(Money.from(partial, currency));
    const arrears = due.subtract(actual);
    if (
      arrears.amount.isNegative() ||
      principal.amount.lessThanOrEqualTo(partial)
    )
      throw Error('BENEFICIAL_RENT_OVERPAYMENT');
    const at = (i: bigint) => (start + (i + 1n) * period).toString();
    return Object.freeze({
      leaseId: lease.leaseId,
      tenantGroupId: lease.tenantGroupId,
      landlordGroupId: lease.landlordGroupId,
      genesisRightsRef: lease.genesisRightsRef,
      contractState:
        ticks < start
          ? ('NOT_STARTED' as const)
          : ticks >= end
            ? ('EXPIRED' as const)
            : ('ACTIVE' as const),
      currency,
      principal: canonicalDecimal(principal.amount),
      maturedPeriods: matured.toString(),
      closedPeriods: closed.toString(),
      recordedPeriods: recorded.toString(),
      totalDue: canonicalDecimal(due.amount),
      totalPaid: canonicalDecimal(actual.amount),
      outstanding: canonicalDecimal(arrears.amount),
      paidOnOldest: partial,
      oldestDueSimTime: closed < matured ? at(closed) : null,
      nextUnrecordedSimTime: recorded < matured ? at(recorded) : null,
    });
  });
}
