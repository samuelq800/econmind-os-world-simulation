import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRegisteredOfficeBrowserAcceptance } from './registered-office-browser-acceptance.mjs';

const offices = [
  'CAPTAIN',
  'FINANCE',
  'CENTRAL_BANK',
  'INDUSTRY',
  'TRADE',
  'SOCIAL',
];
const pins = {
  worldId: 'test-world',
  seedRef: 'seed',
  contentHash: 'hash',
  admissionRef: 'admission',
  minimumWorldVersion: '0',
};
const subject = 'subject',
  countryId = 'COUNTRY_10',
  modelVersion = 'v1';
function binding(officeId) {
  const seed = {
    worldId: pins.worldId,
    seedRef: pins.seedRef,
    contentHash: pins.contentHash,
    admissionRef: pins.admissionRef,
  };
  return {
    source: 'SERVER_VERIFIED_READ_BINDING',
    capability: 'READ_AUTHORIZED_PROJECTION_AND_FINAL',
    seatState: 'ACTIVE',
    identity: {
      officeId,
      countryId,
      worldId: pins.worldId,
      authSubjectId: subject,
      classification: 'OFFICE_PRIVATE',
      modelVersion,
      projectionVersion: 'postwar-office-runtime-read-v1',
    },
    seed,
    readback: { ...seed, worldVersion: '12', eventSequence: '12' },
  };
}
test('registered browser validates the complete expected seat set and current identity', async (t) => {
  let bindings = offices.map(binding);
  t.mock.method(globalThis, 'fetch', async (_url, init) =>
    Response.json({
      schemaVersion: 'world-current-seat-v1',
      requestId: JSON.parse(init.body).requestId,
      ok: true,
      world: pins,
      session: {
        authSubjectId: subject,
        expiresAtEpochSeconds: Math.floor(Date.now() / 1000) + 30,
      },
      bindings,
    }),
  );
  const common = {
    apiBaseURL: 'http://127.0.0.1:4321',
    applicationOrigin: 'https://page.test',
    application: { bundleSha256: 'fixture' },
    authSubject: subject,
    countryId,
    countryDisplayId: '10',
    readConfiguration: {
      admittedWorldPins: pins,
      endpointPins: { origin: 'https://api.test' },
      modelVersion,
    },
    getAccessToken: async () => 'Bearer fixture',
  };
  const six = await createRegisteredOfficeBrowserAcceptance(common);
  assert.equal((await six.currentSeat()).bindings.length, 6);
  bindings = [binding('INDUSTRY')];
  await assert.rejects(six.currentSeat());
  const one = await createRegisteredOfficeBrowserAcceptance({
    ...common,
    expectedRoles: ['industry'],
  });
  assert.equal(
    (await one.currentSeat()).bindings[0].identity.officeId,
    'INDUSTRY',
  );
  for (const wrong of [
    [],
    [binding('TRADE')],
    [binding('INDUSTRY'), binding('SOCIAL')],
    [binding('INDUSTRY'), binding('INDUSTRY')],
  ]) {
    bindings = wrong;
    await assert.rejects(one.currentSeat());
  }
  for (const [key, value] of [
    ['countryId', 'COUNTRY_01'],
    ['authSubjectId', 'other'],
  ]) {
    const other = binding('INDUSTRY');
    other.identity[key] = value;
    bindings = [other];
    await assert.rejects(one.currentSeat());
  }
  for (const expectedRoles of [[], ['industry', 'industry'], ['bogus']])
    await assert.rejects(
      createRegisteredOfficeBrowserAcceptance({ ...common, expectedRoles }),
    );
});
