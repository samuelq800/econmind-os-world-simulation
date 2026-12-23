/** Generic server-side compact derivative generator. Receives already reviewed
 * canonical seed bytes from the protected release package verifier and checks
 * full canonical/replay/domain hashes again before extraction. No actual
 * production pins, identifiers, credentials, database connection or dispatch. */
import { createHash } from 'node:crypto';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const must = (x, m) => {
  if (!x) throw Error('CHUNKED_DERIVATIVE_' + m);
};
const normalize = (x) =>
  Array.isArray(x)
    ? x.map(normalize)
    : x && typeof x === 'object'
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, normalize(x[k])]),
        )
      : x;
const canonical = (x) => JSON.stringify(normalize(x));
const ids = (xs, m) => {
  must(
    Array.isArray(xs) &&
      xs.length &&
      xs.every((x) => typeof x === 'string' && x.length > 0),
    m,
  );
  must(new Set(xs).size === xs.length, m + '_DUPLICATE');
  return [...xs].sort();
};
const one = (xs, m) => {
  must(xs.length === 1, m);
  return xs[0];
};
export function deriveOpeningCompactIndexes(
  { seed, replay },
  { canonicalSha256, replaySha256, seedFingerprint, countryCount },
) {
  must(
    typeof seed === 'string' &&
      typeof replay === 'string' &&
      /^[a-f0-9]{64}$/u.test(canonicalSha256) &&
      /^[a-f0-9]{64}$/u.test(replaySha256) &&
      sha(seed) === canonicalSha256 &&
      sha(replay) === replaySha256 &&
      'sha256:' +
        createHash('sha256').update('SHA-256\n').update(seed).digest('hex') ===
        seedFingerprint,
    'SOURCE_DIGEST',
  );
  const root = JSON.parse(seed);
  must(
    typeof root.worldId === 'string' &&
      typeof root.seedId === 'string' &&
      Array.isArray(root.sources) &&
      canonical(root.replayBinding) === replay &&
      Number.isSafeInteger(countryCount) &&
      countryCount > 0,
    'SOURCE_SHAPE',
  );
  const sources = root.sources.map((envelope) => ({
    envelope,
    body: JSON.parse(envelope.canonicalPayload),
  }));
  const op = one(
    sources.filter(
      (s) =>
        s.body.schemaVersion === 'postwar-operating-genesis-seed-source-v1',
    ),
    'OPERATING_SOURCE',
  );
  const fin = one(
    sources.filter(
      (s) => s.body.schemaVersion === 'adopted-financial-opening-source-v2',
    ),
    'FINANCIAL_SOURCE',
  );
  const original = JSON.parse(
    one(
      op.body.carrier.documents.filter(
        (d) => d.documentId === 'POSTWAR_FINANCIAL_OFFICE_ORIGINALS',
      ),
      'FINANCIAL_ORIGINAL',
    ).bytes,
  );
  const roster = fin.body.assembly.countries,
    countries = original.contract.countries;
  const expected = ids(
    op.body.carrier.socialEmployment.countries.map((c) => c.countryId),
    'SOCIAL_COUNTRY',
  );
  must(
    expected.length === countryCount &&
      canonical(
        ids(
          roster.map((c) => c.countryId),
          'ROSTER',
        ),
      ) === canonical(expected) &&
      canonical(
        ids(
          countries.map((c) => c.countryId),
          'FINANCE_COUNTRY',
        ),
      ) === canonical(expected),
    'EXACT_COUNTRY_SET',
  );
  const finance = expected.map((countryId) => {
    const r = one(
        roster.filter((x) => x.countryId === countryId),
        'ROSTER_COUNTRY',
      ),
      c = one(
        countries.filter((x) => x.countryId === countryId),
        'FINANCE_COUNTRY',
      );
    must(
      typeof r.roster.government === 'string' &&
        r.roster.government.length &&
        typeof c.localCurrency === 'string' &&
        c.localCurrency.length,
      'FINANCE_IDENTITY',
    );
    return {
      countryId,
      governmentEntityId: r.roster.government,
      currency: c.localCurrency,
    };
  });
  const inventory = new Set();
  must(
    Array.isArray(root.inventoryEntries) && root.inventoryEntries.length > 0,
    'INVENTORY',
  );
  for (const e of root.inventoryEntries) {
    must(
      e.account?.worldId === root.worldId &&
        typeof e.account.batchId === 'string' &&
        e.account.batchId.length > 0,
      'INVENTORY_IDENTITY',
    );
    inventory.add(e.account.batchId);
  }
  must(
    typeof op.envelope.sourceId === 'string' &&
      op.envelope.sourceId.length &&
      typeof op.envelope.payloadHash === 'string' &&
      op.envelope.payloadHash.length,
    'SOCIAL_SOURCE_IDENTITY',
  );
  const identity = {
    worldId: root.worldId,
    seedId: root.seedId,
    canonicalSha256,
    replaySha256,
  };
  const payloads = {
    inventory: {
      ...identity,
      schemaVersion: 'opening-inventory-batch-index-v1',
      batchIds: [...inventory].sort(),
    },
    social: {
      ...identity,
      schemaVersion: 'opening-social-registration-index-v1',
      sourceId: op.envelope.sourceId,
      sourcePayloadHash: op.envelope.payloadHash,
      countryIds: expected,
    },
    finance: {
      ...identity,
      schemaVersion: 'opening-finance-government-currency-index-v1',
      countries: finance,
    },
  };
  const derivatives = Object.fromEntries(
    Object.entries(payloads).map(([k, v]) => [k, canonical(v)]),
  );
  const pins = {
    INVENTORY_BATCH_IDS: {
      sha256: sha(derivatives.inventory),
      count: payloads.inventory.batchIds.length,
    },
    SOCIAL_REGISTRATION: {
      sha256: sha(derivatives.social),
      count: payloads.social.countryIds.length,
    },
    FINANCE_COUNTRY_IDENTITY: {
      sha256: sha(derivatives.finance),
      count: payloads.finance.countries.length,
    },
  };
  return { derivatives, pins };
}
