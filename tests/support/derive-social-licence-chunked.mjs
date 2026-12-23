import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { canonicalSerialize } from '@econmind/core';
const h = (x) => createHash('sha256').update(x).digest('hex');
const seed = JSON.parse(
  fs.readFileSync(process.env.SOCIAL_LICENCE_FIXTURE_SEED, 'utf8'),
);
const { fingerprint, ...payload } = seed,
  raw = JSON.stringify(payload);
assert.equal(
  fingerprint,
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a',
);
assert.equal(Buffer.byteLength(raw), 125315740);
assert.equal(
  h(raw),
  'fda043f64940ef8429ac98cc04c5f803fa5e93b84475509e43e8311cf06493f4',
);
assert.equal('sha256:' + h('SHA-256\n' + raw), fingerprint);
assert.equal(seed.sources.length, 74);
for (const s of seed.sources)
  assert.equal(
    'sha256:' + h('SHA-256\n{"payload":' + s.canonicalPayload + '}'),
    s.payloadHash,
  );
const operating = seed.sources.filter(
  (x) => x.sourceId === 'SOURCE_POSTWAR_OPERATING_V1',
);
assert.equal(operating.length, 1);
const src = operating[0];
assert.equal(
  src.payloadHash,
  'sha256:ba9ad8f6117d8bb8535cd6572b9092d25779add30e8050b35186606ec860e1cc',
);
const doc = JSON.parse(src.canonicalPayload).carrier.socialEmployment;
assert.equal(doc.countries.length, 70);
const docs = doc.countries.map((c, i) => {
  const id = 'COUNTRY_' + String(i + 1).padStart(2, '0');
  assert.equal(c.countryId, id);
  const pos = doc.inputs.labour.positions.filter((x) => x.countryId === id);
  const refs = new Set(pos.map((x) => x.positionId));
  const compact = {
    schemaVersion: doc.schemaVersion,
    policy: doc.policy,
    inputs: {
      worldId: doc.inputs.worldId,
      seedId: doc.inputs.seedId,
      fundingAccounts: doc.inputs.fundingAccounts.filter(
        (x) => x.countryId === id,
      ),
      labour: {
        employers: doc.inputs.labour.employers.filter(
          (x) => x.countryId === id,
        ),
        positions: pos,
      },
      populationPositionRefs: doc.inputs.populationPositionRefs.filter((x) =>
        refs.has(x.positionId),
      ),
    },
    countries: [
      {
        countryId: id,
        minimumWage: c.minimumWage,
        npcUsageLicenses: c.npcUsageLicenses,
        dutyAssignments: c.dutyAssignments,
        state: { labour: { positions: c.state.labour.positions } },
      },
    ],
  };
  const text = canonicalSerialize(compact);
  return {
    countryId: id,
    sha256: h(text),
    text,
    licences: c.npcUsageLicenses.map((x) => ({
      id: x.licenseId,
      canonical: canonicalSerialize(x),
      sha256: h(canonicalSerialize(x)),
    })),
  };
});
assert.equal(
  docs.reduce((n, d) => n + d.licences.length, 0),
  122,
);
const pins = {
  schemaVersion: 'social-employment-creation-chunked-pins-v1',
  worldId: seed.worldId,
  seedId: seed.seedId,
  seedFingerprint: fingerprint,
  canonicalSeedSha256: h(raw),
  operatingSourceId: src.sourceId,
  operatingPayloadHash: src.payloadHash,
  countries: docs.map((d) => ({
    countryId: d.countryId,
    sha256: d.sha256,
    bytes: String(Buffer.byteLength(d.text)),
    licences: String(d.licences.length),
  })),
};
assert.ok(pins.countries.every((x) => x.bytes <= 1048576));
const pinText = canonicalSerialize(pins) + '\n';
assert.equal(
  fs.readFileSync(
    new URL(
      '../../config/postwar-genesis/social-employment-creation-chunked-pins.v1.json',
      import.meta.url,
    ),
    'utf8',
  ),
  pinText,
);
fs.writeFileSync(
  process.env.SOCIAL_LICENCE_FIXTURE_COUNTRIES,
  JSON.stringify(docs),
);
console.log(
  'EXACT_A_SOCIAL_LICENCE_COUNTRIES',
  docs.length,
  'licences',
  122,
  'max bytes',
  Math.max(...pins.countries.map((x) => x.bytes)),
  'pins SHA',
  h(pinText),
);
