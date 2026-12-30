/** Exact public-free source shape; no publisher or runtime authority itself. */
import { createHash } from 'node:crypto';
const id = /^[A-Z][A-Z0-9_-]{0,255}$/u;
const fingerprint = /^sha256:[a-f0-9]{64}$/u;
const policy = 'INDUSTRY_ACTUAL_COMPLETED_WORK_WAGE_V2';
const keys = [
  'countryId',
  'facilityId',
  'runId',
  'workCommandId',
  'workCommandFingerprint',
  'workEventId',
  'workEventFingerprint',
  'sourceRef',
  'seedFingerprint',
  'admissionRef',
  'expectedCommandId',
  'idempotencyKey',
].sort();
export type ContinuousWageSource = Readonly<{
  countryId: string;
  facilityId: string;
  runId: string;
  workCommandId: string;
  workCommandFingerprint: string;
  workEventId: string;
  workEventFingerprint: string;
  sourceRef: string;
  seedFingerprint: string;
  admissionRef: string;
  expectedCommandId: string;
  idempotencyKey: string;
}>;
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('CONTINUOUS_WAGE_SOURCE_REQUIRED');
  return value as Record<string, unknown>;
}
export function parseContinuousWageDueSource(
  value: unknown,
): ContinuousWageSource {
  const s = record(value);
  if (
    Object.keys(s).sort().join(',') !== keys.join(',') ||
    !keys.every((k) => typeof s[k] === 'string')
  )
    throw Error('CONTINUOUS_WAGE_SOURCE_SHAPE');
  const v = s as ContinuousWageSource;
  if (
    ![
      v.countryId,
      v.facilityId,
      v.runId,
      v.workCommandId,
      v.workEventId,
      v.sourceRef,
      v.admissionRef,
      v.expectedCommandId,
      v.idempotencyKey,
    ].every((x) => id.test(x)) ||
    ![
      v.workCommandFingerprint,
      v.workEventFingerprint,
      v.seedFingerprint,
    ].every((x) => fingerprint.test(x)) ||
    !/^ADMISSION_[A-F0-9]{64}$/u.test(v.admissionRef) ||
    !/^INDUSTRY_WAGE_[A-F0-9]{64}$/u.test(v.idempotencyKey) ||
    v.expectedCommandId !== 'COMMAND_' + v.idempotencyKey
  )
    throw Error('CONTINUOUS_WAGE_SOURCE_SCOPE');
  return Object.freeze({ ...v });
}
export function assertContinuousWagePublication(
  worldId: string,
  s: ContinuousWageSource,
  value: unknown,
): void {
  const result = record(value),
    c = record(result.command);
  // Both new and recovered publications are Core CanonicalCommands. The raw
  // transport payload is consumed by parseCanonicalCommand in the Worker.
  // These four fixed string fields are in Core's canonical key order.
  const expectedPayload = JSON.stringify({
    policyVersion: policy,
    schemaVersion: 'industry-operating-wage-payment-v1',
    workEventFingerprint: s.workEventFingerprint,
    workEventId: s.workEventId,
  });
  // Match the exact opening and work event used by the scheduler and Worker.
  const expectedKey =
    'INDUSTRY_WAGE_' +
    createHash('sha256')
      .update(
        JSON.stringify([
          worldId,
          s.seedFingerprint,
          s.workEventFingerprint,
          policy,
        ]),
      )
      .digest('hex')
      .toUpperCase();
  if (
    (result.status !== 'QUEUED' && result.status !== 'FINAL') ||
    c.worldId !== worldId ||
    c.commandId !== s.expectedCommandId ||
    c.commandType !== 'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1' ||
    c.countryId !== s.countryId ||
    c.officeId !== null ||
    s.idempotencyKey !== expectedKey ||
    c.idempotencyKey !== s.idempotencyKey ||
    typeof c.fingerprint !== 'string' ||
    !fingerprint.test(c.fingerprint) ||
    Object.hasOwn(c, 'payload') ||
    c.canonicalPayload !== expectedPayload
  )
    throw Error('CONTINUOUS_WAGE_PUBLISHER_MISMATCH');
}
