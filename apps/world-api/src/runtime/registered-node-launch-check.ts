import { createHash } from 'node:crypto';

const digest = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const hash = /^[a-f0-9]{64}$/u;

export type RegisteredLaunchScope = Readonly<{
  worldId: string;
  seedFileSha256: string;
  admissionRef: string;
  modelVersion: string;
  registrationRef: string;
}>;

/** A report about this exact registered host, not a clock transition, admission
 * permit, or synthetic readiness sourced from the Cloudflare HOLD endpoint. */
type RegisteredLaunchBinding = {
  readonly environment: 'staging' | 'production';
  readonly projectRef: string;
  readonly expectedIssuer: string;
  readonly productionProjectRef: string | undefined;
  readonly configurationSha256: string;
  readonly buildRevision: string | undefined;
  readonly serviceKey: string | undefined;
  readonly scope: RegisteredLaunchScope;
  readonly signal: AbortSignal;
  readonly request?: typeof fetch;
};

function resolveLaunchBinding(input: RegisteredLaunchBinding) {
  const { scope, projectRef, configurationSha256, buildRevision, serviceKey } =
    input;
  const origin = `https://${projectRef}.supabase.co`;
  if (
    input.environment !== 'production' ||
    !/^[a-z0-9]{20}$/u.test(projectRef) ||
    projectRef !== input.productionProjectRef ||
    input.expectedIssuer !== origin + '/auth/v1' ||
    !hash.test(configurationSha256) ||
    !buildRevision ||
    !/^[a-f0-9]{40}$/u.test(buildRevision) ||
    !hash.test(scope.seedFileSha256) ||
    !/^[A-Z][A-Z0-9_-]{0,99}$/u.test(scope.worldId) ||
    !serviceKey ||
    !/^[A-Za-z0-9_.-]{32,4096}$/u.test(serviceKey)
  )
    throw Error('LAUNCH_CHECK_EXACT_PRODUCTION_BINDING_REQUIRED');
  const candidateSha256 = digest(
    JSON.stringify({ buildRevision, configurationSha256, scope }),
  );
  return { origin, candidateSha256, scope, serviceKey, buildRevision };
}

export async function publishRegisteredNodeLaunchCheck(
  input: RegisteredLaunchBinding & {
    readonly checkDatabase: () => Promise<boolean>;
    readonly checkRegistration: () => Promise<boolean>;
  },
) {
  const { origin, candidateSha256, scope, serviceKey, buildRevision } =
    resolveLaunchBinding(input);
  const { configurationSha256 } = input;
  input.signal.throwIfAborted();
  const databaseConnected = await input.checkDatabase().catch(() => false);
  const runtimeAuthorized =
    databaseConnected && (await input.checkRegistration().catch(() => false));
  // The server assembly verified the file hash before this exporter could
  // exist. The transaction check also matches the live admitted seed/model.
  const openingVerified = runtimeAuthorized;
  const result = Object.freeze({
    schemaVersion: 'season1-registered-node-launch-check-v1',
    scope,
    candidateSha256,
    buildRevision,
    configurationSha256,
    observedAt: new Date().toISOString(),
    databaseConnected,
    openingVerified,
    runtimeAuthorized,
  });
  const evidenceSha256 = digest(JSON.stringify(result));
  input.signal.throwIfAborted();
  const response = await (input.request ?? fetch)(
    origin + '/rest/v1/rpc/publish_season1_world_launch_check',
    {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.any([input.signal, AbortSignal.timeout(5000)]),
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        p_world_id: scope.worldId,
        p_candidate_sha256: candidateSha256,
        p_evidence_sha256: evidenceSha256,
        p_database_connected: databaseConnected,
        p_opening_verified: openingVerified,
        p_runtime_authorized: runtimeAuthorized,
      }),
    },
  );
  await response.body?.cancel();
  if (!response.ok) throw Error('LAUNCH_CHECK_PUBLICATION_NOT_CONFIRMED');
  return Object.freeze({ result, evidenceSha256 });
}

type LaunchDecisionPin = Readonly<{
  evidenceSha256: string;
  checkedAt: string;
}>;

const operatorUuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** UTC timestamps with exact PostgreSQL microsecond precision. */
export function launchDecisionTime(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const match =
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00:00)$/u.exec(
      value,
    );
  if (!match?.[1]) return null;
  const epochMs = Date.parse(match[1] + 'Z');
  if (
    !Number.isFinite(epochMs) ||
    new Date(epochMs).toISOString().slice(0, 19) !== match[1]
  )
    return null;
  const micros = epochMs * 1000 + Number((match[2] ?? '').padEnd(6, '0'));
  return Number.isSafeInteger(micros) ? micros : null;
}

/** Read-only verification. A valid response is not an activation receipt. */
export async function readRegisteredNodeLaunchDecision(
  input: RegisteredLaunchBinding & {
    readonly pin: LaunchDecisionPin;
    readonly expectedOperatorId: string | undefined;
    readonly checkRegistration: () => Promise<boolean>;
  },
) {
  const { origin, candidateSha256, scope, serviceKey } =
    resolveLaunchBinding(input);
  const { pin, expectedOperatorId } = input;
  const checked = launchDecisionTime(pin.checkedAt);
  if (
    !hash.test(pin.evidenceSha256) ||
    /^0+$/u.test(pin.evidenceSha256) ||
    checked === null ||
    !expectedOperatorId ||
    !operatorUuid.test(expectedOperatorId) ||
    /^0{8}-0{4}-0{4}-0{4}-0{12}$/u.test(expectedOperatorId)
  )
    throw Error('LAUNCH_DECISION_EXACT_PIN_REQUIRED');

  const hold = Object.freeze({ status: 'HOLD' as const });
  input.signal.throwIfAborted();
  if (!(await input.checkRegistration().catch(() => false))) return hold;
  input.signal.throwIfAborted();
  const response = await (input.request ?? fetch)(
    origin + '/rest/v1/rpc/read_season1_world_launch_decision_for_runtime',
    {
      method: 'POST',
      redirect: 'error',
      cache: 'no-store',
      signal: AbortSignal.any([input.signal, AbortSignal.timeout(5000)]),
      headers: {
        apikey: serviceKey,
        authorization: `Bearer ${serviceKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        p_world_id: scope.worldId,
        p_candidate_sha256: candidateSha256,
        p_evidence_sha256: pin.evidenceSha256,
        p_checked_at: pin.checkedAt,
        p_expected_operator_id: expectedOperatorId,
      }),
    },
  ).catch(() => null);
  if (!response?.ok) {
    await response?.body?.cancel().catch(() => undefined);
    return hold;
  }

  const result = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!result || typeof result !== 'object' || Array.isArray(result))
    return hold;
  const decided = launchDecisionTime(result.decidedAt);
  const expires = launchDecisionTime(result.expiresAt);
  const now = Date.now() * 1000;
  if (
    result.seasonCode !== 'season-1' ||
    result.worldId !== scope.worldId ||
    result.candidateSha256 !== candidateSha256 ||
    result.evidenceSha256 !== pin.evidenceSha256 ||
    launchDecisionTime(result.checkedAt) !== checked ||
    decided === null ||
    decided < checked ||
    decided > now ||
    expires !== checked + 600_000_000 ||
    expires <= now
  )
    return hold;
  input.signal.throwIfAborted();
  return Object.freeze({
    status: 'DECISION_VERIFIED' as const,
    worldId: scope.worldId,
    candidateSha256,
    evidenceSha256: pin.evidenceSha256,
    checkedAt: pin.checkedAt,
    decidedAt: result.decidedAt as string,
    expiresAt: result.expiresAt as string,
  });
}
