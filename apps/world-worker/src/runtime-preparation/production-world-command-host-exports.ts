/** Server-only composition surface. Dependency registration is not admission,
 * a consumer permit, or authority to start World/Clock. Private registry stays private. */
export {
  assertProductionFinanceExecutionCurrent,
  createServerCommandHostBinding,
  createProductionWorldCommandHost,
  preflightProductionManualIntakeRuntime,
  WorkerRequestCompletion,
  trackWorkerRequestCompletion,
  type ProductionWorldCommandHost,
  type ServerCommandHostBinding,
  type ServerCommandHostDependencies,
} from './production-world-command-host.js';
export {
  createRegisteredWorldExecutionClock,
  createRegisteredContinuousWorldExecutionClock,
  type RegisteredWorldExecutionState,
} from '../time/registered-world-execution-state.js';
export { createPostwarIndustryWorkPublisher } from '../persistence/postwar-industry-work-publisher.js';

export { publishPostwarMixedSocialMatchDue } from '../persistence/postwar-social-mixed-match-publisher.js';
