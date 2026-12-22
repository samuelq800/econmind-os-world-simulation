/** H10 RECOVERY ONLY. All ten commands already committed. Never submit,
 * consume, initialize a world, observe Clock or reapply historical upgrades. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { Pool } from 'pg';
import { describe, it } from 'vitest';
import {
  loadPostwarNativeReferenceMarker,
  sealPostwarReferenceClone,
} from '../support/postwar-native-reference-db.js';
import { reopenPreparedRegisteredCheckpoint } from '../support/restore-completed-fresh-h0.js';
import {
  createRegisteredFinalDriver,
  registeredFinalRecord as row,
} from '../support/postwar-registered-final-driver.js';
import { installRetainedCurrentBundles } from '../support/install-retained-current-bundles.js';
import { renewResumedNativeExecution } from '../support/renew-resumed-native-execution.js';
import { recoverCommittedRetainedSocialApplication } from '../support/run-retained-social-application.js';
import { probeRetainedFxQuotes } from '../support/probe-retained-fx-quotes.js';
import { findRetainedLogisticsBook } from '../support/retained-logistics-book.js';
import { wireColdError } from '../../tools/office-connection/native-mixed-cold-errors.mjs';
const flag = process.env.ECONMIND_RETAINED_H10_RECOVERY_NATIVE;
if (flag !== undefined && flag !== '1')
  throw Error('H10_RECOVERY_FLAG_MUST_BE_1');
const native = flag === '1' ? describe : describe.skip;
const root = path.resolve(import.meta.dirname, '../..');
const exec = promisify(execFile);
const required = (name: string) => {
  const value = process.env[name];
  assert(value, name);
  return value;
};
const sha = (v: string | Buffer) =>
  createHash('sha256').update(v).digest('hex');
const tables = [
  'command_submission',
  'command_receipt',
  'authoritative_event',
  'financial_posting_batch',
  'inventory_posting',
  'current_materialization',
  'authoritative_commit_authorization',
] as const;
native('retained isolated H10 recovery without economic resubmission', () => {
  it('repairs only derived publication and recovers original Social through browser and second Node', async () => {
    assert.equal(process.env.ECONMIND_REGISTERED_FINAL_NODE_NATIVE, '1');
    const candidate = required('ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA'),
      companion = required('ECONMIND_REGISTERED_FINAL_COMPANION_SHA'),
      out = required('ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR'),
      checkpoint = required('ECONMIND_RESUME_CHECKPOINT');
    assert(
      checkpoint.startsWith(
        '/workspace/.cloud-setup/evidence/resume-20261123/h9/prepared-h10-',
      ),
    );
    assert(out.startsWith('/workspace/.cloud-setup/evidence/resume-20261123/'));
    assert(!existsSync(path.join(out, 'h10-recovery-native.json')));
    const source =
      '/workspace/.cloud-setup/evidence/resume-20261123/h9/native-70b1dda2';
    const isolation = JSON.parse(
      await readFile(path.join(checkpoint, 'isolation.json'), 'utf8'),
    );
    assert.equal(isolation.status, 'PREPARED_ISOLATED_H10');
    assert.equal(isolation.worldSha, candidate);
    assert.equal(isolation.companionSha, companion);
    assert.equal(isolation.sourceCheckpoint, source);
    const marker = await loadPostwarNativeReferenceMarker(
      path.join(checkpoint, 'pg/reference-db.json'),
    );
    const cp = JSON.parse(
      await readFile(
        path.join(checkpoint, 'pg/retained-checkpoint.json'),
        'utf8',
      ),
    );
    assert.equal(cp.templateDatabase, isolation.restoredDatabase);
    assert.notEqual(
      cp.templateDatabase,
      'postwar_clone_committed_resume_1b185a1988',
    );
    assert.equal(marker.ownershipNonce, isolation.restoredOwnershipNonce);
    assert.notEqual(marker.ownershipNonce, isolation.originalH9OwnershipNonce);
    assert.notEqual(
      marker.ownedContainer,
      'econmind-postwar-reference-ea05f1b0',
    );
    assert.deepEqual(cp.head, { world_version: '10', event_sequence: '11' });
    const originalData = JSON.parse(
      await readFile(path.join(source, 'driver-progress.json'), 'utf8'),
    );
    const social = JSON.parse(
      await readFile(path.join(source, 'social-application.json'), 'utf8'),
    );
    assert.equal(originalData.originals.length, 10);
    assert.equal(originalData.stored.length, 10);
    assert.equal(
      social.original.request.commandId,
      'SOCIAL_APPLICATION_D7CDDA8DC64C49AA80BCE4CBD4C5A7A6',
    );
    assert.equal(social.actual.outcome, 'COMMITTED');
    const backupDir =
      '/workspace/.cloud-setup/evidence/resume-20261123/h9/h10-backup';
    assert.equal(isolation.backupDirectory, backupDir);
    const backup = JSON.parse(
      await readFile(path.join(backupDir, 'report.json'), 'utf8'),
    );
    assert.equal(backup.status, 'PASS_H10_BACKUP_AND_READBACK');
    assert.equal(
      sha(
        await readFile(path.join(backupDir, 'h10-after-social-apply.pgcustom')),
      ),
      isolation.backupSha256,
    );
    const report: Record<string, unknown> = {
      candidate,
      companion,
      status: 'RUNNING',
      classification: 'ISOLATED_H10_RECOVERY_ONLY_NO_NEW_ECONOMIC_COMMAND',
      originalCommands: 10,
      commandsResubmitted: 0,
      clockObservations: 0,
    };
    await mkdir(path.join(out, 'prepared-h10/pg'), { recursive: true });
    const save = () =>
      writeFile(
        path.join(out, 'h10-recovery-native.json'),
        JSON.stringify(report, null, 2) + '\n',
      );
    const admin = new Pool({
      host: marker.socket,
      port: marker.port,
      database: cp.templateDatabase,
      user: 'postgres',
      max: 1,
      ssl: false,
      connectionTimeoutMillis: 10000,
    });
    const snapshot = async () => {
      const facts: Record<string, unknown> = {};
      for (const table of tables)
        facts[table] = JSON.parse(
          JSON.stringify(
            (
              await admin.query(
                'select * from world_v2.' + table + ' where world_id=$1',
                [marker.worldId],
              )
            ).rows,
          ),
        ).sort((a: unknown, b: unknown) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        );
      return facts;
    };
    let prepared:
      | Awaited<ReturnType<typeof reopenPreparedRegisteredCheckpoint>>
      | undefined;
    let driver: ReturnType<typeof createRegisteredFinalDriver> | undefined;
    const failures: unknown[] = [];
    try {
      const before = await snapshot();
      report.before = before;
      for (const table of tables) {
        const expected = JSON.parse(
          await readFile(path.join(backupDir, table + '.json'), 'utf8'),
        );
        expected.sort((a: unknown, b: unknown) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        );
        assert.deepEqual(before[table], expected, 'EXACT_H10_BACKUP_' + table);
      }
      const client = await admin.connect();
      let bundle;
      try {
        bundle = await installRetainedCurrentBundles(client, root);
      } finally {
        client.release();
      }
      report.bundleInstall = bundle;
      assert.deepEqual(
        await snapshot(),
        before,
        'DDL_CANNOT_CHANGE_H10_ECONOMICS',
      );
      const preparedDir = path.join(out, 'prepared-h10');
      for (const file of [
        'pg/reference-db.json',
        'pg/retained-checkpoint.json',
        'registered-node-descriptor.json',
        'current-read-upgrade.json',
        'setup-ddl-original.json',
      ])
        await copyFile(
          path.join(checkpoint, file),
          path.join(preparedDir, file),
        );
      const ddl = JSON.parse(
        await readFile(path.join(checkpoint, 'setup-ddl.json'), 'utf8'),
      );
      await writeFile(
        path.join(preparedDir, 'setup-ddl-before-bundles.json'),
        JSON.stringify(ddl, null, 2) + '\n',
      );
      await writeFile(
        path.join(preparedDir, 'bundle-install.json'),
        JSON.stringify(bundle, null, 2) + '\n',
      );
      await writeFile(
        path.join(preparedDir, 'setup-ddl.json'),
        JSON.stringify(
          {
            ...ddl,
            previousReceipt: 'setup-ddl-before-bundles.json',
            bundleReceipt: 'bundle-install.json',
            entries: [...ddl.entries, ...bundle.entries],
          },
          null,
          2,
        ) + '\n',
      );
      await save();
      prepared = await reopenPreparedRegisteredCheckpoint({
        repositoryRoot: root,
        evidenceDirectory: out,
        completedCheckpointDirectory: preparedDir,
        expectedCommit: candidate,
      });
      const s = prepared.setup,
        descriptor = prepared.descriptor;
      assert.deepEqual(await s.counts(), backup.counts);
      const registration = (
        await admin.query(
          'select registration_text,clock_original_text from world_v2.world_command_execution_registration where registration_ref=$1 and world_id=$2',
          [descriptor.registrationRef, marker.worldId],
        )
      ).rows;
      assert.equal(registration.length, 1);
      const current = JSON.parse(registration[0].registration_text),
        clock = JSON.parse(registration[0].clock_original_text);
      assert.equal(current.simTime, '1210');
      assert.equal(clock.simTime, '1210');
      const priorRenewal = JSON.parse(
        await readFile(
          path.join(source, 'same-observation-finite-renewal.json'),
          'utf8',
        ),
      );
      assert.deepEqual(current, priorRenewal.after);
      if (Date.parse(current.validUntilReal) - Date.now() < 1_200_000) {
        assert.equal(
          process.env.ECONMIND_RETAINED_C10_RENEW_SAME_OBSERVATION,
          '1',
        );
        report.sameObservationRenewal = await renewResumedNativeExecution(
          prepared,
          path.join(out, 'same-observation-finite-renewal.json'),
          '1210',
        );
      }
      driver = createRegisteredFinalDriver({
        repositoryRoot: root,
        evidenceDirectory: out,
        worldId: marker.worldId,
        installer: prepared.fixture.clone.installer,
        allowedOrigin: 'https://pages-test.example',
        signToken: (country) => {
          assert(['COUNTRY_01', 'COUNTRY_02', 'COUNTRY_10'].includes(country));
          return s.signToken(
            country as 'COUNTRY_01' | 'COUNTRY_02' | 'COUNTRY_10',
          );
        },
      });
      const d = driver;
      report.firstColdStart = await d.launch(descriptor);
      assert.equal(await d.rpc('CLOCK'), '1210');
      report.originalRecovery = [];
      for (const original of originalData.originals) {
        const stored = originalData.stored.find(
          (x: { commandId: string }) =>
            x.commandId === original.request.commandId,
        );
        assert(stored);
        assert.deepEqual(await d.inspect(original.request.commandId), stored);
        d.originals.push(original);
        d.stored.push(stored);
        (report.originalRecovery as unknown[]).push(
          await d.recover(original, { duplicateProbe: false }),
        );
      }
      report.derivedRetry = await d.rpc('RETRY_PUBLICATION', {
        commandId: social.original.request.commandId,
      });
      assert.equal(row(report.derivedRetry).status, 'PUBLISHED');
      assert.deepEqual(
        await snapshot(),
        before,
        'DERIVED_RETRY_CANNOT_REPEAT_ECONOMIC_COMMAND',
      );
      const recoverSocial = (name: string) =>
        recoverCommittedRetainedSocialApplication({
          driver: d,
          worldId: marker.worldId,
          prior: social,
          evidenceDirectory: path.join(out, name),
          browser: {
            applicationOrigin: 'https://pages-test.example',
            authSubject: s.subjects.COUNTRY_02,
            countryId: 'COUNTRY_02',
            countryDisplayId: '02',
            readConfiguration: descriptor.configuration,
            getAccessToken: () => 'Bearer ' + s.signToken('COUNTRY_02'),
          },
        });
      report.socialFirst = await recoverSocial('social-first');
      report.financeFirst = await probeRetainedFxQuotes({
        driver: d,
        installer: prepared.fixture.clone.installer,
        worldId: marker.worldId,
      });
      const book = findRetainedLogisticsBook(d.originals);
      report.c10 = await d.rpc('C10_LOGISTICS_ORDERS', {
        countryId: 'COUNTRY_10',
        facilityId: 'OPEN-10-REFINED_FUEL',
        runId: row(book.request.payload).runId,
        transferId: row(row(book.request.payload).operation).transferId,
        refPrefix: 'C10_H10_RECOVERY_ONLY',
      });
      assert.equal(row(report.c10).status, 'ALREADY_DELIVERED');
      const head = await d.readHead();
      assert.deepEqual(await snapshot(), before);
      await save();
      await d.stop();
      report.secondColdStart = await d.launch(descriptor);
      assert.deepEqual(await d.readHead(), head);
      assert.equal(await d.rpc('CLOCK'), '1210');
      report.coldFinalRecoveries = [];
      for (const original of d.originals)
        (report.coldFinalRecoveries as unknown[]).push(
          await d.recover(original, { duplicateProbe: false }),
        );
      report.socialSecond = await recoverSocial('social-second');
      assert.deepEqual(
        row(report.socialSecond).application,
        row(report.socialFirst).application,
      );
      report.financeSecond = await probeRetainedFxQuotes({
        driver: d,
        installer: prepared.fixture.clone.installer,
        worldId: marker.worldId,
      });
      report.after = await snapshot();
      assert.deepEqual(report.after, before);
      assert.deepEqual(await s.counts(), backup.counts);
      report.status =
        'PASSED_H10_TEN_FINALS_SOCIAL_BROWSER_F5_SECOND_NODE_NO_NEW_COMMANDS';
    } catch (error) {
      failures.push(error);
      report.status = 'FAILED_RECOVERY_ONLY';
      report.error = wireColdError(error);
    } finally {
      for (const close of [
        () => driver?.stop(),
        () => prepared?.setup.close(),
        () => admin.end(),
        async () => {
          if (prepared) await prepared.fixture.cleanup();
          else {
            await sealPostwarReferenceClone(marker, cp.templateDatabase);
            await exec('docker', [
              'stop',
              '--time',
              '10',
              marker.ownedContainer,
            ]);
          }
        },
      ]) {
        try {
          await close();
        } catch (error) {
          failures.push(error);
        }
      }
      report.cleanupErrors = failures
        .slice(report.error ? 1 : 0)
        .map(wireColdError);
      await save();
    }
    if (failures.length)
      throw new AggregateError(
        failures,
        'RETAINED_H10_RECOVERY_FAILED_OR_UNDRAINED',
      );
  }, 3600000);
});
