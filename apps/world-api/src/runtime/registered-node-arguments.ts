/** Explicit operator choices. Resident requires a separate host binding. No caller supplies a water amount,
 * entitlement, actor or clock; the registered publisher derives all of them. */
import { commandId } from '@econmind/core';
import { launchDecisionTime } from './registered-node-launch-check.js';

export type RegisteredNodeAction =
  | Readonly<{ kind: 'HTTP' }>
  | Readonly<{ kind: 'PREOPEN_RESIDENT' }>
  | Readonly<{ kind: 'CONSUME_RESIDENT' }>
  | Readonly<{ kind: 'ISOLATED_RENT_RECOVERY' }>
  | Readonly<{ kind: 'PUBLISH_LAUNCH_CHECK' }>
  | Readonly<{
      kind: 'VERIFY_LAUNCH_DECISION';
      pin: Readonly<{ evidenceSha256: string; checkedAt: string }>;
    }>
  | Readonly<{
      kind: 'CONSUME';
      maxSteps: number;
      keepReadsOnFailure?: true;
    }>
  | Readonly<{ kind: 'RECOVER_PUBLICATION'; commandId: string }>
  | Readonly<{
      kind: 'PUBLISH_WATER_GRANT';
      scope: Readonly<{
        countryId: string;
        facilityId: string;
        runId: string;
      }>;
    }>;

export function parseRegisteredNodeArguments(
  args: readonly string[],
): Readonly<{
  configurationPath: string;
  action: RegisteredNodeAction;
}> {
  const configurationPath = args[0];
  if (!configurationPath?.startsWith('/'))
    throw Error('ABSOLUTE_NODE_CONFIGURATION_PATH_REQUIRED');
  if (args.length === 1) return { configurationPath, action: { kind: 'HTTP' } };
  if (args.length === 2 && args[1] === '--preopen-resident')
    return { configurationPath, action: { kind: 'PREOPEN_RESIDENT' } };
  if (args.length === 2 && args[1] === '--consume-resident')
    return { configurationPath, action: { kind: 'CONSUME_RESIDENT' } };
  if (args.length === 2 && args[1] === '--publish-launch-check')
    return { configurationPath, action: { kind: 'PUBLISH_LAUNCH_CHECK' } };
  if (
    args.length === 4 &&
    args[1] === '--verify-launch-decision' &&
    /^[a-f0-9]{64}$/u.test(args[2]!) &&
    !/^0+$/u.test(args[2]!) &&
    launchDecisionTime(args[3]) !== null
  )
    return {
      configurationPath,
      action: {
        kind: 'VERIFY_LAUNCH_DECISION',
        pin: { evidenceSha256: args[2]!, checkedAt: args[3]! },
      },
    };
  if (args.length === 2 && args[1] === '--isolated-rent-recovery')
    return { configurationPath, action: { kind: 'ISOLATED_RENT_RECOVERY' } };
  if (args.length === 3 && args[1] === '--recover-publication')
    return {
      configurationPath,
      action: { kind: 'RECOVER_PUBLICATION', commandId: commandId(args[2]!) },
    };
  if (
    args.length === 3 &&
    (args[1] === '--consume' || args[1] === '--consume-while-serving') &&
    /^[1-9][0-9]{0,3}$/u.test(args[2]!) &&
    Number(args[2]) <= 1000
  )
    return {
      configurationPath,
      action: {
        kind: 'CONSUME',
        maxSteps: Number(args[2]),
        ...(args[1] === '--consume-while-serving'
          ? { keepReadsOnFailure: true }
          : {}),
      },
    };
  if (
    args.length === 5 &&
    args[1] === '--publish-water-grant' &&
    /^COUNTRY_(0[1-9]|[1-6][0-9]|70)$/u.test(args[2]!) &&
    /^[A-Z][A-Z0-9_-]{0,255}$/u.test(args[3]!) &&
    /^[A-Z][A-Z0-9_-]{0,255}$/u.test(args[4]!)
  )
    return {
      configurationPath,
      action: {
        kind: 'PUBLISH_WATER_GRANT',
        scope: {
          countryId: args[2]!,
          facilityId: args[3]!,
          runId: args[4]!,
        },
      },
    };
  throw Error('EXPLICIT_REGISTERED_NODE_ACTION_REQUIRED');
}
