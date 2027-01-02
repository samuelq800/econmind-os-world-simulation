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
