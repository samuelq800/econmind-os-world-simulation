// Independent local read-only reproduction of the 70 first-day FX quote DTOs
// from the actual retained opening source. No admission/role or source writes.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
import {
  createPostwarDayOneFxQuoteData,
  POSTWAR_DAY_ONE_FX_POLICY_VERSION,
} from '@econmind/core/postwar-day-one-treasury-fx';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const fp =
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const canonicalDigest =
  'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4';
const childPath = process.env.FX_FIXTURE_CHILD_SEED,
  out = process.env.FX_FIXTURE_PUBLICATION_FILE;
if (!childPath || !out) throw Error('FX_OFFLINE_FIXTURE_PATHS_REQUIRED');
const s = JSON.parse(fs.readFileSync(childPath, 'utf8'));
assert.equal(s.fingerprint, fp);
const { fingerprint, ...intent } = s;
const raw = JSON.stringify(intent);
assert.equal(Buffer.byteLength(raw), 125315740);
assert.equal(sha(raw), canonicalDigest);
assert.equal('sha256:' + sha('SHA-256\n' + raw), fp);
for (const source of s.sources)
  assert.equal(
    'sha256:' + sha('SHA-256\n{"payload":' + source.canonicalPayload + '}'),
    source.payloadHash,
  );
const retainedSources = Object.fromEntries(
  s.sources.map((x) => [x.sourceId, x.payloadHash]),
);
assert.equal(Object.keys(retainedSources).length, 74);
assert.equal(
  sha(canonicalSerialize(retainedSources)),
  '00bf5cb63fbc40fc4bf24252c1cebcbe1832e2eea0e73cf7539a8452b4ea382f',
);
function only(rows, label) {
  assert.equal(rows.length, 1, label);
  return rows[0];
}
const financial = only(
  s.sources.filter((x) => x.sourceId === 'SOURCE_POSTWAR_FINANCIAL_V1'),
  'financial source',
);
const operating = only(
  s.sources.filter((x) => x.sourceId === 'SOURCE_POSTWAR_OPERATING_V1'),
  'operating source',
);
const gcu = only(
  s.sources.filter(
    (x) => x.sourceId === 'SOURCE_GCU_BANK_67D45B1D13871199F315631C6E04333A',
  ),
  'gcu source',
);
const f = JSON.parse(financial.canonicalPayload),
  o = JSON.parse(operating.canonicalPayload),
  g = JSON.parse(gcu.canonicalPayload);
assert.equal(g.worldId, s.worldId);
assert.equal(g.seedId, s.seedId);
assert.equal(g.originalFinancialSourceId, financial.sourceId);
assert.equal(g.originalFinancialSourcePayloadHash, financial.payloadHash);
const d = only(
  o.carrier.documents.filter(
    (x) => x.documentId === 'POSTWAR_FINANCIAL_OFFICE_ORIGINALS',
  ),
  'operating retained financial document',
);
assert.equal(sha(d.bytes), d.sha256);
const original = JSON.parse(d.bytes),
  c = original.contract;
assert.equal(original.worldId, s.worldId);
assert.equal(original.seedId, s.seedId);
assert.equal(original.financialSourceId, financial.sourceId);
assert.equal(original.financialSourcePayloadHash, financial.payloadHash);
assert.equal(original.contractFingerprint, f.contractFingerprint);
assert.equal(original.contractFingerprint, f.assembly.contractFingerprint);
assert.equal(original.contractFingerprint, f.record.contractFingerprint);
assert.equal(
  original.contractFingerprint,
  'sha256:' + sha(canonicalSerialize(c)),
);
for (const doc of c.documents) assert.equal(sha(doc.bytes), doc.sha256);
assert.equal(c.countries.length, 70);
assert.equal(f.assembly.countries.length, 70);
assert.equal(g.accounts.length, 70);
const policyBytes = fs.readFileSync(
  new URL('../../config/postwar-genesis/day-one-fx.v1.json', import.meta.url),
  'utf8',
);
const userReceiptBytes = fs.readFileSync(
  new URL(
    '../../docs/governance/owner-inputs/2026-10-29/DAY_ONE_FX_USER_ADOPTION.original.json',
    import.meta.url,
  ),
  'utf8',
);
const policySha256 = sha(policyBytes),
  userReceiptSha256 = sha(userReceiptBytes);
assert.equal(
  policySha256,
  '339fcf3c74e4e92a814f46f1f9d63abebeb23fd16e94885996267e73e5a29893',
);
assert.equal(
  userReceiptSha256,
  '0d2f7a21172e5f2e157d7a8a95d22853104cfc9e0ba9f1281e2473c8ceb01fec',
);
const quotes = c.countries.map((country) => {
  const bank = only(
    g.accounts.filter((x) => x.countryId === country.countryId),
    'gcu bank',
  );
  const { roster } = only(
    f.assembly.countries.filter((x) => x.countryId === country.countryId),
    'financial roster',
  );
  assert.equal(bank.bankId, roster.bank);
  const fxDoc = only(
    c.documents.filter(
      (x) => x.documentId === country.openingFx.source.documentId,
    ),
    'rate source',
  );
  assert.equal(sha(fxDoc.bytes), fxDoc.sha256);
  return createPostwarDayOneFxQuoteData(
    {
      schemaVersion: 'postwar-day-one-fx-quote-v1',
      policyVersion: POSTWAR_DAY_ONE_FX_POLICY_VERSION,
      worldId: s.worldId,
      seedFingerprint: fp,
      countryId: country.countryId,
      localCurrency: country.localCurrency,
      localCurrencyPerGcu: country.openingFx.localCurrencyPerGcu,
      governmentEntityId: roster.government,
      centralBankEntityId: roster.centralBank,
      bankEntityId: bank.bankId,
      dealerGcuAccountId: bank.cashAccountId,
      financialSourceId: financial.sourceId,
      financialSourcePayloadHash: financial.payloadHash,
      gcuSourceId: gcu.sourceId,
      gcuSourcePayloadHash: gcu.payloadHash,
      baselineFxVersion: country.openingFx.version,
      baselineSourceSha256: fxDoc.sha256,
      policySha256,
      userReceiptSha256,
      validFromSimTime: '0',
      validUntilSimTime: '86400000',
      spreadBps: '0',
      gcuQuantum: '0.000001',
    },
    sha,
  );
});
assert.equal(new Set(quotes.map((x) => x.countryId)).size, 70);
const publication = canonicalSerialize({
  schemaVersion: 'postwar-day-one-fx-custody-publication-v1',
  worldId: s.worldId,
  seedId: s.seedId,
  seedFingerprint: fp,
  canonicalSeedSha256: canonicalDigest,
  retainedSources,
  policyBytes,
  userReceiptBytes,
  quotes: quotes.map((quote) => ({ quoteText: canonicalSerialize(quote) })),
});
const actual = sha(publication);
assert.equal(
  actual,
  '002f1a605c12157c87a8c62e9798c9fc7add7969aabbdb48f1c91ee35d9de8a6',
);
assert.equal(Buffer.byteLength(publication), 119788);
fs.writeFileSync(out, publication, { mode: 0o600 });
console.log(
  'EXACT_INDEPENDENT_REAL_A_74_SOURCE_AND_70_FX_QUOTE_PUBLICATION_MATCH',
  Buffer.byteLength(publication),
  actual,
);
