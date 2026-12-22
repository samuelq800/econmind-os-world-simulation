// Independent local read-only rederivation of the actual bounded Finance/Social
// country DTOs. Every computed byte is compared to the existing Core pins;
// no private country document is committed or used as production authority.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { canonicalSerialize, Money } from '@econmind/core';
const sha = (x) => createHash('sha256').update(x).digest('hex');
const one = (v, label) => {
  assert.equal(v.length, 1, label);
  return v[0];
};
const fp =
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const digest =
  'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4';
const seedPath = process.env.FIN_SOC_FIXTURE_CHILD_SEED,
  out = process.env.FIN_SOC_FIXTURE_COUNTRY_FILE;
if (!seedPath || !out) throw Error('FIN_SOC_OFFLINE_FIXTURE_PATHS_REQUIRED');
const s = JSON.parse(fs.readFileSync(seedPath, 'utf8'));
assert.equal(s.fingerprint, fp);
const { fingerprint, ...intent } = s;
assert.equal(fingerprint, fp);
const raw = JSON.stringify(intent);
assert.equal(Buffer.byteLength(raw), 125315740);
assert.equal(sha(raw), digest);
assert.equal('sha256:' + sha('SHA-256\n' + raw), fp);
const manifest = JSON.parse(
  fs.readFileSync(
    new URL(
      '../../config/postwar-genesis/finance-social-source-manifest.beneficial-child.v1.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
assert.equal(
  sha(canonicalSerialize(manifest)),
  '42be812ad712f979f7b25f45960b9cb12c1358b35d98204bccbf043f8ef11006',
);
const sources = Object.fromEntries(
  s.sources.map((x) => [x.sourceId, x.payloadHash]),
);
assert.equal(Object.keys(sources).length, 74);
assert.equal(
  canonicalSerialize(sources),
  canonicalSerialize(manifest.retainedSources),
);
for (const source of s.sources)
  assert.equal(
    'sha256:' + sha('SHA-256\n{"payload":' + source.canonicalPayload + '}'),
    source.payloadHash,
  );
const financial = one(
  s.sources.filter((x) => x.sourceId === 'SOURCE_POSTWAR_FINANCIAL_V1'),
  'financial source',
);
const operating = one(
  s.sources.filter((x) => x.sourceId === 'SOURCE_POSTWAR_OPERATING_V1'),
  'operating source',
);
const f = JSON.parse(financial.canonicalPayload),
  o = JSON.parse(operating.canonicalPayload);
const d = one(
  o.carrier.documents.filter(
    (x) => x.documentId === 'POSTWAR_FINANCIAL_OFFICE_ORIGINALS',
  ),
  'financial original',
);
assert.equal(sha(d.bytes), d.sha256);
const original = JSON.parse(d.bytes);
assert.equal(
  original.contractFingerprint,
  'sha256:' + sha(canonicalSerialize(original.contract)),
);
assert.equal(original.contractFingerprint, f.contractFingerprint);
assert.equal(original.financialSourceId, financial.sourceId);
assert.equal(original.financialSourcePayloadHash, financial.payloadHash);
const doc = o.carrier.socialEmployment;
assert.equal(doc.schemaVersion, 'postwar-social-employment-state-v1');
assert.equal(doc.inputs.worldId, s.worldId);
assert.equal(doc.inputs.seedId, s.seedId);
assert.equal(doc.countries.length, 70);
const legs = s.financialBatches
  .filter((x) => x.sourceId === financial.sourceId)
  .flatMap((x) => x.legs);
const allLegs = s.financialBatches.flatMap((x) => x.legs);
const ids = new Map();
function actualBalance(account, expected, negative, currency) {
  let sum = Money.from('0', currency);
  for (const l of allLegs.filter(
    (x) => x.account.accountId === account.accountId,
  )) {
    assert.equal(canonicalSerialize(l.account), canonicalSerialize(account));
    const amt = Money.from(l.amount.amount, currency);
    sum = l.direction === 'DEBIT' ? sum.add(amt) : sum.subtract(amt);
  }
  const target = Money.from(expected, currency);
  assert(sum.amount.equals(negative ? target.amount.negated() : target.amount));
}
const results = doc.countries
  .map((country) => {
    const cid = country.countryId;
    const wages = doc.inputs.labour.positions
      .filter((x) => x.countryId === cid)
      .sort((a, b) => a.positionId.localeCompare(b.positionId));
    const funding = doc.inputs.fundingAccounts
      .filter((x) => x.countryId === cid)
      .sort((a, b) => a.accountRef.localeCompare(b.accountRef));
    const positions = new Set(
      country.state.labour.positions.map((x) => x.positionId),
    );
    const cohorts = [
      ...new Set([
        ...doc.inputs.populationPositionRefs
          .filter((x) => positions.has(x.positionId))
          .map((x) => x.cohortId),
        ...country.dutyAssignments.map((x) => x.cohortId),
      ]),
    ].sort();
    for (const id of [
      ...positions,
      ...country.state.servicePools.map((x) => x.poolId),
      ...funding.flatMap((f) => [f.accountRef, f.claimId]),
      ...cohorts,
    ]) {
      if (ids.has(id)) assert.equal(ids.get(id), cid, 'global collision');
      ids.set(id, cid);
    }
    const scope = {
      countryId: cid,
      positions: country.state.labour.positions,
      aggregates: country.state.labour.aggregates,
      servicePools: country.state.servicePools,
      offers: country.offers,
      minimumWage: country.minimumWage,
      populationAvailability:
        country.validationReadFacts.facts.populationAvailability,
      wages,
      funding,
      cohorts,
    };
    const roster = one(
      f.assembly.countries.filter((x) => x.countryId === cid),
      'financial roster',
    ).roster;
    const orig = one(
      original.contract.countries.filter((x) => x.countryId === cid),
      'original country',
    );
    const gov = roster.government,
      cb = roster.centralBank,
      currency = orig.localCurrency;
    const asset = one(
      legs.filter(
        (l) =>
          l.direction === 'DEBIT' &&
          l.account.countryId === cid &&
          l.account.ownerId === gov &&
          l.account.counterpartyEntityId === cb &&
          l.account.currency === currency &&
          l.account.accountClass === 'ASSET' &&
          l.account.claimId !== null,
      ),
      'TGA asset',
    );
    const mirror = one(
      legs.filter(
        (l) =>
          l.legId === asset.counterpartLegId &&
          l.counterpartLegId === asset.legId &&
          l.direction === 'CREDIT' &&
          l.account.countryId === cid &&
          l.account.ownerId === cb &&
          l.account.counterpartyEntityId === gov &&
          l.account.claimId === asset.account.claimId &&
          l.account.currency === currency &&
          l.account.accountClass === 'LIABILITY' &&
          Money.from(l.amount.amount, currency).amount.equals(
            Money.from(asset.amount.amount, currency).amount,
          ),
      ),
      'TGA mirror',
    );
    actualBalance(asset.account, asset.amount.amount, false, currency);
    actualBalance(mirror.account, mirror.amount.amount, true, currency);
    const allocations = o.carrier.facts.funding
      .filter((x) => x.accountId === asset.account.accountId)
      .sort((a, b) => a.fundingId.localeCompare(b.fundingId));
    let total = Money.from('0', currency);
    for (const re of allocations) {
      assert.equal(re.countryId, cid);
      assert.equal(re.payerEntityId, gov);
      assert.equal(re.currency, currency);
      total = total.add(Money.from(re.ceilingAmount, currency));
    }
    const funds = one(
      funding.filter(
        (x) =>
          x.payerRole === 'GOV' &&
          x.payerEntityId === gov &&
          x.currency === currency &&
          x.accountRef === asset.account.accountId &&
          x.claimId === asset.account.claimId &&
          x.issuerEntityId === cb,
      ),
      'reserved funding',
    );
    assert(
      Money.from(funds.reservedAmount, currency).amount.equals(total.amount),
    );
    assert(
      !total.amount.greaterThan(
        Money.from(asset.amount.amount, currency).amount,
      ),
    );
    const capacity = {
      schemaVersion: 'finance-budget-capacity-source-v1',
      worldId: s.worldId,
      countryId: cid,
      seedId: s.seedId,
      seedFingerprint: fp,
      modelVersion: s.replayBinding.modelVersion,
      openingWorldVersion: '0',
      governmentEntityId: gov,
      centralBankEntityId: cb,
      financialSourceId: financial.sourceId,
      canonicalSeedSha256: 'sha256:' + digest,
      financialOriginalsSha256: 'sha256:' + d.sha256,
      treasury: {
        assetAccount: asset.account,
        liabilityAccount: mirror.account,
        assetLegId: asset.legId,
        liabilityLegId: mirror.legId,
        assetAmount: Money.from(
          asset.amount.amount,
          currency,
        ).toCanonicalValue().amount,
        liabilityAmount: Money.from(
          mirror.amount.amount,
          currency,
        ).toCanonicalValue().amount,
      },
      openingFunding: {
        totalAmount: total.toCanonicalValue().amount,
        recordCount: String(allocations.length),
        recordsSha256: 'sha256:' + sha(canonicalSerialize(allocations)),
      },
    };
    const body = {
      schemaVersion: 'postwar-finance-social-country-original-v1',
      countryId: cid,
      worldId: s.worldId,
      seedId: s.seedId,
      seedFingerprint: fp,
      canonicalSeedSha256: digest,
      operatingSourceId: operating.sourceId,
      operatingSourcePayloadHash: operating.payloadHash,
      state: country.state,
      offers: country.offers,
      fundingAccounts: funding.filter((x) => x.payerRole === 'GOV'),
      scope,
      capacity,
    };
    const derivedText = canonicalSerialize(body),
      derivedSha256 = sha(derivedText);
    assert(Buffer.byteLength(derivedText) <= 524288);
    assert(Buffer.byteLength(canonicalSerialize(scope)) <= 262144);
    assert.equal(
      derivedSha256,
      one(
        manifest.countries.filter((x) => x.countryId === cid),
        'manifest original',
      ).derivedSha256,
      cid,
    );
    return { countryId: cid, derivedText, derivedSha256 };
  })
  .sort((a, b) => a.countryId.localeCompare(b.countryId));
assert.equal(new Set(results.map((x) => x.countryId)).size, 70);
fs.writeFileSync(out, JSON.stringify(results), { mode: 0o600 });
console.log(
  'EXACT_REAL_A_70_FINANCE_SOCIAL_COUNTRY_PINS_MATCH',
  results.length,
  'maximum bytes',
  Math.max(...results.map((x) => Buffer.byteLength(x.derivedText))),
);
