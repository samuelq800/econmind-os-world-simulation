/** Bounded, deterministic rent due selection. It is not publication or
 * execution authority. The caller must supply the independently pinned
 * immutable compact manifest and the freshly replayed committed rent periods
 * from Core. Never infer settlement from a queue or from elapsed time.
 */
import { createHash } from 'node:crypto';
const sha = (v) => createHash('sha256').update(v).digest('hex');
const fail = (label) => {
  throw Error('RENT_FRONTIER_' + label);
};
const integer = (x) => {
  if (typeof x !== 'string' || !/^(0|[1-9][0-9]{0,18})$/u.test(x))
    fail('INTEGER');
  const n = BigInt(x);
  if (n > 9223372036854775807n) fail('INTEGER');
  return n;
};
const key = (country, lease) => JSON.stringify([country, lease]);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const ref = (x) => typeof x === 'string' && /^[A-Z][A-Z0-9_-]{0,255}$/u.test(x);
const fp = (x) => typeof x === 'string' && /^sha256:[a-f0-9]{64}$/u.test(x);

export function createBeneficialRentDueFrontier(manifestBytes, expectedSha256) {
  if (
    typeof manifestBytes !== 'string' ||
    Buffer.byteLength(manifestBytes) > 2097152 ||
    !/^[a-f0-9]{64}$/u.test(expectedSha256) ||
    sha(manifestBytes) !== expectedSha256
  )
    fail('MANIFEST_HASH');
  const m = JSON.parse(manifestBytes);
  if (
    m.schemaVersion !== 'opening-beneficial-rent-compact-index-v1' ||
    !ref(m.worldId) ||
    !ref(m.seedId) ||
    !Array.isArray(m.countryRows) ||
    !Array.isArray(m.leaseRows) ||
    m.countryRows.length < 1 ||
    m.leaseRows.length < 1 ||
    m.leaseRows.length > 100000
  )
    fail('MANIFEST_SHAPE');
  const countries = new Map(),
    leases = new Map();
  for (const r of m.countryRows) {
    if (
      !Array.isArray(r) ||
      r.length !== 6 ||
      !ref(r[0]) ||
      !fp(r[4]) ||
      countries.has(r[0])
    )
      fail('COUNTRY');
    countries.set(r[0], r[4]);
  }
  for (const r of m.leaseRows) {
    if (
      !Array.isArray(r) ||
      r.length !== 6 ||
      !ref(r[0]) ||
      !ref(r[1]) ||
      r[5] !== countries.get(r[0]) ||
      leases.has(key(r[0], r[1]))
    )
      fail('LEASE');
    const start = integer(r[2]),
      end = integer(r[3]),
      period = integer(r[4]);
    if (period === 0n || end <= start || (end - start) % period !== 0n)
      fail('INTERVAL');
    leases.set(
      key(r[0], r[1]),
      Object.freeze({
        countryId: r[0],
        leaseId: r[1],
        receipt: r[5],
        start,
        end,
        period,
      }),
    );
  }
  function plan(now, counts) {
    let earliest = null;
    const next = [];
    for (const [k, l] of leases) {
      const count = counts.get(k) ?? 0n;
      if (
        count > (l.end - l.start) / l.period ||
        (count > 0n && l.start + count * l.period > now)
      )
        fail('REPLAY_TIME');
      const due = l.start + (count + 1n) * l.period;
      if (due > l.end) continue;
      const periodIndex = count.toString();
      // Exactly the Core BeneficialHousingRent logical key: SHA-256 domain
      // prefix, canonical object key order, first 48 uppercase hex digits.
      const logical = sha(
        'SHA-256\n' +
          JSON.stringify({
            leaseId: l.leaseId,
            periodIndex,
            receipt: l.receipt,
          }),
      )
        .slice(0, 48)
        .toUpperCase();
      if (earliest === null || due < earliest) {
        earliest = due;
        next.length = 0;
      }
      if (due === earliest)
        next.push(
          Object.freeze({
            countryId: l.countryId,
            leaseId: l.leaseId,
            genesisReceiptFingerprint: l.receipt,
            periodIndex,
            dueSimTime: due.toString(),
            idempotencyKey: 'BENEFICIAL_RENT_' + logical,
            batchId: 'BATCH_BENEFICIAL_RENT_' + logical,
          }),
        );
    }
    next.sort((a, b) => cmp(a.idempotencyKey, b.idempotencyKey));
    if (new Set(next.map((r) => r.idempotencyKey)).size !== next.length)
      fail('IDENTITY_COLLISION');
    return Object.freeze({
      state:
        earliest === null ? 'EXHAUSTED' : earliest <= now ? 'DUE' : 'FUTURE',
      nextDueSimTime: earliest?.toString() ?? null,
      candidates: Object.freeze(next),
    });
  }
  return Object.freeze({
    /** At most one candidate per lease, restricted to the globally earliest
     * period. The clock consumer must hold before that tick until registration
     * and genuine committed receipts are complete. No future-period preload.
     */
    select({ simTime, committedPeriods }) {
      const now = integer(simTime),
        seen = new Map();
      if (!Array.isArray(committedPeriods)) fail('REPLAY');
      for (const p of committedPeriods) {
        const k = key(p.countryId, p.leaseId),
          l = leases.get(k);
        if (!l || p.genesisReceiptFingerprint !== l.receipt)
          fail('REPLAY_SCOPE');
        const index = integer(p.periodIndex),
          due = l.start + (index + 1n) * l.period;
        if (due > l.end || due > now) fail('REPLAY_TIME');
        const set = seen.get(k) ?? new Set();
        if (set.has(index)) fail('REPLAY_DUPLICATE');
        set.add(index);
        seen.set(k, set);
      }
      const counts = new Map();
      for (const [k, periods] of seen) {
        const count = BigInt(periods.size);
        for (const i of periods) if (i >= count) fail('REPLAY_PREFIX');
        counts.set(k, count);
      }
      return plan(now, counts);
    },
    /** Compact cursor path: compare independently replayed Core counts against
     * one SQL count per actual lease. A DB count alone cannot authorize work.
     * Both lists must be complete and match pinned rights and population. */
    selectFromVerifiedCounts({ simTime, sqlCounts, coreReplayCounts }) {
      const now = integer(simTime);
      const read = (rows) => {
        if (!Array.isArray(rows) || rows.length !== leases.size)
          fail('COUNT_COVERAGE');
        const counts = new Map();
        for (const p of rows) {
          const k = key(p.countryId, p.leaseId),
            l = leases.get(k);
          if (!l || p.genesisReceiptFingerprint !== l.receipt || counts.has(k))
            fail('COUNT_SCOPE');
          counts.set(k, integer(p.paidPeriodCount));
        }
        return counts;
      };
      const sql = read(sqlCounts),
        core = read(coreReplayCounts);
      for (const [k, v] of sql)
        if (core.get(k) !== v) fail('COUNT_REPLAY_MISMATCH');
      return plan(now, sql);
    },
  });
}
