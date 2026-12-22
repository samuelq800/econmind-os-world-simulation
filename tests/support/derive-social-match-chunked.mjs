import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
const h = (x) => createHash('sha256').update(x).digest('hex');
const seed = JSON.parse(
  fs.readFileSync(process.env.SOCIAL_MATCH_FIXTURE_SEED, 'utf8'),
);
const { fingerprint, ...intent } = seed,
  raw = JSON.stringify(intent);
assert.equal(
  h(raw),
  'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',
);
assert.equal(Buffer.byteLength(raw), 125315740);
assert.equal(fingerprint, 'sha256:' + h('SHA-256\n' + raw));
assert.equal(seed.sources.length, 74);
for (const x of seed.sources)
  assert.equal(
    x.payloadHash,
    'sha256:' + h('SHA-256\n{"payload":' + x.canonicalPayload + '}'),
  );
const src = seed.sources.find(
  (x) => x.sourceId === 'SOURCE_POSTWAR_OPERATING_V1',
);
assert.equal(
  src.payloadHash,
  'sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc',
);
const doc = JSON.parse(src.canonicalPayload).carrier.socialEmployment;
assert.equal(doc.countries.length, 70);
const countries = doc.countries.map((c, i) => {
  const id = 'COUNTRY_' + String(i + 1).padStart(2, '0');
  assert.equal(c.countryId, id);
  const boundary = c.validationReadFacts.facts.boundary,
    wage = c.minimumWage,
    pools = c.state.servicePools.filter(
      (x) => x.ruleVersion === 'SOCIAL_JOB_MATCH_RULE_V1',
    );
  assert.equal(boundary.dayIndex, '0');
  assert.equal(wage.validUntilDayIndex, '1');
  assert.ok(pools.length);
  return {
    countryId: id,
    dayIndex: boundary.dayIndex,
    validUntilDayIndex: wage.validUntilDayIndex,
    ruleVersion: 'SOCIAL_JOB_MATCH_RULE_V1',
    proofSha256: h(
      canonicalSerialize({
        countryId: id,
        boundary,
        minimumWage: wage,
        servicePools: pools,
      }),
    ),
  };
});
const p =
  canonicalSerialize({
    schemaVersion: 'social-match-day-zero-chunked-pins-v1',
    worldId: seed.worldId,
    seedId: seed.seedId,
    seedFingerprint: fingerprint,
    canonicalSeedSha256: h(raw),
    operatingSourceId: src.sourceId,
    operatingSourcePayloadHash: src.payloadHash,
    countries,
  }) + '\n';
assert.equal(
  fs.readFileSync(
    new URL(
      '../../config/postwar-genesis/social-match-day-zero-chunked-pins.v1.json',
      import.meta.url,
    ),
    'utf8',
  ),
  p,
);
console.log(
  'EXACT_A_70_SOCIAL_MATCH_DAY_ZERO_RULE',
  countries.length,
  'pins sha',
  h(p),
);
