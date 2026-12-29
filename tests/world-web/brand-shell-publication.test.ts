import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  deriveBrandPage,
  publishBrandShell,
  verifyBrandRecord,
  verifyDerivedBrandPage,
  verifyBrandSourceDelta,
  verifyBrandAdaptedSource,
  brandSourceDeltaSha256,
  brandRecordSha256,
  countryRecordSha256,
  sha256,
} from '../../scripts/publish-brand-shell.mjs';

const recordPath = 'docs/reports/brand-shell-20261010/SOURCE.json';
const recordBytes = await readFile(recordPath);
const record = verifyBrandRecord(recordBytes);
const countryRecordPath = 'docs/reports/country-context-20261010/SOURCE.json';
const countryRecord = JSON.parse(await readFile(countryRecordPath, 'utf8'));
const deltaRecordPath =
  'docs/reports/WORLD_COUNTRY_TERRAIN_DEMAND/BRAND_SOURCE_DELTA.json';
const drawerExitDeltaRecordPath =
  'docs/reports/WORLD_ATLAS_DRAWER_EXIT/BRAND_SOURCE_DELTA.json';
const zoomSearchDeltaRecordPath =
  'docs/reports/WORLD_ATLAS_ZOOM_SEARCH/BRAND_SOURCE_DELTA.json';
const keyboardFocusDeltaRecordPath =
  'docs/reports/WORLD_ATLAS_KEYBOARD_FOCUS/BRAND_SOURCE_DELTA.json';
const countryLayoutDeltaRecordPath =
  'docs/reports/WORLD_ATLAS_COUNTRY_LAYOUT/BRAND_SOURCE_DELTA.json';
const sceneLoadingDeltaRecordPath =
  'docs/reports/WORLD_PUBLIC_SCENE_LOADING/BRAND_SOURCE_DELTA.json';
const imageLoadingDeltaRecordPath =
  'docs/reports/WORLD_IMAGE_LOADING_V2/BRAND_SOURCE_DELTA.json';
const mapPreviewDeltaRecordPath =
  'docs/reports/WORLD_MAP_PREVIEW_ASSETS/BRAND_SOURCE_DELTA.json';
const countryHomeDeltaRecordPath =
  'docs/reports/COUNTRY_HOME_MAP_20261129/BRAND_SOURCE_DELTA.json';
const previousDeltaRecordPath =
  'docs/reports/G_SCENE_LAKE_REPAIR_20261018/BRAND_SOURCE_DELTA_V2.json';
const originalDeltaRecordPath =
  'docs/reports/G_SCENE_LAKE_REPAIR_20261018/BRAND_SOURCE_DELTA.json';
const deltaBytes = await readFile(deltaRecordPath);
const owned: string[] = [];
afterEach(async () => {
  await Promise.all(
    owned.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});
async function fixture() {
  const root = await mkdtemp(path.join(tmpdir(), 'econmind-brand-test-'));
  owned.push(root);
  async function copy(from: string, to = from) {
    const destination = path.join(root, to);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, await readFile(from));
  }
  await copy(recordPath);
  await copy(countryRecordPath);
  await copy(deltaRecordPath);
  await copy(drawerExitDeltaRecordPath);
  await copy(zoomSearchDeltaRecordPath);
  await copy(keyboardFocusDeltaRecordPath);
  await copy(countryLayoutDeltaRecordPath);
  await copy(sceneLoadingDeltaRecordPath);
  await copy(imageLoadingDeltaRecordPath);
  await copy(mapPreviewDeltaRecordPath);
  await copy(previousDeltaRecordPath);
  await copy(countryHomeDeltaRecordPath);
  await copy(originalDeltaRecordPath);
  for (const file of [
    ...countryRecord.immutableInputs,
    ...countryRecord.adaptedSources,
  ])
    await copy(file.path);
  for (const file of record.adaptedSources) await copy(file.path);
  for (const page of record.immutablePageInputs) {
    await copy(`apps/world-web/public/${page.path}`);
    await copy(
      `apps/world-web/public/${page.path}`,
      `apps/world-web/dist/${page.path}`,
    );
  }
  await writeFile(
    path.join(root, 'apps/world-web/dist/brand-shell.js'),
    'export {};',
  );
  return root;
}

describe('pinned public brand shell derivation', () => {
  it('binds only exact fixed source postimages and retains the pinned historical records', async () => {
    const proof = verifyBrandSourceDelta(deltaBytes);
    const delta = JSON.parse(deltaBytes.toString('utf8'));
    const previous = JSON.parse(
      await readFile(previousDeltaRecordPath, 'utf8'),
    );
    const countryHomeBytes = await readFile(countryHomeDeltaRecordPath);
    const countryHomeDelta = JSON.parse(countryHomeBytes.toString('utf8'));
    expect(countryHomeDelta.rows.slice(0, -1)).toEqual(previous.rows);
    expect(countryHomeDelta.rows.at(-1).path).toBe(
      'apps/world-web/public/country-home-surroundings.js',
    );
    expect(sha256(await readFile(originalDeltaRecordPath))).toBe(
      previous.previousDeltaRecordSha256,
    );
    expect(sha256(await readFile(previousDeltaRecordPath))).toBe(
      countryHomeDelta.previousDeltaRecordSha256,
    );
    const mapPreviewBytes = await readFile(mapPreviewDeltaRecordPath);
    const mapPreviewDelta = JSON.parse(mapPreviewBytes.toString('utf8'));
    expect(sha256(countryHomeBytes)).toBe(
      mapPreviewDelta.previousDeltaRecordSha256,
    );
    const imageLoadingBytes = await readFile(imageLoadingDeltaRecordPath);
    const imageLoadingDelta = JSON.parse(imageLoadingBytes.toString('utf8'));
    expect(sha256(mapPreviewBytes)).toBe(
      imageLoadingDelta.previousDeltaRecordSha256,
    );
    const sceneLoadingBytes = await readFile(sceneLoadingDeltaRecordPath);
    const sceneLoadingDelta = JSON.parse(sceneLoadingBytes.toString('utf8'));
    expect(sha256(imageLoadingBytes)).toBe(
      sceneLoadingDelta.previousDeltaRecordSha256,
    );
    const countryLayoutBytes = await readFile(countryLayoutDeltaRecordPath);
    const countryLayoutDelta = JSON.parse(countryLayoutBytes.toString('utf8'));
    expect(sha256(sceneLoadingBytes)).toBe(
      countryLayoutDelta.previousDeltaRecordSha256,
    );
    const keyboardFocusBytes = await readFile(keyboardFocusDeltaRecordPath);
    const keyboardFocusDelta = JSON.parse(keyboardFocusBytes.toString('utf8'));
    expect(sha256(countryLayoutBytes)).toBe(
      keyboardFocusDelta.previousDeltaRecordSha256,
    );
    const zoomSearchBytes = await readFile(zoomSearchDeltaRecordPath);
    const zoomSearchDelta = JSON.parse(zoomSearchBytes.toString('utf8'));
    expect(sha256(keyboardFocusBytes)).toBe(
      zoomSearchDelta.previousDeltaRecordSha256,
    );
    const drawerExitBytes = await readFile(drawerExitDeltaRecordPath);
    const drawerExitDelta = JSON.parse(drawerExitBytes.toString('utf8'));
    expect(sha256(zoomSearchBytes)).toBe(
      drawerExitDelta.previousDeltaRecordSha256,
    );
    expect(sha256(drawerExitBytes)).toBe(delta.previousDeltaRecordSha256);
    expect(
      delta.rows
        .filter(
          (row, i) => row.after.sha256 !== drawerExitDelta.rows[i].after.sha256,
        )
        .map((row) => row.path),
    ).toEqual(['apps/world-web/public/country-home-surroundings.js']);
    expect(
      drawerExitDelta.rows
        .filter(
          (row, i) => row.after.sha256 !== zoomSearchDelta.rows[i].after.sha256,
        )
        .map((row) => row.path),
    ).toEqual(['apps/world-web/src/world-preview/PublicWorldPreview.tsx']);
    expect(
      zoomSearchDelta.rows
        .filter(
          (row, i) =>
            row.after.sha256 !== keyboardFocusDelta.rows[i].after.sha256,
        )
        .map((row) => row.path),
    ).toEqual(['apps/world-web/src/world-preview/PublicWorldPreview.tsx']);
    expect(
      keyboardFocusDelta.rows
        .filter(
          (row, i) =>
            row.after.sha256 !== countryLayoutDelta.rows[i].after.sha256,
        )
        .map((row) => row.path),
    ).toEqual([
      'apps/world-web/src/world-preview/PublicWorldPreview.tsx',
      'apps/world-web/src/world-preview/public-world-preview.css',
    ]);
    expect(
      countryLayoutDelta.rows
        .filter(
          (row, i) =>
            row.after.sha256 !== sceneLoadingDelta.rows[i].after.sha256,
        )
        .map((row) => row.path),
    ).toEqual([
      'apps/world-web/src/world-preview/PublicWorldPreview.tsx',
      'apps/world-web/src/world-preview/public-world-preview.css',
    ]);
    expect(
      sceneLoadingDelta.rows
        .filter(
          (row, i) =>
            row.after.sha256 !== imageLoadingDelta.rows[i].after.sha256,
        )
        .map((row) => row.path),
    ).toEqual(['apps/world-web/src/world-preview/PublicWorldMap.tsx']);
    const originalPins = (
      rows: { sourceRecord: string; path: string; before: unknown }[],
    ) =>
      rows.map(({ sourceRecord, path, before }) => ({
        sourceRecord,
        path,
        before,
      }));
    expect(originalPins(countryLayoutDelta.rows)).toEqual(
      originalPins(countryHomeDelta.rows),
    );
    expect(originalPins(keyboardFocusDelta.rows)).toEqual(
      originalPins(countryHomeDelta.rows),
    );
    expect(originalPins(zoomSearchDelta.rows)).toEqual(
      originalPins(countryHomeDelta.rows),
    );
    expect(originalPins(drawerExitDelta.rows)).toEqual(
      originalPins(countryHomeDelta.rows),
    );
    expect(originalPins(delta.rows)).toEqual(
      originalPins(countryHomeDelta.rows),
    );
    const changedPostimages = imageLoadingDelta.rows
      .filter(
        (row, i) => row.after.sha256 !== mapPreviewDelta.rows[i].after.sha256,
      )
      .map((row) => row.path);
    expect(changedPostimages).toEqual([
      'apps/world-web/package.json',
      'apps/world-web/src/map-explorer/WorldExplorer.tsx',
      'apps/world-web/public/country-home-surroundings.js',
    ]);
    expect(sha256(recordBytes)).toBe(brandRecordSha256);
    expect(sha256(await readFile(countryRecordPath))).toBe(countryRecordSha256);
    const unchanged = record.adaptedSources.find(
      (f) => !delta.rows.some((r) => r.path === f.path),
    );
    expect(() =>
      verifyBrandAdaptedSource(
        readFileSync(unchanged.path),
        unchanged,
        recordPath,
        proof,
      ),
    ).not.toThrow();
    expect(() =>
      verifyBrandSourceDelta(Buffer.concat([deltaBytes, Buffer.from(' ')])),
    ).toThrow('BRAND_SOURCE_DELTA_RECORD_HASH_MISMATCH');
    for (const row of delta.rows) {
      const source = row.sourceRecord === recordPath ? record : countryRecord;
      const file = source.adaptedSources.find((r) => r.path === row.path);
      const bytes = await readFile(row.path);
      expect(() =>
        verifyBrandAdaptedSource(bytes, file, row.sourceRecord, proof),
      ).not.toThrow();
      expect(() =>
        verifyBrandAdaptedSource(
          Buffer.concat([bytes, Buffer.from(' ')]),
          file,
          row.sourceRecord,
          proof,
        ),
      ).toThrow('SOURCE_HASH_MISMATCH');
      expect(() =>
        verifyBrandAdaptedSource(bytes, file, row.sourceRecord, {}),
      ).toThrow('BRAND_SOURCE_DELTA_PROOF_REQUIRED');
      expect(() =>
        verifyBrandAdaptedSource(
          bytes,
          { ...file, sha256: '0'.repeat(64) },
          row.sourceRecord,
          proof,
        ),
      ).toThrow('BRAND_SOURCE_DELTA_HISTORY_MISMATCH');
      expect(() =>
        verifyBrandAdaptedSource(
          bytes,
          { ...file, path: 'unselected.ts' },
          row.sourceRecord,
          proof,
        ),
      ).toThrow('SOURCE_HASH_MISMATCH');
    }
  });
  it('reconstructs each exact selected HTML source and rejects extra content', async () => {
    for (const page of record.immutablePageInputs) {
      const original = await readFile(`apps/world-web/public/${page.path}`);
      const output = deriveBrandPage(page.path, original, record);
      expect(output.toString()).toContain('data-econmind-brand-mount');
      expect(() =>
        verifyDerivedBrandPage(page.path, original, output, record),
      ).not.toThrow();
      expect(() =>
        verifyDerivedBrandPage(
          page.path,
          original,
          Buffer.concat([output, Buffer.from('<script>void 0</script>')]),
          record,
        ),
      ).toThrow('BRAND_DERIVED_PAGE_HASH_MISMATCH');
      expect(() =>
        deriveBrandPage(
          page.path,
          Buffer.concat([original, Buffer.from(' ')]),
          record,
        ),
      ).toThrow('BRAND_PAGE_INPUT_HASH_MISMATCH');
    }
    expect(() =>
      deriveBrandPage('unselected.html', Buffer.from(''), record),
    ).toThrow('BRAND_PAGE_NOT_SELECTED');
    expect(() =>
      verifyBrandRecord(Buffer.concat([recordBytes, Buffer.from(' ')])),
    ).toThrow('BRAND_SOURCE_RECORD_HASH_MISMATCH');
  });
  it('publishes all selected mounts with traceable compiled-entry and page hashes', async () => {
    const root = await fixture();
    expect(await publishBrandShell(root)).toMatchObject({
      status: 'PASS',
      pages: record.immutablePageInputs.length,
      sourceArchivesChanged: false,
    });
    const evidence = JSON.parse(
      await readFile(
        path.join(root, 'apps/world-web/dist/brand-shell-provenance.json'),
        'utf8',
      ),
    );
    expect(evidence.sourceCommit).toBe(record.sourceCommit);
    expect(evidence.sourceDeltaRecordSha256).toBe(brandSourceDeltaSha256);
    expect(evidence.previousSourceDeltaRecordSha256).toBe(
      sha256(await readFile(drawerExitDeltaRecordPath)),
    );
    expect(evidence.entry.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(evidence.pages).toHaveLength(record.immutablePageInputs.length);
    for (const page of record.immutablePageInputs) {
      const original = await readFile(
        path.join(root, 'apps/world-web/public', page.path),
      );
      const output = await readFile(
        path.join(root, 'apps/world-web/dist', page.path),
      );
      verifyDerivedBrandPage(page.path, original, output, record);
    }
  });
  it.each([
    'asset',
    'second-page',
    'map-source',
    'map-record',
    'delta-record',
    'map-preview-delta-record',
    'previous-delta-record',
    'country-home-delta-record',
    'original-delta-record',
  ] as const)(
    'fails before writing either page when the %s input differs',
    async (kind) => {
      const root = await fixture();
      const first = path.join(
        root,
        'apps/world-web/dist',
        record.immutablePageInputs[0].path,
      );
      const before = await readFile(first);
      const changed =
        kind === 'asset'
          ? record.adaptedSources[0].path
          : kind === 'map-source'
            ? countryRecord.immutableInputs[0].path
            : kind === 'map-record'
              ? countryRecordPath
              : kind === 'delta-record'
                ? deltaRecordPath
                : kind === 'map-preview-delta-record'
                  ? mapPreviewDeltaRecordPath
                  : kind === 'country-home-delta-record'
                    ? countryHomeDeltaRecordPath
                    : kind === 'previous-delta-record'
                      ? previousDeltaRecordPath
                      : kind === 'original-delta-record'
                        ? originalDeltaRecordPath
                        : `apps/world-web/dist/${record.immutablePageInputs[1].path}`;
      await writeFile(path.join(root, changed), 'changed');
      await expect(publishBrandShell(root)).rejects.toThrow(
        kind === 'asset'
          ? 'BRAND_ADAPTED_SOURCE_HASH_MISMATCH'
          : kind === 'map-source'
            ? 'COUNTRY_CONTEXT_SOURCE_HASH_MISMATCH'
            : kind === 'map-record'
              ? 'COUNTRY_CONTEXT_RECORD_HASH_MISMATCH'
              : kind === 'delta-record'
                ? 'BRAND_SOURCE_DELTA_RECORD_HASH_MISMATCH'
                : kind === 'map-preview-delta-record'
                  ? 'BRAND_MAP_PREVIEW_SOURCE_DELTA_HASH_MISMATCH'
                  : kind === 'country-home-delta-record'
                    ? 'BRAND_COUNTRY_HOME_SOURCE_DELTA_HASH_MISMATCH'
                    : kind === 'previous-delta-record'
                      ? 'BRAND_PREVIOUS_SOURCE_DELTA_HASH_MISMATCH'
                      : kind === 'original-delta-record'
                        ? 'BRAND_ORIGINAL_SOURCE_DELTA_HASH_MISMATCH'
                        : 'BRAND_BUILD_INPUT_NOT_SOURCE',
      );
      expect(await readFile(first)).toEqual(before);
    },
  );
});
