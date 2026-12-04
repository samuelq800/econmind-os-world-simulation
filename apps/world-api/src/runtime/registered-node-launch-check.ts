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
export async function publishRegisteredNodeLaunchCheck(input: {
  readonly environment: 'staging' | 'production';
  readonly projectRef: string;
  readonly expectedIssuer: string;
  readonly productionProjectRef: string | undefined;
  readonly configurationSha256: string;
  readonly buildRevision: string | undefined;
  readonly serviceKey: string | undefined;
  readonly scope: RegisteredLaunchScope;
  readonly signal: AbortSignal;
  readonly checkDatabase: () => Promise<boolean>;
  readonly checkRegistration: () => Promise<boolean>;
  readonly request?: typeof fetch;
}) {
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
