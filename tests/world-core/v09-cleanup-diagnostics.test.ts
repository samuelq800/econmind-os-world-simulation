import { describe, expect, it } from 'vitest';

import {
  cleanupMarkedBoundary,
  expectedV09StagingCleanupInventory,
  hasNoExternalDependents,
} from '../../scripts/v09-staging-evidence-runner.mjs';

const approval = {
  admin_database_role: 'postgres',
  disposable_namespace: 'world_v2',
  roles: {
    migration_owner: 'v09_staging_migration_owner',
    reader: 'v09_staging_reader',
    worker: 'v09_staging_worker',
  },
  target_fingerprint: 'a'.repeat(64),
};

function evidence() {
  return {
    cleanup: { markerBound: true, status: 'NOT_ATTEMPTED' },
    marker: {
      run_id: 'RUN.DISPOSABLE.CLEANUP.1',
      target_fingerprint: approval.target_fingerprint,
    },
  };
}

describe('V09 disposable cleanup diagnostics', () => {
  it('never touches global API reader roles without disposable authorization', async () => {
    const output = {
      ...evidence(),
      migrations: ['0020_world_v2_official_country_reader'],
    };
    let calls = 0;
    await expect(
      cleanupMarkedBoundary(
        {
          execute: async () => {
            calls += 1;
            return { rows: [] };
          },
        },
        approval,
        output,
      ),
    ).rejects.toMatchObject({ stage: 'CLEANUP_INCOMPLETE' });
    expect(output.cleanup.status).toBe('CLEANUP_INCOMPLETE');
    expect(calls).toBe(0);
  });

  it('requires an exact zero integer count of external dependents', () => {
    expect(hasNoExternalDependents([{ dependent_count: 0 }])).toBe(true);
    expect(hasNoExternalDependents([{ dependent_count: 1 }])).toBe(false);
    expect(hasNoExternalDependents([{ dependent_count: '0' }])).toBe(false);
    expect(hasNoExternalDependents([])).toBe(false);
  });

  it('captures the first SQL checkpoint and SQLSTATE without storing an error message', async () => {
    const output = evidence();
    const client = {
      execute: async ({ step }: { step: string }) => {
        if (step === 'CLEANUP_VERIFY_CONNECTED_ADMIN') {
          return { rows: [{ current_user: 'postgres' }] };
        }
        if (step === 'CLEANUP_VERIFY_MARKER') {
          const error = Object.assign(
            new Error('sensitive-message-must-not-escape'),
            { code: '42P01' },
          );
          throw error;
        }
        return { rows: [] };
      },
    };

    await expect(
      cleanupMarkedBoundary(client, approval, output, {
        captureDiagnostic: true,
      }),
    ).rejects.toMatchObject({ stage: 'CLEANUP_INCOMPLETE' });

    expect(output.cleanup).toMatchObject({
      diagnostic: {
        checkpoint_id: 'CLEANUP_VERIFY_MARKER',
        error_kind: 'SQL',
        sqlstate: '42P01',
        status: 'CAPTURED',
      },
      status: 'CLEANUP_INCOMPLETE',
    });
    expect(JSON.stringify(output)).not.toContain(
      'sensitive-message-must-not-escape',
    );
  });

  it('captures the first failed cleanup assertion and remains fail-closed', async () => {
    const output = evidence();
    const client = {
      execute: async ({ step }: { step: string }) => {
        if (step === 'CLEANUP_VERIFY_CONNECTED_ADMIN') {
          return { rows: [{ current_user: 'postgres' }] };
        }
        if (step === 'CLEANUP_VERIFY_MARKER') return { rows: [] };
        return { rows: [] };
      },
    };

    await expect(
      cleanupMarkedBoundary(client, approval, output, {
        captureDiagnostic: true,
      }),
    ).rejects.toMatchObject({ stage: 'CLEANUP_INCOMPLETE' });

    expect(output.cleanup).toMatchObject({
      diagnostic: {
        checkpoint_id: 'CLEANUP_ASSERT_MARKER_BOUND',
        error_kind: 'ASSERTION',
        sqlstate: null,
        status: 'CAPTURED',
      },
      status: 'CLEANUP_INCOMPLETE',
    });
  });

  it.each([2, 3])(
    'only accepts the explicit SET and automatic administrator grants (catalog count %i)',
    async (totalGrants) => {
      const output = { ...evidence(), migrations: [] };
      const roles = Object.values(approval.roles);
      const inventory = expectedV09StagingCleanupInventory(approval, []);
      const readings: Record<string, unknown[]> = {
        CLEANUP_VERIFY_CONNECTED_ADMIN: [{ current_user: 'postgres' }],
        CLEANUP_VERIFY_MARKER: [
          {
            ...output.marker,
            migration_owner: approval.roles.migration_owner,
            reader_role: approval.roles.reader,
            worker_role: approval.roles.worker,
            acknowledgement_state: 'COMMITTED',
          },
        ],
        CLEANUP_VERIFY_SCHEMA_OWNERSHIP: [
          {
            schema_owner: approval.roles.migration_owner,
            all_objects_owned: true,
          },
        ],
        CLEANUP_VERIFY_EXACT_ALLOWLIST: inventory.map((entry: string) => {
          const [kind, name, detail, owner] = entry.split('|');
          return { kind, name, detail, owner };
        }),
        CLEANUP_VERIFY_EXACT_ROLE_ATTRIBUTES: roles.map((rolname) => ({
          rolname,
          rolcanlogin: false,
          rolsuper: false,
          rolcreaterole: false,
          rolcreatedb: false,
          rolinherit: false,
          rolreplication: false,
          rolbypassrls: false,
        })),
        CLEANUP_VERIFY_EXACT_ROLE_MEMBERSHIPS: roles.map((role_name) => ({
          role_name,
          member_name: 'postgres',
          member_is_superuser: false,
          total_grants: totalGrants,
          explicit_set_grants: 1,
          automatic_admin_grants: 1,
        })),
        CLEANUP_VERIFY_NO_EXTERNAL_DEPENDENTS: [{ dependent_count: 1 }],
      };
      await expect(
        cleanupMarkedBoundary(
          {
            execute: async ({ step }: { step: string }) => ({
              rows: readings[step] ?? [],
            }),
          },
          approval,
          output,
          { captureDiagnostic: true },
        ),
      ).rejects.toMatchObject({ stage: 'CLEANUP_INCOMPLETE' });
      expect(output.cleanup).toMatchObject({
        diagnostic: {
          checkpoint_id:
            totalGrants === 2
              ? 'CLEANUP_ASSERT_NO_EXTERNAL_DEPENDENTS'
              : 'CLEANUP_ASSERT_EXACT_ROLE_MEMBERSHIPS',
        },
      });
    },
  );
});
