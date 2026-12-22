/** Bounded independent rent frontier comparison. Runtime callers provide
 * only prepared original rights and genuine Core replay counts. SQL rows
 * are independent read evidence, never a payment or registration authority. */
import { createHash } from 'node:crypto';
import {
  canonicalHashInput,
  canonicalSha256,
  type BeneficialRentPaidCount,
} from '@econmind/core';
type Lease = Readonly<{
  leaseId: string;
  startTick: string;
  endTick: string;
  periodTicks: string;
}>;
type Rights = Readonly<{
  countryId: string;
  fingerprint: string;
  leases: readonly Lease[];
}>;
export type ContinuousRentCandidate = Readonly<{
  idempotencyKey: string;
  dueSimTime: string;
}>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fail = (s: string): never => {
  throw Error('CONTINUOUS_RENT_CORE_FRONTIER_' + s);
};
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u,
  fp = /^sha256:[a-f0-9]{64}$/u;
const uint = (v: unknown) => {
  if (
    typeof v !== 'string' ||
    !/^(0|[1-9][0-9]{0,18})$/u.test(v) ||
    BigInt(v) > 9223372036854775807n
  )
    fail('INTEGER');
  return BigInt(v as string);
};
export function selectContinuousRentCoreFrontier(input: {
  readonly receipts: readonly Rights[];
  readonly core: readonly BeneficialRentPaidCount[];
  readonly sqlRows: unknown;
  readonly simTime: string;
}): readonly ContinuousRentCandidate[] {
  const now = uint(input.simTime);
  if (
    input.receipts.length !== 70 ||
    new Set(input.receipts.map((x) => x.countryId)).size !== 70 ||
    !Array.isArray(input.sqlRows) ||
    input.sqlRows.length !== 244 ||
    input.core.length !== 244
  )
    fail('EXACT_ROSTER');
  const rights = new Map<string, { receipt: Rights; lease: Lease }>();
  const k = (c: string, l: string) => c + ':' + l;
  for (const receipt of input.receipts) {
    if (!ref.test(receipt.countryId) || !fp.test(receipt.fingerprint))
      fail('RIGHTS');
    for (const lease of receipt.leases) {
      const key = k(receipt.countryId, lease.leaseId);
      if (!ref.test(lease.leaseId) || rights.has(key)) fail('RIGHTS');
      rights.set(key, { receipt, lease });
    }
  }
  if (rights.size !== 244) fail('EXACT_LEASES');
  const paid = new Map<string, bigint>();
  for (const row of input.core) {
    const key = k(row.countryId, row.leaseId),
      original = rights.get(key);
    if (
      !original ||
      paid.has(key) ||
      row.genesisReceiptFingerprint !== original.receipt.fingerprint
    )
      fail('REPLAY_SCOPE');
    paid.set(key, uint(row.paidPeriodCount));
  }
  const seen = new Set<string>();
  for (const row of input.sqlRows as unknown[]) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) fail('SQL_ROW');
    const r = row as Record<string, unknown>;
    if (typeof r.countryId !== 'string' || typeof r.leaseId !== 'string')
      fail('SQL_ROW');
    const key = k(r.countryId as string, r.leaseId as string),
      original = rights.get(key);
    if (
      !original ||
      seen.has(key) ||
      r.genesisReceiptFingerprint !== original.receipt.fingerprint ||
      r.startTick !== original.lease.startTick ||
      r.endTick !== original.lease.endTick ||
      r.periodTicks !== original.lease.periodTicks ||
      uint(r.paidPeriodCount) !== paid.get(key)
    )
      fail('SQL_CORE_MISMATCH');
    seen.add(key);
  }
  if (seen.size !== rights.size) fail('EXACT_LEASES');
  let earliest: bigint | null = null;
  const result: ContinuousRentCandidate[] = [];
  for (const [key, { receipt, lease }] of rights) {
    const start = uint(lease.startTick),
      end = uint(lease.endTick),
      period = uint(lease.periodTicks),
      n = paid.get(key)!;
    if (
      period === 0n ||
      end <= start ||
      (end - start) % period !== 0n ||
      n > (end - start) / period ||
      (n > 0n && start + n * period > now)
    )
      fail('REPLAY_INTERVAL');
    const due = start + (n + 1n) * period;
    if (due > end) continue;
    if (earliest === null || due < earliest) {
      earliest = due;
      result.length = 0;
    }
    if (due === earliest)
      result.push(
        Object.freeze({
          dueSimTime: due.toString(),
          idempotencyKey:
            'BENEFICIAL_RENT_' +
            canonicalSha256(
              canonicalHashInput({
                receipt: receipt.fingerprint,
                leaseId: lease.leaseId,
                periodIndex: n.toString(),
              }),
              sha,
            )
              .slice(7, 55)
              .toUpperCase(),
        }),
      );
  }
  if (earliest !== null && earliest < now) fail('LATE_UNREGISTERED_COHORT');
  if (new Set(result.map((x) => x.idempotencyKey)).size !== result.length)
    fail('IDENTITY_COLLISION');
  return Object.freeze(
    result.sort((a, b) =>
      a.idempotencyKey < b.idempotencyKey
        ? -1
        : a.idempotencyKey > b.idempotencyKey
          ? 1
          : 0,
    ),
  );
}
