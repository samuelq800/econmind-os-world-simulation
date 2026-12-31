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
  parseCanonicalCommand,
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

/** Actual dedicated publisher-session port, bound to the exact formal SQL
 * function. The database must be a distinct pinned direct SCRAM connection;
 * SQL independently verifies the backend/role and immutable actor custody.
 * No caller-selected actor, command, source, queue, or TEST_ONLY fallback.
 */
export function createProtectedBeneficialRentPublisherPort(input: {
  worldId: string;
  registrationRef: string;
  database: { transaction<T>(run: (tx: DB) => Promise<T>): Promise<T> };
}) {
  if (![input.worldId, input.registrationRef].every((x) => ref.test(x)))
    fail('PROTECTED_SCOPE');
  let busy = false,
    halted = false;
  return async (scope: Scope): Promise<CanonicalCommand> => {
    if (busy || halted) fail('PROTECTED_RECOVERY_REQUIRED');
    busy = true;
    try {
      if (
        scope.worldId !== input.worldId ||
        scope.registrationRef !== input.registrationRef ||
        !tick.test(scope.revision) ||
        !/^[a-f0-9]{64}$/u.test(scope.factSha256) ||
        !tick.test(scope.expectedWorldVersion) ||
        !tick.test(scope.lockedSimTime) ||
        !tick.test(scope.dueSimTime) ||
        BigInt(scope.dueSimTime) > BigInt(scope.lockedSimTime) ||
        !ref.test(scope.countryId) ||
        !ref.test(scope.leaseId) ||
        !tick.test(scope.periodIndex) ||
        !fp.test(scope.genesisReceiptFingerprint) ||
        !/^BENEFICIAL_RENT_[A-F0-9]{48}$/u.test(scope.expectedIdempotencyKey)
      )
        fail('PROTECTED_SCOPE');
      const key =
        'BENEFICIAL_RENT_' +
        canonicalSha256(
          canonicalHashInput({
            receipt: scope.genesisReceiptFingerprint,
            leaseId: scope.leaseId,
            periodIndex: scope.periodIndex,
          }),
          sha,
        )
          .slice(7, 55)
          .toUpperCase();
      if (key !== scope.expectedIdempotencyKey) fail('PROTECTED_KEY');
      return await input.database.transaction(async (tx) => {
        await tx.query(
          'set transaction isolation level repeatable read read write',
        );
        await tx.query(
          'set local role world_v2_beneficial_rent_source_publisher',
        );
        const result = await tx.query<Record<string, unknown>>(
          `select x.world_id,x.command_id,x.idempotency_key,x.command_type,x.schema_version,
            x.canonical_payload,x.payload_sha256,x.command_fingerprint,x.auth_subject::text,
            x.actor_id,x.country_id,x.office_id,x.expected_world_version::text,x.sim_time::text,
            x.correlation_id,to_char(x.submitted_at_real at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') submitted_at_real
           from world_v2.publish_continuous_beneficial_rent_due($1,$2,$3,$4,$5) x`,
          [
            input.worldId,
            input.registrationRef,
            scope.revision,
            scope.factSha256,
            scope.expectedWorldVersion,
          ],
        );
        if (result.rows.length !== 1) fail('PROTECTED_RESULT_CARDINALITY');
        const r = result.rows[0]!;
        const text = (name: string): string => {
          const v = r[name];
          if (typeof v !== 'string' || !v || v.trim() !== v)
            return fail('PROTECTED_RESULT_FIELD');
          return v;
        };
        if (r.office_id !== null) fail('PROTECTED_RESULT_OFFICE');
        const payload = JSON.parse(text('canonical_payload'));
        const command = parseCanonicalCommand(
          {
            schemaVersion: text('schema_version'),
            worldId: text('world_id'),
            commandId: text('command_id'),
            commandType: text('command_type'),
            correlationId: text('correlation_id'),
            expectedWorldVersion: text('expected_world_version'),
            idempotencyKey: text('idempotency_key'),
            countryId: text('country_id'),
            authSubject: text('auth_subject'),
            actorId: text('actor_id'),
            officeId: null,
            simTime: text('sim_time'),
            submittedAtReal: text('submitted_at_real'),
            payload,
          },
          sha,
        );
        if (
          command.canonicalPayload !== text('canonical_payload') ||
          command.payloadHash !== text('payload_sha256') ||
          command.fingerprint !== text('command_fingerprint') ||
          command.worldId !== scope.worldId ||
          command.countryId !== scope.countryId ||
          command.commandId !== 'COMMAND_' + key ||
          command.idempotencyKey !== key ||
          command.commandType !== BENEFICIAL_HOUSING_RENT_COMMAND ||
          command.expectedWorldVersion !== scope.expectedWorldVersion ||
          command.simTime.toCanonicalValue() !== scope.lockedSimTime ||
          !/^ACTOR_BENEFICIAL_RENT_[A-Z0-9_]+$/u.test(command.actorId) ||
          Object.keys(payload).sort().join('|') !==
            'genesisReceiptFingerprint|leaseId|periodIndex|schemaVersion' ||
          payload.schemaVersion !== 'beneficial-housing-rent-command.v1' ||
          payload.genesisReceiptFingerprint !==
            scope.genesisReceiptFingerprint ||
          payload.leaseId !== scope.leaseId ||
          payload.periodIndex !== scope.periodIndex
        )
          fail('PROTECTED_CANONICAL_ORIGINAL_SCOPE');
        return command;
      });
    } catch (e) {
      // A transaction/commit error may be ambiguous. Reconcile the actual
      // durable due link and queue before creating a new port; never retry here.
      halted = true;
      throw e;
    } finally {
      busy = false;
    }
  };
}
