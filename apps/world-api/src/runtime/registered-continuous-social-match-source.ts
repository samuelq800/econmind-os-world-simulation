/** Exact source-only day-zero handoff. A valid shape is not a publisher
 * authority, source enrollment, full-season policy, or readiness witness. */
import type { CanonicalCommand } from '@econmind/core';
const id = /^[A-Z][A-Z0-9_-]{0,255}$/u;
const fingerprint = /^sha256:[a-f0-9]{64}$/u;
const tick = /^(0|[1-9][0-9]{0,7})$/u;
const keys = [
  'countryId',
  'planCommandId',
  'planFingerprint',
  'planEventFingerprint',
  'planSimTime',
  'dueDayIndex',
  'ruleVersion',
  'schedulerKey',
  'dueSimTime',
  'startReceiptId',
].sort();
export type ContinuousSocialMatchDayZeroSource = Readonly<{
  countryId: string;
  planCommandId: string;
  planFingerprint: string;
  planEventFingerprint: string;
  planSimTime: string;
  dueDayIndex: '0';
  ruleVersion: 'SOCIAL_JOB_MATCH_RULE_V1';
  schedulerKey: string;
  dueSimTime: string;
  startReceiptId: string;
}>;
function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw Error('CONTINUOUS_SOCIAL_DAY_ZERO_SOURCE_REQUIRED');
  return v as Record<string, unknown>;
}
export function parseContinuousSocialMatchDayZeroSource(
  v: unknown,
): ContinuousSocialMatchDayZeroSource {
  const s = record(v);
  if (
    Object.keys(s).sort().join(',') !== keys.join(',') ||
    !keys.every((k) => typeof s[k] === 'string')
  )
    throw Error('CONTINUOUS_SOCIAL_DAY_ZERO_SOURCE_SHAPE');
  const out = s as ContinuousSocialMatchDayZeroSource;
  if (
    !/^COUNTRY_(0[1-9]|[1-6][0-9]|70)$/u.test(out.countryId) ||
    ![out.planCommandId, out.startReceiptId].every((x) => id.test(x)) ||
    ![out.planFingerprint, out.planEventFingerprint].every((x) =>
      fingerprint.test(x),
    ) ||
    !/^SOCIAL_MATCH_DUE_[A-F0-9]{64}$/u.test(out.schedulerKey) ||
    out.dueDayIndex !== '0' ||
    out.ruleVersion !== 'SOCIAL_JOB_MATCH_RULE_V1' ||
    !tick.test(out.planSimTime) ||
    !tick.test(out.dueSimTime) ||
    // The day-zero publisher enqueues at the original PLAN tick. A later
    // observation may inspect it, but cannot move its scheduled due time.
    out.planSimTime !== out.dueSimTime ||
    BigInt(out.dueSimTime) >= 86400000n
  )
    throw Error('CONTINUOUS_SOCIAL_DAY_ZERO_SOURCE_SCOPE');
  return Object.freeze({ ...out });
}
export function assertContinuousSocialMatchDayZeroPublication(
  worldId: string,
  s: ContinuousSocialMatchDayZeroSource,
  c: Readonly<CanonicalCommand>,
): void {
  const p = record(JSON.parse(c.canonicalPayload) as unknown);
  // The existing fixed publisher derives command ID from its actual grant.
  // No locally guessed grant or command ID can authorize a new command.
  if (
    c.worldId !== worldId ||
    c.countryId !== s.countryId ||
    c.commandType !== 'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1' ||
    c.officeId !== null ||
    !/^COMMAND_SOCIAL_MATCH_[A-F0-9]{64}$/u.test(c.commandId) ||
    String(c.idempotencyKey) !== String(c.commandId) ||
    !fingerprint.test(c.fingerprint) ||
    c.simTime.toCanonicalValue() !== s.planSimTime ||
    Object.keys(p).sort().join(',') !==
      [
        'schemaVersion',
        'planCommandId',
        'planFingerprint',
        'dueDayIndex',
        'ruleVersion',
      ]
        .sort()
        .join(',') ||
    p.schemaVersion !== 'social-job-match-settlement-v1' ||
    p.planCommandId !== s.planCommandId ||
    p.planFingerprint !== s.planFingerprint ||
    p.dueDayIndex !== '0' ||
    p.ruleVersion !== s.ruleVersion
  )
    throw Error('CONTINUOUS_SOCIAL_DAY_ZERO_PUBLICATION_MISMATCH');
}
