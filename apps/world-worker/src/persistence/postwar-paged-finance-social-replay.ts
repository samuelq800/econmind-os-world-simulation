/** Actual fixed SQL page transport → same Core domain fold. No full seed,
 * all-history frame array, skipped family or caller-supplied current state. */
import { createHash } from 'node:crypto';
import {
  DomainError,
  DOMAIN_ERROR_CODES,
  SOCIAL_SERVICE_PLAN_EVENT,
  SOCIAL_EMPLOYMENT_SERVICE_CREATED_EVENT,
  SOCIAL_LABOUR_PROGRAMME_CREATED_EVENT,
  SOCIAL_LABOUR_PROGRAMME_APPLIED_EVENT,
  resolveSocialEmploymentPhysicalServicePool,
  canonicalHashInput,
  canonicalSha256,
  canonicalSerialize,
  assertPagedDailyObservation,
  createPagedDailyPreparation,
  parseSocialEmploymentServiceCommand,
  readPostwarTradeObligations,
  SimTime,
  type SocialEmploymentReadFacts,
  type PagedDailyPreparationRequest,
  type DailySettlementEvidence,
  type TradeOriginalRegister,
} from '@econmind/core';
import {
  readPostwarNarrowGoodsLifecycleFrontier,
  type PostwarNarrowGoodsLifecycleFrontier,
  type FinanceNativeBudgetCanonicalFrame,
  type FinanceNativeBudgetMixedPrefixResult,
} from '@econmind/core/finance-budget-native';
import type { PostwarSocialEmploymentStateDocument } from '../preparation/postwar-social-employment-state.js';
import { assertSocialPhysicalAttemptEnvelope } from './social-physical-attempt-envelope.js';
import { readPreparedFinanceSocialOpening } from '@econmind/core/finance-social-prepared-ledger';
import {
  prepareFinanceSocialReplayContinuation,
  appendFinanceSocialReplayPage,
  readFinanceSocialReplayContinuation,
  readPostwarNarrowGoodsReceiptHistory,
  type PostwarNarrowGoodsReceiptHistory,
  type FinanceSocialReplayHead,
  retireFinanceSocialReplayContinuation,
  type FinanceSocialReplayContinuation,
  type FinanceSocialReplayContinuationView,
} from '@econmind/core/finance-social-replay-continuation';
import { consumePreparedPostwarSocialFinancialReplayBase } from './prepared-postwar-social-source.js';
import { readPostwarPagedTradeSourceEvidence } from './postwar-trade-source-evidence.js';
import { readPostwarSocialServiceCreationOriginalsForBase } from './postwar-social-service-creation-originals.js';
import {
  readPreparedPostwarFinanceSocialFxPageOriginalsFrom,
  projectPostwarOpeningFinancialEncumbrances,
  type PreparedPostwarFinanceSocialFxReplayRequest,
} from './prepared-postwar-finance-social-fx-replay.js';
import { createPostwarBoundedPrefixPageReaderFrom } from './postgres-postwar-bounded-prefix-pages.js';
import { readPostwarBeneficialHousingRentMixedOriginalsForSocialBase } from './postwar-beneficial-housing-rent-mixed-source.js';
import {
  createPostwarPagedCurrentProof,
  advancePostwarPagedCurrentProof,
  readPostwarPagedCurrentProof,
  retirePostwarPagedCurrentProof,
  type PostwarPagedCurrentProof,
} from './postwar-paged-current-proof.js';
import type { PostwarCaptainOriginalStatus } from './postwar-captain-history-originals.js';
import { readPostwarPagedCaptainHistoryOriginalsFrom } from './postwar-paged-office-history-originals.js';
import {
  isPostwarSocialRuntimeConnection,
  readPostwarSocialRuntimeFinancialReplayBase,
  readPostwarSocialRuntimeConnectionResources,
  type PostwarSocialRuntimeConnection,
} from '../runtime-preparation/social-runtime-connection.js';
import { createPostwarSocialSourceRoleScope } from './postwar-social-position-runtime.js';
import type { SqlExecutor } from './sql-database.js';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function invalid(reason: string): never {
  throw new DomainError(
    DOMAIN_ERROR_CODES.TRANSITION_EVIDENCE_INVALID,
    'Paged mixed replay: ' + reason,
  );
}
/** One known transfer at the observation tick held by this read. */
type GoodsHistoryRequest = Readonly<{
  transferCommandId: string;
  observedSimTime: string;
}>;
function captureGoodsHistory(request?: GoodsHistoryRequest) {
  return request === undefined
    ? undefined
    : {
        transferCommandId: request.transferCommandId,
        observedSimTime: request.observedSimTime,
      };
}
type GoodsFrontierRequest = Readonly<{
  observedSimTime: string;
  /** Optional evidence under the same held source cutoff. An absent register
   * leaves commercial obligations unknown, even when no Goods are in flight. */
  tradeOriginals?: Readonly<{
    register: TradeOriginalRegister;
    expectedRegisterFingerprint: string;
  }>;
}>;
function captureGoodsFrontier(request?: GoodsFrontierRequest) {
  if (request === undefined) return undefined;
  const { observedSimTime, tradeOriginals } = request;
  return {
    observedSimTime,
    ...(tradeOriginals === undefined
      ? {}
      : {
          tradeOriginals: {
            register: tradeOriginals.register,
            expectedRegisterFingerprint:
              tradeOriginals.expectedRegisterFingerprint,
          },
        }),
  };
}
export interface PostwarPagedGoodsFrontier {
  readonly classification: 'COMPLETE_PAGED_GOODS_OBLIGATION_DATA_NOT_EXECUTION_AUTHORITY';
  readonly worldId: string;
  readonly seedFingerprint: string;
  readonly head: FinanceSocialReplayHead;
  readonly observedSimTime: string;
  readonly obligations: readonly Readonly<PostwarNarrowGoodsLifecycleFrontier>[];
  readonly trade?: ReturnType<typeof readPostwarTradeObligations>;
}
type TradeInput = Parameters<typeof readPostwarPagedTradeSourceEvidence>[0];
export interface PostwarPagedDailyRequest extends PagedDailyPreparationRequest {
  readonly tradeSources?: Omit<TradeInput, 'replay'>;
}

/** Join only the current issued day and held Trade books. No new page read,
 * domain execution, closed-day receipt or publication is performed here. */
export function readPostwarPagedDailyDomains(
  day: DailySettlementEvidence,
  replay: TradeInput['replay'],
  sources?: PostwarPagedDailyRequest['tradeSources'],
) {
  assertPagedDailyObservation(day, replay.view);
  const { coverage } = readPostwarPagedCurrentProof(replay.currentProof);
  if (
    replay.seedPins.worldId !== replay.view.worldId ||
    replay.seedPins.seedFingerprint !== replay.view.seedFingerprint ||
    !replay.seedPins.seedId ||
    !replay.seedPins.admissionRef ||
    coverage.prefixFingerprint !== replay.view.chainFingerprint ||
    coverage.pageProof.frameCount !== replay.view.frameCount ||
    coverage.pageProof.pageCount !== replay.view.pageCount ||
    (replay.goodsFrontier !== undefined &&
      (replay.goodsFrontier.obligations !== day.pending.goods ||
        replay.goodsFrontier.observedSimTime !== day.frontier.boundarySimTime ||
        replay.goodsFrontier.worldId !== replay.view.worldId ||
        replay.goodsFrontier.seedFingerprint !== replay.view.seedFingerprint ||
        canonicalSerialize(replay.goodsFrontier.head) !==
          canonicalSerialize(replay.view.head))) ||
    (sources?.expected &&
      sources.expected.trace.snapshotAt.amount !== day.frontier.boundarySimTime)
  )
    invalid('same complete daily and Trade observation required');
  const checked = readPostwarPagedTradeSourceEvidence({ ...sources, replay });
  const trade =
    checked.kind === 'TRADE_SOURCE_DATA_ONLY' ? checked.trade : null;
  if (
    trade &&
    replay.goodsFrontier?.trade &&
    replay.goodsFrontier.trade.registerFingerprint !== trade.registerFingerprint
  )
    invalid('Trade registers differ at the held observation');
  const hold = (...reasons: string[]) =>
    Object.freeze({
      status: 'HOLD' as const,
      evidence: 'PENDING' as const,
      reasons: Object.freeze(reasons),
    });
  const prepared = Object.freeze({ status: 'PREPARATION_ONLY' as const });
  const rent = day.rentStatements;
  const domains = Object.freeze({
    DAILY: hold(
      'BOUNDARY_CLOSURE_ORIGINAL_REQUIRED',
      ...(day.pending.priorBoundary ? [day.pending.priorBoundary.reason] : []),
      ...(day.pending.currentPhase ? [day.pending.currentPhase.reason] : []),
      ...(day.missingPhaseReceipts.length ? ['PHASE_RECEIPTS_REQUIRED'] : []),
      ...(day.unmappedStages.length
        ? ['ENGINE_STAGE_OPERATIONS_REQUIRED']
        : []),
    ),
    SOCIAL: hold(
      'SOCIAL_MATCH_PUBLICATION_REQUIRED',
      ...(day.pending.labourPlans.length ? ['LABOUR_MATCH_PENDING'] : []),
      ...(day.publicServices?.reasons ?? ['PUBLIC_SERVICE_ORIGINALS_REQUIRED']),
    ),
    RENT: !rent
      ? hold('RENT_ORIGINALS_REQUIRED')
      : rent.some((statement) =>
            statement.leases.some(
              (lease) => lease.nextUnrecordedSimTime !== null,
            ),
          )
        ? hold('RENT_CHARGE_RECORDS_REQUIRED')
        : prepared,
    TRADE:
      checked.kind === 'UNVERIFIED_TRADE_CUTOFF'
        ? hold(checked.kind)
        : !trade
          ? hold('TRADE_ORIGINALS_REQUIRED')
          : trade.rows.some((row) => row.deliveryWindowStatus === 'HOLD')
            ? hold('TRADE_DELIVERY_WINDOW_REVIEW_REQUIRED')
            : prepared,
  });
  return Object.freeze({
    ...day,
    status: 'HOLD' as const,
    domains,
    trade,
    tradeCutoff:
      checked.kind === 'TRADE_SOURCE_DATA_ONLY' ? checked.cutoff : null,
  });
}

export interface PostwarPagedFinanceSocialReplay {
  /** Omitted unless independent period originals were supplied. */
  readonly dailyPreparation?: ReturnType<typeof readPostwarPagedDailyDomains>;
  /** Whole narrow Goods frontier, not a schedule or an admission. */
  readonly goodsFrontier?: Readonly<PostwarPagedGoodsFrontier>;
  /** Only committed movement data. No due time or publication authority. */
  readonly goodsHistory?: Readonly<PostwarNarrowGoodsReceiptHistory>;
  readonly classification: 'COMPLETE_PAGED_CORE_REPLAY_DATA_NOT_ADMISSION';
  readonly view: Readonly<FinanceSocialReplayContinuationView>;
  /** Owned by this read's caller; retire after the surrounding protected
   * source callback. It is immutable DATA, never an SQL/write capability. */
  readonly currentProof: PostwarPagedCurrentProof;
  readonly seedPins: Readonly<{
    worldId: string;
    seedId: string;
    seedFingerprint: string;
    admissionRef: string;
  }>;
  readonly metadata: Readonly<{
    maxCommandSimTimeTicks: string;
    seenCommandTypes: readonly string[];
    prefixFingerprint: string;
    pageChainFingerprint: string;
    captainPredecessorSnapshotHashes: Readonly<Record<string, string>>;
    lastSocialOrigins: Readonly<Record<string, PostwarPagedSocialOrigin>>;
    pendingSocialPlanReceiptFingerprints: Readonly<Record<string, string>>;
    socialMaterializations: Readonly<
      Record<
        string,
        Readonly<
          Partial<
            Record<'POSITION' | 'SERVICE', PostwarPagedSocialMaterialization>
          >
        >
      >
    >;
  }>;
  readonly captainOriginalStatus?: PostwarCaptainOriginalStatus;
  readonly captainOriginalStatuses?: Readonly<
    Record<string, PostwarCaptainOriginalStatus>
  >;
}
export interface PostwarPagedSocialMaterialization {
  readonly sourceCommandId: string;
  readonly worldVersion: string;
  readonly afterStateHash: string;
}
export interface PostwarPagedSocialOrigin {
  readonly commandId: string;
  readonly countryId: string;
  readonly commandType: string;
  readonly transitionFingerprint: string;
  readonly receiptFingerprint: string;
  readonly eventFingerprints: readonly string[];
  readonly worldVersionBefore: string;
  readonly worldVersionAfter: string;
  readonly events: readonly Readonly<{
    eventId: string;
    fingerprint: string;
    sequence: string;
    worldVersion: string;
  }>[];
}
/** Preserve the existing physical-source check at the actual Core predecessor
 * of every historical PLAN, while its page/checkpoint is still in memory. */
function assertHistoricalPlanPhysicalOriginals(
  document: PostwarSocialEmploymentStateDocument,
  frames: readonly FinanceNativeBudgetCanonicalFrame[],
  result: FinanceNativeBudgetMixedPrefixResult,
): void {
  for (const frame of frames)
    for (const event of frame.events) {
      if (event.eventType !== SOCIAL_SERVICE_PLAN_EVENT) continue;
      const parsed = parseSocialEmploymentServiceCommand(frame.command, sha);
      const checkpoint = result.checkpoints.find(
          (c) => c.eventId === event.eventId,
        ),
        country = document.countries.find(
          (c) => c.countryId === frame.command.countryId,
        );
      if (
        parsed.kind !== 'PLAN' ||
        !checkpoint ||
        !country ||
        checkpoint.countryId !== country.countryId
      )
        invalid('actual historical PLAN predecessor/country required');
      const bodies = country.physicalOriginalBodies.filter(
        (body) =>
          body.locationId === parsed.intent.locationId &&
          body.dayIndex === parsed.intent.dueDayIndex &&
          body.pools.some(
            (pool) =>
              pool.poolId ===
                resolveSocialEmploymentPhysicalServicePool(
                  checkpoint.beforeEmployment,
                  parsed.intent.servicePoolId,
                  sha,
                ) && pool.skill === parsed.intent.skill,
          ),
      );
      if (bodies.length !== 1)
        invalid('historical PLAN actual physical original absent/ambiguous');
      const payload = JSON.parse(event.canonicalPayload) as {
        readFacts: SocialEmploymentReadFacts;
      };
      assertSocialPhysicalAttemptEnvelope({
        command: frame.command,
        state: checkpoint.beforeEmployment,
        readFacts: payload.readFacts,
        sourceEnvelope: {
          ...bodies[0]!,
          headWorldVersion: frame.transition.worldVersionBefore,
          headEventSequence: (BigInt(event.sequence) - 1n).toString(),
        },
        sha256Hex: sha,
      });
    }
}
const results = new WeakSet<object>();
export function releasePostwarPagedFinanceSocialReplay(
  result: Readonly<PostwarPagedFinanceSocialReplay>,
): void {
  if (!results.has(result)) invalid('genuine live paged result required');
  retirePostwarPagedCurrentProof(result.currentProof);
  results.delete(result);
}
/** Close one complete Core fold. Only the immutable view and optional
 * committed Goods history survive. Proof ownership stays with the caller. */
export function finishPostwarPagedReplay(input: {
  readonly continuation: FinanceSocialReplayContinuation;
  readonly proof: PostwarPagedCurrentProof;
  /** Same issued final day, for sharing the already checked Goods obligations. */
  readonly dailyObservation?: DailySettlementEvidence;
  readonly worldId: string;
  readonly seedFingerprint: string;
  readonly expectedHead: FinanceSocialReplayHead;
  readonly goodsHistory?: GoodsHistoryRequest;
  readonly goodsFrontier?: GoodsFrontierRequest;
}) {
  const {
    continuation,
    proof,
    worldId,
    seedFingerprint,
    expectedHead,
    goodsHistory,
  } = input;
  try {
    const goodsFrontier = captureGoodsFrontier(input.goodsFrontier);
    const view = readFinanceSocialReplayContinuation(continuation);
    if (
      !view.complete ||
      view.worldId !== worldId ||
      view.seedFingerprint !== seedFingerprint ||
      view.head.worldVersion !== expectedHead.worldVersion ||
      view.head.eventSequence !== expectedHead.eventSequence
    )
      invalid('complete Core prefix through actual locked head required');
    const checked = readPostwarPagedCurrentProof(proof);
    if (
      checked.coverage.prefixFingerprint !== view.chainFingerprint ||
      checked.coverage.pageProof.frameCount !== view.frameCount ||
      checked.coverage.pageProof.pageCount !== view.pageCount
    )
      invalid('exact genuine Core coverage required');
    // Every earlier page is in the genuine Core last-page evidence. Chronology
    // is monotonic across pages; an observation older than the locked head
    // may not describe the current outstanding obligations.
    let frontier: Readonly<PostwarPagedGoodsFrontier> | undefined;
    if (goodsFrontier !== undefined) {
      const observed = SimTime.fromTicks(goodsFrontier.observedSimTime);
      const day = input.dailyObservation;
      if (day !== undefined) {
        assertPagedDailyObservation(day, view);
        if (day.frontier.boundarySimTime !== observed.toCanonicalValue())
          invalid(
            'same held observation required for daily and Goods preparation',
          );
      }
      const last = view.lastPage.frames.at(-1);
      if (last && last.command.simTime.ticks > observed.ticks)
        invalid('Goods frontier exceeds observation time');
      frontier = Object.freeze({
        classification:
          'COMPLETE_PAGED_GOODS_OBLIGATION_DATA_NOT_EXECUTION_AUTHORITY',
        worldId,
        seedFingerprint,
        head: view.head,
        observedSimTime: observed.toCanonicalValue(),
        obligations:
          day?.pending.goods ??
          readPostwarNarrowGoodsLifecycleFrontier({
            evidence: view.lastPage.evidence,
            worldId,
            frames: view.lastPage.frames,
            sha256Hex: sha,
          }),
        ...(goodsFrontier.tradeOriginals === undefined
          ? {}
          : {
              trade: readPostwarTradeObligations({
                ...goodsFrontier.tradeOriginals,
                view,
                observedSimTime: observed.toCanonicalValue(),
                sha256Hex: sha,
              }),
            }),
      });
    }
    return Object.freeze({
      view,
      ...(frontier === undefined ? {} : { goodsFrontier: frontier }),
      ...(goodsHistory === undefined
        ? {}
        : {
            goodsHistory: readPostwarNarrowGoodsReceiptHistory({
              continuation,
              worldId,
              seedFingerprint,
              expectedHead,
              transferCommandId: goodsHistory.transferCommandId,
              observedSimTime: goodsHistory.observedSimTime,
            }),
          }),
    });
  } finally {
    retireFinanceSocialReplayContinuation(continuation);
  }
}
export async function readPostwarPagedFinanceSocialReplayFrom(
  input: Omit<
    PreparedPostwarFinanceSocialFxReplayRequest,
    'frames' | 'pageBoundary' | 'expectedHead'
  > & {
    readonly expectedHead?: PreparedPostwarFinanceSocialFxReplayRequest['expectedHead'];
    readonly dailyPreparation?: PostwarPagedDailyRequest;
    readonly goodsHistory?: GoodsHistoryRequest;
    readonly goodsFrontier?: GoodsFrontierRequest;
    readonly currentCaptainCountries?: readonly Readonly<{
      countryId: string;
      requireCaptain: boolean;
    }>[];
  },
): Promise<Readonly<PostwarPagedFinanceSocialReplay>> {
  const goodsHistory = captureGoodsHistory(input.goodsHistory);
  const goodsFrontier = captureGoodsFrontier(input.goodsFrontier);
  const requested = input.dailyPreparation;
  if (
    requested &&
    goodsFrontier &&
    requested.trace.snapshotAt.amount !== goodsFrontier.observedSimTime
  )
    invalid('same held observation required for daily and Goods preparation');
  if (
    requested?.publicServices !== undefined &&
    requested.publicServices.country !== input.hostCountryId
  )
    invalid('same held country required for public services');
  const b = consumePreparedPostwarSocialFinancialReplayBase(input.baseline);
  if (
    b.pins.worldId !== input.worldId ||
    b.pins.seedRef !== input.seedId ||
    b.pins.contentHash !== input.seedFingerprint ||
    b.pins.admissionRef !== input.admissionRef ||
    !b.document.countries.some((c) => c.countryId === input.hostCountryId)
  )
    invalid('exact genuine current prepared source required');
  const opening = readPreparedFinanceSocialOpening(b.prepared);
  if (
    opening.seedId !== input.seedId ||
    opening.seedFingerprint !== input.seedFingerprint ||
    opening.financial.worldId !== input.worldId
  )
    invalid('paired H0 differs from source/admission');
  // The page loader reads quotes only for actual FX trades. Public services
  // must also work when no FX was ever traded. Use the held GOV original.
  const funds =
    requested?.publicServices === undefined
      ? undefined
      : b.document.inputs.fundingAccounts.filter(
          (a) => a.countryId === input.hostCountryId && a.payerRole === 'GOV',
        );
  if (funds && funds.length !== 1)
    invalid('one held GOV funding original required');
  const daily =
    requested === undefined
      ? undefined
      : createPagedDailyPreparation(
          requested,
          sha,
          funds && {
            ...funds[0]!,
            seedFingerprint: opening.seedFingerprint,
          },
        );
  const reader = createPostwarBoundedPrefixPageReaderFrom(input.executor, {
      worldId: input.worldId,
      countryId: input.hostCountryId,
      officeId: input.officeId,
      seedFingerprint: input.seedFingerprint,
      admissionRef: input.admissionRef,
    }),
    receipts = readPostwarBeneficialHousingRentMixedOriginalsForSocialBase(
      input.baseline,
    );
  let cursor: FinanceSocialReplayContinuation | undefined,
    proof: PostwarPagedCurrentProof | undefined,
    successful = false,
    captainOriginalStatus: PostwarCaptainOriginalStatus | undefined;
  const seenCommandTypes = new Set<string>();
  const captainOriginalStatuses: Record<string, PostwarCaptainOriginalStatus> =
    {};
  const captainPredecessorSnapshotHashes: Record<string, string> = {};
  const lastSocialOrigins: Record<string, PostwarPagedSocialOrigin> = {};
  const pendingSocialPlanReceiptFingerprints: Record<string, string> = {};
  const socialMaterializations: Record<
    string,
    Partial<Record<'POSITION' | 'SERVICE', PostwarPagedSocialMaterialization>>
  > = {};
  let maxCommandSimTime = 0n;
  try {
    let page = await reader.readNext();
    if (page === null) invalid('actual H0/first complete page required');
    if (
      input.expectedHead !== undefined &&
      (page.expectedHead.worldVersion !== input.expectedHead.worldVersion ||
        page.expectedHead.eventSequence !== input.expectedHead.eventSequence)
    )
      invalid('actual anchored SQL head differs from caller-held head');
    const expectedHead = page.expectedHead;
    cursor = prepareFinanceSocialReplayContinuation(
      {
        opening,
        expectedHead: page.expectedHead,
        socialCountries: b.document.countries.map((c) => ({
          countryId: c.countryId,
          state: c.state,
          offers: c.offers,
        })),
        openingEncumbrances: projectPostwarOpeningFinancialEncumbrances(
          b.funding,
        ),
        fxOriginals: [],
        socialCreationOriginals:
          readPostwarSocialServiceCreationOriginalsForBase(input.baseline),
        ...(receipts === undefined
          ? {}
          : { beneficialHousingRentReceipts: receipts }),
      },
      sha,
    );
    proof = createPostwarPagedCurrentProof(cursor);
    daily?.observe(cursor);
    while (page !== null) {
      consumePreparedPostwarSocialFinancialReplayBase(input.baseline);
      const originals =
        await readPreparedPostwarFinanceSocialFxPageOriginalsFrom({
          ...input,
          expectedHead,
          frames: page.frames,
          pageBoundary: {
            fromHead: page.fromHead,
            throughHead: page.throughHead,
          },
        });
      if (originals.captainOriginalStatus !== undefined)
        captainOriginalStatus = originals.captainOriginalStatus;
      const captainCountries = new Map(
        originals.captainCountries?.map((c) => [c.countryId, c]),
      );
      for (const selected of input.currentCaptainCountries ?? []) {
        const current =
          selected.countryId === input.hostCountryId
            ? {
                captainOriginalStatus,
                captainCountries: originals.captainCountries ?? [],
              }
            : await readPostwarPagedCaptainHistoryOriginalsFrom(
                input.executor,
                {
                  worldId: input.worldId,
                  hostCountryId: selected.countryId,
                  officeId: input.officeId,
                  seedFingerprint: input.seedFingerprint,
                  admissionRef: input.admissionRef,
                  expectedHead,
                  fromHead: page.fromHead,
                  throughHead: page.throughHead,
                  frames: page.frames,
                  sourceMetadata: b.sourceMetadata,
                },
              );
        if (
          current.captainOriginalStatus === undefined ||
          current.captainOriginalStatus === 'REVOKED'
        )
          invalid('current country Captain source absent or revoked');
        if (
          current.captainOriginalStatus === 'NO_REGISTERED_CAPTAIN_ORIGINAL' &&
          (selected.requireCaptain ||
            page.frames.some(
              (f) =>
                f.command.countryId === selected.countryId &&
                f.command.commandType ===
                  'CAPTAIN_POLITICAL_CAPITAL_ALLOCATE_V1',
            ))
        )
          invalid('current country Captain genesis required');
        captainOriginalStatuses[selected.countryId] =
          current.captainOriginalStatus;
        for (const original of current.captainCountries) {
          const prior = captainCountries.get(original.countryId);
          if (
            prior &&
            canonicalSerialize(prior) !== canonicalSerialize(original)
          )
            invalid(
              'same country Captain originals differ within held snapshot',
            );
          captainCountries.set(original.countryId, original);
        }
      }
      // Same-source facts and every full frame reach the same original Core
      // reducers. Selecting source witnesses never removes foreign frames.
      cursor = appendFinanceSocialReplayPage({
        continuation: cursor,
        page,
        sha256Hex: sha,
        originals: {
          fxOriginals: originals.fxOriginals,
          ...(originals.industryLogisticsSources === undefined
            ? {}
            : { industryLogisticsSources: originals.industryLogisticsSources }),
          ...(originals.industryPowerOriginals === undefined
            ? {}
            : { industryPowerOriginals: originals.industryPowerOriginals }),
          ...(originals.industryWaterOriginals === undefined
            ? {}
            : { industryWaterOriginals: originals.industryWaterOriginals }),
          ...(originals.industryWorkSources === undefined
            ? {}
            : { industryWorkSources: originals.industryWorkSources }),
          ...(originals.industryWageSources === undefined
            ? {}
            : { industryWageSources: originals.industryWageSources }),
          ...(originals.omoOriginals === undefined
            ? {}
            : { omoOriginals: originals.omoOriginals }),
          ...(captainCountries.size === 0
            ? {}
            : { captainCountries: [...captainCountries.values()] }),
        },
      });
      const pageReplay =
        daily?.observe(cursor) ??
        readFinanceSocialReplayContinuation(cursor).result;
      assertHistoricalPlanPhysicalOriginals(
        b.document,
        page.frames,
        pageReplay,
      );
      proof = advancePostwarPagedCurrentProof({ proof, continuation: cursor });
      for (const frame of page.frames) {
        seenCommandTypes.add(frame.command.commandType);
        for (const event of frame.events) {
          if (event.eventType === SOCIAL_SERVICE_PLAN_EVENT)
            pendingSocialPlanReceiptFingerprints[frame.command.commandId] =
              canonicalSha256(canonicalHashInput(frame.receipt), sha);
          const kind =
            event.eventType === 'SOCIAL_EMPLOYMENT_POSITION_OFFER_CREATED_V1'
              ? 'POSITION'
              : event.eventType === SOCIAL_EMPLOYMENT_SERVICE_CREATED_EVENT ||
                  event.eventType === SOCIAL_LABOUR_PROGRAMME_CREATED_EVENT ||
                  event.eventType === SOCIAL_LABOUR_PROGRAMME_APPLIED_EVENT ||
                  event.eventType === 'SOCIAL_EMPLOYMENT_SERVICE_PLANNED_V1' ||
                  event.eventType === 'SOCIAL_JOB_MATCH_SETTLED_V1'
                ? 'SERVICE'
                : null;
          if (kind !== null) {
            const country = frame.command.countryId,
              payload = JSON.parse(event.canonicalPayload) as {
                afterStateHash?: unknown;
              };
            if (
              country === null ||
              typeof payload.afterStateHash !== 'string' ||
              !/^sha256:[a-f0-9]{64}$/u.test(payload.afterStateHash)
            )
              invalid('actual Social state event hash required');
            const values = socialMaterializations[country] ?? {};
            values[kind] = Object.freeze({
              sourceCommandId: frame.command.commandId,
              worldVersion: event.worldVersion,
              afterStateHash: payload.afterStateHash,
            });
            socialMaterializations[country] = values;
          }
        }
        if (frame.command.commandType.startsWith('CORE_SOCIAL_')) {
          const countryId = frame.command.countryId;
          if (countryId === null) invalid('actual Social country required');
          const hash = (value: unknown) =>
            canonicalSha256(canonicalHashInput(value), sha);
          // canonicalHashInput uses the Core canonical serializer, not JSON's
          // insertion order. The source trace retains only one tiny group/country.
          lastSocialOrigins[countryId] = Object.freeze({
            commandId: frame.command.commandId,
            countryId,
            commandType: frame.command.commandType,
            transitionFingerprint: hash(frame.transition),
            receiptFingerprint: hash(frame.receipt),
            eventFingerprints: Object.freeze(
              frame.events.map((e) => e.fingerprint),
            ),
            worldVersionBefore: frame.transition.worldVersionBefore,
            worldVersionAfter: frame.transition.worldVersionAfter,
            events: Object.freeze(
              frame.events.map((e) =>
                Object.freeze({
                  eventId: e.eventId,
                  fingerprint: e.fingerprint,
                  sequence: e.sequence,
                  worldVersion: e.worldVersion,
                }),
              ),
            ),
          });
        }
        if (frame.command.simTime.ticks > maxCommandSimTime)
          maxCommandSimTime = frame.command.simTime.ticks;
        if (
          frame.command.commandType === 'CAPTAIN_POLITICAL_CAPITAL_ALLOCATE_V1'
        ) {
          const event = frame.events[0];
          if (
            !event ||
            frame.events.length !== 1 ||
            frame.command.countryId === null
          )
            invalid('exact verified Captain event required');
          const value = JSON.parse(event.canonicalPayload) as {
            source?: { trace?: { snapshot?: { snapshotHash?: unknown } } };
          };
          const fingerprint = value.source?.trace?.snapshot?.snapshotHash;
          if (
            typeof fingerprint !== 'string' ||
            !/^(?:sha256:)?[a-f0-9]{64}$/u.test(fingerprint)
          )
            invalid('verified Captain snapshot trace required');
          captainPredecessorSnapshotHashes[frame.command.countryId] =
            fingerprint;
        }
      }
      // Only live pending claims need an exact PLAN receipt for a fresh MATCH.
      // Settled historical receipts remain in the verified page chains, not an
      // unbounded second collection of receipt bodies/fingerprints.
      const trackedPlans = Object.keys(pendingSocialPlanReceiptFingerprints);
      if (trackedPlans.length > 0) {
        const pendingPlans = new Set(
          pageReplay.socialCountries.flatMap((c) =>
            c.lifecycle.employment.plans
              .filter((p) => p.state === 'PENDING')
              .map((p) => p.planCommandId),
          ),
        );
        for (const planId of trackedPlans)
          if (!pendingPlans.has(planId))
            delete pendingSocialPlanReceiptFingerprints[planId];
      }
      consumePreparedPostwarSocialFinancialReplayBase(input.baseline);
      page = await reader.readNext();
    }
    if (!reader.inspect().complete)
      invalid('complete Core prefix through actual locked head required');
    consumePreparedPostwarSocialFinancialReplayBase(input.baseline);
    const preparedDay = daily?.finish(cursor);
    const closing = cursor;
    cursor = undefined; // finish owns retirement, including lookup errors.
    const completed = finishPostwarPagedReplay({
      continuation: closing,
      proof,
      ...(preparedDay === undefined ? {} : { dailyObservation: preparedDay }),
      worldId: input.worldId,
      seedFingerprint: input.seedFingerprint,
      expectedHead,
      ...(goodsHistory === undefined ? {} : { goodsHistory }),
      ...(goodsFrontier === undefined ? {} : { goodsFrontier }),
    });
    const { view } = completed;
    const seedPins = Object.freeze({
      worldId: input.worldId,
      seedId: input.seedId,
      seedFingerprint: input.seedFingerprint,
      admissionRef: input.admissionRef,
    });
    const dailyPreparation =
      preparedDay &&
      readPostwarPagedDailyDomains(
        preparedDay,
        { ...completed, currentProof: proof, seedPins },
        requested?.tradeSources,
      );
    const result: Readonly<PostwarPagedFinanceSocialReplay> = Object.freeze({
      classification: 'COMPLETE_PAGED_CORE_REPLAY_DATA_NOT_ADMISSION',
      ...completed,
      ...(dailyPreparation === undefined ? {} : { dailyPreparation }),
      currentProof: proof,
      seedPins,
      metadata: Object.freeze({
        maxCommandSimTimeTicks: maxCommandSimTime.toString(),
        seenCommandTypes: Object.freeze([...seenCommandTypes].sort()),
        prefixFingerprint: view.chainFingerprint,
        pageChainFingerprint: view.chainFingerprint,
        captainPredecessorSnapshotHashes: Object.freeze(
          captainPredecessorSnapshotHashes,
        ),
        lastSocialOrigins: Object.freeze(lastSocialOrigins),
        pendingSocialPlanReceiptFingerprints: Object.freeze(
          pendingSocialPlanReceiptFingerprints,
        ),
        socialMaterializations: Object.freeze(
          Object.fromEntries(
            Object.entries(socialMaterializations).map(([country, value]) => [
              country,
              Object.freeze(value),
            ]),
          ),
        ),
      }),
      ...(captainOriginalStatus === undefined ? {} : { captainOriginalStatus }),
      ...(input.currentCaptainCountries === undefined
        ? {}
        : { captainOriginalStatuses: Object.freeze(captainOriginalStatuses) }),
    });
    results.add(result);
    successful = true;
    return result;
  } finally {
    if (cursor !== undefined) retireFinanceSocialReplayContinuation(cursor);
    if (!successful && proof !== undefined)
      retirePostwarPagedCurrentProof(proof);
  }
}

/** Fixed shared-host bridge. Own actor/lease/H/domain locks come first; call
 * at the private connection's worker role after any own reader scope unwinds.
 * Existing SocialPositionRuntimeDatabase issues RR immediately after BEGIN,
 * before lease/head reads. This helper never late-SETs RR; the page RPC rejects
 * generic RC. Shared composition enables the versioned source fence before
 * opening this transaction: parent SHARE alone cannot refresh an older RR
 * snapshot after a concurrently appended revocation. */
export async function readPagedFromPreparedSocialBaseOnHeldExecutor(
  tx: SqlExecutor,
  input: {
    readonly socialConnection: Readonly<PostwarSocialRuntimeConnection>;
    readonly pendingWaterDeliveryCommand?: import('@econmind/core').CanonicalCommand;
    readonly worldId: string;
    readonly hostCountryId: string;
    readonly expectedHead?: PreparedPostwarFinanceSocialFxReplayRequest['expectedHead'];
    readonly dailyPreparation?: PostwarPagedDailyRequest;
    readonly goodsHistory?: GoodsHistoryRequest;
    readonly goodsFrontier?: GoodsFrontierRequest;
    readonly captainCountryId?: string;
    readonly requireCaptain?: boolean;
    readonly omoOriginalMode?: 'OFFICIAL_RUNTIME' | 'TEST_ONLY_LOCAL';
  },
): Promise<Readonly<PostwarPagedFinanceSocialReplay>> {
  const goodsHistory = captureGoodsHistory(input.goodsHistory);
  const goodsFrontier = captureGoodsFrontier(input.goodsFrontier);
  const dailyPreparation = input.dailyPreparation;
  const social = input.socialConnection;
  if (!isPostwarSocialRuntimeConnection(social, input.worldId))
    invalid('genuine same-World Social connection required');
  const resources = readPostwarSocialRuntimeConnectionResources(social),
    baseline = readPostwarSocialRuntimeFinancialReplayBase(
      social,
      input.worldId,
    ),
    b = consumePreparedPostwarSocialFinancialReplayBase(baseline);
  if (!resources.countryIds.includes(input.hostCountryId))
    invalid('actual prepared country required');
  const scope = createPostwarSocialSourceRoleScope({
    workerRole: resources.workerRole,
  });
  const prior = await tx.query<{
    fx_world: string | null;
    captain_world: string | null;
    social_world: string | null;
  }>(
    "select current_setting('econmind.fx_history_world',true)as fx_world,current_setting('econmind.captain_world',true)as captain_world,current_setting('econmind.social_custody_world',true)as social_world",
  );
  if (prior.rows.length !== 1 || !prior.rows[0])
    invalid('exact actual GUC snapshot required');
  const saved = prior.rows[0];
  let outcome:
    | { ok: true; value: Readonly<PostwarPagedFinanceSocialReplay> }
    | { ok: false; error: unknown };
  try {
    const value = await scope.withSourceReaderFrom(tx, () =>
      readPostwarPagedFinanceSocialReplayFrom({
        executor: tx,
        baseline,
        worldId: input.worldId,
        hostCountryId: input.hostCountryId,
        officeId: 'SOCIAL',
        seedId: b.pins.seedRef,
        seedFingerprint: b.pins.contentHash,
        admissionRef: b.pins.admissionRef,
        ...(dailyPreparation === undefined ? {} : { dailyPreparation }),
        ...(goodsHistory === undefined ? {} : { goodsHistory }),
        ...(goodsFrontier === undefined ? {} : { goodsFrontier }),
        ...(input.pendingWaterDeliveryCommand === undefined
          ? {}
          : { pendingWaterDeliveryCommand: input.pendingWaterDeliveryCommand }),
        ...(input.expectedHead === undefined
          ? {}
          : { expectedHead: input.expectedHead }),
        ...(input.captainCountryId === undefined
          ? {}
          : { captainCountryId: input.captainCountryId }),
        ...(input.requireCaptain === undefined
          ? {}
          : { requireCaptain: input.requireCaptain }),
        ...(input.omoOriginalMode === undefined
          ? {}
          : { omoOriginalMode: input.omoOriginalMode }),
      }),
    );
    outcome = { ok: true, value };
  } catch (error) {
    outcome = { ok: false, error };
  }
  try {
    // An unset custom GUC normalizes to the empty, non-World value; existing
    // world-equality RLS predicates reject both null and empty settings.
    await tx.query(
      "select set_config('econmind.fx_history_world',$1,true),set_config('econmind.captain_world',$2,true),set_config('econmind.social_custody_world',$3,true)",
      [
        saved.fx_world ?? '',
        saved.captain_world ?? '',
        saved.social_world ?? '',
      ],
    );
  } catch (restore) {
    if (outcome.ok) releasePostwarPagedFinanceSocialReplay(outcome.value);
    else
      throw new AggregateError(
        [outcome.error, restore],
        'paged source scope restoration failed; transaction must rollback',
        { cause: restore },
      );
    throw restore;
  }
  if (!outcome.ok) throw outcome.error;
  return outcome.value;
}
