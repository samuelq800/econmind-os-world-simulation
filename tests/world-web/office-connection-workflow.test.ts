import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  plan as catalogPlan,
  repositoryRoot,
} from '../../tools/office-connection/catalog.mjs';
import { summarizeInventory } from '../../tools/office-connection/run.mjs';
import { migrationSourceCommits } from '../../tools/office-connection/provenance.mjs';

describe('all-office connection workflow evidence boundary', () => {
  it('keeps the actual six-office denominator separate from live verification', () => {
    const matrix = catalogPlan();
    const summary = summarizeInventory(matrix);
    expect(summary.counts.offices).toBe(6);
    expect(summary.denominators.catalogRows).toBe(1404);
    expect(summary.denominators.pageCommandRows).toBe(148);
    expect(summary.denominators.countryOfficePairs).toBe(420);
    expect(summary.denominators.countryCatalogInstanceRows).toBe(98280);
    expect(
      summary.offices.every(
        (office: { formallyVerifiedRows: number }) =>
          office.formallyVerifiedRows === 0,
      ),
    ).toBe(true);
    expect(summary.allOfficeRuntimeReady).toBe(false);
    expect(summary.selectedSourceDatasets).toBe(34);
  });

  it('rejects omitted or duplicate offices rather than shrinking the denominator', () => {
    const matrix = catalogPlan();
    matrix.offices[1] = matrix.offices[0];
    expect(() => summarizeInventory(matrix)).toThrow(
      'OFFICE_DENOMINATOR_INVALID',
    );
  });

  it('rejects a row count that hides required connections', () => {
    const matrix = catalogPlan();
    matrix.rows.pop();
    expect(() => summarizeInventory(matrix)).toThrow('ROW_DENOMINATOR_INVALID');
  });

  it('does not convert a producer label or selected-source success into live proof', () => {
    const matrix = catalogPlan();
    const summary = summarizeInventory({ ...matrix, productionReady: true });
    expect(summary.allOfficeRuntimeReady).toBe(false);
    expect(
      summary.offices.every(
        (office: { formalRuntimeAcceptance: string }) =>
          office.formalRuntimeAcceptance === 'NOT_RUN',
      ),
    ).toBe(true);
  });

  it('makes the production gate fail without running network or services', () => {
    const result = spawnSync(
      process.execPath,
      ['tools/office-connection/run.mjs', '--check'],
      {
        cwd: repositoryRoot,
        encoding: 'utf8',
        timeout: 30_000,
      },
    );
    expect(result.status, result.stderr).toBe(2);
    const report = JSON.parse(result.stdout);
    expect(report.mode).toBe('OFFLINE_READ_ONLY_NO_RUNTIME_REQUESTS');
    expect(report.productionReady).toBe(false);
    expect(
      report.release.authoritativeSourceRequirements.financeBudget
        .missingRuntimeBinding.length,
    ).toBeGreaterThan(0);
    expect(report.release.authorization.implementationMayContinue).toBe(true);
    expect(report.worldStarted).toBe(false);
    expect(report.clockStarted).toBe(false);
  });
});

describe('immutable migration object preparation', () => {
  it('deduplicates the exact manifest sources without changing identities', () => {
    const commit = 'a'.repeat(40);
    expect(
      migrationSourceCommits({
        migrations: [
          { artifact_source_commit: commit },
          { artifact_source_commit: commit },
        ],
      }),
    ).toEqual([commit]);
  });
  it.each(['HEAD', '--all', 'a'.repeat(40) + ';touch /tmp/x', null])(
    'rejects nonimmutable or malformed fetch targets: %s',
    (commit) => {
      expect(() =>
        migrationSourceCommits({
          migrations: [{ artifact_source_commit: commit }],
        }),
      ).toThrow('MIGRATION_SOURCE_COMMIT_INVALID');
    },
  );
  it('rejects a missing manifest instead of reporting zero targets passed', () => {
    expect(() => migrationSourceCommits({ migrations: [] })).toThrow(
      'MIGRATION_MANIFEST_INVALID',
    );
  });
});

describe('registered image source selection', () => {
  const selector = join(
    repositoryRoot,
    'deploy/registered-node/select-ci-pair.sh',
  );
  let dir: string;
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim();
  const commit = () => {
    git('add', '.');
    git(
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=test@example.invalid',
      'commit',
      '-qm',
      'fixture',
      '--allow-empty',
    );
    return git('rev-parse', 'HEAD');
  };
  const os = 'a'.repeat(40);
  const tree = 'b'.repeat(40);
  let world: string;
  let head: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'image-pair-'));
    git('init', '-q');
    world = commit();
    mkdirSync(join(dir, 'deploy/registered-node'), { recursive: true });
    writeFileSync(
      join(dir, 'deploy/registered-node/ci-pair.txt'),
      `${world} ${os} ${tree}\n`,
    );
    head = commit();
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function select(overrides: Record<string, string> = {}) {
    return spawnSync('bash', [selector], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: 'samuelq800/econmind-os-world-simulation',
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_REF: 'refs/heads/main',
        GITHUB_SHA: head,
        REQUESTED_WORLD: world,
        REQUESTED_OS: os,
        ...overrides,
      },
    });
  }

  it('dispatches the reviewed source pair even when the workflow commit is newer', () => {
    const selected = select();
    expect(selected.status, selected.stderr).toBe(0);
    expect(selected.stdout).toBe(
      `world=${world}\ncompanion=${os}\nmigrations=${tree}\n`,
    );
  });
  it('tests the actual PR head separately from the paired build', () => {
    const pr = {
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_REF: 'refs/pull/1/merge',
      PR_HEAD: head,
      REQUESTED_WORLD: '',
      REQUESTED_OS: '',
    };
    expect(select(pr).stdout).toBe(
      `world=${head}\ncompanion=${os}\nmigrations=${tree}\n`,
    );
    expect(select({ ...pr, PR_HEAD: world }).status).not.toBe(0);
    expect(select({ ...pr, GITHUB_REF: 'refs/heads/main' }).status).not.toBe(0);
    expect(select({ ...pr, REQUESTED_OS: os }).status).not.toBe(0);
  });
  it.each([
    ['REQUESTED_OS', ''],
    ['REQUESTED_OS', 'main'],
    ['REQUESTED_OS', 'a'.repeat(39)],
    ['REQUESTED_OS', 'c'.repeat(40)],
    ['REQUESTED_WORLD', ''],
    ['REQUESTED_WORLD', 'HEAD'],
    ['REQUESTED_WORLD', 'c'.repeat(40)],
    ['GITHUB_REF', 'refs/tags/test'],
    ['GITHUB_REF', 'refs/heads/preview'],
    ['GITHUB_SHA', 'c'.repeat(40)],
    ['GITHUB_REPOSITORY', 'example/other'],
    ['GITHUB_EVENT_NAME', 'push'],
    ['GITHUB_EVENT_NAME', 'schedule'],
  ])(
    'rejects an unpaired %s=%s before emitting build outputs',
    (field, value) => {
      const result = select({ [field]: value });
      expect(result.status).toBe(1);
      expect(result.stdout).toBe('');
    },
  );
});
