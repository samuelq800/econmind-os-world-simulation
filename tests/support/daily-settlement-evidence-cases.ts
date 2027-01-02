/** Source-level tests, using real Core replay with isolated originals. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { canonicalSerialize as packageSerialize } from '@econmind/core';
import { createBeneficialHousingRentChildCoreFixture } from './beneficial-housing-rent-child-test-only.js';
import {
  canonicalHashInput,
  canonicalSha256,
  createFoundationFact,
  SimTime,
  applyPopulationFacts,
  createE01DailyBoundary,
  createOpeningSeed,
  financialClaimId,
  parseOpeningSeed,
  prepareDailySettlementEvidence as review,
  rebuildV08LedgersFromLineage,
  verifyBeneficialHousingReclassification,
  type DailyBusinessOriginal,
  type DailyStageOriginal,
  type PopulationEngineState,
} from '../../packages/core/src/index.js';
import { ENGINE_ENTRIES } from '../../packages/core/src/registries/fixed-catalog.js';
import {
  ENGINE_STAGE_MAPPING_VERSION,
  SETTLEMENT_STAGE_ENTRIES,
  SETTLEMENT_STAGE_REGISTRY_VERSION,
} from '../../packages/core/src/time/deterministic-order.js';
import {
  readFinanceSocialReplayContinuation as view,
  prepareFinanceSocialReplayContinuation,
  appendFinanceSocialReplayPage,
  retireFinanceSocialReplayContinuation,
  type FinanceSocialReplayContinuationView,
} from '../../packages/core/src/commands/finance-social-replay-continuation.js';
import { createFinanceSocialContinuationFixture } from './finance-social-continuation-fixture.js';
import {
  mixedFxFrame,
  mixedSocialFrame,
  mixedSha as sha,
} from './finance-social-fx-replay-fixture.js';

const digest = (value: unknown) =>
  canonicalSha256(canonicalHashInput(value), sha);
const opening: PopulationEngineState = {
  countries: [
    {
      countryId: 'COUNTRY_01',
      children0To15: '2',
      workingAge16To64: '7',
      retired65Plus: '1',
      total: '10',
      householdCount: '4',
    },
  ],
  appliedFactBindings: [],
};
const birth = {
  kind: 'BIRTH',
  countryId: 'COUNTRY_01',
  factId: 'FACT_BIRTH',
  dayIndex: '1',
  count: '1',
} as const;
const afterBirth = applyPopulationFacts({
  boundary: createE01DailyBoundary('1'),
  state: opening,
  facts: [birth],
}).state;
function originals(
  pages: FinanceSocialReplayContinuationView[],
  prior?: string,
) {
  const last = pages.at(-1)!;
  const { worldId } = last;
  const next = prior !== undefined;
  const anchor = sha(next ? 'previous' : 'start');
  const scope = {
    worldId,
    startReceiptId: 'START_1',
    boundaryIndex: next ? '2' : '1',
    closedHeadFactSha256: anchor,
    seedFingerprint: last.seedFingerprint,
    head: last.head,
  };
  const trace = {
    traceRef: 'DAILY.TEST',
    calculationVersion: 'TEST.1',
    snapshot: {
      lineageRef: 'DAILY.LINEAGE',
      sourceVersion: 'TEST',
      snapshotRef: 'DAY.' + scope.boundaryIndex,
      snapshotHash: sha('snapshot'),
      predecessorSnapshotHash: anchor,
    },
    snapshotAt: {
      unit: 'sim_millisecond',
      amount: next ? '172800000' : '86400000',
    },
  };
  const empty = next || last.frameCount === '0';
  const original = (overrides: Partial<DailyBusinessOriginal> = {}) =>
    createFoundationFact<DailyBusinessOriginal>({
      trace,
      factRef: 'DAY.BOOKS',
      sourceRef: 'HELD.BOOKS',
      predecessorFactRefs: ['PRIOR.DAY'],
      payload: {
        ...scope,
        priorHistoryFingerprint: prior ?? scope.seedFingerprint,
        openingPopulation: next ? afterBirth : opening,
        populationFacts: empty ? [] : [birth],
        observedPopulation: next || !empty ? afterBirth : opening,
        observedFinancialFingerprint: digest(last.result.financialState),
        observedInventoryFingerprint: digest(last.result.inventoryState),
        ...overrides,
      },
    });
  const stage = (
    phase: number,
    overrides: Partial<DailyStageOriginal> = {},
  ) => {
    const commandIds = empty
      ? []
      : phase === 12
        ? ['COMMAND_PAGE_DAILY']
        : phase === 11
          ? ['COMMAND_MIXED_FX_DAILY']
          : [];
    const populationFactIds = !empty && phase === 2 ? [birth.factId] : [];
    return createFoundationFact<DailyStageOriginal>({
      trace,
      factRef: 'STAGE.' + phase,
      sourceRef: 'HELD.STAGE.' + phase,
      predecessorFactRefs: ['DAY.BOOKS'],
      payload: {
        ...scope,
        stageId: SETTLEMENT_STAGE_ENTRIES[phase - 1]!.id,
        phaseReceiptFactSha256: null,
        commandIds,
        populationFactIds,
        kind:
          commandIds.length || populationFactIds.length
            ? 'OBSERVED'
            : 'ZERO_EVENTS',
        ...overrides,
      },
    });
  };
  const frontier = {
    worldId,
    startReceiptId: scope.startReceiptId,
    closedThroughBoundaryIndex: next ? '1' : '0',
    closedHeadFactSha256: anchor,
    simTime: SimTime.fromTicks('259200000'),
    currentBoundaryPhaseReceipts: [],
  };
  const input = {
    frontier,
    trace,
    pages,
    original: original(),
    stages: SETTLEMENT_STAGE_ENTRIES.map((s) => stage(s.phase)),
    sha256Hex: sha,
  };
  function withPrefix(
    completed: number,
    nextKind?: DailyStageOriginal['kind'],
  ) {
    let prior = anchor;
    const receipts = SETTLEMENT_STAGE_ENTRIES.slice(0, completed).map((s) => {
      const predecessorFactSha256 = prior;
      prior = sha(prior + s.id);
      return {
        worldId,
        startReceiptId: scope.startReceiptId,
        boundaryIndex: scope.boundaryIndex,
        stageId: s.id,
        stageRegistryVersion: SETTLEMENT_STAGE_REGISTRY_VERSION,
        engineMappingVersion: ENGINE_STAGE_MAPPING_VERSION,
        predecessorFactSha256,
        factSha256: prior,
      };
    });
    return {
      ...input,
      frontier: { ...frontier, currentBoundaryPhaseReceipts: receipts },
      stages: SETTLEMENT_STAGE_ENTRIES.map((s, i) =>
        stage(s.phase, {
          phaseReceiptFactSha256: receipts[i]?.factSha256 ?? null,
          ...(i === completed && nextKind ? { kind: nextKind } : {}),
        }),
      ),
    };
  }
  return {
    original,
    stage,
    input,
    withPrefix,
  };
}
async function business() {
  const f = createFinanceSocialContinuationFixture();
  const cursor = f.start({ worldVersion: '2', eventSequence: '2' });
  const budget = await f.budget(cursor, 'DAILY');
  const pages = [view(cursor)];
  const mid = f.append(cursor, [budget]);
  pages.push(view(mid));
  const fx = await mixedFxFrame({
    financial: view(mid).result.financialState!,
    original: f.f,
    sequence: '2',
    identity: 'DAILY',
    treasuryReservedAmount: '201',
  });
  pages.push(view(f.append(mid, [fx])));
  return originals(pages);
}
function emptyDay() {
  const f = createFinanceSocialContinuationFixture();
  const start = f.start({ worldVersion: '0', eventSequence: '0' });
  return originals([view(start), view(f.append(start, []))]);
}

describe('DAILY verified business and separate outstanding items', () => {
  it('matches the exact U0190–U0204 source rows while keeping the original 18 engine identities', () => {
    const source = readFileSync(
      new URL('../../requirements/source_units.jsonl', import.meta.url),
      'utf8',
    )
      .trim()
      .split('\n')
      .filter((line) => /CONSTITUTION-U0(?:19[0-9]|20[0-4])"/u.test(line))
      .map(
        (line) =>
          JSON.parse(line) as { source_id: string; cells: [string, string] },
      );
    expect(source).toHaveLength(15);
    expect(
      SETTLEMENT_STAGE_ENTRIES.map((s) => [
        s.sourceId,
        String(s.phase),
        s.name,
      ]),
    ).toEqual(source.map((s) => [s.source_id, ...s.cells]));
    expect(ENGINE_ENTRIES.map((e) => e.id)).toEqual(
      Array.from(
        { length: 18 },
        (_, i) => 'E' + String(i + 1).padStart(2, '0'),
      ),
    );
  });
  it('recognizes actual FX postings, keeps budget holds apart, and reconciles population despite downtime', async () => {
    const { input } = await business();
    const result = review(input);
    expect(result.frontier.boundaryIndex).toBe('1');
    expect(result.stages[10]?.commands[0]?.financialBatchIds).toHaveLength(2);
    expect(result.stages[10]?.kind).toBe('PENDING');
    expect(result.stages[1]?.populationFactIds).toEqual([birth.factId]);
    expect(result.stages[1]?.kind).toBe('PENDING');
    expect(result.stages[11]?.commands[0]).toMatchObject({
      financialBatchIds: [],
      inventoryPostingIds: [],
    });
    expect(result.pending.budgetHolds).toHaveLength(1);
    expect(result.pending.nextDueRent).toBeNull();
    expect(result.unpaidWageLiabilities).toBeNull();
    expect(result.population[0]).toMatchObject({
      births: '1',
      previousTotal: '10',
      nextTotal: '11',
    });
    expect(result).not.toHaveProperty('gdp');
    expect(result.missingPhaseReceipts).toHaveLength(15);
    expect(result.dayStatus).toBe('NOT_CLOSED');
    expect(review(input)).toEqual(result);
  });
  it('binds a real PLAN and MATCH to phase 6, keeping unresolved plans separate from a zero match', () => {
    const f = createFinanceSocialContinuationFixture();
    const plan = mixedSocialFrame(f.social, '0', '1');
    function sample(outcome: 'PENDING' | 'ZERO' | 'MATCH') {
      const source =
        outcome === 'ZERO'
          ? {
              ...f.social,
              facts: {
                ...f.social.facts,
                offer: { ...f.social.facts.offer, state: 'REVOKED' as const },
              },
            }
          : f.social;
      const match =
        outcome === 'PENDING' ? null : mixedSocialFrame(source, '1', '2', plan);
      const head = match ? '2' : '1';
      let cursor = f.start({ worldVersion: head, eventSequence: head });
      const pages = [view(cursor)];
      for (const frame of match ? [plan, match] : [plan]) {
        cursor = f.append(cursor, [frame]);
        pages.push(view(cursor));
      }
      retireFinanceSocialReplayContinuation(cursor);
      const { input, stage } = originals(pages);
      return {
        match,
        read(matchPhase = 6, pretendSettled = false) {
          const stages = SETTLEMENT_STAGE_ENTRIES.map(({ phase }) => {
            const commandIds = [
              ...(phase === 6 ? [plan.command.commandId] : []),
              ...(match && phase === matchPhase
                ? [match.command.commandId]
                : []),
            ];
            return stage(phase, {
              commandIds,
              kind:
                phase === 6 && !match && !pretendSettled
                  ? 'PENDING'
                  : commandIds.length || phase === 2
                    ? 'OBSERVED'
                    : 'ZERO_EVENTS',
            });
          });
          return review({ ...input, stages });
        },
      };
    }
    const complete = sample('MATCH');
    const actual = complete.read();
    expect(actual.observedLabourMatches).toMatchObject([
      {
        planCommandId: plan.command.commandId,
        commandId: complete.match!.command.commandId,
        matched: '1',
        labourFactId: 'SOCIAL_MATCH_' + plan.command.commandId,
      },
    ]);
    expect(actual.pending.labourPlans).toEqual([]);
    expect(actual.dayStatus).toBe('NOT_CLOSED');
    expect(() => complete.read(8)).toThrow('DAY_ZERO_LABOUR_STAGE_REQUIRED');
    const pending = sample('PENDING');
    expect(pending.read()).toMatchObject({
      status: 'HOLD',
      dayStatus: 'NOT_CLOSED',
      observedLabourMatches: [],
      pending: { labourPlans: [{ planCommandId: plan.command.commandId }] },
    });
    expect(() => pending.read(6, true)).toThrow('EXACT_ORDERED_STAGE');
    const zero = sample('ZERO').read();
    expect(zero.observedLabourMatches).toMatchObject([
      { matched: '0', labourFactId: null },
    ]);
    // A verified zero match is a real result, but the stage still lacks its receipt.
    expect(zero.stages[5]).toMatchObject({
      sourceKind: 'OBSERVED',
      kind: 'PENDING',
    });
    expect(zero.stages[5]?.commands.length).toBeGreaterThan(0);
    expect(zero.pending.labourPlans).toEqual([]);
  });
  it('requires a complete issued fold, independent ledger snapshots, and exact day attribution', async () => {
    const { input, stage, original } = await business();
    const { pages, stages } = input;
    for (const bad of [
      [pages[0]!, pages[2]!],
      pages.slice(1),
      pages.slice(0, 2),
      [...pages.slice(0, 2), { ...pages[2]! }],
    ])
      expect(() => review({ ...input, pages: bad })).toThrow();
    for (const delta of [
      { observedFinancialFingerprint: digest('false') },
      { observedInventoryFingerprint: digest('false') },
      { observedPopulation: opening },
      { priorHistoryFingerprint: digest('other') },
      { closedHeadFactSha256: sha('other') },
    ])
      expect(() => review({ ...input, original: original(delta) })).toThrow();
    for (const bad of [
      stages.slice(1),
      stages.toReversed(),
      stages.with(11, stage(12, { kind: 'ZERO_EVENTS' })),
      stages.with(11, stage(12, { kind: 'ZERO_EVENTS', commandIds: [] })),
      stages.with(10, stage(11, { commandIds: ['COMMAND_PAGE_DAILY'] })),
      stages.with(1, stage(2, { populationFactIds: ['UNKNOWN'] })),
      stages.with(5, stage(6, { worldId: 'FOREIGN' })),
    ])
      expect(() => review({ ...input, stages: bad })).toThrow();
  });
  it('preserves the same daily evidence across page sizes and rejects a different preceding page', async () => {
    const { input } = await business();
    const f = createFinanceSocialContinuationFixture();
    const start = f.start(input.original.payload.head);
    const all = input.pages.flatMap((p) => p.lastPage.frames);
    const single = [view(start), view(f.append(start, all))];
    expect(review({ ...input, pages: single })).toEqual(review(input));
    const other = f.start(input.original.payload.head);
    const shifted = view(f.append(other, [await f.budget(other, 'OTHER')]));
    expect(() =>
      review({ ...input, pages: input.pages.with(1, shifted) }),
    ).toThrow('consecutive replay pages');
  });
  it('keeps every active stage pending while retaining actual postings and earlier explicit zeros', async () => {
    const empty = emptyDay();
    for (const stage of SETTLEMENT_STAGE_ENTRIES) {
      const index = stage.phase - 1;
      const pending = review(empty.withPrefix(index, 'PENDING'));
      expect(pending.stages[index]).toMatchObject({
        kind: 'PENDING',
        commands: [],
      });
      expect(pending.status).toBe('HOLD');
      expect(pending.pending.currentPhase).toMatchObject({ stageId: stage.id });
      if (stage.phase === 6 || stage.phase === 8) {
        expect(() => review(empty.withPrefix(index))).toThrow(
          'EXACT_ORDERED_STAGE',
        );
      } else {
        expect(review(empty.withPrefix(index)).stages[index]?.kind).toBe(
          'PENDING',
        );
      }
      expect(() => review(empty.withPrefix(index, 'OBSERVED'))).toThrow(
        'EXACT_ORDERED_STAGE',
      );
    }
    const actual = await business();
    const fx = review(actual.withPrefix(10));
    expect(fx.stages[9]).toMatchObject({
      sourceKind: 'ZERO_EVENTS',
      kind: 'PENDING',
    });
    expect(fx.stages[10]).toMatchObject({
      kind: 'PENDING',
      commands: [{ commandId: 'COMMAND_MIXED_FX_DAILY' }],
    });
    expect(fx.stages[10]?.commands[0]?.financialBatchIds).toHaveLength(2);
    expect(
      review(actual.withPrefix(10, 'PENDING')).stages[10]?.commands,
    ).toEqual(fx.stages[10]?.commands);
  });
  it('keeps empty prefixes pending even behind receipts and accepts future stages as pending', () => {
    const day = emptyDay();
    for (let count = 0; count < SETTLEMENT_STAGE_ENTRIES.length; count++) {
      const partial = day.withPrefix(count, 'PENDING');
      const stages = partial.stages.map((item, index) =>
        index > count ? day.stage(index + 1, { kind: 'PENDING' }) : item,
      );
      const output = review({ ...partial, stages });
      expect(
        output.stages
          .slice(0, count)
          .every(
            (row) => row.sourceKind === 'ZERO_EVENTS' && row.kind === 'PENDING',
          ),
      ).toBe(true);
      expect(
        output.stages.slice(count).every((row) => row.kind === 'PENDING'),
      ).toBe(true);
      expect(output.stages.map((row) => row.kind)).toEqual(
        review(partial).stages.map((row) => row.kind),
      );
      expect(output.missingPhaseReceipts).toEqual(
        output.stages.slice(count).map((row) => row.stageId),
      );
    }
  });
  it('withholds prior closure even when a replaced opening and its recomputed checksum agree', () => {
    const first = emptyDay();
    const prior = review(first.input);
    const second = originals(first.input.pages, prior.historyFingerprint);
    const full = second.withPrefix(15);
    expect(() => review(full)).toThrow('PRIOR_HISTORY_CHANGED');
    const rewritten = second.original({
      priorHistoryFingerprint: digest({
        worldId: first.input.frontier.worldId,
        startReceiptId: first.input.frontier.startReceiptId,
        boundaryIndex: '1',
        prefix: first.input.original.payload.seedFingerprint,
        population: afterBirth,
      }),
    });
    for (const original of [
      second.original({
        openingPopulation: opening,
        observedPopulation: opening,
      }),
      rewritten,
    ]) {
      const held = review({ ...full, original });
      expect(held.stages.every((s) => s.kind === 'PENDING')).toBe(true);
      expect(held).toMatchObject({
        status: 'HOLD',
        dayStatus: 'NOT_CLOSED',
        missingPhaseReceipts: [],
        pending: {
          currentPhase: null,
          priorBoundary: {
            boundaryIndex: '1',
            status: 'PENDING',
            reason: 'PRIOR_BOUNDARY_ORIGINAL_REQUIRED',
          },
        },
      });
    }
  });
  it('carries reported holds without crediting previous events twice', async () => {
    const { input } = await business();
    const old = review(input);
    const next = originals(input.pages, old.historyFingerprint);
    const result = review(next.input);
    expect(result.stages[0]?.kind).toBe('PENDING');
    expect(result.stages.every((s) => !s.commands.length)).toBe(true);
    expect(result.stages.slice(1).every((s) => s.kind === 'PENDING')).toBe(
      true,
    );
    expect(result.pending.budgetHolds).toEqual(old.pending.budgetHolds);
    expect(result.historyFingerprint).not.toBe(old.historyFingerprint);
    expect(() =>
      review({
        ...next.input,
        original: next.original({
          openingPopulation: opening,
          observedPopulation: opening,
        }),
      }),
    ).toThrow('PRIOR_HISTORY');
    expect(() =>
      review({
        ...next.input,
        original: next.original({ priorHistoryFingerprint: digest('rewrite') }),
      }),
    ).toThrow('PRIOR_HISTORY');
    expect(() => review({ ...next.input, stages: input.stages })).toThrow(
      'mixed lineage/version/snapshot evidence',
    );
  });
  it('rejects an opening with matching aggregate money but an unmatched asset/liability claim', () => {
    const f = createFinanceSocialContinuationFixture();
    const seed = createOpeningSeed(
      {
        ...f.f.seed,
        financialBatches: f.f.seed.financialBatches.map((batch) => ({
          ...batch,
          legs: batch.legs.map((leg) =>
            leg.account.accountId === 'TGA_LIABILITY'
              ? {
                  ...leg,
                  account: {
                    ...leg.account,
                    claimId: financialClaimId('OTHER_LIABILITY'),
                  },
                }
              : leg,
          ),
        })),
      },
      sha,
    );
    const start = prepareFinanceSocialReplayContinuation(
      {
        opening: rebuildV08LedgersFromLineage({ seed, sha256Hex: sha }),
        expectedHead: { worldVersion: '0', eventSequence: '0' },
        socialCountries: [f.social],
        fxOriginals: [],
        openingEncumbrances: [],
      },
      sha,
    );
    const initial = view(start);
    const closed = appendFinanceSocialReplayPage({
      continuation: start,
      page: { ...f.page(start, []), seedFingerprint: seed.fingerprint },
      sha256Hex: sha,
    });
    const { input } = originals([initial, view(closed)]);
    expect(() => review(input)).toThrow(
      'UNBALANCED_FINANCIAL_CLAIM_OR_CURRENCY',
    );
  });
  it('retains expired contractual rent and zero cash on an empty day without recording a charge', () => {
    const fixture = createBeneficialHousingRentChildCoreFixture(1);
    const parse = (source: unknown) => JSON.parse(packageSerialize(source));
    const parent = parseOpeningSeed(parse(fixture.parent), sha);
    const seed = parseOpeningSeed(parse(fixture.seed), sha);
    const receipt = verifyBeneficialHousingReclassification(
      parent,
      seed,
      parse(fixture.receipts[0]),
      sha,
    );
    const expectedHead = { worldVersion: '0', eventSequence: '0' };
    const start = prepareFinanceSocialReplayContinuation(
      {
        opening: rebuildV08LedgersFromLineage({ seed, sha256Hex: sha }),
        expectedHead,
        socialCountries: [],
        fxOriginals: [],
        openingEncumbrances: [],
        beneficialHousingRentReceipts: [receipt],
      },
      sha,
    );
    const initial = view(start);
    const end = appendFinanceSocialReplayPage({
      continuation: start,
      page: {
        schemaVersion: 'finance-social-replay-page-v1',
        worldId: initial.worldId,
        seedFingerprint: initial.seedFingerprint,
        fromHead: initial.head,
        throughHead: expectedHead,
        expectedHead,
        frames: [],
        framesSha256: digest([]),
      },
      sha256Hex: sha,
    });
    const { withPrefix, original } = originals([initial, view(end)]);
    retireFinanceSocialReplayContinuation(end);
    const population = {
      ...opening,
      countries: [
        {
          ...opening.countries[0]!,
          workingAge16To64: '15',
          total: '18',
          householdCount: '6',
        },
      ],
    };
    const result = review({
      ...withPrefix(6),
      original: original({
        openingPopulation: population,
        observedPopulation: population,
      }),
    });
    expect(result.stages[6]?.kind).toBe('PENDING');
    expect(result.status).toBe('HOLD');
    expect(result.rentStatements?.[0]?.leases[0]).toMatchObject({
      contractState: 'EXPIRED',
      totalDue: '30.000006',
      totalPaid: '0',
      outstanding: '30.000006',
      recordedPeriods: '0',
      oldestDueSimTime: '11',
      nextUnrecordedSimTime: '11',
    });
    expect(result.pending.nextDueRent).toMatchObject([
      {
        leaseId: 'LEASE_01',
        periodIndex: '0',
        dueSimTime: '11',
      },
    ]);
    expect(result.observedLabourMatches).toEqual([]);
    expect(result.stages.every((s) => !s.commands.length)).toBe(true);
    expect(result.dayStatus).toBe('NOT_CLOSED');
  });
  it('requires explicit zero originals and withholds day closure even with all 15 receipt identities', () => {
    const { input, withPrefix } = emptyDay();
    const supplied = withPrefix(15);
    expect(() => review({ ...supplied, stages: input.stages })).toThrow(
      'EXACT_ORDERED_STAGE',
    );
    const result = review(supplied);
    expect(result.pending.priorBoundary).toBeNull();
    expect(result.stages.every((s) => s.sourceKind === 'ZERO_EVENTS')).toBe(
      true,
    );
    expect(result.stages.every((s) => s.kind === 'PENDING')).toBe(true);
    expect(result.unmappedStages).toEqual(
      SETTLEMENT_STAGE_ENTRIES.slice(1).map((s) => s.id),
    );
    expect(result.missingPhaseReceipts).toEqual([]);
    expect(result.status).toBe('HOLD');
    expect(result.dayStatus).toBe('NOT_CLOSED');
    expect(() => review({ ...input, stages: [] })).toThrow('EXPLICIT_STAGE');
    expect(() =>
      review({
        ...input,
        frontier: { ...input.frontier, simTime: SimTime.fromTicks('86399999') },
      }),
    ).toThrow('EARLIEST');
  });
});
