/** Concrete same-process assembly. The host only opens scoped authenticated
 * ports; an existing protected issuer must attest their actual live sessions
 * and release. No PREOPEN lease acquisition, Clock start or grant here. */
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';
import { canonicalSerialize } from '@econmind/core';
import { openConfiguredContinuousHostTransport } from './registered-continuous-host-transport.js';
import { openConfiguredContinuousDomainPublishers } from './registered-continuous-domain-publishers.js';
import { openConfiguredContinuousRentHostPorts } from './registered-continuous-rent-host-ports.js';
import { bindContinuousResidentWithIndustry } from './registered-continuous-resident-binding.js';
import {
  startConfiguredRegisteredNodeService,
  type ConfiguredRegisteredNodeService,
} from './registered-node-service.js';
import { runConfiguredRegisteredResident } from './registered-resident-entry.js';

const role = /^[a-z][a-z0-9_]{0,62}$/u;
const ref = /^[A-Z][A-Z0-9_-]{0,255}$/u;
const digest = /^[a-f0-9]{64}$/u;
export async function runConfiguredContinuousHost(input: {
  readonly repositoryRoot: string;
  readonly configurationPath: string;
  readonly environment: NodeJS.ProcessEnv;
  readonly signal: AbortSignal;
}) {
  const e = input.environment;
  const preopenRegistrationRef = e.WORLD_NODE_PREOPEN_REGISTRATION_REF ?? '';
  const release = e.WORLD_NODE_CONTINUOUS_RELEASE_SHA256 ?? '';
  const industryRole = e.WORLD_NODE_CONTINUOUS_INDUSTRY_PUBLISHER_ROLE ?? '';
  const socialRole = e.WORLD_NODE_CONTINUOUS_SOCIAL_PUBLISHER_ROLE ?? '';
  const rentRole = e.WORLD_NODE_BENEFICIAL_RENT_PUBLISHER_ROLE ?? '';
  if (
    !ref.test(preopenRegistrationRef) ||
    (release !== '' && !digest.test(release)) ||
    ![industryRole, socialRole, rentRole].every((r) => role.test(r)) ||
    new Set([industryRole, socialRole, rentRole]).size !== 3
  )
    throw Error('CONTINUOUS_HOST_PROTECTED_SCOPE_REQUIRED');
  const t = await openConfiguredContinuousHostTransport({
    ...input,
    preopenRegistrationRef,
  });
  let domain:
    | Awaited<ReturnType<typeof openConfiguredContinuousDomainPublishers>>
    | undefined;
  let rent:
    | Awaited<ReturnType<typeof openConfiguredContinuousRentHostPorts>>
    | undefined;
  let service: ConfiguredRegisteredNodeService | undefined;
  let failed = false;
  let failure: unknown;
  try {
    domain = await openConfiguredContinuousDomainPublishers({
      transport: t,
      environment: e,
      industryRole,
      socialRole,
      signal: input.signal,
    });
    rent = await openConfiguredContinuousRentHostPorts({
      transport: t,
      environment: e,
      publisherRole: rentRole,
      getService: () => service,
      signal: input.signal,
    });
    if (
      new Set([
        t.worker.proof.pid,
        t.writerSession.session_pid,
        domain.industry.proof.pid,
        domain.social.proof.pid,
        rent.publisherProof.pid,
      ]).size !== 5
    )
      throw Error('CONTINUOUS_HOST_DISTINCT_CUSTODY_REQUIRED');
    // No secrets or connection strings. The protected operator can bind the
    // exact real live writer/worker identities; no synthetic ticket.
    console.log(
      JSON.stringify({
        event: 'CONTINUOUS_HOST_CUSTODY_OPENED_WAITING_FOR_PROTECTED_RELEASE',
        worldId: t.worldId,
        workerId: t.workerId,
        registrationRef: t.registrationRef,
        preopenRegistrationRef,
        configurationSha256: t.configurationSha256,
        expectedReleaseSha256: release || null,
        writer: t.writerSession,
        worker: t.worker.proof,
        industry: domain.industry.proof,
        social: domain.social.proof,
        rent: rent.publisherProof,
        commandIntake: 'CLOSED',
        clockStarted: false,
      }),
    );
    const exactDomain = domain,
      exactRent = rent;
    let admissionClosed = () => true;
    await t.prepareWhileHeld(async (signal) => {
      // The exact release may include the just-opened sessions. Pin the
      // protected, owner-controlled database digest, optionally compare an
      // independently supplied expected digest. Never accept a caller permit.
      const until = performance.now() + 120000;
      let pinnedRelease: string;
      while (true) {
        signal.throwIfAborted();
        const result = await t.database.query<{
          identity_text: string;
          identity_sha256: string;
        }>(
          'select * from world_v2.read_continuous_preparation_identity($1,$2,$3)',
          [t.worldId, t.workerId, t.registrationRef],
        );
        if (result.rows.length === 0 && performance.now() < until) {
          await sleep(1000, undefined, { signal });
          continue;
        }
        const row = result.rows[0];
        if (
          result.rows.length !== 1 ||
          !row ||
          typeof row.identity_text !== 'string' ||
          Buffer.byteLength(row.identity_text) > 16384 ||
          createHash('sha256').update(row.identity_text).digest('hex') !==
            row.identity_sha256
        )
          throw Error('CONTINUOUS_HOST_PROTECTED_RELEASE_REQUIRED');
        const proof = JSON.parse(row.identity_text);
        if (
          canonicalSerialize(proof) !== row.identity_text ||
          proof.schemaVersion !== 'world-continuous-preparation-identity-v1' ||
          proof.classification !== 'DATA_ONLY_NOT_EXECUTION_AUTHORITY' ||
          proof.mode !== 'PREOPEN' ||
          proof.worldId !== t.worldId ||
          proof.workerId !== t.workerId ||
          proof.registrationRef !== t.registrationRef ||
          proof.consumerRole !== t.worker.proof.role ||
          !digest.test(proof.releaseSha256) ||
          (release !== '' && proof.releaseSha256 !== release)
        )
          throw Error('CONTINUOUS_HOST_PROTECTED_RELEASE_MISMATCH');
        pinnedRelease = proof.releaseSha256;
        break;
      }
      await t.verifyConfiguration();
      service = await startConfiguredRegisteredNodeService({
        repositoryRoot: input.repositoryRoot,
        configurationPath: input.configurationPath,
        environment: e,
        continuousWorker: t.worker,
        continuousDomainPublishers: exactDomain,
        commandRecoveryRequired: () => signal.aborted || admissionClosed(),
      });
      signal.throwIfAborted();
      await t.verifyConfiguration();
      const prepared = service;
      await bindContinuousResidentWithIndustry({
        configurationPath: input.configurationPath,
        preopenRegistrationRef,
        control: t.control,
        preopenLease: t.preopenLease,
        database: t.database,
        expectedReleaseSha256: pinnedRelease,
        checkInMs: 5000,
        getConfiguredService: () => service,
        rent: exactRent,
        async open(ports) {
          ports.signal.throwIfAborted();
          admissionClosed = ports.commandRecoveryRequired;
          return Object.freeze({
            ...prepared,
            fencingToken: t.control.fencingToken,
          });
        },
      });
    });
    await runConfiguredRegisteredResident(
      input.configurationPath,
      input.signal,
    );
  } catch (error) {
    failed = true;
    failure = error;
  }
  const cleanup: unknown[] = [];
  // Drain the actual service before retiring its publisher/worker ports.
  try {
    await service?.shutdown();
  } catch (error) {
    cleanup.push(error);
  }
  const results = await Promise.allSettled([
    rent?.close(),
    domain?.close(),
    t.close(),
  ]);
  for (const result of results)
    if (result.status === 'rejected') cleanup.push(result.reason);
  if (cleanup.length)
    throw new AggregateError(
      failed ? [failure, ...cleanup] : cleanup,
      'CONTINUOUS_HOST_DRAIN_FAILED',
      { cause: failure },
    );
  if (failed) throw failure;
}
