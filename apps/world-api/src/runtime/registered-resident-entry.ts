/** Server-only composition seam. Only an already trusted host can bind the
 * control + its one fenced Worker before startup. CLI, HTTP and environment
 * never issue this authority. There is intentionally no v1 fallback. */
import { isAbsolute } from 'node:path';
import {
  createRegisteredResident,
  type RegisteredResidentInput,
  type RegisteredPreopenLease,
} from './registered-resident-consumer.js';

type Resident = ReturnType<typeof createRegisteredResident>;
type Turn = Parameters<Resident['run']>[0];
type Scope = Pick<
  RegisteredResidentInput,
  'worldId' | 'workerId' | 'registrationRef' | 'fencingToken'
>;
type Node = Scope &
  Pick<Turn, 'consumer' | 'ready'> & {
    readonly port: number;
    shutdown(): Promise<void>;
  };
type QueueCheck = RegisteredResidentInput['advanceAndStage'];
export interface RegisteredResidentHost {
  readonly configurationPath: string;
  readonly control: Omit<RegisteredResidentInput, 'advanceAndStage'>;
  /** Optional trusted renewal port. No CLI, configuration or v1 fallback. */
  readonly preopenLease?: RegisteredPreopenLease;
  /** Inspect committed scheduler state only. No staging, advancement or
   * settlement here. Unknown order, a gap or unbound due work stays held. */
  checkQueue(...args: Parameters<QueueCheck>): ReturnType<QueueCheck>;
  /** Intake must honour this gate. The Worker still checks the registration,
   * current control + lease inside its own claim and commit transactions. */
  open(input: {
    readonly signal: AbortSignal;
    readonly commandRecoveryRequired: () => boolean;
    readonly invalidate: () => void;
  }): Promise<Node>;
}

let binding: RegisteredResidentHost | undefined;
let started = false;

export function bindRegisteredResidentHost(host: RegisteredResidentHost) {
  if (binding || started || !isAbsolute(host.configurationPath))
    throw Error('REGISTERED_RESIDENT_BINDING_CONFLICT');
  binding = Object.freeze({
    ...host,
    control: Object.freeze({ ...host.control }),
  });
}

export async function runConfiguredRegisteredResident(
  configurationPath: string,
  signal: AbortSignal,
) {
  const host = binding;
  if (!host || host.configurationPath !== configurationPath || started)
    throw Error('REGISTERED_CONTINUOUS_HOST_REQUIRED');
  started = true;
  if (signal.aborted) return;
  const { control } = host;
  const resident = createRegisteredResident(
    {
      ...control,
      advanceAndStage: (observation, lease) =>
        host.checkQueue(observation, lease),
    },
    host.preopenLease,
  );
  const service = await host.open({
    signal,
    commandRecoveryRequired: () =>
      signal.aborted || resident.commandRecoveryRequired(),
    invalidate: resident.invalidate,
  });
  try {
    if (
      service.worldId !== control.worldId ||
      service.workerId !== control.workerId ||
      service.registrationRef !== control.registrationRef ||
      service.fencingToken !== control.fencingToken
    )
      throw Error('REGISTERED_RESIDENT_BINDING_MISMATCH');
    if (!signal.aborted)
      console.log(
        JSON.stringify({
          event: 'REGISTERED_NODE_HTTP_LISTENING',
          worldId: service.worldId,
          port: service.port,
          consumerStarted: true,
          clockStarted: false,
          mode: 'RESIDENT',
        }),
      );
    try {
      await resident.run({
        worldId: service.worldId,
        ready: () => service.ready(),
        consumer: service.consumer,
        signal,
        report: (step) => console.log(JSON.stringify(step)),
      });
    } catch {
      // The resident closes admission and drains before rejecting. Keep
      // original reads available, never retry an uncertain commit.
      if (signal.aborted) throw Error('REGISTERED_RESIDENT_DRAIN_FAILED');
      process.exitCode = 1;
      console.error(
        JSON.stringify({
          event: 'REGISTERED_NODE_CONSUMER_STOPPED',
          code: 'REGISTERED_CONSUMER_REQUIRES_RECOVERY',
          readServiceRetained: true,
          newCommandsPaused: true,
        }),
      );
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      );
    }
  } finally {
    await service.shutdown();
  }
}
