// Fixed non-sensitive diagnostics for isolated official check failures.
// Do not print raw checks, stack traces, payloads, values, command arguments,
// user messages, or arbitrary file names. Only known stage labels, tracked
// repository code paths, numeric compiler codes, and boolean failure classes.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
const stages = new Map([
  ['eslint .', 'lint'],
  ['prettier --check .', 'format:check'],
  [
    'pnpm --filter @econmind/core build && pnpm --filter @econmind/world-worker build && pnpm -r --if-present typecheck',
    'typecheck',
  ],
  ['vitest run', 'test'],
  [
    'node scripts/check-world-v2-official-edge-bundle.mjs && vitest run tests/world-api/official-edge-read.test.ts tests/world-api/official-source-snapshot.test.ts',
    'test:world-v2-official-edge',
  ],
  [
    'vitest run tests/architecture/boundaries.test.ts tests/architecture/foundation-gates.test.ts tests/architecture/foundation-ci-gate.test.ts && node scripts/check-authoritative-patterns.mjs && node scripts/check-boundaries.mjs',
    'test:boundaries',
  ],
  ['ECONMIND_ENV=local node scripts/assert-safe-environment.mjs', 'env:check'],
  [
    'node scripts/test-balanced-country-candidate-release.mjs && node scripts/verify-world-data-selection.mjs',
    'test:balanced-candidate',
  ],
  [
    'node scripts/sync-official-ui-country-data.mjs --check && node scripts/verify-authoritative-ui-publication.mjs',
    'test:authoritative-ui',
  ],
]);
const stageLabels = new Set([
  ...stages.values(),
  'migration:validate',
  'migration:rehearse',
  'foundation:policy',
  'secrets:check',
  'build',
]);
const safePath =
  /^(?:(?:apps|packages|tests|scripts|tools|database)\/[A-Za-z0-9_./-]+\.(?:[cm]?js|[cm]?ts|tsx|jsx|sql|json)|\.github\/workflows\/[A-Za-z0-9_.-]+\.yml)$/u;
function clean(line) {
  return line
    .replace(
      new RegExp(String.fromCharCode(27) + '\\[[0-9;]*[A-Za-z]', 'gu'),
      '',
    )
    .trim();
}
export async function summarizeOfficialCheckLines(lines, trackedPaths) {
  const tracked = new Set(trackedPaths.filter((p) => safePath.test(p)));
  let lastStage = 'unknown';
  const visited = new Set(),
    failures = new Set(),
    compilerCodes = new Set();
  const addPath = (p) => {
    if (tracked.has(p) && failures.size < 20) failures.add(p);
  };
  let lintPath = null;
  for await (const raw of lines) {
    const line = clean(raw);
    // Restrict recognition to exact known commands/package lifecycle labels.
    const command = /^(?:\$\s+|>\s+)(.+)$/u.exec(line)?.[1];
    if (command && stages.has(command)) {
      lastStage = stages.get(command);
      visited.add(lastStage);
    } else {
      const label = /^>\s+[^\s@]+(?:@[^\s]+)?\s+([a-z][a-z:-]+)(?:\s|$)/u.exec(
        line,
      )?.[1];
      if (label && stageLabels.has(label)) {
        lastStage = label;
        visited.add(label);
      }
    }
    if (lastStage === 'lint') {
      // ESLint's stylish formatter prints an absolute filename on its
      // own line, followed by line:column diagnostics. Retain only a
      // unique exact tracked suffix; never print the absolute path.
      if (line.startsWith('/') && !/\s/u.test(line)) {
        const matching = [...tracked].filter((p) => line.endsWith('/' + p));
        lintPath = matching.length === 1 ? matching[0] : null;
      } else if (lintPath && /^\d+:\d+\s+error\s/u.test(line)) {
        addPath(lintPath);
      } else if (line === '') {
        lintPath = null;
      }
    } else {
      lintPath = null;
    }
    const failed =
      /^(?:FAIL|[×✗❯])\s+([^\s]+\.test\.[cm]?[jt]sx?)(?:\s|$)/u.exec(line)?.[1];
    if (failed) addPath(failed);
    const warn = /^\[warn\]\s+([^\s]+)$/u.exec(line)?.[1];
    if (warn) addPath(warn);
    const compiler = /^([^\s(]+)\(\d+,\d+\):\s+error\s+(TS\d{3,5}):/u.exec(
      line,
    );
    if (compiler && tracked.has(compiler[1])) {
      addPath(compiler[1]);
      if (compilerCodes.size < 12) compilerCodes.add(compiler[2]);
    }
  }
  return {
    lastStage,
    visited: [...visited],
    failedPublicCodePaths: [...failures].sort(),
    compilerCodes: [...compilerCodes].sort(),
  };
}
async function main() {
  if (process.argv.length !== 3) throw Error('diagnostic input required');
  const tracked = execFileSync('git', ['ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  }).split('\0');
  const lines = createInterface({
    input: createReadStream(process.argv[2]),
    crlfDelay: Infinity,
  });
  const summary = await summarizeOfficialCheckLines(lines, tracked);
  console.log('SAFE_OFFICIAL_CHECK_DIAGNOSTIC ' + JSON.stringify(summary));
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  main().catch(() => {
    console.log('SAFE_OFFICIAL_CHECK_DIAGNOSTIC_UNAVAILABLE');
    process.exitCode = 1;
  });
}
