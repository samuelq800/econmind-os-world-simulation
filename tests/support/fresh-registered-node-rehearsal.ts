/** Fresh, separately owned TEST_ONLY preparation. Reuses the fixed historical
 * source proof and controlled publishers; never restores an absent H3 world. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { Pool } from 'pg';
import { inspectFreshRehearsalStartup } from '../../tools/office-connection/fresh-rehearsal-startup-preflight.mjs';
import {
  createPostwarBeneficialRentChildNativeFixture,
  createPostwarBeneficialRentChildFromSealedReference,
} from './postwar-beneficial-rent-child-native-fixture.js';
import { createRegisteredFinalNodeSetup } from './registered-final-node-setup.js';
import { prepareRegisteredFinalNativeSqlPlan } from '../../tools/office-connection/registered-final-native-sql.mjs';
import { wireColdError } from '../../tools/office-connection/native-mixed-cold-errors.mjs';

import { attachRegisteredC10IndustryCheckpoint } from './registered-c10-checkpoint-attachment.js';

const sha = (value: string) => createHash('sha256').update(value).digest('hex');
export async function prepareFreshRegisteredNodeRehearsal(input: {
  repositoryRoot: string;
  evidenceDirectory: string;
  manifestFile: string;
  expectedCommit: string;
  referenceMarkerPath?: string;
  /** Explicit TEST_ONLY C10 acceptance; default remains C1/C2. */
  includeC10Industry?: true;
  /** Consume the formal companion plan in a new empty database. */
  formalInstallation?: Readonly<{
    companionRoot: string;
    companionSha: string;
    worldSha: string;
  }>;
}) {
  assert.equal(process.env.ECONMIND_REGISTERED_FINAL_NODE_NATIVE, '1');
  assert(
    !input.formalInstallation || !input.referenceMarkerPath,
    'FORMAL_INSTALL_CANNOT_REUSE_EXISTING_DATABASE',
  );
  if (input.formalInstallation)
    assert.equal(input.formalInstallation.worldSha, input.expectedCommit);
  const preflight = await inspectFreshRehearsalStartup(input);
  assert.equal(
    preflight.status,
    'PRECHECK_ONLY_FULL_VALIDATION_NOT_RUN',
    'NEW_SOURCE_NEEDS_INDEPENDENT_VERSIONED_BINDING_NO_PIN_BYPASS',
  );
  const sqlPlan = await prepareRegisteredFinalNativeSqlPlan({
    ...input,
    completeOpeningInventory: true,
  });
  const manifest = JSON.parse(await readFile(input.manifestFile, 'utf8')) as {
    parentFile: string;
    parentRawSha256: string;
  };
  // This exact source-bound entry relocates files; it does not broaden any
  // parent/child/product/SQL pin or accept a manifest as a private proof.
  assert.equal(
    manifest.parentRawSha256,
    'ee2f777126e9050ce7139e2d9d9e24d2ec7305de95b8380d3e4c35fc4edb314f',
  );
  const fixtureInput = {
    repositoryRoot: input.repositoryRoot,
    evidenceDirectory: path.join(input.evidenceDirectory, 'pg'),
    artifactDirectory: path.dirname(input.manifestFile),
    retainOwnedCheckpointOnCleanup: true as const,
    ...(input.formalInstallation
      ? { formalInstallation: input.formalInstallation }
      : {}),
  };
  const fixture = input.referenceMarkerPath
    ? await createPostwarBeneficialRentChildFromSealedReference(
        fixtureInput,
        input.referenceMarkerPath,
      )
    : await createPostwarBeneficialRentChildNativeFixture(fixtureInput);
  let setup:
    Awaited<ReturnType<typeof createRegisteredFinalNodeSetup>> | undefined;
  try {
    const ddl: unknown[] = input.formalInstallation
      ? fixture.marker.installedArtifacts
          .filter((entry) => entry.path.startsWith('database/proposals/'))
          .map((entry) => ({
            name: path.basename(entry.path, '.sql'),
            sha256: entry.sha256,
            status: 'DDL_COMMITTED',
          }))
      : [];
    // Formal installation already committed these exact receipts before any
    // source data; keep them available to ordinary checkpoint recovery.
    await writeFile(
      path.join(input.evidenceDirectory, 'setup-ddl.json'),
      JSON.stringify(
        { candidate: input.expectedCommit, entries: ddl },
        null,
        2,
      ) + '\n',
    );
    setup = await createRegisteredFinalNodeSetup({
      fixture,
      repositoryRoot: input.repositoryRoot,
      sqlPlan,
      ...(input.includeC10Industry === true
        ? { allExistingRefinerySources: true as const }
        : {}),
      recordCommitted: async (entry) => {
        ddl.push(entry);
        await writeFile(
          path.join(input.evidenceDirectory, 'setup-ddl.json'),
          JSON.stringify(
            {
              candidate: input.expectedCommit,
              entries: ddl,
            },
            null,
            2,
          ) + '\n',
        );
      },
    });
    const receipt: Record<string, unknown> = {
      classification: 'NEW_ISOLATED_ACTUAL_H0_NOT_RESTORED_H3',
      candidate: input.expectedCommit,
      preflight,
      referenceMarker: fixture.marker.markerPath,
      cloneDatabase: fixture.clone.database,
      before: await setup.counts(),
      supplement: 'NOT_RUN',
      sourceInitializer: 'NOT_RUN',
      node: 'NOT_STARTED',
      consumer: 'NOT_STARTED',
      clock: 'NOT_STARTED',
    };
    const save = () =>
      writeFile(
        path.join(input.evidenceDirectory, 'fresh-preparation.json'),
        JSON.stringify(receipt, null, 2) + '\n',
      );
    await save();
    // Fresh installation needs the supplement only. The retained v1->v2
    // thirteen-function forward must never be applied to already-current SQL.
    // A fresh schema executes only the supplement. The historical forward's
    // source-body pins belong to its old upgrade target, not today's schema.
    const manifestBytes = await readFile(
      path.join(
        input.repositoryRoot,
        'database/upgrades/postwar-social-employment-creation.manifest.json',
      ),
      'utf8',
    );
    assert.equal(
      sha(manifestBytes),
      'fec489c6828cc7b91e99584e468e83b97ac63a4eea89cc64504a84964238a4da',
    );
    const supplement =
      'database/proposals/postwar-social-employment-creation.sql';
    const metadata = JSON.parse(manifestBytes) as {
      newSupplement: { path: string; sha256: string };
    };
    assert.equal(metadata.newSupplement.path, supplement);
    const sql = await readFile(
      path.join(input.repositoryRoot, supplement),
      'utf8',
    );
    assert.equal(sha(sql), metadata.newSupplement.sha256);
    const absence = await fixture.clone.installer.query<{
      present: string | null;
    }>(
      "select to_regclass('world_v2.postwar_social_employment_creation_licence')::text present",
    );
    if (input.formalInstallation) {
      const installed = fixture.marker.installedArtifacts.filter(
        (item) => item.path === supplement,
      );
      assert.equal(installed.length, 1, 'FORMAL_SOCIAL_SUPPLEMENT_RECEIPT');
      assert.equal(installed[0]!.sha256, sha(sql));
      assert.equal(
        absence.rows[0]?.present,
        'world_v2.postwar_social_employment_creation_licence',
        'FORMAL_SOCIAL_SUPPLEMENT_MUST_ALREADY_EXIST',
      );
      receipt.supplement = {
        status: 'ALREADY_INSTALLED_BY_FORMAL_PLAN_SHA_VERIFIED',
        path: supplement,
        sha256: sha(sql),
      };
    } else {
      assert.equal(
        absence.rows[0]?.present,
        null,
        'FRESH_SOCIAL_SUPPLEMENT_ONLY',
      );
      receipt.supplement = {
        status: 'COMMIT_RESULT_UNKNOWN',
        path: supplement,
        sha256: sha(sql),
      };
      await save();
      await fixture.clone.installer.query(sql);
      receipt.supplement = {
        status: 'COMMITTED',
        path: supplement,
        sha256: sha(sql),
      };
    }
    await save();
    const publisher = new Pool({
      host: fixture.marker.socket,
      port: fixture.marker.port,
      database: fixture.clone.database,
      user: setup.roles.publication,
      max: 1,
      ssl: false,
      password: async () => '',
      connectionTimeoutMillis: 10000,
    });
    try {
      const client = await publisher.connect();
      try {
        await client.query('begin isolation level repeatable read');
        await client.query(
          'set local role world_v2_postwar_projection_publisher',
        );
        const result = await client.query<{ count: number }>(
          'select world_v2.prepare_postwar_social_employment_creation_licences($1)count',
          [fixture.marker.worldId],
        );
        assert.equal(result.rows.length, 1);
        const count = result.rows[0]!.count;
        assert(Number.isSafeInteger(count) && count >= 0);
        receipt.sourceInitializer = { status: 'COMMIT_RESULT_UNKNOWN', count };
        await save();
        await client.query('commit');
        receipt.sourceInitializer = {
          status: 'COMMITTED_ACTUAL_SOURCE_DERIVATION',
          count,
        };
        await save();
      } catch (error) {
        try {
          await client.query('rollback');
        } catch (rollback) {
          receipt.rollbackError = wireColdError(rollback);
        }
        receipt.sourceInitializerError = wireColdError(error);
        await save();
        throw error;
      } finally {
        client.release();
      }
    } finally {
      await publisher.end();
    }
    receipt.after = await setup.counts();
    assert.deepEqual(
      receipt.after,
      receipt.before,
      'SOURCE_PREPARATION_CANNOT_ADVANCE_HEAD_OR_CREATE_ECONOMIC_COMMANDS',
    );
    await save();
    const c10 =
      input.includeC10Industry === true
        ? await attachRegisteredC10IndustryCheckpoint({
            marker: fixture.marker,
            clone: fixture.clone,
            descriptor: setup.descriptor,
            actorPublisherRole: setup.roles.actorPublication,
            previousHostStopped: true,
            repairMissingOpeningBases: true,
          })
        : undefined;
    const effectiveSetup = c10
      ? {
          ...setup,
          descriptor: c10.descriptor,
          signToken: c10.signToken,
          signUnassignedToken: c10.signUnassignedToken,
          subjects: c10.subjects,
          actors: c10.actors,
          c10HttpActor: c10.c10HttpActor,
        }
      : setup;
    if (c10) {
      receipt.c10 = c10.receipt;
      await save();
    }
    const descriptor = {
      ...effectiveSetup.descriptor,
      install: { ...setup.descriptor.install, centralBankOmo: false },
      beneficialRent: {
        ...setup.descriptor.beneficialRent,
        parentSeedPath: manifest.parentFile,
      },
    };
    await writeFile(
      path.join(input.evidenceDirectory, 'registered-node-descriptor.json'),
      JSON.stringify(
        {
          classification: 'TEST_ONLY_CONFIGURATION_NOT_LIVE_AUTHORITY',
          descriptor,
          roles: setup.roles,
          subjects: effectiveSetup.subjects,
          actors: effectiveSetup.actors,
        },
        null,
        2,
      ) + '\n',
    );
    return { fixture, setup: effectiveSetup, descriptor, receipt };
  } catch (error) {
    const failures: unknown[] = [error];
    try {
      await setup?.close();
    } catch (close) {
      failures.push(close);
    }
    try {
      await fixture.cleanup();
    } catch (close) {
      failures.push(close);
    }
    throw failures.length === 1
      ? error
      : new AggregateError(failures, 'FRESH_PREPARATION_AND_SEAL_FAILURE');
  }
}
