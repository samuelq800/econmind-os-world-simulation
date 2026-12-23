/** Explicit no-authority HOLD entry. Use only the immutable audited host image.
 * Never used by the registered node or consumer and supplies no DB bindings. */
import { loadRegisteredNodeStartupArtifacts } from './runtime/registered-node-beneficial-rent-loader.js';
import { startApiRuntime } from './runtime.js';

const seedHash =
  '835f9ec096746e3bc8f8cd1a7235fc7a2af0daee06d4ceeedff1fdff99d0262f';
const expectedFingerprint =
  'sha256:cd6cd0825fd8b15c13dab28f030e2df24b804d5675e132ff77715a20ec67056a';
const worldId = 'WORLD_POSTWAR_GCU_OPENING_20261029_V1';

async function main() {
  if (
    process.argv.length !== 3 ||
    process.argv[2] !== '--h0-liveness-only' ||
    process.env.ECONMIND_ENV !== 'production' ||
    process.env.WORLD_H0_STANDBY !== '1'
  )
    throw Error('H0_EXPLICIT_ACTION_REQUIRED');
  // An operator accidentally reusing the resident's secret env file must fail closed.
  if (
    Object.keys(process.env).some((key) =>
      /^(WORLD_NODE_|SUPABASE_|PG(?:HOST|PORT|USER|PASSWORD|DATABASE|SERVICE|OPTIONS)|DATABASE_URL$)/u.test(
        key,
      ),
    )
  )
    throw Error('H0_STANDBY_FORBIDS_DATABASE_BINDINGS');
  const loaded = await loadRegisteredNodeStartupArtifacts({
    seedPath: '/run/econmind/standby/opening-seed.json',
    seedFileSha256: seedHash,
    worldId,
  });
  if (
    loaded.seed.fingerprint !== expectedFingerprint ||
    loaded.files[0]?.bytes !== 125315829
  )
    throw Error('H0_OFFICIAL_LOCAL_SEED_REQUIRED');
  const runtime = await startApiRuntime({
    environment: 'production',
    host: '0.0.0.0',
    port: 4101,
    shutdownGraceMs: 5000,
    h0LivenessOnly: true,
  });
  const stop = () => {
    void runtime.shutdown().catch(() => {
      process.exitCode = 1;
    });
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  console.log(
    JSON.stringify({
      event: 'H0_LIVENESS_ONLY_LISTENING',
      ready: false,
      seedFingerprint: expectedFingerprint,
    }),
  );
}
try {
  await main();
} catch (error) {
  console.error(
    'H0_STANDBY_START_FAILED',
    error instanceof Error ? error.name : 'Error',
  );
  process.exitCode = 1;
}
