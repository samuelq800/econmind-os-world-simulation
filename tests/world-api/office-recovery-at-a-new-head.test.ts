/** TEST_ONLY scripted snapshots. Exercise the real recovery decision and response
 * with no SQL, clocks, token issuance, or mutable business service. */
import { describe, expect, it, vi } from 'vitest';
import { createBoundedOfficeCommandRecoveryService } from '../../apps/world-api/src/integration/bounded-office-command-recovery-service.js';

const input = vi.hoisted(() => ({
  binding: vi.fn(),
  current: vi.fn(),
  read: vi.fn(),
}));
vi.mock(
  '../../apps/world-api/src/integration/bounded-office-command-binding.js',
  () => ({
    createBoundedOfficeCommandBindingProvider: () => ({
      resolve: input.binding,
    }),
  }),
);
vi.mock(
  '../../apps/world-api/src/integration/postgres-server-read-binding.js',
  () => ({
    createPostgresServerReadBindingSnapshotReader: () => ({
      withReadOnlyExecutor: (_: unknown, run: (query: unknown) => unknown) =>
        run({ query: input.current }),
    }),
  }),
);
vi.mock(
  '../../apps/world-api/src/integration/authenticated-command-recovery-reader.js',
  () => ({
    readManualRecoveryFrom: input.read,
  }),
);
vi.mock(
  '../../apps/world-api/src/integration/supabase-jwks-signature-verifier.js',
  () => ({
    createSupabaseJwksSignatureVerifier: () => ({}),
  }),
);
vi.mock('../../apps/world-api/src/integration/identity.js', () => ({
  verifySupabaseJwtClaims: async () => ({ authSubject: 'SUBJECT_TEST' }),
}));
vi.mock(
  '../../apps/world-api/src/runtime-preparation/bounded-executor-transport.js',
  () => ({
    parseRecoveryRequest: (x: unknown) => x,
    bearer: () => 'Bearer TEST_ONLY',
  }),
);

const before = {
  seatRef: 'TEST_SEAT',
  seed: {
    admissionRef: 'ADMITTED',
    contentHash: 'TEST_HASH',
    seedRef: 'TEST_SEED',
  },
  identity: {
    authSubjectId: 'SUBJECT_TEST',
    countryId: 'COUNTRY_01',
    officeId: 'FINANCE',
    authorizationRevision: 'TEST_REV',
    modelVersion: 'TEST_MODEL',
    scopeKey: 'TEST_SCOPE',
  },
  readback: { worldVersion: '8', eventSequence: '10', readbackRef: 'ADMITTED' },
};
const same = {
  seat_ref: 'TEST_SEAT',
  authorization_version: 'TEST_REV',
  admission_ref: 'ADMITTED',
  seed_fingerprint: 'TEST_HASH',
  seed_id: 'TEST_SEED',
  model_version: 'TEST_MODEL',
  world_version: '8',
  event_sequence: '10',
};
const newer = { ...same, world_version: '9', event_sequence: '11' };
const after = {
  ...before,
  readback: { ...before.readback, worldVersion: '9', eventSequence: '11' },
};
const read = async (rows: unknown[], last: unknown = before) => {
  input.binding
    .mockReset()
    .mockResolvedValueOnce(before)
    .mockResolvedValueOnce(last);
  input.current.mockReset().mockResolvedValue({ rows });
  input.read.mockReset().mockResolvedValue({ status: 'FINAL' });
  const service = createBoundedOfficeCommandRecoveryService({
    admittedWorldPins: {
      ...before.seed,
      worldId: 'WORLD_TEST',
      minimumWorldVersion: '0',
    },
    auth: {},
  } as Parameters<typeof createBoundedOfficeCommandRecoveryService>[0]);
  return service.handle({
    authorization: 'TEST_ONLY',
    request: {
      requestId: '33333333-3333-4333-8333-333333333333',
      request: {
        worldId: 'WORLD_TEST',
        originalRequest: {
          request: {
            countryId: 'COUNTRY_01',
            officeId: 'FINANCE',
            commandType: 'CORE_FINANCE_BUDGET_APPROPRIATION_V1',
          },
        },
      },
    },
  });
};
const unavailable = {
  httpStatus: 503,
  body: { ok: false, error: { code: 'UPSTREAM_UNAVAILABLE', retryable: true } },
};
const denied = {
  httpStatus: 403,
  body: {
    ok: false,
    error: { code: 'CURRENT_BINDING_CHANGED', retryable: false },
  },
};
describe('bounded recovery keeps a head-only advance separate from lost authority', () => {
  it('returns a stable original once', async () => {
    expect(await read([same])).toMatchObject({
      httpStatus: 200,
      body: { ok: true, state: { status: 'FINAL' } },
    });
    expect(input.read).toHaveBeenCalledTimes(1);
    expect(input.current).toHaveBeenCalledTimes(1);
  });
  it('head advances before receipt lookup, no lookup and no data', async () => {
    const response = await read([newer]);
    expect(response).toMatchObject(unavailable);
    expect(response.body).not.toHaveProperty('state');
    expect(input.read).not.toHaveBeenCalled();
    expect(input.current).toHaveBeenCalledTimes(1);
  });
  it('head advances after lookup, discard the entire result', async () => {
    const response = await read([same], after);
    expect(response).toMatchObject(unavailable);
    expect(response.body).not.toHaveProperty('state');
    expect(input.read).toHaveBeenCalledTimes(1);
    expect(input.current).toHaveBeenCalledTimes(1);
  });
  it('requires a unique unchanged grant and coherent forward counters before lookup', async () => {
    for (const rows of [
      [],
      [newer, newer],
      ...[
        { seat_ref: 'DIFFERENT' },
        { authorization_version: 'OTHER' },
        { admission_ref: 'OTHER' },
        { seed_fingerprint: 'DIFFERENT' },
        { seed_id: 'OTHER' },
        { model_version: 'OTHER' },
        { event_sequence: '9' },
        { world_version: '8' },
        { world_version: '09' },
        { event_sequence: '9223372036854775808' },
      ].map((change) => [{ ...newer, ...change }]),
    ]) {
      const response = await read(rows);
      expect(response).toMatchObject(denied);
      expect(response.body).not.toHaveProperty('state');
      expect(input.read).not.toHaveBeenCalled();
    }
  });
  it('also rejects revoked or changed authorities alongside later heads', async () => {
    for (const last of [
      null,
      { ...after, seatRef: 'OTHER' },
      {
        ...after,
        identity: { ...after.identity, authorizationRevision: 'REVOKED' },
      },
      { ...after, identity: { ...after.identity, scopeKey: 'OTHER' } },
      { ...after, seed: { ...after.seed, seedRef: 'DIFFERENT' } },
      { ...after, readback: { ...after.readback, readbackRef: 'OTHER' } },
      { ...after, readback: { ...after.readback, eventSequence: '10' } },
    ]) {
      const response = await read([same], last);
      expect(response).toMatchObject(denied);
      expect(response.body).not.toHaveProperty('state');
      expect(input.read).toHaveBeenCalledTimes(1);
    }
  });
});
