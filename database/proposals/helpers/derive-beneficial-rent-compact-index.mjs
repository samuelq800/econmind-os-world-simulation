/** Source-only, bounded rent receipt/lease index derivation from fully pinned
 * canonical opening bytes and the independently reviewed original receipt pack.
 * No DB operations, actor/publication authority, production identifiers or data.
 */
import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const normalize = (v) =>
  Array.isArray(v)
    ? v.map(normalize)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, normalize(v[k])]),
        )
      : v;
const canonical = (v) => JSON.stringify(normalize(v));
const fp = (v) => 'sha256:' + sha('SHA-256\n' + canonical(v));
const require = (ok, code) => {
  if (!ok) throw Error('RENT_INDEX_' + code);
};
const t = /^(?:0|[1-9][0-9]{0,18})$/u;
const hash = /^[a-f0-9]{64}$/u;
export function deriveBeneficialRentCompactIndex(
  { seed, receiptBytes },
  { canonicalSha256, seedFingerprint, receiptSha256, countryCount },
) {
  require(typeof seed === 'string' &&
    hash.test(canonicalSha256) &&
    sha(seed) === canonicalSha256 &&
    'sha256:' + sha('SHA-256\n' + seed) === seedFingerprint &&
    hash.test(receiptSha256) &&
    sha(receiptBytes) === receiptSha256, 'ORIGINAL_HASH');
  const root = JSON.parse(seed),
    receipts = JSON.parse(receiptBytes);
  require(Number.isSafeInteger(countryCount) &&
    countryCount > 0 &&
    Array.isArray(receipts) &&
    receipts.length === countryCount &&
    Array.isArray(root.sources) &&
    Array.isArray(root.financialBatches), 'SHAPE');
  const sources = new Map();
  for (const s of root.sources)
    if (s.sourceVersion === 'POSTWAR_BENEFICIAL_HOUSING_V1') {
      require(!sources.has(s.sourceId) &&
        typeof s.canonicalPayload === 'string' &&
        /^sha256:[a-f0-9]{64}$/u.test(
          s.payloadHash,
        ), 'SOURCE_DUPLICATE_OR_FORMAT');
      sources.set(s.sourceId, s);
    }
  require(sources.size === countryCount, 'SOURCE_COUNT');
  const batchKeys = new Set(
    root.financialBatches.map((b) => canonical([b.batchId, b.sourceId])),
  );
  const countries = new Set(),
    usedSources = new Set(),
    leaseIds = new Set(),
    countryRows = [],
    leaseRows = [];
  for (const receipt of receipts) {
    const { fingerprint, ...payload } = receipt,
      c = receipt.countryId;
    require(typeof c === 'string' &&
      !countries.has(c) &&
      fp(payload) === fingerprint &&
      receipt.worldId === root.worldId &&
      receipt.seedId === root.seedId &&
      receipt.rentPaidAtOpening === '0' &&
      receipt.rentAccruedAtOpening === '0' &&
      receipt.newLegalClaims === false, 'RECEIPT');
    const source = sources.get(receipt.supplementalSourceId);
    require(source &&
      !usedSources.has(source.sourceId) &&
      batchKeys.has(
        canonical([receipt.reclassificationBatchId, source.sourceId]),
      ), 'SOURCE_BATCH');
    const body = JSON.parse(source.canonicalPayload);
    require([
      'countryId',
      'parentSeedFingerprint',
      'leases',
      'groups',
      'subaccounts',
    ].every(
      (k) => canonical(body[k]) === canonical(receipt[k]),
    ), 'SOURCE_RIGHTS');
    require(Array.isArray(receipt.leases) &&
      typeof receipt.parentSeedFingerprint === 'string', 'LEASES');
    countries.add(c);
    usedSources.add(source.sourceId);
    countryRows.push([
      c,
      source.sourceId,
      source.payloadHash,
      receipt.reclassificationBatchId,
      fingerprint,
      sha(canonical(receipt)),
    ]);
    for (const l of receipt.leases) {
      const key = canonical([c, l.leaseId]);
      require(typeof l.leaseId === 'string' &&
        !leaseIds.has(key) &&
        [l.startTick, l.endTick, l.periodTicks].every(
          (x) => typeof x === 'string' && t.test(x),
        ), 'LEASE_FORMAT');
      const [start, end, period] = [l.startTick, l.endTick, l.periodTicks].map(
        BigInt,
      );
      require(end > start &&
        period > 0n &&
        (end - start) % period === 0n, 'LEASE_INTERVAL');
      leaseIds.add(key);
      leaseRows.push([
        c,
        l.leaseId,
        l.startTick,
        l.endTick,
        l.periodTicks,
        fingerprint,
      ]);
    }
  }
  require(usedSources.size === sources.size, 'UNUSED_SOURCE');
  const order = (a, b) =>
    canonical(a) < canonical(b) ? -1 : canonical(a) > canonical(b) ? 1 : 0;
  countryRows.sort(order);
  leaseRows.sort(order);
  const manifest = {
    schemaVersion: 'opening-beneficial-rent-compact-index-v1',
    worldId: root.worldId,
    seedId: root.seedId,
    canonicalSha256,
    receiptSha256,
    countryRows,
    leaseRows,
  };
  const bytes = canonical(manifest);
  return {
    bytes,
    sha256: sha(bytes),
    countryCount: countryRows.length,
    leaseCount: leaseRows.length,
    countryRowsSha256: sha(canonical(countryRows)),
    leaseRowsSha256: sha(canonical(leaseRows)),
  };
}
