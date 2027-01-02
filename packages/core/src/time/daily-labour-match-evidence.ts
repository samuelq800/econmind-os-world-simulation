/** Phase 6 only. Read a day's committed observations, never a scheduler
 * permit, a new job, a wage, a public-service delivery or a day closure. */
import { parseCanonicalCommand, type Sha256Hex } from '../commands/command.js';
import {
  readFinanceSocialReplayContinuationView,
  type FinanceSocialReplayContinuationView,
} from '../commands/finance-social-replay-continuation.js';
import {
  parseSocialEmploymentServicePlanIntent,
  parseSocialJobMatchDueIntent,
  SOCIAL_EMPLOYMENT_SERVICE_PLAN_COMMAND,
  SOCIAL_JOB_MATCH_DUE_COMMAND,
} from '../commands/social-employment-service.js';
import { canonicalSerialize } from '../serialization/canonical.js';
import { SIMULATION_TICKS_PER_DAY } from './simulation-clock.js';

interface ObservedCommand {
  readonly commandId: string;
  readonly commandType: string;
  readonly countryId: string;
  readonly simTime: string;
  readonly eventIds: readonly string[];
  readonly financialBatchIds: readonly string[];
  readonly inventoryPostingIds: readonly string[];
}

function invalid(reason: string): never {
  throw Error('DAILY_LABOUR_MATCH_' + reason);
}

/** Called after the day reader's complete, consecutive page check and exact
 * assignment of each command to one stage. The cumulative Core operation
 * bindings survive page changes. An empty list means no match observed
 * in this day, never a claim that matching was run or demand was zero. */
export function readDailyLabourMatches(
  last: FinanceSocialReplayContinuationView,
  boundaryIndex: string,
  stages: readonly Readonly<{
    stageId: string;
    commands: readonly ObservedCommand[];
  }>[],
  sha256Hex: Sha256Hex,
) {
  const view = readFinanceSocialReplayContinuationView(last, sha256Hex);
  if (!view.complete || !/^[1-9][0-9]*$/u.test(boundaryIndex))
    invalid('COMPLETE_DAY_REPLAY_REQUIRED');
  const plans = new Map<string, ObservedCommand>();
  const matches = new Map<string, ObservedCommand>();
  for (const stage of stages) {
    for (const cmd of stage.commands) {
      const match = cmd.commandType === SOCIAL_JOB_MATCH_DUE_COMMAND;
      if (!match && cmd.commandType !== SOCIAL_EMPLOYMENT_SERVICE_PLAN_COMMAND)
        continue;
      if (match && (stage.stageId !== 'LABOUR_MARKET' || boundaryIndex !== '1'))
        invalid('DAY_ZERO_LABOUR_STAGE_REQUIRED');
      if (
        plans.has(cmd.commandId) ||
        matches.has(cmd.commandId) ||
        cmd.eventIds.length !== 1 ||
        cmd.financialBatchIds.length ||
        cmd.inventoryPostingIds.length
      )
        invalid('SINGLE_CASHLESS_OPERATION_REQUIRED');
      (match ? matches : plans).set(cmd.commandId, cmd);
    }
  }
  // The existing automatic publisher covers the original PLAN tick on day
  // index 0 only. Its accumulated result must not appear on later days.
  if (boundaryIndex !== '1') return Object.freeze([]);
  const rows = view.result.socialCountries.flatMap(
    ({ countryId, lifecycle }) => {
      const {
        labour,
        appliedOperations,
        plans: originals,
      } = lifecycle.employment;
      const settled = new Map(
        originals
          .filter((p) => p.state === 'SETTLED')
          .map((p) => [p.planCommandId, p]),
      );
      const facts = new Map(
        labour.appliedFactBindings.map((f) => [f.factId, f.canonicalPayload]),
      );
      return appliedOperations
        .filter((o) => o.result.kind === 'MATCH')
        .map((operation) => {
          const { result, commandId, commandFingerprint } = operation;
          const { planCommandId, servicePoolId, positionId, matched, reason } =
            result;
          const plan = settled.get(planCommandId);
          const planned = plans.get(planCommandId),
            actual = matches.get(commandId);
          if (
            !plan ||
            !planned ||
            !actual ||
            planned.countryId !== countryId ||
            actual.countryId !== countryId ||
            plan.settlementCommandId !== commandId ||
            plan.matched !== matched
          )
            invalid('ORIGINAL_PLAN_AND_SETTLEMENT_REQUIRED');
          const command = parseCanonicalCommand(
            JSON.parse(plan.canonicalCommand) as unknown,
            sha256Hex,
          );
          const intent = parseSocialEmploymentServicePlanIntent(
            JSON.parse(command.canonicalPayload) as unknown,
          );
          const due = parseSocialJobMatchDueIntent(
            JSON.parse(operation.canonicalPayload) as unknown,
          );
          if (
            command.worldId !== view.worldId ||
            command.countryId !== countryId ||
            command.commandId !== planCommandId ||
            command.fingerprint !== due.planFingerprint ||
            due.planCommandId !== planCommandId ||
            due.dueDayIndex !== '0' ||
            intent.dueDayIndex !== '0' ||
            command.simTime.ticks >= BigInt(SIMULATION_TICKS_PER_DAY) ||
            command.simTime.toCanonicalValue() !== planned.simTime ||
            actual.simTime !== planned.simTime ||
            intent.positionId !== positionId ||
            intent.servicePoolId !== servicePoolId
          )
            invalid('DAY_ZERO_PLAN_SCOPE_REQUIRED');
          const factId = 'SOCIAL_MATCH_' + planCommandId;
          const position = labour.positions.find(
            (p) => p.positionId === positionId,
          );
          if (
            !position ||
            facts.get(factId) !==
              (matched === '0'
                ? undefined
                : canonicalSerialize({
                    kind:
                      position.owner === 'PRIVATE_SECTOR'
                        ? 'JOB_MATCH'
                        : 'PUBLIC_SERVICE_OCCUPATION',
                    factId,
                    countryId,
                    locationId: intent.locationId,
                    skill: intent.skill,
                    positionId,
                    dayIndex: due.dueDayIndex,
                    count: matched,
                  }))
          )
            invalid('EXACT_E03_FACT_REQUIRED');
          matches.delete(commandId);
          plans.delete(planCommandId);
          return Object.freeze({
            countryId,
            planCommandId,
            planFingerprint: command.fingerprint,
            commandId,
            commandFingerprint,
            positionId,
            servicePoolId,
            matched,
            reason,
            labourFactId: matched === '0' ? null : factId,
          });
        });
    },
  );
  if (matches.size) invalid('UNKNOWN_SETTLEMENT');
  return Object.freeze(
    rows.sort((a, b) =>
      a.commandId < b.commandId ? -1 : a.commandId > b.commandId ? 1 : 0,
    ),
  );
}
