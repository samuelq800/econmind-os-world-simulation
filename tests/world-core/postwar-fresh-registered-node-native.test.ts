/** New isolated source-bound rehearsal. Does not restore or overwrite H3,
 * relax fixed source pins, or automatically run World/Clock consumers. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, it, expect } from 'vitest';
import { parseIndustryCommittedRunsCoverage } from '@econmind/core/postwar-industry-committed-runs-contract';
import { createRegisteredOfficeBrowserStages } from '../../tools/office-connection/registered-office-browser-stages.mjs';
import { findRetainedLogisticsBook } from '../support/retained-logistics-book.js';
import { runFreshC10Prefix } from '../support/run-fresh-c10-prefix.js';
import { restoreCompletedFreshH0 } from '../support/restore-completed-fresh-h0.js';
import { prepareFreshIndustryH0 } from '../support/prepare-fresh-industry-h0.js';
import { prepareFreshRegisteredNodeRehearsal } from '../support/fresh-registered-node-rehearsal.js';
import {
  createRegisteredFinalDriver,
  registeredFinalRecord as row,
} from '../support/postwar-registered-final-driver.js';
import { runRegisteredSocialCreateBrowserChain } from '../support/registered-social-create-browser-chain.js';
import { createFixedOfficeBrowserApplication } from '../../tools/office-connection/fixed-office-command-browser.mjs';
import { runRegisteredTradeCbReadbackBrowserProbe } from '../../tools/office-connection/registered-trade-cb-readback-browser-probe.mjs';
import { wireColdError } from '../../tools/office-connection/native-mixed-cold-errors.mjs';

const flag = process.env.ECONMIND_FRESH_REGISTERED_NODE_NATIVE;
if (flag !== undefined && flag !== '1')
  throw Error('FRESH_NATIVE_FLAG_MUST_BE_1');
const native = flag === '1' ? describe : describe.skip;
const repositoryRoot = path.resolve(import.meta.dirname, '../..');
const required = (name: string): string => {
  const value = process.env[name];
  assert(value, 'EXPLICIT_FRESH_INPUT_REQUIRED:' + name);
  return value;
};

native('fresh actual-source registered Node and shipped browser', () => {
  it('creates one separate H0, runs finite Social originals, reads CB/Trade and cold-recovers the same DB', async () => {
    const expectedCommit = required('ECONMIND_REGISTERED_FINAL_CANDIDATE_SHA');
    const evidenceDirectory = required(
      'ECONMIND_REGISTERED_FINAL_EVIDENCE_DIR',
    );
    const manifestFile = required('ECONMIND_FRESH_SOURCE_MANIFEST');
    assert.match(expectedCommit, /^[a-f0-9]{40}$/u);
    const formalInstallation =
      process.env.ECONMIND_FORMAL_FRESH_INSTALL === '1'
        ? {
            companionRoot: required('ECONMIND_FORMAL_COMPANION_ROOT'),
            companionSha: required('ECONMIND_REGISTERED_FINAL_COMPANION_SHA'),
            worldSha: expectedCommit,
          }
        : undefined;
    const businessRunId = process.env.ECONMIND_FRESH_BUSINESS_RUN_ID;
    if (businessRunId !== undefined) {
      assert.match(
        businessRunId,
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
      );
      assert(formalInstallation, 'BUSINESS_FINALS_REQUIRE_FORMAL_NEW_DATABASE');
    }
    if (formalInstallation)
      assert.equal(
        process.env.ECONMIND_FRESH_C10_PREFIX,
        '1',
        'FORMAL_BOOK_CHAIN_REQUIRED',
      );
    assert(
      !formalInstallation ||
        (!process.env.ECONMIND_FRESH_COMPLETED_H0 &&
          !process.env.ECONMIND_FRESH_REFERENCE_MARKER),
      'FORMAL_FRESH_INSTALL_FORBIDS_RETAINED_DATABASE_INPUT',
    );
    assert(evidenceDirectory.startsWith('/workspace/.cloud-setup/evidence/'));
    await mkdir(evidenceDirectory, { recursive: true });
    const report: Record<string, unknown> = {
      classification:
        'NEW_ACTUAL_SOURCE_ISOLATED_REHEARSAL_NOT_H3_OR_PRODUCTION',
      candidate: expectedCommit,
      companion: formalInstallation?.companionSha ?? 'NOT_SELECTED',
      formalInstallation: !!formalInstallation,
      ...(businessRunId ? { businessRunId } : {}),
      status: 'RUNNING',
      social: 'NOT_RUN',
      browserReadback: 'NOT_RUN',
      coldRecovery: 'NOT_RUN',
      c10: 'NOT_RUN',
      refinery21: 'NOT_RUN',
      omoWrite: 'NOT_CONFIGURED_NO_INDEPENDENT_ORIGINAL',
      clockService: 'NOT_STARTED',
      automaticConsumer: 'NOT_STARTED',
    };
    const save = () =>
      writeFile(
        path.join(evidenceDirectory, 'fresh-native.json'),
        JSON.stringify(report, null, 2) + '\n',
      );
    await save();
    let prepared:
      | Awaited<ReturnType<typeof prepareFreshRegisteredNodeRehearsal>>
      | Awaited<ReturnType<typeof restoreCompletedFreshH0>>
      | undefined;
    let driver: ReturnType<typeof createRegisteredFinalDriver> | undefined;
    let browser: { close(): Promise<void> } | undefined;
    let application:
      | Awaited<ReturnType<typeof createFixedOfficeBrowserApplication>>
      | undefined;
    const failures: unknown[] = [];
    try {
      prepared = process.env.ECONMIND_FRESH_COMPLETED_H0
        ? await restoreCompletedFreshH0({
            repositoryRoot,
            evidenceDirectory,
            expectedCommit,
            completedCheckpointDirectory:
              process.env.ECONMIND_FRESH_COMPLETED_H0,
          })
        : await prepareFreshRegisteredNodeRehearsal({
            repositoryRoot,
            evidenceDirectory,
            manifestFile,
            expectedCommit,
            ...(formalInstallation ? { formalInstallation } : {}),
            ...(process.env.ECONMIND_FRESH_C10_PREFIX === '1'
              ? { includeC10Industry: true as const }
              : {}),
            ...(process.env.ECONMIND_FRESH_REFERENCE_MARKER
              ? {
                  referenceMarkerPath:
                    process.env.ECONMIND_FRESH_REFERENCE_MARKER,
                }
              : {}),
          });
      const { fixture: f, setup: s, descriptor } = prepared;
      report.preparation = prepared.receipt;
      const beforeIndustryPreparation = await s.counts();
      report.industryH0 = await prepareFreshIndustryH0({
        marker: f.marker,
        clone: f.clone,
        publisherRole: s.roles.publication,
        evidencePath: path.join(
          evidenceDirectory,
          'industry-h0-preparation.json',
        ),
      });
      assert.deepEqual(await s.counts(), beforeIndustryPreparation);
      driver = createRegisteredFinalDriver({
        repositoryRoot,
        evidenceDirectory,
        worldId: f.marker.worldId,
        installer: f.clone.installer,
        allowedOrigin: 'https://pages-test.example',
        signToken: (countryId) => {
          assert(
            countryId === 'COUNTRY_01' ||
              countryId === 'COUNTRY_02' ||
              (countryId === 'COUNTRY_10' &&
                process.env.ECONMIND_FRESH_C10_PREFIX === '1' &&
                descriptor.countries.some(
                  (country) => String(country.countryId) === 'COUNTRY_10',
                )),
            'EXACT_REGISTERED_TEST_COUNTRY_REQUIRED',
          );
          // The restored signer accepts its actual saved C10 subject; the
          // legacy setup remains restricted by the descriptor/opt-in gate above.
          const signConfigured = s.signToken as (
            country: 'COUNTRY_01' | 'COUNTRY_02' | 'COUNTRY_10',
          ) => string;
          return signConfigured(countryId);
        },
      });
      const d = driver;
      report.driver = d.report;
      report.firstColdStart = await d.launch(descriptor);
      expect(await d.readHead()).toEqual({
        worldVersion: '0',
        eventSequence: '0',
      });
      expect(await d.rpc('CLOCK')).toBe('0');
      const acl = await d.rpc('ACL');
      assert(
        Array.isArray(acl) &&
          acl.length === 2 &&
          acl.every((v) => row(v).denied === true),
      );
      report.onlineRawSourceDenials = acl;
      report.labour = [];
      for (const countryId of ['COUNTRY_01', 'COUNTRY_02'])
        (report.labour as unknown[]).push(
          await d.rpc('PUBLISH_H0_LABOUR', { countryId }),
        );
      report.openingReads = [];
      for (const [officeId, dataset] of [
        ['CENTRAL_BANK', 'cb-holdings'],
        ['TRADE', 'opening-inventory-entries'],
        ['SOCIAL', 'service-pools'],
        ['INDUSTRY', 'industry-labour-current'],
      ]) {
        const read = await d.post(
          '/v1/postwar-office-runtime',
          {
            schemaVersion: 'postwar-office-runtime-read-v1',
            requestId: randomUUID(),
            operation: 'READ_CURRENT_OFFICE_OPENING',
            officeId,
            dataset,
            page: { offset: 0, limit: 25 },
          },
          'COUNTRY_02',
        );
        assert.equal(read.status, 200, officeId + '_ACTUAL_H0_READ');
        assert.equal(read.body.ok, true);
        (report.openingReads as unknown[]).push({
          officeId,
          dataset,
          status: read.status,
          source: read.body.source,
          page: read.body.page,
        });
      }
      await save();
      const playwrightModule =
        process.env.OFFICE_BROWSER_PLAYWRIGHT_MODULE ??
        '/opt/codex/runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright/index.mjs';
      const { chromium } = await import(pathToFileURL(playwrightModule).href);
      browser = await chromium.launch({
        headless: true,
        executablePath:
          process.env.OFFICE_BROWSER_EXECUTABLE ?? '/usr/bin/chromium',
        args: ['--no-sandbox', '--disable-dev-shm-usage'],
      });
      application = await createFixedOfficeBrowserApplication();
      const readConfiguration = descriptor.configuration;
      const common = {
        applicationOrigin: 'https://pages-test.example',
        browser,
        application,
        authSubject: s.subjects.COUNTRY_02,
        countryId: 'COUNTRY_02',
        countryDisplayId: '02',
        readConfiguration,
        getAccessToken: () => 'Bearer ' + s.signToken('COUNTRY_02'),
      };
      if (formalInstallation) {
        assert(
          'policies' in s && 'selectors' in s,
          'FRESH_SOURCE_SETUP_REQUIRED',
        );
        const suffix = randomUUID().replaceAll('-', '').toUpperCase();
        const policy = s.policies.COUNTRY_01;
        const envelope = await d.makeRequest({
          countryId: 'COUNTRY_01',
          officeId: 'FINANCE',
          commandType: 'CORE_FINANCE_BUDGET_APPROPRIATION_V1',
          commandId: 'FORMAL_FINANCE_' + suffix,
          idempotencyKey: 'FORMAL_FINANCE_KEY_' + suffix,
          payload: {
            operation: 'SET_ENVELOPE',
            scope: {
              worldId: f.marker.worldId,
              countryId: 'COUNTRY_01',
              entityRef: policy.governmentEntityId,
              envelopeRef: policy.envelopeRef,
              effectivePeriodRef: policy.effectivePeriodRef,
            },
            currency: policy.currency,
            amount: '1000',
            envelopeRevisionRef: 'FORMAL_ENVELOPE_' + suffix,
            lineRef: null,
            revisionRef: 'FORMAL_ENVELOPE_' + suffix,
            predecessorRevisionRef: null,
          },
        });
        const execute = async (
          original: Awaited<ReturnType<typeof d.makeRequest>>,
          financialBatches: number,
          financialLegs: number,
        ) => {
          const fingerprint = await d.submit(original);
          const actual = await d.consume(original.request.commandId, {
            countryId: original.request.countryId,
            commandType: original.request.commandType,
            fingerprint,
            financialBatches,
            financialLegs,
            inventoryPostings: 0,
          });
          await d.recover(original, { duplicateProbe: false });
          return { original, actual };
        };
        report.finance = await execute(envelope, 0, 0);
        await save();
        const fx = row(await d.rpc('FX_SELECTORS'));
        const quote = row(fx.quote);
        assert.equal(quote.worldId, f.marker.worldId);
        assert.equal(quote.seedFingerprint, f.marker.seedFingerprint);
        assert.equal(quote.countryId, 'COUNTRY_01');
        const asset = row(
          row(s.selectors.COUNTRY_01.capacity.treasury).assetAccount,
        );
        const exchange = await d.makeRequest({
          countryId: 'COUNTRY_01',
          officeId: 'FINANCE',
          commandType: 'POSTWAR_DAY_ONE_TREASURY_FX_SPOT_V1',
          commandId: 'FORMAL_FX_' + suffix,
          idempotencyKey: 'FORMAL_FX_KEY_' + suffix,
          payload: {
            schemaVersion: 'postwar-day-one-treasury-fx-command-v1',
            quoteRef: String(quote.quoteRef),
            payerTreasuryAccountId: String(asset.accountId),
            payerGcuAccountId: String(fx.governmentGcuAccountId),
            dealerGcuAccountId: String(quote.dealerGcuAccountId),
            localAmount: '100',
            localCurrency: String(quote.localCurrency),
            expectedQuoteSha256: String(quote.quoteSha256),
          },
        });
        report.fx = await execute(exchange, 2, 6);
        await save();
      }
      report.social = await runRegisteredSocialCreateBrowserChain({
        driver: d,
        ...(businessRunId
          ? {
              fundedVacancyFixture: {
                database: f.clone.installer,
                worldId: f.marker.worldId,
                seedFingerprint: f.marker.seedFingerprint,
                admissionRef: f.marker.admissionRef,
              },
            }
          : {}),
        evidencePath: path.join(evidenceDirectory, 'social-browser.json'),
        browserInput: {
          ...common,
          actualOrigin: d.origin(),
          evidenceDir: path.join(evidenceDirectory, 'social-browser'),
        },
      });
      await save();
      const head = await d.readHead();
      const beforeRunsRead = await s.counts();
      const runs = await d.post(
        '/v1/postwar-office-runtime',
        {
          schemaVersion: 'postwar-office-runtime-read-v1',
          requestId: randomUUID(),
          operation: 'READ_CURRENT_OFFICE_OPENING',
          officeId: 'INDUSTRY',
          dataset: 'industry-committed-runs',
          page: { offset: 0, limit: 25 },
        },
        'COUNTRY_02',
      );
      assert.equal(runs.status, 200, 'ACTUAL_RESTRICTED_COMMITTED_RUNS_READ');
      assert.equal(runs.body.ok, true);
      const runSource = row(runs.body.source);
      assert.equal(
        runSource.dataNature,
        'ADMITTED_CURRENT_INDUSTRY_COMMITTED_RUNS',
      );
      const runCoverage = parseIndustryCommittedRunsCoverage(
        runSource.currentIndustryCommittedRunsCoverage,
      );
      assert.equal(runCoverage.countryId, 'COUNTRY_02');
      assert.equal(runCoverage.globalWorldVersion, head.worldVersion);
      assert.equal(runCoverage.globalEventSequence, head.eventSequence);
      assert.deepEqual(
        runs.body.rows,
        [],
        'NO_RUN_COMMAND_WAS_SUBMITTED_IN_THIS_SCOPED_CHAIN',
      );
      assert.deepEqual(await s.counts(), beforeRunsRead);
      report.industryCommittedRuns = {
        classification: 'ACTUAL_AUTHORIZED_EMPTY_COMMITTED_SCHEDULE_NOT_OUTPUT',
        status: runs.status,
        body: runs.body,
      };
      await save();
      report.browserReadback = await runRegisteredTradeCbReadbackBrowserProbe({
        ...common,
        apiBaseURL: d.origin(),
        expectedHead: head,
        failureEvidencePath: path.join(
          evidenceDirectory,
          'browser-readback-failure.json',
        ),
      });
      await save();
      if (process.env.ECONMIND_FRESH_C10_PREFIX === '1') {
        assert(
          descriptor.countries.some(
            (country) => String(country.countryId) === 'COUNTRY_10',
          ),
          'ACTUAL_C10_DESCRIPTOR_REQUIRED',
        );
        report.c10 = await runFreshC10Prefix({
          driver: d,
          worldId: f.marker.worldId,
          evidencePath: path.join(evidenceDirectory, 'c10-prefix.json'),
        });
        const book = findRetainedLogisticsBook(d.originals);
        report.bookLookup = {
          commandId: book.request.commandId,
          actual: await d.inspect(book.request.commandId),
          lookupOnly: true,
        };
        await save();
      }
      const recoveryHead = await d.readHead();
      const before = await s.counts();
      await d.stop();
      report.secondColdStart = await d.launch(descriptor);
      expect(await s.counts()).toEqual(before);
      expect(await d.readHead()).toEqual(recoveryHead);
      if (formalInstallation) {
        report.coldFinalRecovery = [];
        for (const original of d.originals) {
          const actual = await d.recover(original, { duplicateProbe: false });
          (report.coldFinalRecovery as unknown[]).push(actual);
        }
        const finance = await d.post(
          '/v1/postwar-office-runtime',
          {
            schemaVersion: 'postwar-office-runtime-read-v1',
            requestId: randomUUID(),
            operation: 'READ_CURRENT_OFFICE_OPENING',
            officeId: 'FINANCE',
            dataset: 'ledger-balances',
            page: { offset: 0, limit: 25 },
          },
          'COUNTRY_01',
        );
        assert.equal(finance.status, 200);
        assert.equal(finance.body.ok, true);
        assert.equal(
          row(finance.body.source).worldVersion,
          recoveryHead.worldVersion,
        );
        report.coldFinanceRead = finance;
        const socialOriginal = d.originals.find(
          (original) =>
            original.request.commandType ===
            'CORE_SOCIAL_EMPLOYMENT_SERVICE_CREATE_V1',
        );
        assert(socialOriginal, 'FORMAL_COMMITTED_SOCIAL_CREATE_REQUIRED');
        const coldStages = await createRegisteredOfficeBrowserStages({
          ...common,
          actualOrigin: d.origin(),
          evidenceDir: path.join(evidenceDirectory, 'cold-social-browser'),
        });
        try {
          const page = await coldStages.open('social');
          await page.reloadRestore(socialOriginal, { recover: false });
          await page.recoverFinal({
            expectedHead: recoveryHead,
            requireCurrent: true,
          });
          report.coldSocialBrowser = 'COMMITTED_CREATE_F5_FINAL_CURRENT_PASSED';
        } finally {
          await coldStages.close();
        }
        assert.deepEqual(await s.counts(), before);
      }
      report.coldRecovery = await runRegisteredTradeCbReadbackBrowserProbe({
        ...common,
        apiBaseURL: d.origin(),
        expectedHead: recoveryHead,
        failureEvidencePath: path.join(
          evidenceDirectory,
          'cold-browser-readback-failure.json',
        ),
      });
      if (formalInstallation && !businessRunId) {
        const social = row(report.social);
        assert(
          social.status === 'CREATE_PLAN_MATCH_ACTUAL_FINAL_PASSED' ||
            (social.status === 'CREATE_PASSED_PLAN_MATCH_NOT_RUN' &&
              social.actualMatchingVacancies === 0 &&
              social.reason ===
                'NO_ACTUAL_SAME_LOCATION_SKILL_VACANT_POSITION'),
          'FORMAL_SOCIAL_CREATE_F5_AND_ACTUAL_VACANCY_RESULT_REQUIRED',
        );
        report.socialMatch =
          social.status === 'CREATE_PLAN_MATCH_ACTUAL_FINAL_PASSED'
            ? 'PASSED'
            : 'NOT_RUN_ZERO_ACTUAL_MATCHING_VACANCIES';
      } else {
        assert.equal(
          row(report.social).status,
          'CREATE_PLAN_MATCH_ACTUAL_FINAL_PASSED',
          'SOCIAL_PARTIAL_OR_NOT_RUN_CANNOT_PASS_FULL_FINITE_CHAIN',
        );
        report.socialMatch = 'PASSED';
      }
      report.status = formalInstallation
        ? 'PASSED_FORMAL_FRESH_FINANCE_FX_SOCIAL_BROWSER_COLD_RECOVERY'
        : 'PASSED_SCOPED_C2_SOCIAL_CB_TRADE_NOT_ALL_OFFICES';
      if (businessRunId) {
        report.finalHead = await d.readHead();
        report.finalCounts = await s.counts();
        assert.deepEqual(report.finalHead, recoveryHead);
        assert.deepEqual(report.finalCounts, before);
      }
    } catch (error) {
      failures.push(error);
      report.status = 'FAILED';
      report.error = wireColdError(error);
    } finally {
      for (const close of [
        () => browser?.close(),
        () => application?.close(),
        () => driver?.stop(),
        () => prepared?.setup.close(),
        () => prepared?.fixture.cleanup(),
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
        'FRESH_REGISTERED_NATIVE_FAILED_OR_UNDRAINED',
      );
  }, 3600000);
});
