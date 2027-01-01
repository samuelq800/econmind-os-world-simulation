import {
  prepareExpenditureCurrentAccount,
  prepareFixedBasketCpi,
  type CurrentAccountInput,
  type FixedBasketCpiInput,
} from '../engine-kernels/national-accounts-reconciliation-foundation.js';
import { canonicalSerialize } from '../serialization/canonical.js';
import {
  deriveDailySettlementFrontier,
  type DailySettlementFrontierInput,
} from './daily-settlement-frontier.js';
import { SIMULATION_TICKS_PER_DAY } from './simulation-clock.js';

/**
 * Candidate Phase 13 read-side calculation (Constitution U0202, Master E18).
 * Reuses the settled-source national accounts and price-index kernels. Does
 * not register an Engine mapping, issue a phase receipt, close a boundary,
 * verify database custody, write an economic state, or authorize deployment.
 * The future native adapter must verify inputs against the actual world and
 * exact country scope, then persist the approved result in its locked tx.
 */
export function prepareDailyNationalAccountsPhase(input: {
  readonly frontier: DailySettlementFrontierInput;
  readonly countryRef: string;
  readonly currentAccount: CurrentAccountInput;
  readonly cpi: FixedBasketCpiInput;
}) {
  const frontier = deriveDailySettlementFrontier(input.frontier);
  if (
    frontier.state !== 'NEXT_PHASE_REQUIRED' ||
    frontier.nextPhase.stageId !== 'NATIONAL_ACCOUNTS' ||
    frontier.nextPhase.phase !== 13
  )
    throw Error('DAILY_NATIONAL_ACCOUNTS_FRONTIER_REQUIRED');
  if (
    canonicalSerialize(input.currentAccount.trace.snapshot) !==
      canonicalSerialize(input.cpi.trace.snapshot) ||
    canonicalSerialize(input.currentAccount.trace.snapshotAt) !==
      canonicalSerialize(input.cpi.trace.snapshotAt)
  )
    throw Error('DAILY_NATIONAL_ACCOUNTS_SNAPSHOT_MISMATCH');

  const account = prepareExpenditureCurrentAccount(input.currentAccount);
  const cpi = prepareFixedBasketCpi(input.cpi);
  if (
    account.basis.countryRef !== input.countryRef ||
    canonicalSerialize(account.basis) !== canonicalSerialize(cpi.basis)
  )
    throw Error('DAILY_NATIONAL_ACCOUNTS_BASIS_MISMATCH');
  const end = frontier.boundarySimTime;
  const start = (BigInt(end) - BigInt(SIMULATION_TICKS_PER_DAY)).toString();
  if (
    account.basis.startInclusive.amount !== start ||
    account.basis.endExclusive.amount !== end
  )
    throw Error('DAILY_NATIONAL_ACCOUNTS_PERIOD_MISMATCH');

  return Object.freeze({
    status: 'PREPARATION_ONLY' as const,
    frontier,
    countryRef: input.countryRef,
    account,
    cpi,
  });
}
