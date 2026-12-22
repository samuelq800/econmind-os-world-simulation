/** Read-only business recovery from a sealed, freshly installed transfer that
 * already has WORK, PAY and DELIVER. No intake, consumption or Clock observation. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'vitest';
import { createRegisteredOfficeBrowserStages } from '../../tools/office-connection/registered-office-browser-stages.mjs';
import { wireColdError } from '../../tools/office-connection/native-mixed-cold-errors.mjs';
import { createRegisteredFinalDriver } from '../support/postwar-registered-final-driver.js';
import { restoreCommittedRegisteredCheckpoint } from '../support/restore-completed-fresh-h0.js';
import { publishAndReadPairedCurrent } from '../support/registered-paired-current.js';
import { renewResumedNativeExecution } from '../support/renew-resumed-native-execution.js';
import {
  ledgerSql,
  verifyDeliveredC10InBrowser,
} from '../support/c10-business-ledger.js';

const root = path.resolve(import.meta.dirname, '../..');
const required = (key: string) => {
  const value = process.env[key];
  assert(value, key);
  return value;
};
const json = async (directory: string, file: string) =>
  JSON.parse(await readFile(path.join(directory, file), 'utf8'));
const evidenceDirectory = (value: string) => {
  assert.equal(path.resolve(value), value);
  assert(value.startsWith('/workspace/.cloud-setup/evidence/'));
  return value;
};

describe.runIf(process.env.ECONMIND_FRESH_BUSINESS_READBACK_NATIVE === '1')(
  'fresh settled business readback',
  () => {
    it('recovers every FINAL and refreshes the scoped Industry and Social pages without submission', async () => {
      const candidate = required('ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA'),
        companion = required('ECONMIND_REGISTERED_FINAL_COMPANION_SHA'),
        runId = required('ECONMIND_FRESH_BUSINESS_RUN_ID'),
        checkpoint = evidenceDirectory(required('ECONMIND_RESUME_CHECKPOINT')),
        out = evidenceDirectory(
          required('ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR'),
        );
      assert.notEqual(out, checkpoint);
      assert.equal(
        execFileSync('git', ['rev-parse', 'HEAD'], {
          cwd: required('ECONMIND_FORMAL_COMPANION_ROOT'),
          encoding: 'utf8',
        }).trim(),
        companion,
      );
      const paid = await json(checkpoint, 'worked-c10-resume.json'),
        cp = await json(checkpoint, 'pg/retained-checkpoint.json'),
        history = await json(checkpoint, 'driver-progress.json');
      assert.equal(paid.runId, runId);
      assert.equal(paid.companion, companion);
      assert.equal(
        paid.c10.status,
        'C10_WORK_PAY_DELIVER_COMMITTED_NOT_REFINERY_OUTPUT',
      );
      assert.equal(paid.cloneDatabase, cp.templateDatabase);
      assert.equal(cp.resourceState, 'RETAINED_STOPPED');
      assert.equal(cp.economicCounts.receipts, cp.economicCounts.commands);
      assert.equal(history.stored.length, Number(cp.economicCounts.receipts));
      assert.equal(
        new Set(history.stored.map((s: { commandId: string }) => s.commandId))
          .size,
        history.stored.length,
      );
      const finite = await json(
        evidenceDirectory(paid.checkpoint),
        'finite-c10-native.json',
      );
      assert.equal(finite.businessRunId, runId);
      const opening = evidenceDirectory(finite.checkpoint.directory);
      assert.equal(
        (await json(opening, 'fresh-native.json')).businessRunId,
        runId,
      );
      const { refreshedBrowser } = await json(opening, 'social-browser.json');
      const simTime = finite.observation.registration.simTime;
      await mkdir(out, { recursive: true });
      const evidence = path.join(out, 'business-readback.json');
      const report: Record<string, unknown> = {
        status: 'RUNNING',
        candidate,
        companion,
        runId,
        checkpoint,
        commandsSubmitted: 0,
        clockObservations: 0,
      };
      const save = () =>
        writeFile(evidence, JSON.stringify(report, null, 2) + '\n');
      await writeFile(evidence, JSON.stringify(report, null, 2) + '\n', {
        flag: 'wx',
      });
      const prepared = await restoreCommittedRegisteredCheckpoint({
        repositoryRoot: root,
        evidenceDirectory: out,
        completedCheckpointDirectory: checkpoint,
        expectedCommit: candidate,
      });
      const {
        fixture: { marker, clone },
        setup,
        descriptor,
      } = prepared;
      const signToken = setup.signToken as (country: string) => string;
      const d = createRegisteredFinalDriver({
        repositoryRoot: root,
        evidenceDirectory: out,
        worldId: marker.worldId,
        installer: clone.installer,
        allowedOrigin: 'https://pages-test.example',
        signToken,
      });
      const snapshot = async () => {
        const facts = (await clone.installer.query(ledgerSql, [marker.worldId]))
          .rows[0]!.facts;
        return createHash('sha256').update(JSON.stringify(facts)).digest('hex');
      };
      const failures: unknown[] = [];
      try {
        assert.notEqual(clone.database, cp.templateDatabase);
        report.clone = clone.database;
        assert.equal(await snapshot(), paid.after.sha256);
        await renewResumedNativeExecution(
          prepared,
          path.join(out, 'execution-renewal.json'),
          simTime,
        );
        report.node = await d.launch(descriptor);
        const head = await d.readHead();
        assert.deepEqual(head, paid.after.facts.head);
        assert.equal(await d.rpc('CLOCK'), simTime);
        for (const stored of history.stored) {
          assert.equal(stored.outcome, 'COMMITTED');
          assert.deepEqual(await d.inspect(stored.commandId), stored);
        }
        for (const original of history.originals) {
          await d.recover(original, { duplicateProbe: false });
          d.originals.push(original);
        }
        report.receipts = history.stored.length;
        report.head = head;
        report.pairedCurrent = await publishAndReadPairedCurrent(d);
        report.industry = await verifyDeliveredC10InBrowser({
          d,
          out,
          head,
          subjects: setup.subjects,
          configuration: descriptor.configuration,
          signToken,
        });
        await save();
        const countryId = 'COUNTRY_02';
        assert.equal(refreshedBrowser.position.countryId, countryId);
        const plan = d.originals.find(
          (o) =>
            o.request.commandType ===
              'CORE_SOCIAL_EMPLOYMENT_SERVICE_PLAN_V1' &&
            o.request.countryId === countryId,
        );
        assert(plan, 'RETAINED_SOCIAL_PLAN_REQUIRED');
        const browsers = await createRegisteredOfficeBrowserStages({
          applicationOrigin: 'https://pages-test.example',
          actualOrigin: d.origin(),
          evidenceDir: path.join(out, 'social-browser'),
          readConfiguration: descriptor.configuration,
          countryId,
          countryDisplayId: countryId.slice('COUNTRY_'.length),
          authSubject: setup.subjects[countryId]!,
          getAccessToken: () => 'Bearer ' + signToken(countryId),
        });
        try {
          const page = await browsers.open('social');
          await page.reloadRestore(plan, { recover: false });
          await page.recoverFinal({ expectedHead: head, requireCurrent: true });
          await page.beginNextRequest({ expectedHead: head });
          const current = await page.readSocialCurrentPages({
            expectedHead: head,
            positionPageOffset: refreshedBrowser.positionPageOffset,
            poolPageOffset: refreshedBrowser.poolPageOffset,
          });
          const positions = current.runtimePage?.rows,
            pools = current.socialPoolsPage?.rows;
          assert(Array.isArray(positions) && Array.isArray(pools));
          assert.deepEqual(
            positions.filter(
              (p) => p.positionId === refreshedBrowser.position.positionId,
            ),
            [refreshedBrowser.position],
          );
          assert.deepEqual(
            pools.filter((p) => p.poolId === refreshedBrowser.pool.poolId),
            [refreshedBrowser.pool],
          );
          report.social = {
            head,
            position: refreshedBrowser.position,
            pool: refreshedBrowser.pool,
          };
        } finally {
          await browsers.close();
        }
        report.ledgerSha256 = await snapshot();
        assert.equal(report.ledgerSha256, paid.after.sha256);
        report.status = 'PASSED_COLD_RECOVERY_INDUSTRY_SOCIAL_F5';
      } catch (error) {
        failures.push(error);
      } finally {
        for (const close of [
          () => d.stop(),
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
        throw new AggregateError(failures, 'BUSINESS_READBACK_FAILED');
    }, 3600000);
  },
);
