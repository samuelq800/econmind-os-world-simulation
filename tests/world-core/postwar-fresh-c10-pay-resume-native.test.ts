/** Resume only an already worked, observed transfer with a published wage order.
 * The sealed original remains closed. All writes belong to a new clone. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { Pool } from 'pg';
import { describe, it } from 'vitest';
import { PostgresSqlDatabase } from '../../apps/world-worker/src/persistence/postgres-sql-database.js';
import { createTestOnlyFiniteClockObservationBridge } from '../support/test-only-finite-clock-observation.js';
import { restoreCommittedRegisteredCheckpoint } from '../support/restore-completed-fresh-h0.js';
import { renewResumedNativeExecution } from '../support/renew-resumed-native-execution.js';
import {
  verifyFreshC10BusinessCheckpoint,
  reconcileFreshC10Delivery,
} from '../support/fresh-c10-business-checkpoint.js';
import {
  createRegisteredFinalDriver,
  registeredFinalRecord as row,
} from '../support/postwar-registered-final-driver.js';
import { findRetainedLogisticsBook } from '../support/retained-logistics-book.js';
import { runRetainedC10Completion } from '../support/run-retained-c10-completion.js';
import {
  ledgerSql,
  verifyDeliveredC10InBrowser,
} from '../support/c10-business-ledger.js';
import { wireColdError } from '../../tools/office-connection/native-mixed-cold-errors.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const env = (key: string) => {
  const value = process.env[key];
  assert(value, key);
  return value;
};
const sha = (bytes: Buffer | string) =>
  createHash('sha256').update(bytes).digest('hex');
const json = async (dir: string, file: string) =>
  JSON.parse(await readFile(path.join(dir, file), 'utf8'));

describe.runIf(process.env.ECONMIND_FRESH_C10_PAY_RESUME === '1')(
  'registered C10 wage order following one observed WORK',
  () => {
    it('settles the existing order on a clone, recovers the final delivery after restart and browser reload', async () => {
      const checkpoint = env('ECONMIND_RESUME_CHECKPOINT'),
        out = env('ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR'),
        candidate = env('ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA'),
        companion = env('ECONMIND_REGISTERED_FINAL_COMPANION_SHA'),
        runId = env('ECONMIND_FRESH_BUSINESS_RUN_ID');
      assert(
        [checkpoint, out].every(
          (v) =>
            path.resolve(v) === v &&
            v.startsWith('/workspace/.cloud-setup/evidence/'),
        ),
      );
      assert.notEqual(out, checkpoint);
      const prior = await json(checkpoint, 'finite-c10-native.json'),
        previous = await json(checkpoint, 'driver-progress.json'),
        cp = await json(checkpoint, 'pg/retained-checkpoint.json'),
        completion = await json(checkpoint, 'c10-completion.json');
      assert.equal(prior.businessRunId, runId);
      assert.equal(prior.companion, companion);
      assert.match(prior.candidate, /^[a-f0-9]{40}$/u);
      assert.equal(
        execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: env('ECONMIND_FORMAL_COMPANION_ROOT'),
          encoding: 'utf8',
        }).trim(),
        companion,
      );
      const installed = await verifyFreshC10BusinessCheckpoint({
        checkpoint: prior.checkpoint.directory,
        businessRunId: runId,
        candidate: prior.candidate,
        companion,
      });
      const formal = await json(
        prior.checkpoint.directory,
        'pg/formal-install.json',
      );
      const companionRoot = env('ECONMIND_FORMAL_COMPANION_ROOT');
      assert.equal(
        execFileSync('git', ['status', '--porcelain'], {
          cwd: companionRoot,
          encoding: 'utf8',
        }),
        '',
      );
      const installer = await import(
        pathToFileURL(
          path.join(
            companionRoot,
            'scripts/world-v2-postwar-installation-plan.mjs',
          ),
        ).href
      );
      const plan = await installer.loadPostwarFreshInstallationPlan({
        sourceRoot: root,
        candidateSha: candidate,
        includeOfflineSourcePolicy: formal.steps.some(
          (step: { path: string }) =>
            step.path ===
            'database/proposals/postwar-runtime-source-read-policy.sql',
        ),
      });
      assert.deepEqual(
        plan.steps.map((s: { path: string; sha256: string }) => ({
          path: s.path,
          sha256: s.sha256,
        })),
        formal.steps,
        'FINAL_CANDIDATE_MUST_HAVE_IDENTICAL_ORDERED_INSTALLATION',
      );
      assert.equal(installed.marker.ownershipNonce, cp.ownershipNonce);
      assert.equal(prior.observationRecovery.status, 'PUBLISHED');
      assert.deepEqual(
        prior.observationRecovery.publication,
        prior.observation,
      );
      assert.equal(prior.continuousClockStarted, false);
      const [work, pay] = completion.stages;
      assert.deepEqual(
        completion.stages.map((s: { action: string }) => s.action),
        ['SERVICE_WORK', 'PAY_INPUTS'],
      );
      assert.equal(work.result.outcome, 'COMMITTED');
      assert(
        !pay.result &&
          pay.dispatchError &&
          previous.http.at(-1)?.status === 503,
      );
      const order = pay.order;
      assert.equal(order.reference, pay.publication.order_ref);
      assert.equal(sha(order.rawText), pay.publication.order_sha256);
      assert.equal(
        pay.original.request.payload.operation.expenseOrderSha256,
        pay.publication.order_sha256,
      );
      assert.equal(
        pay.original.request.payload.operation.expenseOrderRef,
        order.reference,
      );
      assert.equal(cp.resourceState, 'RETAINED_STOPPED');
      assert.equal(
        BigInt(cp.head.world_version),
        BigInt(installed.head.worldVersion) + 1n,
      );
      assert.equal(
        BigInt(cp.head.event_sequence),
        BigInt(installed.head.eventSequence) + 1n,
      );
      const saved = [...previous.stored, ...installed.publishedMatches];
      const savedIds = new Set(saved.map((s) => s.commandId));
      assert.equal(saved.length, savedIds.size);
      assert.equal(saved.length, Number(cp.economicCounts.receipts));
      assert.equal(cp.economicCounts.commands, cp.economicCounts.receipts);
      assert(!savedIds.has(pay.original.request.commandId));
      assert(
        previous.originals.some(
          (o: typeof pay.original) =>
            o.request.commandId === pay.original.request.commandId,
        ),
      );
      const manual = previous.originals.filter(
        (o: typeof pay.original) =>
          o.request.commandId !== pay.original.request.commandId,
      );
      assert.equal(
        manual.length,
        saved.length - installed.publishedMatches.length,
      );
      assert.equal(
        new Set(manual.map((o: typeof pay.original) => o.request.commandId))
          .size,
        manual.length,
      );
      assert(
        manual.every((o: typeof pay.original) =>
          savedIds.has(o.request.commandId),
        ),
      );
      await mkdir(out, { recursive: true });
      const report: Record<string, unknown> = {
        status: 'RUNNING',
        runId,
        candidate,
        installedWorld: prior.candidate,
        companion,
        installationStepsVerified: formal.steps.length,
        checkpoint,
        retainedHead: cp.head,
        observationRef: prior.observation.registration.clockSourceRef,
        orderRef: order.reference,
        unacceptedPay: pay.original.request.commandId,
      };
      const evidence = path.join(out, 'worked-c10-resume.json');
      await writeFile(evidence, JSON.stringify(report, null, 2) + '\n', {
        flag: 'wx',
      });
      const save = () =>
        writeFile(evidence, JSON.stringify(report, null, 2) + '\n');
      const prepared = await restoreCommittedRegisteredCheckpoint({
        repositoryRoot: root,
        evidenceDirectory: out,
        completedCheckpointDirectory: checkpoint,
        expectedCommit: candidate,
      });
      const {
        fixture: { marker, clone },
        descriptor,
        setup,
      } = prepared;
      let d: ReturnType<typeof createRegisteredFinalDriver> | undefined,
        registrar: Pool | undefined,
        publisher: Pool | undefined;
      const failures: unknown[] = [];
      try {
        assert.notEqual(clone.database, cp.templateDatabase);
        const pool = (user: string) =>
          new Pool({
            host: marker.socket,
            port: marker.port,
            database: clone.database,
            user,
            max: 1,
            ssl: false,
            password: async () => '',
          });
        const ledger = async () => {
          const facts = (
            await clone.installer.query(ledgerSql, [marker.worldId])
          ).rows[0]!.facts;
          return { facts, sha256: sha(JSON.stringify(facts)) };
        };
        const before = await ledger();
        assert.deepEqual(before, work.after.ledger);
        assert.deepEqual(before, pay.before.ledger);
        report.before = before;
        report.cloneDatabase = clone.database;
        registrar = pool(marker.roles.registrarRole);
        const recovered = await createTestOnlyFiniteClockObservationBridge(
          new PostgresSqlDatabase(registrar),
          prior.observationIntent,
        ).recover();
        assert(recovered.status === 'PUBLISHED' && recovered.registration);
        assert.deepEqual(recovered.publication, prior.observation);
        assert.equal(
          descriptor.registrationRef,
          recovered.registration.registrationRef,
        );
        const simTime = recovered.registration.simTime;
        await registrar.end();
        registrar = undefined;
        // Renew only the limited real-time execution lease, retaining the exact clock original.
        report.renewal = await renewResumedNativeExecution(
          prepared,
          path.join(out, 'execution-renewal.json'),
          simTime,
        );
        const signToken = setup.signToken as (country: string) => string;
        d = createRegisteredFinalDriver({
          repositoryRoot: root,
          evidenceDirectory: out,
          worldId: marker.worldId,
          installer: clone.installer,
          allowedOrigin: 'https://pages-test.example',
          signToken,
        });
        report.firstColdStart = await d.launch(descriptor);
        assert.equal(await d.rpc('CLOCK'), simTime);
        for (const committed of saved)
          assert.deepEqual(await d.inspect(committed.commandId), committed);
        for (const original of manual) {
          await d.recover(original, { duplicateProbe: false });
          d.originals.push(original);
        }
        d.stored.push(...saved);
        assert.deepEqual(await ledger(), before);
        await save();
        publisher = pool(setup.roles.industryPublication);
        report.c10 = await runRetainedC10Completion({
          driver: d,
          marker,
          database: clone.database,
          publisher,
          ledgerSnapshot: ledger,
          evidencePath: path.join(out, 'c10-completion.json'),
          resumeCommittedWork: true,
          registeredPayOrder: {
            reference: order.reference,
            rawText: order.rawText,
          },
        });
        await publisher.end();
        publisher = undefined;
        const after = await ledger(),
          head = await d.readHead(),
          book = findRetainedLogisticsBook(d.originals);
        assert.equal(
          BigInt(head.worldVersion),
          BigInt(cp.head.world_version) + 2n,
        );
        report.reconciliation = reconcileFreshC10Delivery(
          after.facts,
          book,
          row(report.c10),
        );
        report.after = after;
        await save();
        await d.stop();
        report.secondColdStart = await d.launch(descriptor);
        assert.equal(await d.rpc('CLOCK'), simTime);
        for (const original of d.originals)
          await d.recover(original, { duplicateProbe: false });
        for (const receipt of installed.publishedMatches)
          assert.deepEqual(await d.inspect(receipt.commandId), receipt);
        report.coldLogistics = await d.rpc('C10_LOGISTICS_ORDERS', {
          countryId: 'COUNTRY_10',
          facilityId: 'OPEN-10-REFINED_FUEL',
          runId: completion.runId,
          transferId: completion.transferId,
          refPrefix: 'C10_FRESH_COLD',
        });
        assert.equal(row(report.coldLogistics).status, 'ALREADY_DELIVERED');
        report.coldBrowser = await verifyDeliveredC10InBrowser({
          d,
          out,
          head,
          subjects: setup.subjects,
          configuration: descriptor.configuration,
          signToken,
        });
        assert.deepEqual(await ledger(), after);
        report.status = 'PASSED_EXISTING_WORK_AND_ORDER_PAY_DELIVER_COLD_F5';
      } catch (error) {
        failures.push(error);
        report.status = 'FAILED';
        report.error = wireColdError(error);
      } finally {
        for (const close of [
          () => publisher?.end(),
          () => registrar?.end(),
          () => d?.stop(),
          () => setup.close(),
          () => prepared.fixture.cleanup(),
        ]) {
          try {
            await close();
          } catch (error) {
            failures.push(error);
          }
        }
        if (failures.length) report.status = 'FAILED';
        report.failures = failures.map(wireColdError);
        await save();
      }
      if (failures.length)
        throw new AggregateError(failures, 'WORKED_C10_RESUME_FAILED');
    }, 3600000);
  },
);
