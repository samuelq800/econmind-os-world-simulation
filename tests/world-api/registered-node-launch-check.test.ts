import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  publishRegisteredNodeLaunchCheck,
  readRegisteredNodeLaunchDecision,
} from '../../apps/world-api/src/runtime/registered-node-launch-check.js';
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

function decisionFixture() {
  const f = fixture();
  const now = Date.now();
  const checkedAt = new Date(now - 60_000).toISOString();
  const candidateSha256 = createHash('sha256')
    .update(
      JSON.stringify({
        buildRevision: f.buildRevision,
        configurationSha256: f.configurationSha256,
        scope: f.scope,
      }),
    )
    .digest('hex');
  const pin = { evidenceSha256: 'e'.repeat(64), checkedAt };
  const expectedOperatorId = '8abcdeff-e321-4200-8000-123456789123';
  return {
    ...f,
    pin,
    expectedOperatorId,
    reply: {
      ...pin,
      seasonCode: 'season-1',
      worldId: f.scope.worldId,
      candidateSha256,
      decidedAt: new Date(now - 30_000).toISOString(),
      expiresAt: new Date(now + 540_000).toISOString(),
    },
  };
}

describe('read-only runtime launch-decision handoff', () => {
  it('takes only the exact evidence and check timestamp in explicit mode', () => {
    const { pin } = decisionFixture();
    const args = [
      '/run/econmind/node.json',
      '--verify-launch-decision',
      pin.evidenceSha256,
      pin.checkedAt,
    ];
    expect(parseRegisteredNodeArguments(args).action).toEqual({
      kind: 'VERIFY_LAUNCH_DECISION',
      pin,
    });
    expect(() =>
      parseRegisteredNodeArguments([...args, 'extra-operator']),
    ).toThrow();
    expect(() =>
      parseRegisteredNodeArguments([
        ...args.slice(0, 3),
        '2026-02-30T12:00:00Z',
      ]),
    ).toThrow();
  });
  it('verifies the exact decision and does not disclose the service credential', async () => {
    const f = decisionFixture();
    f.request.mockResolvedValueOnce(Response.json(f.reply));
    const result = await readRegisteredNodeLaunchDecision(f);
    expect(result).toMatchObject({ status: 'DECISION_VERIFIED', ...f.pin });
    const [url, init] = f.request.mock.calls[0]!;
    expect(url).toBe(
      `https://${projectRef}.supabase.co/rest/v1/rpc/read_season1_world_launch_decision_for_runtime`,
    );
    expect(init?.redirect).toBe('error');
    expect(JSON.parse(String(init?.body))).toEqual({
      p_world_id: f.scope.worldId,
      p_candidate_sha256: f.reply.candidateSha256,
      p_evidence_sha256: f.pin.evidenceSha256,
      p_checked_at: f.pin.checkedAt,
      p_expected_operator_id: f.expectedOperatorId,
    });
    expect(JSON.stringify(result)).not.toContain(f.serviceKey);
    expect(JSON.stringify(result)).not.toContain(f.expectedOperatorId);
  });
  it.each([
    ['check microseconds', { checkedAt: '' }],
    ['candidate', { candidateSha256: 'f'.repeat(64) }],
    ['World', { worldId: 'WRONG_WORLD' }],
    ['expiry', { expiresAt: '2026-01-01T00:00:00Z' }],
    ['season', { seasonCode: 'season-2' }],
    ['evidence', { evidenceSha256: 'f'.repeat(64) }],
  ])('stays on HOLD for incorrect %s', async (field, change) => {
    const f = decisionFixture();
    f.request.mockResolvedValueOnce(
      Response.json({
        ...f.reply,
        ...(field === 'check microseconds'
          ? { checkedAt: f.pin.checkedAt.replace('Z', '001+00:00') }
          : change),
      }),
    );
    expect(await readRegisteredNodeLaunchDecision(f)).toEqual({
      status: 'HOLD',
    });
  });
  it('does not contact the provider with no trusted operator or no current lease', async () => {
    const f = decisionFixture();
    await expect(
      readRegisteredNodeLaunchDecision({
        ...f,
        expectedOperatorId: undefined,
      }),
    ).rejects.toThrow('EXACT_PIN');
    f.checkRegistration.mockResolvedValueOnce(false);
    expect(await readRegisteredNodeLaunchDecision(f)).toEqual({
      status: 'HOLD',
    });
    expect(f.request).not.toHaveBeenCalled();
  });
  it('stays on HOLD on provider refusal, invalid JSON or absent decision', async () => {
    const f = decisionFixture();
    for (const reply of [
      new Response(null, { status: 403 }),
      new Response('not json'),
      Response.json(null),
    ]) {
      f.request.mockResolvedValueOnce(reply);
      expect(await readRegisteredNodeLaunchDecision(f)).toEqual({
        status: 'HOLD',
      });
    }
  });
});
