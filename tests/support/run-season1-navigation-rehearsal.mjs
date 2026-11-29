import { spawnSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.version !== 'v24.20.0') throw new Error('NODE_24_20_0_REQUIRED');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const compiler =
  process.env.SEASON1_REHEARSAL_TYPESCRIPT_PATH ??
  resolve(root, 'node_modules/typescript/bin/tsc');
if (!existsSync(compiler))
  throw new Error('REVIEWED_TYPESCRIPT_6_0_3_REQUIRED');
const version = spawnSync(process.execPath, [compiler, '--version'], {
  encoding: 'utf8',
});
if (version.status !== 0 || version.stdout.trim() !== 'Version 6.0.3')
  throw new Error('TYPESCRIPT_6_0_3_REQUIRED');
const build = mkdtempSync(resolve(tmpdir(), 'season1-navigation-rehearsal-'));
writeFileSync(resolve(build, 'package.json'), '{"type":"module"}\n');
const compiled = spawnSync(
  process.execPath,
  [
    compiler,
    '--strict',
    '--skipLibCheck',
    '--target',
    'ES2022',
    '--module',
    'NodeNext',
    '--types',
    'node',
    '--typeRoots',
    resolve(dirname(compiler), '../../@types'),
    '--rootDir',
    '.',
    '--outDir',
    build,
    'apps/world-api/src/integration/season1-confirmed-country-route.ts',
    'apps/world-api/src/integration/supabase-jwks-signature-verifier.ts',
    'apps/world-api/src/integration/season1-lobby-supabase-reader.ts',
    'apps/world-api/src/integration/season1-confirmed-manifest-source.ts',
    'apps/world-api/src/integration/season1-country-navigation-rpc-source.ts',
    'apps/world-web/src/season1-entry/confirmed-country-client.ts',
  ],
  { cwd: root, stdio: 'inherit' },
);
if (compiled.status !== 0) {
  rmSync(build, { recursive: true, force: true });
  process.exit(compiled.status ?? 1);
}
const serve = process.argv.includes('--serve');
const command = serve
  ? ['tests/support/season1-navigation-rehearsal.mjs', '--serve']
  : [
      '--test',
      'tests/world-api/season1-confirmed-country-navigation-native.test.mjs',
      'tests/world-api/season1-navigation-integration-native.test.mjs',
      'tests/world-api/season1-my-team-current-contract-native.test.mjs',
      'tests/world-api/season1-allocation-plan-native.test.mjs',
      'tests/world-api/season1-registration-batch-native.test.mjs',
    ];
const child = spawn(process.execPath, command, {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, SEASON1_REHEARSAL_BUILD_ROOT: build },
});
const stop = () => child.kill('SIGTERM');
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
child.once('exit', (code) => {
  rmSync(build, { recursive: true, force: true });
  process.exit(code ?? 1);
});
