/** Recover an explicitly restored isolated copy of H9. No observation, Clock
 * publication or resubmission of any original RUN/BOOK/SHIP/WORK/PAY/DELIVER. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';
import { describe, it } from 'vitest';
import {
  loadPostwarNativeReferenceMarker,
  sealPostwarReferenceClone,
} from '../support/postwar-native-reference-db.js';
import { reopenPreparedRegisteredCheckpoint } from '../support/restore-completed-fresh-h0.js';
import { createTestOnlyFiniteClockObservationBridge } from '../support/test-only-finite-clock-observation.js';
import { PostgresSqlDatabase } from '../../apps/world-worker/src/persistence/postgres-sql-database.js';
import {
  createRegisteredFinalDriver,
  registeredFinalRecord as row,
} from '../support/postwar-registered-final-driver.js';
import {
  readRetainedH9ReadUpgrade,
  applyRetainedH9ReadUpgrade,
} from '../support/upgrade-retained-h9-current-read.js';
import { findRetainedLogisticsBook } from '../support/retained-logistics-book.js';
import { renewResumedNativeExecution } from '../support/renew-resumed-native-execution.js';
import { probeRetainedFxQuotes } from '../support/probe-retained-fx-quotes.js';
import {
  runRetainedSocialApplication,
  recoverRetainedSocialApplication,
} from '../support/run-retained-social-application.js';
import { wireColdError } from '../../tools/office-connection/native-mixed-cold-errors.mjs';
const flag = process.env.ECONMIND_RETAINED_C10_H9_RESUME_NATIVE;
if (flag !== undefined && flag !== '1') throw Error('H9_RESUME_FLAG_MUST_BE_1');
const native = flag === '1' ? describe : describe.skip;
const required = (name: string) => {
  const v = process.env[name];
  assert(v, name);
  return v;
};
const root = path.resolve(import.meta.dirname, '../..');
const sha = (v: string | Buffer) =>
  createHash('sha256').update(v).digest('hex');
native('same observed H9 C10 resume without reexecuting committed work', () => {
  it('recovers nine originals, reads the corrected prefix, then only applies and cold-recovers', async () => {
    assert.equal(process.env.ECONMIND_REGISTERED_FINAL_NODE_NATIVE, '1');
    const candidate = required('ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA'),
      out = required('ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR'),
      checkpoint = required('ECONMIND_RESUME_CHECKPOINT');
    const sourceCheckpoint =
      '/workspace/.cloud-setup/evidence/fn16m-5a3-retained-pay-resume';
    assert.notEqual(checkpoint, sourceCheckpoint);
    assert(
      checkpoint.startsWith(
        '/workspace/.cloud-setup/evidence/resume-20261123/',
      ),
    );
    const isolation = JSON.parse(
      await readFile(path.join(checkpoint, 'isolation.json'), 'utf8'),
    );
    assert.equal(isolation.sourceCheckpoint, sourceCheckpoint);
    assert.equal(isolation.status, 'PREPARED_ISOLATED_H9');
    assert.equal(isolation.worldSha, candidate);
    assert.equal(
      isolation.companionSha,
      required('ECONMIND_REGISTERED_FINAL_COMPANION_SHA'),
    );
    assert(out.startsWith('/workspace/.cloud-setup/evidence/'));
    assert(!existsSync(path.join(out, 'h9-resume-native.json')));
    await mkdir(path.join(out, 'prepared-h9/pg'), { recursive: true });
    const report: Record<string, unknown> = {
      candidate,
      companionCandidate: isolation.companionSha,
      status: 'RUNNING',
      classification: 'ISOLATED_RESTORED_H9_RECOVERY_NO_SECOND_OBSERVATION',
    };
    const save = () =>
      writeFile(
        path.join(out, 'h9-resume-native.json'),
        JSON.stringify(report, null, 2) + '\n',
      );
    const prior = JSON.parse(
      await readFile(
        path.join(sourceCheckpoint, 'h7-resume-native.json'),
        'utf8',
      ),
    );
    const cp = JSON.parse(
      await readFile(
        path.join(checkpoint, 'pg/retained-checkpoint.json'),
        'utf8',
      ),
    );
    const originals = JSON.parse(
      await readFile(
        path.join(sourceCheckpoint, 'driver-progress.json'),
        'utf8',
      ),
    );
    const m = await loadPostwarNativeReferenceMarker(
      path.join(checkpoint, 'pg/reference-db.json'),
    );
    assert.notEqual(
      cp.templateDatabase,
      'postwar_clone_committed_resume_1b185a1988',
    );
    assert.equal(cp.templateDatabase, isolation.restoredDatabase);
    assert.equal(m.ownershipNonce, isolation.restoredOwnershipNonce);
    assert.notEqual(m.ownershipNonce, isolation.sourceOwnershipNonce);
    assert.notEqual(m.ownedContainer, 'econmind-postwar-reference-ea05f1b0');
    const sourceMarker = JSON.parse(
      await readFile(
        path.join(sourceCheckpoint, 'pg/reference-db.json'),
        'utf8',
      ),
    );
    assert.notEqual(m.socket, sourceMarker.socket);
    assert.equal(isolation.sourceOwnershipNonce, sourceMarker.ownershipNonce);
    assert.equal(cp.head.world_version, '9');
    assert.equal(cp.head.event_sequence, '10');
    assert.equal(originals.originals.length, 9);
    assert.equal(originals.stored.length, 9);
    assert.equal(prior.observationRecovery.status, 'PUBLISHED');
    assert.equal(
      prior.observationRecovery.publication.activeRealMilliseconds,
      '121',
    );
    assert.equal(prior.observationRecovery.registration.simTime, '1210');
    const backup = JSON.parse(
      await readFile(
        '/workspace/.cloud-setup/evidence/fn16n-h9-backup-export/report.json',
        'utf8',
      ),
    );
    assert.equal(backup.status, 'PASS');
    assert.equal(backup.database, isolation.sourceDatabase);
    assert.equal(backup.backup.sha256, isolation.backupSha256);
    assert.equal(sha(await readFile(backup.backup.path)), backup.backup.sha256);
    report.backup = backup.backup;
    let prepared:
        | Awaited<ReturnType<typeof reopenPreparedRegisteredCheckpoint>>
        | undefined,
      driver: ReturnType<typeof createRegisteredFinalDriver> | undefined,
      registrar: Pool | undefined,
      opened = false;
    const failures: unknown[] = [];
    const pool = (database: string, user = 'postgres') =>
      new Pool({
        host: m.socket,
        port: m.port,
        database,
        user,
        max: 1,
        ssl: false,
        connectionTimeoutMillis: 10000,
      });
    await save();
    try {
      const admin = pool('postgres');
      try {
        const state = (
          await admin.query(
            'select datallowconn from pg_database where datname=$1',
            [cp.templateDatabase],
          )
        ).rows;
        assert.deepEqual(state, [{ datallowconn: true }]);
        opened = true;
      } finally {
        await admin.end();
      }
      const dir = path.join(out, 'prepared-h9');
      for (const file of [
        'pg/reference-db.json',
        'registered-node-descriptor.json',
        'setup-ddl.json',
      ])
        await copyFile(path.join(checkpoint, file), path.join(dir, file));
      await writeFile(
        path.join(dir, 'pg/retained-checkpoint.json'),
        JSON.stringify(
          { ...cp, resourceState: 'PREPARED_OWNED_CLONE' },
          null,
          2,
        ) + '\n',
      );
      // The original installation receipt remains immutable. Upgrade only the
      // three pinned read functions in this new clone, then record an effective
      // installation view backed by a separate committed catalog receipt.
      const oldDdl = JSON.parse(
        await readFile(path.join(dir, 'setup-ddl.json'), 'utf8'),
      );
      const upgradePlan = await readRetainedH9ReadUpgrade(root);
      for (const source of upgradePlan.sources) {
        const entry = oldDdl.entries.find(
          (e: { name: string }) => e.name === source.name,
        );
        assert(entry);
        assert.equal(entry.sha256, source.oldSha256);
      }
      const upgradePool = pool(cp.templateDatabase);
      try {
        const client = await upgradePool.connect();
        try {
          report.currentReadUpgrade = await applyRetainedH9ReadUpgrade(
            client,
            upgradePlan,
          );
        } finally {
          client.release();
        }
      } finally {
        await upgradePool.end();
      }
      await writeFile(
        path.join(dir, 'setup-ddl-original.json'),
        JSON.stringify(oldDdl, null, 2) + '\n',
      );
      await writeFile(
        path.join(dir, 'current-read-upgrade.json'),
        JSON.stringify(report.currentReadUpgrade, null, 2) + '\n',
      );
      const effectiveDdl = {
        ...oldDdl,
        historicalReceipt: 'setup-ddl-original.json',
        upgradeReceipt: 'current-read-upgrade.json',
        entries: oldDdl.entries.map(
          (entry: { name: string; sha256: string }) => {
            const source = upgradePlan.sources.find(
              (x) => x.name === entry.name,
            );
            return source
              ? {
                  ...entry,
                  previousSha256: entry.sha256,
                  sha256: source.newSha256,
                  effectiveThrough: 'current-read-upgrade.json',
                }
              : entry;
          },
        ),
      };
      await writeFile(
        path.join(dir, 'setup-ddl.json'),
        JSON.stringify(effectiveDdl, null, 2) + '\n',
      );
      await save();
      prepared = await reopenPreparedRegisteredCheckpoint({
        repositoryRoot: root,
        evidenceDirectory: out,
        completedCheckpointDirectory: dir,
        expectedCommit: candidate,
      });
      const f = prepared.fixture,
        s = prepared.setup,
        descriptor = prepared.descriptor;
      const ledger = async () => {
        const facts: Record<string, unknown> = { head: await s.counts() };
        for (const table of [
          'command_submission',
          'command_receipt',
          'authoritative_event',
          'financial_posting_batch',
          'inventory_posting',
          'current_materialization',
        ]) {
          const data = (
            await f.clone.installer.query(
              'select * from world_v2.' + table + ' where world_id=$1',
              [m.worldId],
            )
          ).rows;
          facts[table] = data.sort((a, b) =>
            JSON.stringify(a).localeCompare(JSON.stringify(b)),
          );
        }
        return {
          sha256: sha(JSON.stringify(facts)),
          facts: JSON.parse(JSON.stringify(facts)),
        };
      };
      report.before = await ledger();
      const beforeFacts = row(row(report.before).facts);
      for (const table of [
        'command_submission',
        'command_receipt',
        'authoritative_event',
        'financial_posting_batch',
        'inventory_posting',
        'current_materialization',
      ]) {
        const expected = JSON.parse(
          await readFile(
            '/workspace/.cloud-setup/evidence/fn16n-h9-backup-export/' +
              table +
              '.json',
            'utf8',
          ),
        );
        expected.sort((a: unknown, b: unknown) =>
          JSON.stringify(a).localeCompare(JSON.stringify(b)),
        );
        assert.deepEqual(
          beforeFacts[table],
          expected,
          'EXACT_EXPORTED_H9_' + table,
        );
      }
      registrar = pool(cp.templateDatabase, m.roles.registrarRole);
      const bridge = createTestOnlyFiniteClockObservationBridge(
        new PostgresSqlDatabase(registrar),
        JSON.parse(
          await readFile(
            '/workspace/.cloud-setup/evidence/fn16f-d806-finite-c10/finite-c10-native.json',
            'utf8',
          ),
        ).observationIntent,
      );
      const recovered = await bridge.recover();
      assert.equal(recovered.status, 'PUBLISHED');
      assert(recovered.status === 'PUBLISHED' && recovered.registration);
      assert.deepEqual(
        recovered.publication,
        prior.observationRecovery.publication,
      );
      report.observationRecovery = recovered;
      const currentRegistrationRows = (
        await f.clone.installer.query(
          'select registration_text,clock_original_text from world_v2.world_command_execution_registration x where world_id=$1 and registration_ref=$2 and not exists(select 1 from world_v2.world_command_execution_revocation r where r.registration_ref=x.registration_ref)',
          [m.worldId, descriptor.registrationRef],
        )
      ).rows;
      assert.equal(currentRegistrationRows.length, 1);
      const currentRegistration = JSON.parse(
        currentRegistrationRows[0].registration_text,
      );
      assert.deepEqual(currentRegistration, prior.sameObservationRenewal.after);
      assert.equal(currentRegistration.simTime, '1210');
      assert.equal(
        currentRegistration.clockSourceRef,
        recovered.registration.clockSourceRef,
      );
      assert.equal(
        currentRegistration.clockSourceSha256,
        recovered.registration.clockSourceSha256,
      );
      report.currentTestRegistration = currentRegistration;
      assert.equal(
        descriptor.beneficialRent?.clockBindingRef,
        recovered.registration.clockSourceRef,
      );
      await registrar.end();
      registrar = undefined;
      const renewalFlag =
        process.env.ECONMIND_RETAINED_C10_RENEW_SAME_OBSERVATION;
      assert(renewalFlag === undefined || renewalFlag === '1');
      if (
        Date.parse(currentRegistration.validUntilReal) - Date.now() <
        1_200_000
      ) {
        assert.equal(
          renewalFlag,
          '1',
          'SAME_OBSERVATION_FINITE_TEST_RENEWAL_REQUIRES_EXPLICIT_FLAG',
        );
        report.sameObservationRenewal = await renewResumedNativeExecution(
          prepared,
          path.join(out, 'same-observation-finite-renewal.json'),
          '1210',
        );
        assert.equal(
          descriptor.beneficialRent?.clockBindingRef,
          recovered.registration.clockSourceRef,
        );
        assert.deepEqual(
          await ledger(),
          report.before,
          'FINITE_TEST_RENEWAL_CANNOT_CHANGE_ECONOMIC_STATE',
        );
      }
      await save();
      driver = createRegisteredFinalDriver({
        repositoryRoot: root,
        evidenceDirectory: out,
        worldId: m.worldId,
        installer: f.clone.installer,
        allowedOrigin: 'https://pages-test.example',
        signToken: (countryId) => {
          assert(
            countryId === 'COUNTRY_01' ||
              countryId === 'COUNTRY_02' ||
              countryId === 'COUNTRY_10',
          );
          return (
            s.signToken as (
              country: 'COUNTRY_01' | 'COUNTRY_02' | 'COUNTRY_10',
            ) => string
          )(countryId);
        },
      });
      const d = driver;
      report.driver = d.report;
      report.firstColdStart = await d.launch(descriptor);
      assert.equal(await d.rpc('CLOCK'), '1210');
      report.originalRecovery = [];
      for (const original of originals.originals) {
        const stored = originals.stored.find(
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
      // Validate existing H9 without resubmitting any completed logistics command.
      report.restrictedH9Selectors = await d.rpc('INDUSTRY_SELECTORS', {
        countryId: 'COUNTRY_10',
        facilityId: 'OPEN-10-REFINED_FUEL',
      });
      assert.deepEqual(await ledger(), report.before);
      await save();
      // FINAL recovery must not reexecute work. The earlier failed post-commit
      // replay may leave derived pages behind; explicitly rebuild the registered
      // countries at the held H9 head before demanding current ledger readback.
      report.h9DerivedRecovery = await d.rpc('PUBLISH_CURRENT_COUNTRIES', {
        countryIds: ['COUNTRY_02', 'COUNTRY_10'],
        expectedHead: { worldVersion: '9', eventSequence: '10' },
      });
      const publication = row(report.h9DerivedRecovery);
      assert.equal(publication.status, 'PUBLISHED');
      assert.deepEqual(publication.head, {
        worldId: m.worldId,
        worldVersion: '9',
        eventSequence: '10',
      });
      assert.deepEqual(publication.countries, ['COUNTRY_02', 'COUNTRY_10']);
      assert.deepEqual(await ledger(), report.before);
      await save();
      report.fxQuotesBefore = await probeRetainedFxQuotes({
        driver: d,
        installer: f.clone.installer,
        worldId: m.worldId,
      });
      assert.deepEqual(await ledger(), report.before);
      await save();
      const completed = JSON.parse(
        await readFile(
          path.join(sourceCheckpoint, 'c10-completion.json'),
          'utf8',
        ),
      );
      assert.equal(completed.after.logistics.status, 'ALREADY_DELIVERED');
      assert.deepEqual(
        row(report.restrictedH9Selectors).financialPositions,
        completed.after.selectors.financialPositions,
      );
      assert.deepEqual(
        row(report.restrictedH9Selectors).currentEmployment,
        completed.after.selectors.currentEmployment,
      );
      const retainedBook = findRetainedLogisticsBook(d.originals);
      report.retainedC10Logistics = await d.rpc('C10_LOGISTICS_ORDERS', {
        countryId: 'COUNTRY_10',
        facilityId: 'OPEN-10-REFINED_FUEL',
        runId: row(retainedBook.request.payload).runId,
        transferId: row(row(retainedBook.request.payload).operation).transferId,
        refPrefix: 'C10_H9_RECOVERY_ONLY',
      });
      assert.equal(
        row(report.retainedC10Logistics).status,
        'ALREADY_DELIVERED',
      );
      assert.deepEqual(await ledger(), report.before);
      await save();
      report.socialApplication = await runRetainedSocialApplication({
        driver: d,
        installer: f.clone.installer,
        worldId: m.worldId,
        evidencePath: path.join(out, 'social-application.json'),
        ledgerSnapshot: ledger,
        browser: {
          applicationOrigin: 'https://pages-test.example',
          authSubject: s.subjects.COUNTRY_02,
          countryId: 'COUNTRY_02',
          countryDisplayId: '02',
          readConfiguration: descriptor.configuration,
          getAccessToken: () => 'Bearer ' + s.signToken('COUNTRY_02'),
        },
      });
      report.beforeRestart = await ledger();
      const head = await d.readHead();
      await save();
      await d.stop();
      report.secondColdStart = await d.launch(descriptor);
      assert.deepEqual(await d.readHead(), head);
      assert.equal(await d.rpc('CLOCK'), '1210');
      assert.deepEqual(await ledger(), report.beforeRestart);
      report.coldFinalRecoveries = [];
      for (const original of d.originals)
        (report.coldFinalRecoveries as unknown[]).push(
          await d.recover(original, { duplicateProbe: false }),
        );
      report.socialApplicationAfterRestart =
        await recoverRetainedSocialApplication({
          driver: d,
          worldId: m.worldId,
          prior: row(report.socialApplication),
        });
      report.fxQuotesAfterRestart = await probeRetainedFxQuotes({
        driver: d,
        installer: f.clone.installer,
        worldId: m.worldId,
      });
      const book = findRetainedLogisticsBook(d.originals);
      report.coldLogistics = await d.rpc('C10_LOGISTICS_ORDERS', {
        countryId: 'COUNTRY_10',
        facilityId: 'OPEN-10-REFINED_FUEL',
        runId: row(book.request.payload).runId,
        transferId: row(row(book.request.payload).operation).transferId,
        refPrefix: 'C10_H9_COLD',
      });
      assert.equal(row(report.coldLogistics).status, 'ALREADY_DELIVERED');
      report.after = await ledger();
      assert.deepEqual(report.after, report.beforeRestart);
      report.status =
        'PASSED_EXISTING_H9_CONTINUATION_AND_COLD_RECOVERY_NOT_REFINERY_OUTPUT';
    } catch (error) {
      failures.push(error);
      report.status = 'FAILED_OR_REAL_CONSTRAINT_BLOCKED';
      report.error = wireColdError(error);
    } finally {
      for (const close of [
        () => registrar?.end(),
        () => driver?.stop(),
        () => prepared?.setup.close(),
        async () => {
          if (prepared) await prepared.fixture.cleanup();
          else if (opened)
            await sealPostwarReferenceClone(m, cp.templateDatabase);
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
        'RETAINED_H9_NATIVE_FAILED_OR_UNDRAINED',
      );
  }, 3600000);
});
