/** Actual empty PostgreSQL installation through the companion canonical path.
 * Schema/contract evidence only; the separate registered-host test covers business.
 * No archived database, seed, command, Clock or capacity load is involved. */
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { canonicalSerialize } from '@econmind/core';
import { createFormalFreshInstalledDatabase } from '../support/formal-fresh-install-native.js';

const native = process.env.ECONMIND_FORMAL_FRESH_INSTALL_NATIVE === '1';
const required = (name: string) => {
  const value = process.env[name];
  assert(value, name + '_REQUIRED');
  return value;
};
describe('formal complete fresh non-Clock PostgreSQL installation', () => {
  it.skipIf(!native)(
    'installs all applicable proposals in source order and verifies final catalog without business data',
    async () => {
      const evidenceDirectory = required(
        'ECONMIND_FORMAL_INSTALL_EVIDENCE_DIR',
      );
      const fixture = await createFormalFreshInstalledDatabase({
        companionRoot: required('ECONMIND_FORMAL_INSTALL_COMPANION_ROOT'),
        companionSha: required('ECONMIND_FORMAL_INSTALL_COMPANION_SHA'),
        worldSha: required('ECONMIND_FORMAL_INSTALL_WORLD_SHA'),
        evidenceDirectory,
      });
      const checks: Record<string, unknown> = {};
      try {
        expect(fixture.steps).toHaveLength(23 + 93);
        const paths = fixture.steps.map((step) => step.path);
        expect(paths.slice(-2)).toEqual([
          'database/proposals/postwar-office-seat-absence-proof.sql',
          'database/proposals/postwar-office-seat-absence-pins.sql',
        ]);
        expect(paths.slice(0, -1)).toContain(
          'database/proposals/postwar-office-seat-admission-once.sql',
        );
        const actual = JSON.parse(
          await readFile(
            path.join(evidenceDirectory, 'formal-install.json'),
            'utf8',
          ),
        ) as {
          functionContracts: unknown[];
          installation: { completed: unknown[] };
        };
        expect(actual.functionContracts).toHaveLength(168);
        expect(actual.installation.completed).toHaveLength(116);
        const states = await fixture.pool.query<{
          worlds: string;
          commands: string;
          receipts: string;
        }>(
          `select (select count(*)::text from world_v2.world_head) worlds,
            (select count(*)::text from world_v2.command_submission) commands,
            (select count(*)::text from world_v2.command_receipt) receipts`,
        );
        expect(states.rows).toEqual([
          { worlds: '0', commands: '0', receipts: '0' },
        ]);
        checks.emptyBusinessState = states.rows[0];
        const excludedClock = await fixture.pool.query(
          `select to_regclass('world_v2.test_only_finite_clock_observation') finite_clock`,
        );
        expect(excludedClock.rows[0]?.finite_clock).toBeNull();
        checks.clockInstalled = false;
        const specimens = [
          null,
          true,
          false,
          '雪\ntext',
          ['0', { z: null, a: false }],
          { z: '1.50', a: ['x', true] },
        ];
        for (const specimen of specimens) {
          const result = await fixture.pool.query<{ canonical: string }>(
            'select world_v2.canonical_json($1::jsonb) canonical',
            [JSON.stringify(specimen)],
          );
          expect(result.rows[0]?.canonical).toBe(canonicalSerialize(specimen));
        }
        checks.canonicalScalarAndContainerAgreement = specimens.length;
        const client = await fixture.pool.connect();
        try {
          await client.query('begin;set local role anon');
          await expect(
            client.query('select * from world_v2.command_submission'),
          ).rejects.toMatchObject({ code: '42501' });
        } finally {
          await client.query('rollback');
          client.release();
        }
        checks.anonymousRawCommandRead = 'DENIED_42501';
        await fixture.assertHealthy();
        checks.status = 'PASSED_SCHEMA_AND_FUNCTION_CONTRACTS_NOT_RUNTIME';
      } catch (error) {
        checks.status = 'FAILED';
        checks.error = String(error);
        throw error;
      } finally {
        await writeFile(
          path.join(evidenceDirectory, 'contract-checks.json'),
          JSON.stringify(checks, null, 2) + '\n',
        );
        await fixture.stopPreserving();
      }
    },
    180000,
  );
});
