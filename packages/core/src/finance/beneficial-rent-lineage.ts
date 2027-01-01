/** Internal, derived V2 command lineage. A no-cash accrual advances an event
 * but leaves every ledger position and batch unchanged. A balance-only
 * cursor must never stand in for the verified arrears journal. Only one
 * digest per country and current ledger is retained, no balances or frames. */
import {
  canonicalSha256,
  type CanonicalSha256,
  type Sha256Hex,
} from '../commands/command.js';
import { canonicalHashInput } from '../serialization/canonical.js';
import { isAuthoritativeFinancialLedgerState } from '../opening/ledger-authority.js';
import type { FinancialLedgerState } from './financial-ledger.js';

export const BENEFICIAL_RENT_COLLECTION_COMMAND =
  'POSTWAR_BENEFICIAL_HOUSING_RENT_COLLECTION_V2';

const heads = new WeakMap<
  FinancialLedgerState,
  ReadonlyMap<string, CanonicalSha256>
>();

export function inheritRentHeads(
  ledger: FinancialLedgerState,
  parent: FinancialLedgerState,
) {
  const value = heads.get(parent);
  if (value) heads.set(ledger, value);
}

export function rentHead(ledger: FinancialLedgerState, country: string) {
  return heads.get(ledger)?.get(country);
}

/** Compare only the non-serialized per-country journal heads on two
 * independently issued projections. Ledger contents and receipt identity
 * are checked separately. Never expose a mutable index or a digest setter. */
export function sameBeneficialRentJournalHeads(
  left: FinancialLedgerState,
  right: FinancialLedgerState,
): boolean {
  if (
    !isAuthoritativeFinancialLedgerState(left) ||
    !isAuthoritativeFinancialLedgerState(right) ||
    left.worldId !== right.worldId ||
    left.worldVersion !== right.worldVersion
  )
    return false;
  const a = heads.get(left),
    b = heads.get(right);
  if (a === b) return true;
  if (!a || !b || a.size !== b.size) return false;
  for (const [country, digest] of a) {
    if (b.get(country) !== digest) return false;
  }
  return true;
}

/** Called on a newly created authoritative projection, after actual transition
 * binding. The same fold is used in the independent joint ledger rebuild. */
export function advanceRentHead(
  ledger: FinancialLedgerState,
  country: string,
  transitionFingerprint: CanonicalSha256,
  sha: Sha256Hex,
) {
  const next = new Map(heads.get(ledger));
  const digest = canonicalSha256(
    canonicalHashInput({
      prior: next.get(country) ?? null,
      transitionFingerprint,
    }),
    sha,
  );
  next.set(country, digest);
  if (next.size > 70) throw Error('BENEFICIAL_RENT_MAX_COUNTRIES_EXCEEDED');
  heads.set(ledger, next);
  return digest;
}
