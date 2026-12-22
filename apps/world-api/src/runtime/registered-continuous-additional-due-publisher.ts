/** Same-scope source-to-existing-publisher adapter. No direct queue insertion,
 * credentials, grants or resident qualification. Both real domain publishers
 * are supplied by the configured registered node with separate source/publisher
 * sessions; this component cannot confer legitimacy by itself.
 */
import { createHash } from 'node:crypto';
import {
  validateCanonicalCommand,
  type CanonicalCommand,
} from '@econmind/core';
const sha = (x: string) => createHash('sha256').update(x).digest('hex');

type DB = {
  query<R extends object>(
    sql: string,
    args: readonly unknown[],
  ): Promise<{ rows: R[] }>;
};
type Head = Readonly<{ revision: string; factSha256: string; simTime: string }>;
type WageScope = Readonly<{
  countryId: string;
  facilityId: string;
  runId: string;
}>;
type SocialScope = Readonly<{ countryId: string; planCommandId: string }>;
const ref = /^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u;
const code = /^[A-Za-z][A-Za-z0-9._:-]{0,127}$/u;
const int = /^(?:0|[1-9][0-9]{0,18})$/u;
const fingerprint = /^sha256:[a-f0-9]{64}$/u;
const fail = (s: string): never => {
  throw Error('CONTINUOUS_ADDITIONAL_DUE_' + s);
};
export function createRegisteredAdditionalDuePublisher(input: {
  worldId: string;
  registrationRef: string;
  database: DB;
  publishSocialMatch: (s: SocialScope) => Promise<CanonicalCommand>;
  publishIndustryWage: (
    s: WageScope,
  ) => Promise<Readonly<{ command: CanonicalCommand }>>;
}) {
  if (![input.worldId, input.registrationRef].every((x) => ref.test(x)))
    fail('SCOPE');
  let busy = false,
    halted = false;
  return async (h: Head) => {
    if (busy || halted) fail('RECOVERY_REQUIRED');
    busy = true;
    try {
      if (
        !int.test(h.revision) ||
        !int.test(h.simTime) ||
        !/^[a-f0-9]{64}$/u.test(h.factSha256)
      )
        fail('HEAD');
      const r = await input.database.query<{ s: unknown }>(
        'select world_v2.read_continuous_additional_due_source($1,$2,$3,$4) s',
        [input.worldId, input.registrationRef, h.revision, h.factSha256],
      );
      if (r.rows.length !== 1) fail('CARDINALITY');
      if (r.rows[0]!.s === null) return;
      const v = r.rows[0]!.s as {
        kind: string;
        dueSimTime: string;
        source: Record<string, string>;
      };
      if (
        !v ||
        !v.source ||
        !int.test(v.dueSimTime) ||
        BigInt(v.dueSimTime) > BigInt(h.simTime) ||
        !ref.test(v.source.countryId ?? '') ||
        !ref.test(v.source.expectedCommandId ?? '')
      )
        fail('SOURCE');
      const s = v.source;
      let command: CanonicalCommand;
      let expectedType: string;
      if (v.kind === 'SOCIAL_MATCH') {
        if (
          !ref.test(s.planCommandId ?? '') ||
          !fingerprint.test(s.planFingerprint ?? '')
        )
          fail('SOCIAL_SCOPE');
        command = await input.publishSocialMatch({
          countryId: s.countryId!,
          planCommandId: s.planCommandId!,
        });
        command = validateCanonicalCommand(command, sha);
        expectedType = 'CORE_SOCIAL_JOB_MATCH_SETTLEMENT_V1';
        const payload = JSON.parse(command.canonicalPayload);
        if (
          payload.planCommandId !== s.planCommandId ||
          payload.planFingerprint !== s.planFingerprint ||
          command.simTime.toCanonicalValue() !== v.dueSimTime
        )
          fail('SOCIAL_ORIGINAL');
      } else if (v.kind === 'INDUSTRY_WAGE') {
        if (
          !code.test(s.facilityId ?? '') ||
          !code.test(s.runId ?? '') ||
          !ref.test(s.workEventId ?? '') ||
          !fingerprint.test(s.workEventFingerprint ?? '')
        )
          fail('WAGE_SCOPE');
        command = (
          await input.publishIndustryWage({
            countryId: s.countryId!,
            facilityId: s.facilityId!,
            runId: s.runId!,
          })
        ).command;
        command = validateCanonicalCommand(command, sha);
        expectedType = 'CORE_INDUSTRY_OPERATING_WAGE_PAY_V1';
        const payload = JSON.parse(command.canonicalPayload);
        if (
          payload.workEventId !== s.workEventId ||
          payload.workEventFingerprint !== s.workEventFingerprint ||
          command.simTime.ticks < BigInt(v.dueSimTime) ||
          command.simTime.ticks > BigInt(h.simTime)
        )
          fail('WAGE_ORIGINAL');
      } else return fail('KIND');
      if (
        command.worldId !== input.worldId ||
        command.countryId !== s.countryId ||
        command.commandId !== s.expectedCommandId ||
        command.commandType !== expectedType ||
        command.officeId !== null ||
        !fingerprint.test(command.fingerprint)
      )
        fail('PUBLICATION_SCOPE');
    } catch (e) {
      halted = true;
      throw e;
    } finally {
      busy = false;
    }
  };
}
