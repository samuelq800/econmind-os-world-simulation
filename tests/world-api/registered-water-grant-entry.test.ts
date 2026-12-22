/** CLI wiring only. These controlled service responses are not evidence of
 * source publication, a native GRANT commit, water delivery or wages paid. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseRegisteredNodeArguments } from '../../apps/world-api/src/runtime/registered-node-arguments.js';

const ports = vi.hoisted(() => ({ start: vi.fn(), consume: vi.fn() }));
vi.mock('../../apps/world-api/src/runtime/registered-node-service.js', () => ({
  startConfiguredRegisteredNodeService: ports.start,
}));
vi.mock(
  '../../apps/world-api/src/runtime/registered-consumer-runner.js',
  () => ({
    runRegisteredConsumer: ports.consume,
  }),
);

const scope = {
  countryId: 'COUNTRY_10',
  facilityId: 'OPEN-10-REFINED_FUEL',
  runId: 'RUN_EXISTING_10',
};
const args = [
  '/run/econmind/node.json',
  '--publish-water-grant',
  scope.countryId,
  scope.facilityId,
  scope.runId,
];
const command = {
  commandId: 'COMMAND_INDUSTRY_WATER_GRANT_' + 'A'.repeat(64),
  fingerprint: 'sha256:' + 'b'.repeat(64),
  countryId: scope.countryId,
};
const savedArgv = process.argv;
const savedExitCode = process.exitCode;
let signals: Map<'SIGINT' | 'SIGTERM', NodeJS.SignalsListener[]>;
beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  signals = new Map(
    (['SIGINT', 'SIGTERM'] as const).map((name) => [
      name,
      process.listeners(name),
    ]),
  );
  process.exitCode = undefined;
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  for (const [name, previous] of signals)
    for (const listener of process.listeners(name))
      if (!previous.includes(listener)) process.removeListener(name, listener);
  process.argv = savedArgv;
  process.exitCode = savedExitCode;
  vi.restoreAllMocks();
});
async function main(argv = args) {
  process.argv = ['node', 'registered-main.js', ...argv];
  await import('../../apps/world-api/src/registered-main.js');
}
function service() {
  const result = {
    worldId: 'WORLD_CONTROLLED_ENTRY_TEST',
    port: 1234,
    publishIndustryWaterGrant: vi.fn(async () => ({
      status: 'QUEUED' as 'QUEUED' | 'FINAL',
      command,
    })),
    retryDerivedPublication: vi.fn(async () => ({
      status: 'PUBLISHED' as 'PUBLISHED' | 'UNAVAILABLE',
      commandId: 'CMD_EXISTING_FINAL',
    })),
    shutdown: vi.fn(async () => undefined),
    consumer: { consumeOnce: vi.fn() },
  };
  ports.start.mockResolvedValue(result);
  return result;
}

describe('explicit registered water grant entry', () => {
  it('preserves HTTP and finite consumer choices, with an independent exact water scope', () => {
    expect(parseRegisteredNodeArguments(args)).toEqual({
      configurationPath: args[0],
      action: { kind: 'PUBLISH_WATER_GRANT', scope },
    });
    expect(parseRegisteredNodeArguments([args[0]!]).action).toEqual({
      kind: 'HTTP',
    });
    expect(
      parseRegisteredNodeArguments([args[0]!, '--consume', '1000']).action,
    ).toEqual({ kind: 'CONSUME', maxSteps: 1000 });
    expect(
      parseRegisteredNodeArguments([args[0]!, '--consume-while-serving', '2'])
        .action,
    ).toEqual({ kind: 'CONSUME', maxSteps: 2, keepReadsOnFailure: true });
    expect(
      parseRegisteredNodeArguments([
        args[0]!,
        '--recover-publication',
        'CMD_EXISTING_FINAL',
      ]).action,
    ).toEqual({ kind: 'RECOVER_PUBLICATION', commandId: 'CMD_EXISTING_FINAL' });
  });
  it.each([
    args.slice(0, -1),
    [...args, '--consume', '1'],
    [...args, '--quota', '100'],
    [...args, '--sim-time', '0'],
    [args[0]!, args[1]!, 'COUNTRY_71', args[3]!, args[4]!],
    [args[0]!, args[1]!, args[2]!, '', args[4]!],
    [args[0]!, '--consume', '1001'],
    [args[0]!, '--consume-while-serving'],
    [args[0]!, '--consume-while-serving', '0'],
    [args[0]!, '--consume-while-serving', '1001'],
    [args[0]!, '--consume-while-serving', '1', '--consume', '1'],
    [args[0]!, '--isolated-rent-recovery', '--consume', '1'],
    [args[0]!, '--isolated-rent-recovery', 'CMD_CALLER_SELECTED'],
    ['relative.json', ...args.slice(1)],
    [args[0]!, '--recover-publication', ''],
    [args[0]!, '--recover-publication', 'not a command'],
    [args[0]!, '--recover-publication', 'CMD_EXISTING_FINAL', '--consume', '1'],
  ])(
    'rejects malformed or conflicting arguments before opening connections: %j',
    async (...bad) => {
      await main(bad);
      expect(ports.start).not.toHaveBeenCalled();
      expect(ports.consume).not.toHaveBeenCalled();
      expect(process.exitCode).toBe(1);
    },
  );
  it.each(['production', 'ci'])(
    'keeps isolated rent recovery opt-in and rejects unsafe mode before starting HTTP in %s',
    async (environment) => {
      vi.stubEnv('ECONMIND_ENV', environment);
      vi.stubEnv(
        'ECONMIND_ISOLATED_RENT_RECOVERY',
        environment === 'ci' ? '0' : '1',
      );
      try {
        await main([args[0]!, '--isolated-rent-recovery']);
        expect(process.exitCode).toBe(1);
        expect(console.error).toHaveBeenCalledWith(
          JSON.stringify({
            event: 'REGISTERED_NODE_STARTUP_FAILED',
            code: 'EXPLICIT_ISOLATED_RENT_RECOVERY_REQUIRED',
          }),
        );
        expect(ports.start).not.toHaveBeenCalled();
        expect(ports.consume).not.toHaveBeenCalled();
      } finally {
        vi.unstubAllEnvs();
      }
    },
  );
  it('publishes exactly once, reports QUEUED without claiming a right, and drains without consuming', async () => {
    const s = service();
    await main();
    expect(s.publishIndustryWaterGrant).toHaveBeenCalledExactlyOnceWith(scope);
    expect(ports.consume).not.toHaveBeenCalled();
    expect(s.consumer.consumeOnce).not.toHaveBeenCalled();
    expect(s.shutdown).toHaveBeenCalledTimes(1);
    expect(console.log).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'REGISTERED_WATER_GRANT_PUBLICATION',
        status: 'QUEUED',
        commandId: command.commandId,
        commandFingerprint: command.fingerprint,
        countryId: scope.countryId,
        consumerStarted: false,
        clockStarted: false,
      }),
    );
  });
  it('recovers derived pages for the exact existing command without issuing or consuming commands', async () => {
    const s = service();
    await main([args[0]!, '--recover-publication', 'CMD_EXISTING_FINAL']);
    expect(s.retryDerivedPublication).toHaveBeenCalledExactlyOnceWith(
      'CMD_EXISTING_FINAL',
    );
    expect(s.publishIndustryWaterGrant).not.toHaveBeenCalled();
    expect(ports.consume).not.toHaveBeenCalled();
    expect(s.consumer.consumeOnce).not.toHaveBeenCalled();
    expect(s.shutdown).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBeUndefined();
  });
  it('reports unavailable derived recovery as a failure without retrying or consuming', async () => {
    const s = service();
    s.retryDerivedPublication.mockResolvedValue({
      status: 'UNAVAILABLE',
      commandId: 'CMD_EXISTING_FINAL',
    });
    await main([args[0]!, '--recover-publication', 'CMD_EXISTING_FINAL']);
    expect(s.retryDerivedPublication).toHaveBeenCalledTimes(1);
    expect(ports.consume).not.toHaveBeenCalled();
    expect(s.shutdown).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBe(1);
  });
  it('stops an unknown derived recovery without exposing provider details or retrying', async () => {
    const s = service();
    s.retryDerivedPublication.mockRejectedValue(
      Error('connection lost: postgres://private-test-only'),
    );
    await main([args[0]!, '--recover-publication', 'CMD_EXISTING_FINAL']);
    expect(s.retryDerivedPublication).toHaveBeenCalledTimes(1);
    expect(s.publishIndustryWaterGrant).not.toHaveBeenCalled();
    expect(ports.consume).not.toHaveBeenCalled();
    expect(s.shutdown).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'REGISTERED_DERIVED_PUBLICATION_RECOVERY_STOPPED',
        code: 'DERIVED_PUBLICATION_REQUIRES_RETRY',
      }),
    );
    expect(process.exitCode).toBe(1);
  });
  it('passes an unchanged scope to existing publication recovery and preserves the original FINAL identity', async () => {
    const s = service();
    s.publishIndustryWaterGrant.mockResolvedValue({ status: 'FINAL', command });
    await main();
    vi.resetModules();
    await main();
    expect(s.publishIndustryWaterGrant.mock.calls).toEqual([[scope], [scope]]);
    expect(ports.consume).not.toHaveBeenCalled();
    const records = vi
      .mocked(console.log)
      .mock.calls.map(([value]) => JSON.parse(String(value)));
    const publications = records.filter(
      (v) => v.event === 'REGISTERED_WATER_GRANT_PUBLICATION',
    );
    expect(publications).toHaveLength(2);
    expect(publications[0]).toEqual(publications[1]);
    expect(publications[0]).toMatchObject({
      status: 'FINAL',
      commandId: command.commandId,
      commandFingerprint: command.fingerprint,
    });
  });
  it('stops after an unknown outcome without retrying or leaking provider detail', async () => {
    const s = service();
    s.publishIndustryWaterGrant.mockRejectedValue(
      Error('connection lost after COMMIT: postgres://private-test-only'),
    );
    await main();
    expect(s.publishIndustryWaterGrant).toHaveBeenCalledTimes(1);
    expect(ports.consume).not.toHaveBeenCalled();
    expect(s.shutdown).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(
      JSON.stringify({
        event: 'REGISTERED_WATER_GRANT_PUBLICATION_STOPPED',
        code: 'WATER_GRANT_PUBLICATION_REQUIRES_RECOVERY',
      }),
    );
    expect(process.exitCode).toBe(1);
  });
  it('keeps the listener and closes intake before reporting a failed opt-in batch', async () => {
    const s = service();
    let recoveryRequired: (() => boolean) | undefined;
    ports.start.mockImplementation(async (input) => {
      recoveryRequired = input.commandRecoveryRequired;
      expect(recoveryRequired?.()).toBe(false);
      return s;
    });
    ports.consume.mockRejectedValueOnce(Error('postgres://private-test-only'));
    await main([args[0]!, '--consume-while-serving', '2']);
    expect(recoveryRequired?.()).toBe(true);
    expect(s.shutdown).not.toHaveBeenCalled();
    expect(ports.consume).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ consumer: s.consumer, maxSteps: 2 }),
    );
    expect(console.error).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify({
        event: 'REGISTERED_NODE_CONSUMER_STOPPED',
        code: 'REGISTERED_CONSUMER_REQUIRES_RECOVERY',
        readServiceRetained: true,
        newCommandsPaused: true,
      }),
    );
    expect(process.exitCode).toBe(1);
  });
  it('keeps the original explicit consumer shutdown on failure', async () => {
    const s = service();
    ports.consume.mockRejectedValueOnce(
      Error('REGISTERED_CONSUMER_REQUIRES_RECOVERY'),
    );
    await main([args[0]!, '--consume', '2']);
    expect(ports.start.mock.calls[0]?.[0]).not.toHaveProperty(
      'commandRecoveryRequired',
    );
    expect(s.shutdown).toHaveBeenCalledTimes(1);
    expect(process.exitCode).toBe(1);
  });
  it('leaves default HTTP startup and explicit consumption behavior intact', async () => {
    const s = service();
    await main([args[0]!]);
    expect(s.publishIndustryWaterGrant).not.toHaveBeenCalled();
    expect(ports.consume).not.toHaveBeenCalled();
    vi.resetModules();
    await main([args[0]!, '--consume', '2']);
    expect(ports.consume).toHaveBeenCalledWith(
      expect.objectContaining({ consumer: s.consumer, maxSteps: 2 }),
    );
    expect(s.publishIndustryWaterGrant).not.toHaveBeenCalled();
  });
});
