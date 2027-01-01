/** Isolated originals, genuine Core H0, budget pages and public-service fold. */
import { expect, it } from 'vitest';
import * as D from '@econmind/core';
import * as replay from '@econmind/core/finance-social-replay-continuation';
import * as P from '../../apps/world-worker/src/persistence/postwar-paged-current-proof.js';
import {
  finishPostwarPagedReplay,
  readPostwarPagedDailyDomains,
} from '../../apps/world-worker/src/persistence/postwar-paged-finance-social-replay.js';
import { tradeTestOriginals } from './postwar-trade-source-evidence-fixture.js';
import * as C from '../../packages/core/src/index.js';
import {
  prepareFinanceSocialReplayContinuation,
  retireFinanceSocialReplayContinuation,
} from '../../packages/core/src/commands/finance-social-replay-continuation.js';
import {
  serviceFixture,
  serviceOpening,
} from './daily-public-services-phase.js';
import { createFinanceSocialContinuationFixture } from './finance-social-continuation-fixture.js';
import { mixedSha as sha } from './finance-social-fx-replay-fixture.js';

const hash = (v: unknown) => C.canonicalSha256(C.canonicalHashInput(v), sha);

async function journal() {
  const fixture = createFinanceSocialContinuationFixture();
  const { seed, initial: setup } = serviceOpening();
  const head = { worldVersion: '2', eventSequence: '4' };
  const start = () =>
    prepareFinanceSocialReplayContinuation(
      {
        ...setup,
        expectedHead: head,
        fxOriginals: [],
      },
      sha,
    );
  const opening = start();
  const envelope = await fixture.budget(opening, 'DAILY');
  const page1 = fixture.append(opening, [envelope]);
  const line = await fixture.budget(page1, 'LINE', 'APPROVE_NEW_LINE', 'DAILY');
  const end = fixture.append(page1, [line]);
  const f = serviceFixture(2, end);
  const {
    frontier,
    trace,
    country,
    policies,
    demand,
    supply,
    delivery,
    outstanding,
  } = f.input();
  const { worldId, startReceiptId, closedHeadFactSha256 } = frontier;
  const seedFingerprint = f.view.seedFingerprint;
  const scope = {
    worldId,
    startReceiptId,
    boundaryIndex: '2',
    closedHeadFactSha256,
    seedFingerprint,
    head,
  };
  const population = {
    countries: [
      {
        countryId: country,
        children0To15: '2',
        workingAge16To64: '7',
        retired65Plus: '1',
        total: '10',
        householdCount: '4',
      },
    ],
    appliedFactBindings: [],
  };
  const prefix = [envelope, line].reduce(
    (prior, frame) => hash({ prior, frame }),
    seedFingerprint,
  );
  const original = C.createFoundationFact<C.DailyBusinessOriginal>({
    trace,
    factRef: 'DAY.BOOKS',
    sourceRef: 'TEST.BOOKS',
    predecessorFactRefs: ['PRIOR.DAY'],
    payload: {
      ...scope,
      priorHistoryFingerprint: hash({
        worldId,
        startReceiptId,
        boundaryIndex: '1',
        prefix,
        population,
      }),
      openingPopulation: population,
      observedPopulation: population,
      populationFacts: [],
      observedFinancialFingerprint: hash(f.view.result.financialState),
      observedInventoryFingerprint: hash(f.view.result.inventoryState),
    },
  });
  const makeStages = (serviceKind: C.DailyStageOriginal['kind']) =>
    C.SETTLEMENT_STAGE_ENTRIES.map((s, i) =>
      C.createFoundationFact<C.DailyStageOriginal>({
        trace,
        factRef: 'STAGE.' + s.phase,
        sourceRef: 'TEST.STAGE.' + s.phase,
        predecessorFactRefs: [original.factRef],
        payload: {
          ...scope,
          stageId: s.id,
          commandIds: [],
          populationFactIds: [],
          phaseReceiptFactSha256:
            frontier.currentBoundaryPhaseReceipts[i]?.factSha256 ?? null,
          kind: s.phase === 8 ? serviceKind : 'ZERO_EVENTS',
        },
      }),
    );
  const request: C.PagedDailyPreparationRequest = {
    frontier,
    trace,
    original,
    stages: makeStages('PENDING'),
    publicServices: {
      country,
      policies,
      demand,
      supply,
      delivery,
      outstanding,
    },
  };
  const { treasuryAsset: t, treasuryLiability: l } = setup.fxOriginals[0]!;
  const funding: C.PublicServiceTreasuryOriginal = {
    countryId: country,
    seedFingerprint,
    payerRole: 'GOV',
    accountClass: 'TGA_ASSET',
    accountNature: 'CANONICAL_OPENING_SEED_FINANCIAL_ASSET',
    payerEntityId: t.ownerId,
    issuerEntityId: l.ownerId,
    currency: t.currency,
    accountRef: t.accountId,
    counterpartAccountId: l.accountId,
    claimId: t.claimId!,
  };
  retireFinanceSocialReplayContinuation(end);
  function read(
    input: C.PagedDailyPreparationRequest,
    fund?: C.PublicServiceTreasuryOriginal,
  ) {
    const reader = C.createPagedDailyPreparation(input, sha, fund);
    let cursor = start();
    try {
      reader.observe(cursor);
      cursor = fixture.append(cursor, [envelope]);
      reader.observe(cursor);
      cursor = fixture.append(cursor, [line]);
      reader.observe(cursor);
      return reader.finish(cursor);
    } finally {
      retireFinanceSocialReplayContinuation(cursor);
    }
  }
  return {
    read,
    request,
    funding,
    makeStages,
    seed,
    setup,
    envelope,
    line,
    start,
    fixture,
  };
}

it('rejects another issued cursor or changed originals after reading a page', async () => {
  const { request, funding, envelope, line, start, fixture } = await journal();
  const held = { ...request, stages: [...request.stages] };
  const reader = C.createPagedDailyPreparation(held, sha, funding);
  const opening = start();
  reader.observe(opening);
  const end = fixture.append(opening, [envelope, line]);
  const other = fixture.append(start(), [envelope, line]);
  try {
    reader.observe(end);
    expect(() => reader.finish(other)).toThrow(
      'SAME_HELD_ORIGINALS_AND_CURSOR',
    );
    held.stages.pop();
    expect(() => reader.finish(end)).toThrow('SAME_HELD_ORIGINALS_AND_CURSOR');
  } finally {
    retireFinanceSocialReplayContinuation(end);
    retireFinanceSocialReplayContinuation(other);
  }
});

it('reads day-two services, welfare and earlier budget holds from one paged ledger without an FX trade', async () => {
  const { read, request, funding, makeStages } = await journal();
  const result = read(request, funding);
  expect(result.dayStatus).toBe('NOT_CLOSED');
  expect(result.pending.budgetHolds).toHaveLength(1);
  expect(result.stages.every((s) => !s.commands.length)).toBe(true);
  expect(result.status).toBe('HOLD');
  expect(result.stages[7]?.kind).toBe('PENDING');
  expect(result.publicServices?.status).toBe('HOLD');
  expect(result.publicServices?.reasons.length).toBeGreaterThan(0);
  for (const name of ['rows', 'unpaid', 'arrears'])
    expect(result.publicServices).not.toHaveProperty(name);
  expect(result).not.toHaveProperty('gdp');
  expect(() => read(request)).toThrow('PAIRED_TREASURY_ORIGINAL');
  expect(() => read(request, { ...funding, claimId: 'WRONG' })).toThrow(
    'TREASURY_MIRROR',
  );
  expect(() =>
    read({ ...request, stages: makeStages('ZERO_EVENTS') }, funding),
  ).toThrow('EXACT_ORDERED_STAGE');
  expect(() =>
    read({ ...request, stages: makeStages('OBSERVED') }, funding),
  ).toThrow('EXACT_ORDERED_STAGE');
  const { publicServices, ...missing } = request;
  expect(publicServices).toBeDefined();
  const unresolved = read(missing);
  expect(unresolved.publicServices).toBeNull();
  expect(unresolved.stages[7]?.kind).toBe('PENDING');
  expect(unresolved.status).toBe('HOLD');
  for (const kind of ['ZERO_EVENTS', 'OBSERVED'] as const) {
    expect(() => read({ ...missing, stages: makeStages(kind) })).toThrow(
      'EXACT_ORDERED_STAGE',
    );
  }
});

it('uses the Worker package fold for daily preparation and an undelivered trade before retiring the cursor', async () => {
  const { request, funding, seed, setup, envelope, line } = await journal();
  // Package and source own different issued-object registries. Reconstruct
  // the opening and decode the two actual budget frames in the Worker graph.
  const decode = (key: string, value: unknown) =>
    key === 'simTime' && typeof value === 'string'
      ? D.SimTime.fromTicks(value)
      : value;
  const held: D.PagedDailyPreparationRequest = JSON.parse(
    C.canonicalSerialize(request),
    decode,
  );
  const reader = D.createPagedDailyPreparation(held, sha, funding);
  const anchor = {
    worldId: held.frontier.worldId,
    seedFingerprint: held.original.payload.seedFingerprint,
    expectedHead: held.original.payload.head,
  };
  let cursor = replay.prepareFinanceSocialReplayContinuation(
    {
      opening: D.rebuildV08LedgersFromLineage({
        seed: D.parseOpeningSeed(JSON.parse(C.canonicalSerialize(seed)), sha),
        sha256Hex: sha,
      }),
      expectedHead: anchor.expectedHead,
      socialCountries: setup.socialCountries,
      openingEncumbrances: setup.openingEncumbrances,
      fxOriginals: [],
    },
    sha,
  );
  let proof = P.createPostwarPagedCurrentProof(cursor);
  let finishing = false;
  try {
    reader.observe(cursor);
    for (const item of [envelope, line]) {
      const frames: replay.FinanceSocialReplayPage['frames'] = JSON.parse(
        C.canonicalSerialize([item]),
        decode,
      );
      const page = {
        schemaVersion: 'finance-social-replay-page-v1' as const,
        ...anchor,
        fromHead: replay.readFinanceSocialReplayContinuation(cursor).head,
        throughHead: {
          worldVersion: item.transition.worldVersionAfter,
          eventSequence: item.events.at(-1)!.sequence,
        },
        frames,
        framesSha256: D.canonicalSha256(D.canonicalHashInput(frames), sha),
      };
      cursor = replay.appendFinanceSocialReplayPage({
        continuation: cursor,
        page,
        sha256Hex: sha,
      });
      proof = P.advancePostwarPagedCurrentProof({
        proof,
        continuation: cursor,
      });
      reader.observe(cursor);
    }
    const day = reader.finish(cursor);
    const deal: D.TradeDealOriginal = {
      basis: {
        kind: 'ACTIVE_SIGNED_CONTRACT',
        contractRef: 'DEAL',
        versionRef: 'V1',
        activeSignedVersionRef: 'V1',
        sellerSignatureRef: 'SELLER',
        buyerSignatureRef: 'BUYER',
      },
      buyerCountryId: 'COUNTRY_01',
      sellerCountryId: 'COUNTRY_02',
      effectiveSimTime: '1',
      deliveryStartAt: '1',
      deliveryDueSimTime: '2',
      deliveryLocationId: 'PORT',
      commodityId: 'GRAIN',
      quantity: { amount: '2', unit: 'tonne' },
      price: { amount: '3', currency: 'GCU', perUnit: 'tonne' },
      transfers: [],
    };
    finishing = true;
    const completed = finishPostwarPagedReplay({
      ...anchor,
      proof,
      continuation: cursor,
      dailyObservation: day,
      goodsFrontier: { observedSimTime: day.frontier.boundarySimTime },
    });
    expect(completed.goodsFrontier?.obligations).toBe(day.pending.goods);
    const page = {
      ...completed,
      currentProof: proof,
      seedPins: {
        worldId: anchor.worldId,
        seedFingerprint: anchor.seedFingerprint,
        seedId: seed.seedId,
        admissionRef: 'TEST_ONLY_ADMISSION_NOT_PG',
      },
    };
    const {
      input: { originals, expected },
    } = tradeTestOriginals(
      page,
      deal,
      'contract',
      day.frontier.boundarySimTime,
    );
    const summary = readPostwarPagedDailyDomains(day, page, {
      originals,
      expected,
    });
    expect(summary.domains).toMatchObject({
      DAILY: { status: 'HOLD' },
      SOCIAL: { status: 'HOLD' },
      RENT: { status: 'HOLD', reasons: ['RENT_ORIGINALS_REQUIRED'] },
      TRADE: { status: 'PREPARATION_ONLY' },
    });
    expect(summary.rentStatements).toBeNull();
    expect(summary.domains.DAILY.reasons).toContain(
      'PRIOR_BOUNDARY_ORIGINAL_REQUIRED',
    );
    expect(summary.domains.DAILY.reasons).toContain(
      'CURRENT_PHASE_BUSINESS_EVIDENCE_REQUIRED',
    );
    expect(summary.tradeCutoff).toBe('PAGED_GOODS_FRONTIER_DATA_ONLY');
    expect(summary.publicServices).not.toHaveProperty('rows');
    expect(summary.status).toBe('HOLD');
    expect(summary.dayStatus).toBe('NOT_CLOSED');
    const { goodsFrontier, ...withoutCutoff } = page;
    expect(goodsFrontier?.observedSimTime).toBe(day.frontier.boundarySimTime);
    // The held daily fold supplies this exact obligations array. A second array
    // with matching public fields must not be spliced into the same observation.
    expect(() =>
      readPostwarPagedDailyDomains(
        day,
        {
          ...page,
          goodsFrontier: {
            ...goodsFrontier!,
            obligations: Object.freeze([...goodsFrontier!.obligations]),
          },
        },
        { originals, expected },
      ),
    ).toThrow('same complete daily');
    expect(
      readPostwarPagedDailyDomains(day, withoutCutoff, { originals, expected }),
    ).toMatchObject({
      domains: {
        TRADE: {
          status: 'HOLD',
          evidence: 'PENDING',
          reasons: ['UNVERIFIED_TRADE_CUTOFF'],
        },
      },
      trade: null,
      tradeCutoff: null,
    });
    for (const missing of [
      undefined,
      { originals: { contracts: originals.contracts }, expected },
    ]) {
      expect(readPostwarPagedDailyDomains(day, page, missing)).toMatchObject({
        domains: {
          TRADE: { status: 'HOLD', reasons: ['TRADE_ORIGINALS_REQUIRED'] },
        },
        trade: null,
      });
    }
    expect(() => readPostwarPagedDailyDomains({ ...day }, page)).toThrow(
      'SAME_ISSUED_DAILY_OBSERVATION',
    );
    expect(() =>
      readPostwarPagedDailyDomains(day, {
        ...page,
        seedPins: { ...page.seedPins, seedFingerprint: '0'.repeat(64) },
      }),
    ).toThrow('same complete daily');
    expect(() =>
      readPostwarPagedDailyDomains(day, page, {
        originals,
        expected: {
          ...expected,
          trace: {
            ...expected.trace,
            snapshotAt: { ...expected.trace.snapshotAt, amount: '2' },
          },
        },
      }),
    ).toThrow('same complete daily');
    const trade = summary.trade!;
    expect(() => replay.readFinanceSocialReplayContinuation(cursor)).toThrow(
      'genuine live continuation',
    );
    expect(trade.rows[0]).toMatchObject({
      overdueDelivery: true,
      undelivered: { amount: '2' },
      paid: { amount: '0' },
      deliveredUnpaid: { amount: '0' },
      deliveries: [],
      payments: [],
    });
    expect(day.pending.goods).toHaveLength(0);
    expect(day.status).toBe('HOLD');
    expect(day.publicServices?.scope.worldVersion).toBe(
      trade.head.worldVersion,
    );
    expect(day.dayStatus).toBe('NOT_CLOSED');
  } finally {
    P.retirePostwarPagedCurrentProof(proof);
    if (!finishing) replay.retireFinanceSocialReplayContinuation(cursor);
  }
});
