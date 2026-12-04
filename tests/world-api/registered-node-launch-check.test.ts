import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { publishRegisteredNodeLaunchCheck } from '../../apps/world-api/src/runtime/registered-node-launch-check.js';
import { parseRegisteredNodeArguments } from '../../apps/world-api/src/runtime/registered-node-arguments.js';

const projectRef = 'abcdefghijklmnopqrst';
function fixture() {
  const request = vi.fn<typeof fetch>(
    async () => new Response(null, { status: 204 }),
  );
  const checkDatabase = vi.fn(async () => true);
  const checkRegistration = vi.fn(async () => true);
  return {
    environment: 'production' as const,
    projectRef,
    expectedIssuer: `https://${projectRef}.supabase.co/auth/v1`,
    productionProjectRef: projectRef,
    configurationSha256: 'a'.repeat(64),
    buildRevision: 'b'.repeat(40),
    serviceKey: 'c'.repeat(48),
    scope: {
      worldId: 'WORLD_SEASON1',
      seedFileSha256: 'd'.repeat(64),
      admissionRef: 'ADMISSION_EXACT',
      modelVersion: 'MODEL_1',
      registrationRef: 'REGISTRATION_EXACT',
    },
    signal: new AbortController().signal,
    checkDatabase,
    checkRegistration,
    request,
  };
}

describe('registered node launch-check bridge', () => {
  it('only runs through an explicit bounded operator action', () => {
    expect(
      parseRegisteredNodeArguments(['/run/econmind/node.json']).action.kind,
    ).toBe('HTTP');
    expect(
      parseRegisteredNodeArguments([
        '/run/econmind/node.json',
        '--publish-launch-check',
      ]).action.kind,
    ).toBe('PUBLISH_LAUNCH_CHECK');
    expect(() =>
      parseRegisteredNodeArguments([
        '/run/econmind/node.json',
        '--publish-launch-check',
        'force',
      ]),
    ).toThrow();
  });
  it('publishes only a scoped report to the exact configured origin', async () => {
    const f = fixture();
    const e = await publishRegisteredNodeLaunchCheck(f);
    expect(e.result.runtimeAuthorized).toBe(true);
    expect(e.evidenceSha256).toBe(
      createHash('sha256').update(JSON.stringify(e.result)).digest('hex'),
    );
    const [url, request] = f.request.mock.calls[0]!;
    expect(url).toBe(
      `https://${projectRef}.supabase.co/rest/v1/rpc/publish_season1_world_launch_check`,
    );
    expect(request?.redirect).toBe('error');
    expect(JSON.parse(String(request?.body))).toMatchObject({
      p_world_id: f.scope.worldId,
      p_candidate_sha256: e.result.candidateSha256,
      p_evidence_sha256: e.evidenceSha256,
      p_database_connected: true,
      p_opening_verified: true,
      p_runtime_authorized: true,
    });
    expect(JSON.stringify(e)).not.toContain(f.serviceKey);
  });
  it('cannot use staging or a mismatched project to write the report', async () => {
    const f = fixture();
    await expect(
      publishRegisteredNodeLaunchCheck({ ...f, environment: 'staging' }),
    ).rejects.toThrow('EXACT_PRODUCTION');
    await expect(
      publishRegisteredNodeLaunchCheck({ ...f, productionProjectRef: 'other' }),
    ).rejects.toThrow('EXACT_PRODUCTION');
    expect(f.checkDatabase).not.toHaveBeenCalled();
    expect(f.request).not.toHaveBeenCalled();
  });
  it('publishes a blocked report for lost admission/lease or database', async () => {
    const f = fixture();
    f.checkRegistration.mockRejectedValueOnce(Error('permission withdrawn'));
    expect((await publishRegisteredNodeLaunchCheck(f)).result).toMatchObject({
      databaseConnected: true,
      openingVerified: false,
      runtimeAuthorized: false,
    });
    f.checkRegistration.mockClear();
    f.checkDatabase.mockRejectedValueOnce(Error('connection unavailable'));
    expect((await publishRegisteredNodeLaunchCheck(f)).result).toMatchObject({
      databaseConnected: false,
      openingVerified: false,
      runtimeAuthorized: false,
    });
    expect(f.checkRegistration).not.toHaveBeenCalled();
  });
  it('never reports a provider rejection as a successful publication', async () => {
    const f = fixture();
    f.request.mockResolvedValueOnce(new Response(null, { status: 403 }));
    await expect(publishRegisteredNodeLaunchCheck(f)).rejects.toThrow(
      'NOT_CONFIRMED',
    );
  });
});
