/** Exact registered rent due adapter; the configured real publisher must
 * independently revalidate the same owner, source, Core replay counts,
 * current world head and cutoff in its own atomic protected transaction.
 * This does not authorize a TEST_ONLY publisher or confer execution authority.
 */
import { createHash } from 'node:crypto';
import {
  BENEFICIAL_HOUSING_RENT_COMMAND,
  canonicalHashInput,
  canonicalSha256,
  validateCanonicalCommand,
  type CanonicalCommand,
} from '@econmind/core';
const sha = (x: string) => createHash('sha256').update(x).digest('hex');
type DB = {
  query<R extends object>(
    sql: string,
    args?: readonly unknown[],
  ): Promise<{ rows: readonly R[] }>;
};
type Head = Readonly<{ revision: string; factSha256: string; simTime: string }>;
type Scope = Readonly<{
  worldId: string;
  registrationRef: string;
  revision: string;
  factSha256: string;
  lockedSimTime: string;
  dueSimTime: string;
  expectedWorldVersion: string;
  countryId: string;
  leaseId: string;
  periodIndex: string;
  genesisReceiptFingerprint: string;
  expectedIdempotencyKey: string;
}>;
const ref = /^[A-Z][A-Z0-9]*(?:[_-][A-Z0-9]+)*$/u;
const tick = /^(?:0|[1-9][0-9]{0,18})$/u;
const fp = /^sha256:[a-f0-9]{64}$/u;
const fail = (s: string): never => {
  throw Error('CONTINUOUS_RENT_DUE_' + s);
};
export function createRegisteredBeneficialRentDuePublisher(input: {
  worldId: string;
  registrationRef: string;
  database: { transaction<T>(run: (tx: DB) => Promise<T>): Promise<T> };
  publish: (scope: Scope) => Promise<CanonicalCommand>;
}) {
  if (![input.worldId, input.registrationRef].every((x) => ref.test(x)))
    fail('SCOPE');
  let busy = false,
    halted = false;
  return async (head: Head): Promise<void> => {
    if (busy || halted) fail('RECOVERY_REQUIRED');
    busy = true;
    try {
      if (
        !tick.test(head.revision) ||
        !tick.test(head.simTime) ||
        !/^[a-f0-9]{64}$/u.test(head.factSha256)
      )
        fail('HEAD');
      const due = await input.database.transaction(async (tx) => {
        await tx.query(
          'set transaction isolation level repeatable read read only',
        );
        const r = await tx.query<{ s: unknown }>(
          'select world_v2.read_continuous_beneficial_rent_due_source($1,$2,$3,$4) s',
          [
            input.worldId,
            input.registrationRef,
            head.revision,
            head.factSha256,
          ],
        );
        if (r.rows.length !== 1) fail('CARDINALITY');
        return r.rows[0]!.s;
      });
      if (due === null) return;
      if (!due || typeof due !== 'object' || Array.isArray(due)) fail('SOURCE');
      const s = due as Record<string, string>;
      if (
        s.kind !== 'BENEFICIAL_RENT' ||
        !ref.test(s.countryId ?? '') ||
        !ref.test(s.leaseId ?? '') ||
        !tick.test(s.periodIndex ?? '') ||
        !fp.test(s.genesisReceiptFingerprint ?? '') ||
        !tick.test(s.dueSimTime ?? '') ||
        !tick.test(s.lockedSimTime ?? '') ||
        !tick.test(s.expectedWorldVersion ?? '') ||
        s.lockedSimTime !== head.simTime ||
        BigInt(s.dueSimTime!) > BigInt(head.simTime)
      )
        fail('SOURCE');
      const key =
        'BENEFICIAL_RENT_' +
        canonicalSha256(
          canonicalHashInput({
            receipt: s.genesisReceiptFingerprint!,
            leaseId: s.leaseId!,
            periodIndex: s.periodIndex!,
          }),
          sha,
        )
          .slice(7, 55)
          .toUpperCase();
      if (key !== s.expectedIdempotencyKey) fail('KEY');
      const scope = Object.freeze({
        worldId: input.worldId,
        registrationRef: input.registrationRef,
        revision: head.revision,
        factSha256: head.factSha256,
        lockedSimTime: s.lockedSimTime!,
        dueSimTime: s.dueSimTime!,
        expectedWorldVersion: s.expectedWorldVersion!,
        countryId: s.countryId!,
        leaseId: s.leaseId!,
        periodIndex: s.periodIndex!,
        genesisReceiptFingerprint: s.genesisReceiptFingerprint!,
        expectedIdempotencyKey: key,
      });
      const command = validateCanonicalCommand(await input.publish(scope), sha);
      const payload = JSON.parse(command.canonicalPayload);
      if (
        command.worldId !== scope.worldId ||
        command.countryId !== scope.countryId ||
        command.officeId !== null ||
        command.commandType !== BENEFICIAL_HOUSING_RENT_COMMAND ||
        command.idempotencyKey !== key ||
        command.expectedWorldVersion !== scope.expectedWorldVersion ||
        command.simTime.toCanonicalValue() !== scope.lockedSimTime ||
        Object.keys(payload).sort().join('|') !==
          'genesisReceiptFingerprint|leaseId|periodIndex|schemaVersion' ||
        payload.schemaVersion !== 'beneficial-housing-rent-command.v1' ||
        payload.genesisReceiptFingerprint !== scope.genesisReceiptFingerprint ||
        payload.leaseId !== scope.leaseId ||
        payload.periodIndex !== scope.periodIndex
      )
        fail('PUBLISHER_ORIGINAL_SCOPE');
    } catch (e) {
      halted = true;
      throw e;
    } finally {
      busy = false;
    }
  };
}
