/** TEST_ONLY: authorization boundary unit checks. Actual native witness
 * fixture must also be added before review; mocked verifier here is NOT
 * cryptographic or two-account business acceptance evidence. */
import { describe, expect, it, vi } from 'vitest';
import { parseSupabaseAuthSubject } from '../../apps/world-api/src/integration/identity.js';
import { createSeason1PilotEconomicWitnessCandidate } from '../../apps/world-api/src/integration/season1-pilot-economic-witness.js';

const witness = '33333333-3333-4333-8333-333333333333';
const submitter = '11111111-1111-4111-8111-111111111111';
const supplied = 'Bearer fixture.fixture.fixture';
const issuer = 'https://fixture.invalid/auth/v1';
const fixedPin = {
  decisionRef: 'TEST_ONLY_WITNESS_DECISION',
  witnessSubject: parseSupabaseAuthSubject(witness),
  worldId: 'WORLD_TEST_ONLY_MANUAL_INTAKE',
  commandId: 'COMMAND_TEST_ONLY',
  commandFingerprint: 'sha256:' + 'a'.repeat(64),
  beforeVersion: '0',
  beforeSequence: '0',
  simTime: '0',
} as const;
function setup(subject = witness) {
  const verify = vi.fn(async () => ({
    sub: subject,
    iss: issuer,
    aud: 'authenticated',
    iat: 90,
    exp: 200,
  }));
  const currentExistingOsAdmin = vi.fn(async () => true);
  const currentExactWitnessApproval = vi.fn(async () => true);
  const readIndependentHeldPilot = vi.fn(async () => null);
  const service = createSeason1PilotEconomicWitnessCandidate({
    approvedPin: fixedPin,
    verifier: { verify },
    currentJwtPolicy: () => ({
      expectedIssuer: issuer,
      expectedAudience: 'authenticated',
      nowEpochSeconds: 100,
    }),
    currentExistingOsAdmin,
    currentExactWitnessApproval,
    readIndependentHeldPilot,
  });
  return {
    service,
    verify,
    currentExistingOsAdmin,
    currentExactWitnessApproval,
    readIndependentHeldPilot,
  };
}
describe('TEST_ONLY fixed pilot economic witness gate', () => {
  it('never selects data for invalid bearer, a participant, or a different administrator', async () => {
    const f = setup(submitter);
    const s = new AbortController().signal;
    expect(await f.service.read(null, s)).toEqual({ status: 'FORBIDDEN' });
    expect(f.verify).not.toHaveBeenCalled();
    expect(await f.service.read(supplied, s)).toEqual({ status: 'FORBIDDEN' });
    expect(f.currentExistingOsAdmin).not.toHaveBeenCalled();
    expect(f.readIndependentHeldPilot).not.toHaveBeenCalled();
  });
  it('requires both current OS admin access and the exact independently approved scope', async () => {
    const f = setup();
    const s = new AbortController().signal;
    f.currentExistingOsAdmin.mockResolvedValueOnce(false);
    expect(await f.service.read(supplied, s)).toEqual({ status: 'FORBIDDEN' });
    expect(f.currentExactWitnessApproval).not.toHaveBeenCalled();
    expect(f.readIndependentHeldPilot).not.toHaveBeenCalled();
    f.currentExactWitnessApproval.mockResolvedValueOnce(false);
    expect(await f.service.read(supplied, s)).toEqual({ status: 'FORBIDDEN' });
    expect(f.readIndependentHeldPilot).not.toHaveBeenCalled();
  });
  it('a missing real snapshot remains HOLD, not success, with only the exact pinned scope supplied to the reader', async () => {
    const f = setup();
    const s = new AbortController().signal;
    expect(await f.service.read(supplied, s)).toEqual({ status: 'HOLD' });
    expect(f.readIndependentHeldPilot).toHaveBeenCalledExactlyOnceWith(
      fixedPin,
      s,
    );
  });
  it('rejects aborted work before any scope read', async () => {
    const f = setup();
    const c = new AbortController();
    c.abort();
    expect(await f.service.read(supplied, c.signal)).toEqual({
      status: 'FORBIDDEN',
    });
    expect(f.verify).not.toHaveBeenCalled();
    expect(f.readIndependentHeldPilot).not.toHaveBeenCalled();
  });
});
