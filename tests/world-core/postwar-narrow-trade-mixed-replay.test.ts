/** Full ordered TEST_ONLY Core economic frames, never a DB/source approval. */
import { describe, it, expect } from 'vitest';
import { readPostwarPagedTradeSourceEvidence } from '../../apps/world-worker/src/persistence/postwar-trade-source-evidence.js';
import {
  tradeTestOriginals,
  type TradeTestPage,
} from '../support/postwar-trade-source-evidence-fixture.js';
import * as C from '../../packages/core/src/index.js';
import { tradeReceiptBalances } from '../../packages/core/src/transfers/postwar-trade-obligations.js';
import {
  prepareFinanceSocialReplayContinuation,
  appendFinanceSocialReplayPage,
  readPostwarNarrowGoodsReceiptHistory,
  readFinanceSocialReplayContinuation,
  retireFinanceSocialReplayContinuation,
} from '../../packages/core/src/commands/finance-social-replay-continuation.js';
import {
  prepareFinanceSocialLedger,
  prepareFinanceSocialLedgerFromOpening,
  replayPreparedFinanceSocialFxLedger,
  type FinanceSocialFxOriginal,
  type FinanceSocialFxOpeningEncumbrance,
} from '../../packages/core/src/commands/finance-social-prepared-ledger.js';
import {
  prepareFinanceNativeBudgetTransition,
  prepareFinanceNativeBudgetFinancialReplay,
  readPostwarNarrowGoodsLifecycleFrontier,
  type FinanceNativeBudgetPolicy,
  type FinanceNativeBudgetCanonicalFrame,
  type FinanceNativeBudgetSource,
} from '../../packages/core/src/commands/finance-budget-native.js';
import {
  mixedFinancialFixture,
  mixedSocialOriginal,
  mixedFxFrame,
  withMixedTestProof,
  mixedWorld as world,
  mixedSha as sha,
} from '../support/finance-social-fx-replay-fixture.js';
import { canonicalSerialize as distSerialize } from '@econmind/core';
import { createV10TwoCountryTestFixture } from '../support/v10-two-country-fixture.js';
import { createPostwarDayOneFxQuoteData } from '../../packages/core/src/finance/postwar-day-one-treasury-fx.js';
const at = '2026-10-29T00:00:00.000Z';
function combinedFixture() {
  const fx = mixedFinancialFixture(),
    trade = createV10TwoCountryTestFixture();
  const tradeSeed = C.parseOpeningSeed(
    JSON.parse(distSerialize(trade.openingSeed)),
    sha,
  );
  const account = (a: C.FinancialAccount) =>
    C.createFinancialAccount({ ...a, worldId: world });
  const inventoryAccount = (a: C.InventoryAccount) =>
    C.createInventoryAccount({ ...a, worldId: world });
  const seed = C.createOpeningSeed(
    {
      ...fx.seed,
      seedId: C.openingSeedId('SEED_GOODS_FX_TEST_ONLY'),
      sources: [...fx.seed.sources, ...tradeSeed.sources],
      inventoryEntries: tradeSeed.inventoryEntries.map((e) => ({
        ...e,
        account: inventoryAccount(e.account),
      })),
      financialBatches: [
        ...fx.seed.financialBatches,
        ...tradeSeed.financialBatches.map((b) => ({
          ...b,
          legs: b.legs.map((l) => ({ ...l, account: account(l.account) })),
        })),
      ],
    },
    sha,
  );
  const ledgers = C.rebuildV08LedgersFromLineage({ seed, sha256Hex: sha });
  const { quoteRef: oldRef, quoteSha256: oldHash, ...quoteIntent } = fx.quote;
  void oldRef;
  void oldHash;
  const quote = createPostwarDayOneFxQuoteData(
    { ...quoteIntent, seedFingerprint: seed.fingerprint },
    sha,
  );
  return {
    ...fx,
    seed,
    financial: ledgers.financial,
    inventory: ledgers.inventory,
    ledgers,
    quote,
    payload: {
      ...fx.payload,
      quoteRef: quote.quoteRef,
      expectedQuoteSha256: quote.quoteSha256,
    },
    trade,
    source: inventoryAccount(
      tradeSeed.inventoryEntries.find(
        (e) =>
          C.canonicalSerialize(e.account) ===
          distSerialize(trade.inventoryAccounts.sellerAvailable),
      )!.account,
    ),
  };
}
function setup() {
  const f = combinedFixture(),
    social = mixedSocialOriginal(),
    a = f.accounts;
  const fxOriginals: FinanceSocialFxOriginal[] = [
    {
      quote: f.quote,
      treasuryAsset: a.treasuryAsset,
      treasuryLiability: a.treasuryLiability,
      bankSettlementAsset: a.bankSettlementAsset,
      bankSettlementLiability: a.bankSettlementLiability,
      bankGcuAsset: a.bankGcuAsset,
    },
  ];
  const openingEncumbrances: FinanceSocialFxOpeningEncumbrance[] = [
    {
      reference: 'OPENING_TREASURY_TEST_ONLY',
      accountId: a.treasuryAsset.accountId,
      amount: '200',
      currency: 'XAA',
    },
    {
      reference: 'OPENING_BANK_GCU_TEST_ONLY',
      accountId: a.bankGcuAsset.accountId,
      amount: '10',
      currency: 'GCU',
    },
  ];
  const prepared = prepareFinanceSocialLedgerFromOpening(f.ledgers, sha);
  const replay = (frames: readonly FinanceNativeBudgetCanonicalFrame[]) =>
    replayPreparedFinanceSocialFxLedger({
      prepared,
      frames,
      socialCountries: [social],
      openingEncumbrances,
      fxOriginals,
      expectedHead: {
        worldVersion: frames.at(-1)?.transition.worldVersionAfter ?? '0',
        eventSequence: frames.at(-1)?.events.at(-1)?.sequence ?? '0',
      },
      sha256Hex: sha,
    });
  const policy: FinanceNativeBudgetPolicy = {
    schemaVersion: 'finance-native-budget-policy-v1',
    ruleRef: 'FINANCE_ORDINARY_SELF_ADMINISTRATION_FULL_V1',
    ruleRevision: 'TEST_ONLY_RULE',
    sourceDocumentSHA256: 'sha256:' + 'a'.repeat(64),
    normativeUnits: [
      'FINANCE-U0247',
      'FINANCE-U0252',
      'FINANCE-U0265',
      'FINANCE-U0295',
    ],
    worldId: world,
    countryId: 'COUNTRY_01',
    governmentEntityId: a.treasuryAsset.ownerId,
    currency: 'XAA',
    envelopeRef: 'ENVELOPE_MIXED_FX_TEST_ONLY',
    effectivePeriodRef: 'PERIOD_TEST_ONLY',
    periodRevision: 'REV_TEST_ONLY',
    validFromSimTime: '0',
    validUntilSimTime: '86400000',
    requestingOfficeId: 'FINANCE',
    programmeOwnerOfficeId: 'FINANCE',
    classification: 'ORDINARY_DEPARTMENTAL',
    funding: 'FULL_UNCONDITIONAL',
    requiredApprovalOffices: ['FINANCE'],
  };
  const source = (
    frames: readonly FinanceNativeBudgetCanonicalFrame[],
  ): FinanceNativeBudgetSource => {
    const current = replay(frames),
      opening = [openingEncumbrances[0]!];
    return {
      policy,
      binding: {
        seedRef: f.seed.seedId,
        seedFingerprint: f.seed.fingerprint,
        admissionRef: 'TEST_ONLY_ADMISSION',
        financialSourceId: f.seed.sources[0]!.sourceId,
        originalsSHA256: 'sha256:' + 'b'.repeat(64),
        policyHash: C.canonicalSha256(C.canonicalHashInput(policy), sha),
        treasuryAccountId: a.treasuryAsset.accountId,
        treasuryClaimId: a.treasuryAsset.claimId!,
        openingEncumbranceHash: C.canonicalSha256(
          C.canonicalHashInput(opening),
          sha,
        ),
      },
      openingEncumbrances: opening,
      financialState: current.financial,
      mixedPrefixEvidence: current.mixedPrefixEvidence,
      frames,
      worldVersion: current.budgetState.worldVersion,
      eventSequence: current.budgetState.eventSequence,
    };
  };
  const command = (
    operation: 'SET_ENVELOPE' | 'APPROVE_NEW_LINE',
    frames: readonly FinanceNativeBudgetCanonicalFrame[],
    identity: string,
    amount: string,
  ) =>
    C.parseCanonicalCommand(
      {
        schemaVersion: C.COMMAND_SCHEMA_VERSION,
        worldId: world,
        countryId: 'COUNTRY_01',
        officeId: 'FINANCE',
        actorId: 'ACTOR_TEST_ONLY_MIXED',
        authSubject: '11111111-1111-4111-8111-111111111111',
        commandId: 'COMMAND_MIXED_' + identity,
        idempotencyKey: 'KEY_MIXED_' + identity,
        commandType: 'CORE_FINANCE_BUDGET_APPROPRIATION_V1',
        expectedWorldVersion:
          frames.at(-1)?.transition.worldVersionAfter ?? '0',
        simTime: '1',
        correlationId: 'CORRELATION_MIXED_' + identity,
        submittedAtReal: at,
        payload: {
          operation,
          scope: {
            worldId: world,
            countryId: 'COUNTRY_01',
            entityRef: policy.governmentEntityId,
            envelopeRef: policy.envelopeRef,
            effectivePeriodRef: policy.effectivePeriodRef,
          },
          currency: 'XAA',
          amount,
          envelopeRevisionRef: 'ENVELOPE_REV_MIXED',
          lineRef: operation === 'SET_ENVELOPE' ? null : 'LINE_MIXED_FX',
          revisionRef:
            operation === 'SET_ENVELOPE'
              ? 'ENVELOPE_REV_MIXED'
              : 'LINE_REV_MIXED',
          predecessorRevisionRef: null,
        },
      },
      sha,
    );
  const budgetFrame = async (
    operation: 'SET_ENVELOPE' | 'APPROVE_NEW_LINE',
    frames: readonly FinanceNativeBudgetCanonicalFrame[],
    identity: string,
    amount: string,
  ) => {
    const c = command(operation, frames, identity, amount),
      s = source(frames);
    const value = await withMixedTestProof(c, 'FINANCE_BUDGET', (proof) =>
      prepareFinanceNativeBudgetTransition({
        command: c,
        authorization: proof,
        source: s,
        recordedAtReal: at,
        sha256Hex: sha,
      }),
    );
    return {
      command: c,
      events: value.transition.events,
      transition: value.transition,
      receipt: value.receipt,
      financialPostingBatches: [],
      inventoryPostings: [],
    };
  };
  return {
    f,
    social,
    fxOriginals,
    openingEncumbrances,
    prepared,
    replay,
    policy,
    source,
    command,
    budgetFrame,
  };
}

function goodsFrame(
  f: ReturnType<typeof setup>,
  frames: readonly FinanceNativeBudgetCanonicalFrame[],
  kind: 'RESERVE' | 'SHIP' | 'DELIVER',
  transfer?: C.CanonicalCommand,
  lot = '',
  simTime = '1',
): FinanceNativeBudgetCanonicalFrame {
  const current = f.replay(frames),
    version = current.budgetState.worldVersion,
    after = String(BigInt(version) + 1n),
    source = f.f.source,
    trade = f.f.trade,
    id = 'COMMAND_GOODS_' + kind + lot;
  const payload =
    kind === 'RESERVE'
      ? {
          schemaVersion: 'core-goods-transfer-v1',
          commodityId: 'GRAIN',
          sellerCountryId: trade.countries.seller,
          buyerCountryId: trade.countries.buyer,
          quantity: { amount: '2', unit: source.unit },
          price: { amount: '3', currency: 'GCU', perUnit: source.unit },
          assetSource: {
            batchId: source.batchId,
            physicalLocationId: source.physicalLocationId,
            titleHolderId: source.titleHolderId,
            riskBearerId: source.riskBearerId,
            economicRecognitionId: source.economicRecognitionId,
          },
          paymentSource: 'BUYER_TREASURY_GCU',
          policyVersion: 'V10_TREASURY_GCU_V1',
          threshold: {
            policyVersion: 'V10_TREASURY_GCU_THRESHOLD_V1',
            maxSettlement: { amount: '6', currency: 'GCU' },
          },
          expiresAtReal: '2026-10-29T00:10:00.000Z',
        }
      : {
          schemaVersion:
            kind === 'SHIP'
              ? 'core-goods-shipment-v1'
              : 'core-goods-delivery-v1',
          shipmentId: 'SHIPMENT_GOODS_TEST_ONLY' + lot,
          transferCommandId: transfer!.commandId,
          transferFingerprint: transfer!.fingerprint,
          ...(kind === 'DELIVER'
            ? {
                buyerTreasuryAccountId:
                  trade.financialAccounts.buyerTreasury.accountId,
                sellerSettlementAccountId:
                  trade.financialAccounts.sellerSettlement.accountId,
                destination: {
                  physicalLocationId:
                    trade.inventoryAccounts.buyerAvailable.physicalLocationId,
                  titleHolderId:
                    trade.inventoryAccounts.buyerAvailable.titleHolderId,
                  riskBearerId:
                    trade.inventoryAccounts.buyerAvailable.riskBearerId,
                  economicRecognitionId:
                    trade.inventoryAccounts.buyerAvailable
                      .economicRecognitionId,
                },
              }
            : {}),
        };
  const command = C.parseCanonicalCommand(
    {
      schemaVersion: C.COMMAND_SCHEMA_VERSION,
      worldId: world,
      countryId: trade.countries.seller,
      officeId: kind === 'RESERVE' ? 'TRADE' : null,
      actorId: 'ACTOR_GOODS_TEST_ONLY',
      authSubject: '11111111-1111-4111-8111-111111111111',
      commandId: id,
      commandType:
        kind === 'RESERVE'
          ? 'CORE_GOODS_TRANSFER_V1'
          : kind === 'SHIP'
            ? 'CORE_GOODS_SHIPMENT_V1'
            : 'CORE_GOODS_DELIVERY_V1',
      expectedWorldVersion: version,
      idempotencyKey: 'KEY_' + id,
      simTime,
      submittedAtReal: at,
      correlationId: 'CORRELATION_' + id,
      payload,
    },
    sha,
  );
  const event = C.parseAuthoritativeEvent(
    {
      schemaVersion: C.EVENT_SCHEMA_VERSION,
      eventId: 'EVENT_' + id,
      eventType:
        kind === 'RESERVE'
          ? 'NARROW_TREASURY_GCU_RESERVED_V1'
          : kind === 'SHIP'
            ? 'NARROW_TREASURY_GCU_SHIPPED_V1'
            : 'NARROW_TREASURY_GCU_DELIVERED_V1',
      worldId: world,
      causationCommandId: id,
      correlationId: command.correlationId,
      worldVersion: after,
      sequence: String(BigInt(current.budgetState.eventSequence) + 1n),
      simTime,
      recordedAtReal: at,
      correctsEventId: null,
      payload:
        kind === 'RESERVE'
          ? {
              schemaVersion: 'narrow-treasury-gcu-reservation-event-v1',
              transferFingerprint: command.fingerprint,
            }
          : {
              schemaVersion:
                kind === 'SHIP'
                  ? 'narrow-treasury-gcu-shipment-event-v1'
                  : 'narrow-treasury-gcu-delivery-event-v1',
              shipmentId: 'SHIPMENT_GOODS_TEST_ONLY' + lot,
              transferCommandId: transfer!.commandId,
              transferFingerprint: transfer!.fingerprint,
            },
    },
    sha,
  );
  const transition = C.createAuthoritativeTransition({
      command,
      events: [event],
      worldVersionBefore: version,
      worldVersionAfter: after,
    }),
    receipt = C.createFinalCommandReceipt({
      command,
      transition,
      outcome: 'COMMITTED',
      reasonCode: null,
      simTime: command.simTime,
      recordedAtReal: at,
    }),
    inventory = current.inventory!;
  if (kind === 'RESERVE') {
    const posting = C.createReservationPosting(
      {
        schemaVersion: 'inventory-posting-v1',
        postingId: C.inventoryPostingId('POSTING_' + id),
        worldId: world,
        causationCommandId: command.commandId,
        causationEventIds: transition.eventIds,
        worldVersionBefore: version,
        worldVersionAfter: after,
        simTime: command.simTime,
        command,
        transition,
        quantity: C.Quantity.from('2', source.unit),
        source,
        destination: C.createInventoryAccount({
          ...source,
          bucket: 'RESERVED',
          reservationId: C.inventoryReservationId(
            'RESERVATION_GOODS_TEST_ONLY' + lot,
          ),
        }),
      },
      sha,
    );
    return {
      command,
      events: [event],
      transition,
      receipt,
      inventoryPostings: [posting],
      financialPostingBatches: [],
    };
  }
  if (kind === 'SHIP') {
    const result = C.shipNarrowTreasuryGcuTransfer({
      shipmentCommand: command,
      transferCommand: transfer!,
      inventoryState: inventory,
      postingId: C.inventoryPostingId('POSTING_' + id),
      source: inventory.balances.find((b) => b.account.bucket === 'RESERVED')!
        .account,
      transition,
      causationEventIds: transition.eventIds,
      sha256Hex: sha,
    });
    return {
      command,
      events: [event],
      transition,
      receipt,
      inventoryPostings: [result.posting],
      financialPostingBatches: [],
    };
  }
  const result = C.deliverNarrowTreasuryGcuTransfer({
    deliveryCommand: command,
    transferCommand: transfer!,
    inventoryState: inventory,
    financialState: current.financial,
    inventoryPostingId: C.inventoryPostingId('POSTING_' + id),
    financialBatchId: C.financialPostingBatchId('BATCH_GOODS_DELIVERY' + lot),
    buyerTreasuryLegId: C.financialPostingLegId('LEG_GOODS_BUYER' + lot),
    sellerSettlementLegId: C.financialPostingLegId('LEG_GOODS_SELLER' + lot),
    buyerTreasury: current.financial.accounts.find(
      (a) =>
        a.accountId ===
        C.financialAccountId(trade.financialAccounts.buyerTreasury.accountId),
    )!,
    sellerSettlement: current.financial.accounts.find(
      (a) =>
        a.accountId ===
        C.financialAccountId(
          trade.financialAccounts.sellerSettlement.accountId,
        ),
    )!,
    source: inventory.balances.find((b) => b.account.bucket === 'IN_TRANSIT')!
      .account,
    transition,
    causationEventIds: transition.eventIds,
    sha256Hex: sha,
  });
  return {
    command,
    events: [event],
    transition,
    receipt,
    inventoryPostings: [result.posting],
    financialPostingBatches: [result.settlement],
  };
}
async function chain(deliveredAt = '1') {
  const f = setup(),
    frames: FinanceNativeBudgetCanonicalFrame[] = [];
  frames.push(await f.budgetFrame('SET_ENVELOPE', frames, 'SET', '100'));
  const fx = await mixedFxFrame({
    financial: f.replay(frames).financial,
    original: f.f,
    sequence: '2',
    identity: 'GOODS',
  });
  frames.push(fx);
  const reserve = goodsFrame(f, frames, 'RESERVE');
  frames.push(reserve);
  const shipment = goodsFrame(f, frames, 'SHIP', reserve.command);
  frames.push(shipment);
  const delivery = goodsFrame(
    f,
    frames,
    'DELIVER',
    reserve.command,
    '',
    deliveredAt,
  );
  frames.push(delivery);
  return { f, frames, reserve, shipment, delivery };
}
describe('complete Budget/FX/Goods current ledger replay (TEST_ONLY economic originals)', () => {
  it('derives only actual unfinished Goods lifecycle from genuine complete mixed replay; does not fabricate due time or route', async () => {
    const { f, frames, reserve, shipment } = await chain();
    const frontier = (n: number) => {
      const exact = frames.slice(0, n);
      const x = f.replay(exact);
      return readPostwarNarrowGoodsLifecycleFrontier({
        evidence: x.mixedPrefixEvidence,
        worldId: world,
        frames: exact,
        sha256Hex: sha,
      });
    };
    expect(frontier(2)).toEqual([]);
    const reserved = frontier(3);
    expect(reserved).toHaveLength(1);
    expect(reserved[0]).toMatchObject({
      transferCommandId: reserve.command.commandId,
      transferFingerprint: reserve.command.fingerprint,
      nextOperation: 'SHIPMENT',
      shipmentId: null,
      quantity: { amount: '2' },
    });
    const shipped = frontier(4);
    expect(shipped).toHaveLength(1);
    expect(shipped[0]).toMatchObject({
      transferCommandId: reserve.command.commandId,
      nextOperation: 'DELIVERY',
      shipmentId: JSON.parse(shipment.command.canonicalPayload).shipmentId,
    });
    expect(frontier(5)).toEqual([]);
    const x = f.replay(frames.slice(0, 3));
    expect(() =>
      readPostwarNarrowGoodsLifecycleFrontier({
        evidence: x.mixedPrefixEvidence,
        worldId: world,
        frames: frames.slice(0, 4),
        sha256Hex: sha,
      }),
    ).toThrow();
    expect(() =>
      readPostwarNarrowGoodsLifecycleFrontier({
        evidence: {} as never,
        worldId: world,
        frames: frames.slice(0, 3),
        sha256Hex: sha,
      }),
    ).toThrow();
    expect('dueSimTime' in shipped[0]!).toBe(false);
    expect('destination' in shipped[0]!).toBe(false);
  });

  it('retains original movement and single payment evidence across complete replay pages', async () => {
    const { f, frames, reserve, shipment, delivery } = await chain();
    const headAt = (n: number) => ({
      worldVersion: frames[n - 1]?.transition.worldVersionAfter ?? '0',
      eventSequence: frames[n - 1]?.events.at(-1)?.sequence ?? '0',
    });
    const read = (ends: number[]) => {
      const expectedHead = headAt(ends.at(-1)!);
      const anchor = {
        worldId: world,
        seedFingerprint: f.f.seed.fingerprint,
        expectedHead,
      };
      let cursor = prepareFinanceSocialReplayContinuation(
        {
          opening: f.f.ledgers,
          socialCountries: [f.social],
          fxOriginals: f.fxOriginals,
          openingEncumbrances: f.openingEncumbrances,
          expectedHead,
        },
        sha,
      );
      let from = 0;
      const request = () => ({
        continuation: cursor,
        ...anchor,
        transferCommandId: reserve.command.commandId,
        observedSimTime: '1',
      });
      for (const end of ends) {
        const page = frames.slice(from, end);
        cursor = appendFinanceSocialReplayPage({
          continuation: cursor,
          page: {
            schemaVersion: 'finance-social-replay-page-v1',
            ...anchor,
            fromHead: headAt(from),
            throughHead: headAt(end),
            frames: page,
            framesSha256: C.canonicalSha256(C.canonicalHashInput(page), sha),
          },
          sha256Hex: sha,
        });
        if (end !== ends.at(-1))
          expect(() => readPostwarNarrowGoodsReceiptHistory(request())).toThrow(
            'exact head',
          );
        from = end;
      }
      try {
        const input = request();
        const result = readPostwarNarrowGoodsReceiptHistory(input);
        expect(readPostwarNarrowGoodsReceiptHistory(input)).toEqual(result);
        for (const change of [
          { worldId: 'OTHER_WORLD' },
          { seedFingerprint: 'sha256:' + 'a'.repeat(64) },
          { expectedHead: headAt(0) },
          { expectedHead: { ...expectedHead, eventSequence: '100' } },
          { observedSimTime: '0' },
          { transferCommandId: shipment.command.commandId },
        ])
          expect(() =>
            readPostwarNarrowGoodsReceiptHistory({ ...input, ...change }),
          ).toThrow();
        return result;
      } finally {
        retireFinanceSocialReplayContinuation(cursor);
      }
    };
    const expectedMovement = (frame: FinanceNativeBudgetCanonicalFrame) => {
      const posting = frame.inventoryPostings[0] as C.InventoryPosting;
      return {
        commandId: frame.command.commandId,
        commandFingerprint: frame.command.fingerprint,
        eventId: frame.events[0]!.eventId,
        eventSequence: frame.events[0]!.sequence,
        worldVersion: frame.transition.worldVersionAfter,
        simTime: frame.command.simTime.toCanonicalValue(),
        inventoryPostingId: posting.postingId,
        inventoryPostingFingerprint: posting.fingerprint,
      };
    };
    const reserved = read([3]);
    expect(reserved).toMatchObject({
      classification: 'COMMITTED_NARROW_GOODS_HISTORY_DATA_ONLY',
      head: headAt(3),
      quantity: { amount: '2' },
      reservation: expectedMovement(reserve),
      shipmentId: null,
      shipment: null,
      delivery: null,
    });
    const shipped = read([3, 4]);
    expect(shipped).toMatchObject({
      reservation: reserved.reservation,
      shipmentId: 'SHIPMENT_GOODS_TEST_ONLY',
      shipment: expectedMovement(shipment),
      delivery: null,
    });
    const settled = read([3, 4, 5]);
    const batch = delivery
      .financialPostingBatches[0] as C.FinancialPostingBatch;
    expect(settled).toEqual(read([5]));
    expect(settled).toMatchObject({
      head: headAt(5),
      reservation: reserved.reservation,
      shipment: shipped.shipment,
      delivery: {
        ...expectedMovement(delivery),
        financialBatchId: batch.batchId,
        financialBatchFingerprint: batch.fingerprint,
        settlement: { amount: '6', currency: 'GCU' },
      },
    });
    expect(Object.isFrozen(settled.delivery?.settlement)).toBe(true);
    expect(settled).not.toHaveProperty('dueSimTime');
    expect(settled).not.toHaveProperty('route');
    expect(() => read([2])).toThrow('reservation required');
  });

  it('actually replays Budget→FX→Reserve→Ship→Deliver with exact current inventory and GCU balances', async () => {
    const { f, frames } = await chain(),
      current = f.replay(frames);
    expect(current.financial.worldVersion).toBe('5');
    expect(current.inventory!.worldVersion).toBe('5');
    expect(current.inventory!.appliedPostings).toHaveLength(3);
    expect(
      current.inventory!.balances.filter(
        (b) =>
          b.account.bucket === 'IN_TRANSIT' || b.account.bucket === 'RESERVED',
      ),
    ).toHaveLength(0);
    expect(
      current
        .inventory!.balances.find(
          (b) => b.account.countryId === C.countryId(f.f.trade.countries.buyer),
        )!
        .quantity.toCanonicalValue().amount,
    ).toBe('2');
    expect(
      current.financial.positions
        .find(
          (p) =>
            p.account.accountId ===
            C.financialAccountId(
              f.f.trade.financialAccounts.buyerTreasury.accountId,
            ),
        )!
        .netDebitBalance.amount.toFixed(),
    ).toBe('2');
    expect(
      current.financial.positions
        .find(
          (p) =>
            p.account.accountId ===
            C.financialAccountId(
              f.f.trade.financialAccounts.sellerSettlement.accountId,
            ),
        )!
        .netDebitBalance.amount.toFixed(),
    ).toBe('8');
    expect(current.financial.appliedBatches).toHaveLength(
      f.f.financial.appliedBatches.length + 3,
    );
    expect(current.budgetEncumbrances).toHaveLength(1);
    expect(f.replay(frames)).toEqual(current);
  });
  it('refuses missing/extra inventory, forged balance tuples and omitted settlement', async () => {
    const { f, frames, reserve, delivery } = await chain();
    expect(() =>
      f.replay(
        frames.map((x) =>
          x === reserve ? { ...x, inventoryPostings: [] } : x,
        ),
      ),
    ).toThrow('ONE_POSTING');
    expect(() =>
      f.replay(
        frames.map((x) =>
          x === delivery ? { ...x, financialPostingBatches: [] } : x,
        ),
      ),
    ).toThrow('ONE_TWO_LEG');
    expect(() =>
      f.replay(
        frames.map((x) =>
          x === reserve
            ? {
                ...x,
                inventoryPostings: [
                  ...x.inventoryPostings,
                  ...x.inventoryPostings,
                ],
              }
            : x,
        ),
      ),
    ).toThrow('ONE_POSTING');
    const posting = reserve.inventoryPostings[0] as C.InventoryPosting;
    expect(() =>
      f.replay(
        frames.map((x) =>
          x === reserve
            ? {
                ...x,
                inventoryPostings: [
                  {
                    ...posting,
                    entries: [
                      {
                        ...posting.entries[0]!,
                        account: {
                          ...posting.entries[0]!.account,
                          titleHolderId: C.legalEntityId('WRONG_OWNER'),
                        },
                      },
                      posting.entries[1]!,
                    ],
                  },
                ],
              }
            : x,
        ),
      ),
    ).toThrow('TRANSFER_STOCK');
  });
  it('refuses duplicate frames, wrong origin/unknown effects and inventory copied as a new genuine base', async () => {
    const { f, frames } = await chain();
    expect(() => f.replay([...frames, frames[2]!])).toThrow('ORDERED');
    expect(() =>
      prepareFinanceSocialLedgerFromOpening({ ...f.f.ledgers }, sha),
    ).toThrow('Reconciliation accepts');
    const child = C.createOpeningSeed(
      {
        ...f.f.seed,
        seedId: C.openingSeedId('SEED_GENUINE_DIFFERENT_CHILD'),
        sources: [
          ...f.f.seed.sources,
          C.createOpeningSource(
            {
              schemaVersion: C.OPENING_SOURCE_SCHEMA_VERSION,
              sourceId: C.openingSourceId('SOURCE_GENUINE_DIFFERENT_CHILD'),
              sourceKind: 'TEST_FIXTURE',
              sourceVersion: 'TEST_ONLY',
              locator: 'TEST_ONLY_CHILD_NOT_ADOPTED',
              payload: { classification: 'TEST_ONLY_DIFFERENT_SEED' },
            },
            sha,
          ),
        ],
      },
      sha,
    );
    const childPair = C.rebuildV08LedgersFromLineage({
      seed: child,
      sha256Hex: sha,
    });
    expect(child.fingerprint).not.toBe(f.f.seed.fingerprint);
    expect(() =>
      prepareFinanceNativeBudgetFinancialReplay(
        {
          financial: f.f.financial,
          opening: childPair,
          openingEncumbrances: [],
          fxOriginals: [],
        },
        sha,
      ),
    ).toThrow('EXACT_GENUINE_PAIRED_H0_LEDGER_BASE_REQUIRED');
    const withoutInventory = prepareFinanceSocialLedger(f.f.financial);
    expect(() =>
      replayPreparedFinanceSocialFxLedger({
        prepared: withoutInventory,
        frames,
        socialCountries: [f.social],
        openingEncumbrances: f.openingEncumbrances,
        fxOriginals: f.fxOriginals,
        expectedHead: { worldVersion: '5', eventSequence: '5' },
        sha256Hex: sha,
      }),
    ).toThrow('POSTING_EFFECT');
  });
});

describe('actual full Goods journal protocol reconstruction, no source capability', () => {
  async function goodsJournal(deliveredAt = '1') {
    const { f, frames } = await chain(deliveredAt);
    const { decodeBoundedPostwarJournal } =
      await import('../../apps/world-worker/src/persistence/bounded-postwar-fx-postings.js');
    const { decodeBoundedPostwarCanonicalPrefix } =
      await import('../../apps/world-worker/src/persistence/bounded-postwar-canonical-prefix.js');
    const intent = (v: object) => {
      const { fingerprint, ...body } = v as { fingerprint: string };
      void fingerprint;
      return C.canonicalSerialize(body);
    };
    const raw = {
      world_version: '5',
      event_sequence: '5',
      commands: frames.map(({ command: c }) => ({
        actor_id: c.actorId,
        auth_subject: c.authSubject,
        canonical_payload: c.canonicalPayload,
        country_id: c.countryId,
        expected_world_version: c.expectedWorldVersion,
        command_fingerprint: c.fingerprint,
        command_id: c.commandId,
        idempotency_key: c.idempotencyKey,
        office_id: c.officeId,
        payload_sha256: c.payloadHash,
        schema_version: c.schemaVersion,
        sim_time: c.simTime.toCanonicalValue(),
        submitted_at_real: c.submittedAtReal,
        command_type: c.commandType,
        world_id: c.worldId,
        correlation_id: c.correlationId,
      })),
      events: frames.flatMap((f) =>
        f.events.map((e) => ({
          schema_version: e.schemaVersion,
          event_id: e.eventId,
          event_type: e.eventType,
          world_id: e.worldId,
          causation_command_id: e.causationCommandId,
          correlation_id: e.correlationId,
          world_version: e.worldVersion,
          sequence: e.sequence,
          sim_time: e.simTime.toCanonicalValue(),
          recorded_at_real: e.recordedAtReal,
          corrects_event_id: e.correctsEventId,
          canonical_payload: e.canonicalPayload,
          payload_sha256: e.payloadHash,
          event_fingerprint: e.fingerprint,
        })),
      ),
      receipts: frames.map(({ receipt: r }) => ({
        schema_version: r.schemaVersion,
        world_id: r.worldId,
        command_id: r.commandId,
        idempotency_key: r.idempotencyKey,
        command_fingerprint: r.commandFingerprint,
        outcome: r.outcome,
        reason_code: r.reasonCode,
        transition_id: r.transitionId,
        world_version_before: r.worldVersionBefore,
        world_version_after: r.worldVersionAfter,
        sim_time: r.simTime.toCanonicalValue(),
        event_ids: r.eventIds,
        recorded_at_real: r.recordedAtReal,
      })),
      financial_batches: frames.flatMap((f) =>
        f.financialPostingBatches.map((v) => {
          const p = v as C.FinancialPostingBatch;
          return {
            causation_command_id: p.causationCommandId,
            canonical_payload: intent(p),
            fingerprint: p.fingerprint,
          };
        }),
      ),
      financial_batch_count: '3',
      inventory_postings: frames.flatMap((f) =>
        f.inventoryPostings.map((v) => {
          const p = v as C.InventoryPosting;
          return {
            causation_command_id: p.causationCommandId,
            canonical_payload: intent(p),
            fingerprint: p.fingerprint,
          };
        }),
      ),
      inventory_posting_count: '3',
    };
    const decode = (r: typeof raw) =>
      decodeBoundedPostwarCanonicalPrefix({
        worldId: f.f.seed.worldId,
        prefixRow: r,
        journal: decodeBoundedPostwarJournal(r),
      });
    return { f, frames, raw, decode };
  }
  async function historyFixture(
    journal?: Awaited<ReturnType<typeof goodsJournal>>,
  ) {
    // Use the Worker's journal decoder and package build for the entire fold.
    // Core source and its package maintain separate genuine-object registries.
    const { f, raw, decode } = journal ?? (await goodsJournal());
    const frames = decode(raw).frames;
    const reserve = frames[2]!,
      shipment = frames[3]!,
      delivery = frames[4]!;
    const D = await import('@econmind/core');
    const {
      prepareFinanceSocialReplayContinuation,
      appendFinanceSocialReplayPage,
      readFinanceSocialReplayContinuation,
      retireFinanceSocialReplayContinuation,
    } = await import('@econmind/core/finance-social-replay-continuation');
    const { finishPostwarPagedReplay } =
      await import('../../apps/world-worker/src/persistence/postwar-paged-finance-social-replay.js');
    const {
      createPostwarPagedCurrentProof,
      advancePostwarPagedCurrentProof,
      readPostwarPagedCurrentProof,
      retirePostwarPagedCurrentProof,
    } =
      await import('../../apps/world-worker/src/persistence/postwar-paged-current-proof.js');
    const opening = D.rebuildV08LedgersFromLineage({
      seed: D.parseOpeningSeed(JSON.parse(C.canonicalSerialize(f.f.seed)), sha),
      sha256Hex: sha,
    });
    const fromOpening = (account: C.FinancialAccount) =>
      opening.financial.accounts.find(
        (a) => a.accountId === D.financialAccountId(account.accountId),
      )!;
    const fxOriginals = f.fxOriginals.map((o) => ({
      quote: o.quote,
      treasuryAsset: fromOpening(o.treasuryAsset),
      treasuryLiability: fromOpening(o.treasuryLiability),
      bankSettlementAsset: fromOpening(o.bankSettlementAsset),
      bankSettlementLiability: fromOpening(o.bankSettlementLiability),
      bankGcuAsset: fromOpening(o.bankGcuAsset),
    }));
    const headAt = (n: number) => ({
      worldVersion: frames[n - 1]?.transition.worldVersionAfter ?? '0',
      eventSequence: frames[n - 1]?.events.at(-1)?.sequence ?? '0',
    });
    const order = {
      transferCommandId: reserve.command.commandId,
      observedSimTime: '1',
    };
    const finish = (
      ends: number[],
      goodsHistory?: typeof order,
      goodsFrontier?: Parameters<
        typeof finishPostwarPagedReplay
      >[0]['goodsFrontier'],
      finalFrameCount = 5,
      inspect?: (page: TradeTestPage) => void,
    ) => {
      const anchor = {
        worldId: world,
        seedFingerprint: f.f.seed.fingerprint,
        expectedHead: headAt(finalFrameCount),
      };
      let cursor = prepareFinanceSocialReplayContinuation(
        {
          opening,
          socialCountries: [],
          fxOriginals,
          openingEncumbrances: f.openingEncumbrances,
          expectedHead: anchor.expectedHead,
        },
        sha,
      );
      let proof = createPostwarPagedCurrentProof(cursor);
      let from = 0;
      let closing = false;
      try {
        for (const end of ends) {
          const page = frames.slice(from, end);
          cursor = appendFinanceSocialReplayPage({
            continuation: cursor,
            page: {
              schemaVersion: 'finance-social-replay-page-v1',
              ...anchor,
              fromHead: headAt(from),
              throughHead: headAt(end),
              frames: page,
              framesSha256: D.canonicalSha256(D.canonicalHashInput(page), sha),
            },
            sha256Hex: sha,
          });
          proof = advancePostwarPagedCurrentProof({
            proof,
            continuation: cursor,
          });
          from = end;
        }
        closing = true;
        const result = finishPostwarPagedReplay({
          continuation: cursor,
          proof,
          ...anchor,
          ...(goodsHistory === undefined ? {} : { goodsHistory }),
          ...(goodsFrontier === undefined ? {} : { goodsFrontier }),
        });
        expect(
          readPostwarPagedCurrentProof(proof).coverage.pageProof.frameCount,
        ).toBe(String(finalFrameCount));
        inspect?.({
          ...result,
          currentProof: proof,
          seedPins: {
            worldId: world,
            seedId: f.f.seed.seedId,
            seedFingerprint: anchor.seedFingerprint,
            admissionRef: 'TEST_TRADE_ADMISSION',
          },
        });
        return result;
      } finally {
        retirePostwarPagedCurrentProof(proof);
        if (!closing) retireFinanceSocialReplayContinuation(cursor);
        else
          expect(() => readFinanceSocialReplayContinuation(cursor)).toThrow(
            'genuine live continuation',
          );
      }
    };
    return {
      finish,
      order,
      reserve,
      shipment,
      delivery,
      accounts: f.f.trade.financialAccounts,
      buyer: f.f.trade.countries.buyer,
    };
  }

  async function tradeFixture(n: number, deliveredAt = '1') {
    const { finish, reserve, delivery } = await historyFixture(
      await goodsJournal(deliveredAt),
    );
    const D = await import('@econmind/core');
    const view = finish([n], undefined, undefined, n).view;
    const terms = D.parseNarrowTreasuryGcuTransferTerms(reserve.command);
    const destination = D.parseNarrowTreasuryGcuDeliveryTerms({
      deliveryCommand: delivery.command,
      transferCommand: reserve.command,
      sha256Hex: sha,
    }).destination;
    const deal = {
      basis: {
        kind: 'ACTIVE_SIGNED_CONTRACT',
        contractRef: 'TEST_CONTRACT',
        versionRef: 'V1',
        activeSignedVersionRef: 'V1',
        sellerSignatureRef: 'TEST_SELLER_SIGNED',
        buyerSignatureRef: 'TEST_BUYER_SIGNED',
      },
      sellerCountryId: terms.sellerCountryId,
      buyerCountryId: terms.buyerCountryId,
      commodityId: terms.commodityId,
      quantity: terms.quantity.toCanonicalValue(),
      price: terms.price.toCanonicalValue(),
      effectiveSimTime: '1',
      deliveryStartAt: '1',
      deliveryDueSimTime: '2',
      deliveryLocationId: destination.physicalLocationId,
      transfers:
        n < 3
          ? []
          : [
              {
                commandId: reserve.command.commandId,
                fingerprint: reserve.command.fingerprint,
              },
            ],
    } as const satisfies C.TradeDealOriginal;
    const register = {
      schemaVersion: 'complete-trade-originals-v1',
      worldId: view.worldId,
      seedFingerprint: view.seedFingerprint,
      head: view.head,
      observedSimTime: '3',
      contracts: { sourceRef: 'TEST_CONTRACT_REGISTER', count: '1' },
      fills: { sourceRef: 'TEST_FILL_REGISTER', count: '0' },
      deals: [deal],
    } as const satisfies C.TradeOriginalRegister;
    const fingerprint = (r: C.TradeOriginalRegister) =>
      D.canonicalSha256(D.canonicalHashInput(r), sha);
    const read = (
      r: C.TradeOriginalRegister = register,
      replay = view,
      expected = fingerprint(r),
    ) =>
      D.readPostwarTradeObligations({
        view: replay,
        observedSimTime: '3',
        register: r,
        expectedRegisterFingerprint: expected,
        sha256Hex: sha,
      });
    return {
      view,
      finish,
      delivery,
      destination,
      deal,
      register,
      read,
      fingerprint,
    };
  }

  it('binds active signatures to a live paged prefix and never promotes a reservation to delivery', async () => {
    const { finish, deal } = await tradeFixture(3);
    let stale: (() => unknown) | undefined;
    finish([2, 3], undefined, { observedSimTime: '3' }, 3, (replay) => {
      const { originals, input, amend, bind, contract } = tradeTestOriginals(
        replay,
        deal,
        'contract',
        '3',
      );
      const read = () => readPostwarPagedTradeSourceEvidence(input);
      expect(read()).toMatchObject({
        kind: 'TRADE_SOURCE_DATA_ONLY',
        trade: {
          dealCount: '1',
          rows: [
            {
              source: deal.basis,
              deliveries: [],
              payments: [],
              undelivered: deal.quantity,
            },
          ],
        },
      });
      stale = read;
      const replace = (changed: typeof contract) =>
        readPostwarPagedTradeSourceEvidence(
          bind({
            ...originals,
            contracts: amend(originals.contracts, { records: [changed] }),
          }),
        );
      for (const patch of [
        { snapshot: { ...contract.snapshot, status: 'SIGNED' as const } },
        {
          snapshot: {
            ...contract.snapshot,
            status: 'APPROVED' as const,
            activeSignedVersionRef: null,
          },
        },
        { snapshot: { ...contract.snapshot, approvals: [] } },
        { snapshot: { ...contract.snapshot, stateRef: 'TEST_OTHER_STATE' } },
        { signatures: contract.signatures.slice(1) },
        {
          signatures: [
            contract.signatures[0]!,
            { ...contract.signatures[1]!, versionRef: 'V2' },
          ],
        },
        {
          signatures: [
            contract.signatures[0]!,
            { ...contract.signatures[1]!, signatureRef: 'TEST_DECISION' },
          ],
        },
        {
          signatures: [
            contract.signatures[0]!,
            { ...contract.signatures[1]!, termsFactRef: 'OTHER_TERMS' },
          ],
        },
        { status: 'DELIVERED' },
      ])
        expect(() => replace({ ...contract, ...patch })).toThrow();
      expect(() =>
        readPostwarPagedTradeSourceEvidence({
          ...input,
          expected: {
            ...input.expected,
            contractsFingerprint: input.expected.fillsFingerprint,
          },
        }),
      ).toThrow('INDEPENDENT_SOURCE_PIN');
      expect(() =>
        readPostwarPagedTradeSourceEvidence({
          ...input,
          replay: {
            ...replay,
            seedPins: { ...replay.seedPins, admissionRef: 'TEST_OTHER' },
          },
        }),
      ).toThrow('EXACT_COMPLETE_BOOK');
      expect(() =>
        readPostwarPagedTradeSourceEvidence({
          ...input,
          replay: { ...replay, view: { ...replay.view } },
        }),
      ).toThrow('genuine issued replay view');
    });
    expect(() => stale!()).toThrow('GENUINE_LIVE_DATA_PROOF_REQUIRED');
  });

  it('binds matched orders to an independent execution price and real Goods and Finance evidence', async () => {
    const { finish, deal } = await tradeFixture(5);
    finish([2, 4, 5], undefined, { observedSimTime: '3' }, 5, (replay) => {
      const { originals, input, order, amend, bind } = tradeTestOriginals(
        replay,
        deal,
        'fill',
        '3',
      );
      expect(() =>
        readPostwarPagedTradeSourceEvidence({
          ...input,
          expected: {
            ...input.expected,
            trace: {
              ...input.expected.trace,
              snapshotAt: { amount: '4', unit: 'sim_millisecond' },
            },
          },
        }),
      ).toThrow('SAME_COMPLETE_PAGED_OBSERVATION');
      const result = readPostwarPagedTradeSourceEvidence(input);
      expect(result).toMatchObject({
        kind: 'TRADE_SOURCE_DATA_ONLY',
        trade: {
          dealCount: '1',
          rows: [
            {
              source: { kind: 'EXECUTED_ORDER', fillRef: 'TEST_FILL' },
              price: deal.price,
              delivered: deal.quantity,
              deliveries: [
                {
                  importCountryId: deal.buyerCountryId,
                  exportCountryId: deal.sellerCountryId,
                },
              ],
              payments: [{ settlement: { amount: '6', currency: 'GCU' } }],
            },
          ],
        },
      });
      for (const patch of [
        { execution: null },
        { fill: { ...order.fill, status: 'RESERVED' } },
        {
          execution: {
            ...order.execution,
            factRef: order.fill.sellerReservationRef,
          },
        },
        { execution: amend(order.execution, { fillRef: 'OTHER_FILL' }) },
        {
          execution: amend(order.execution, {
            price: { ...deal.price, amount: '5' },
          }),
        },
        { fill: { ...order.fill, askLimit: { ...deal.price, amount: '4' } } },
        {
          fill: { ...order.fill, bidLimit: { ...deal.price, currency: 'USD' } },
        },
        {
          fill: {
            ...order.fill,
            deliveryStartAt: { amount: '0', unit: 'sim_millisecond' },
          },
        },
        {
          fill: {
            ...order.fill,
            deliveryStartAt: { amount: '4', unit: 'sim_millisecond' },
          },
        },
      ])
        expect(() =>
          readPostwarPagedTradeSourceEvidence(
            bind({
              ...originals,
              fills: amend(originals.fills, {
                records: [{ ...order, ...patch } as typeof order],
              }),
            }),
          ),
        ).toThrow();
    });
  });

  it('checks V21 prices before any Goods transfer without imposing its denomination on V22 terms', async () => {
    const { finish, deal } = await tradeFixture(0);
    finish([0], undefined, { observedSimTime: '1' }, 0, (replay) => {
      // Rebind the execution, both limits and both books together. No
      // transfer exists yet to independently constrain the currency.
      const read = (price: typeof deal.price, mode: 'fill' | 'contract') =>
        readPostwarPagedTradeSourceEvidence(
          tradeTestOriginals(replay, { ...deal, price }, mode, '1').input,
        );
      const usd = { ...deal.price, currency: 'USD' };
      for (const [mode, price] of [
        ['fill', deal.price],
        ['contract', usd],
      ] as const)
        expect(read(price, mode)).toMatchObject({
          kind: 'TRADE_SOURCE_DATA_ONLY',
          trade: {
            dealCount: '1',
            rows: [
              {
                price,
                undelivered: deal.quantity,
                unsettledContractValue: {
                  amount: '6',
                  currency: price.currency,
                },
                deliveries: [],
                payments: [],
              },
            ],
          },
        });
      expect(() => read(usd, 'fill')).toThrow('ORDER_LIMIT_UNITS_REQUIRED');
      expect(() => read({ ...deal.price, perUnit: 'kg' }, 'fill')).toThrow(
        'ORDER_LIMIT_UNITS_REQUIRED',
      );
    });
  });

  it('withholds both fills and explicit zero when the live prefix has no separate observation tick', async () => {
    for (const count of [0, 5] as const) {
      const { finish, deal } = await tradeFixture(count);
      finish([count], undefined, undefined, count, (replay) => {
        expect(replay.goodsFrontier).toBeUndefined();
        const { input } = tradeTestOriginals(
          replay,
          deal,
          count ? 'fill' : 'zero',
          '12',
        );
        expect(readPostwarPagedTradeSourceEvidence(input)).toEqual({
          kind: 'UNVERIFIED_TRADE_CUTOFF',
        });
      });
    }
  });

  it('preserves a later agreed start on both basis types and never represents an early transfer as in-window', async () => {
    const { finish, deal } = await tradeFixture(5);
    finish([2, 5], undefined, { observedSimTime: '3' }, 5, (replay) => {
      for (const basis of ['fill', 'contract'] as const) {
        const { input } = tradeTestOriginals(
          replay,
          { ...deal, deliveryStartAt: '4', deliveryDueSimTime: '5' },
          basis,
          '3',
        );
        expect(readPostwarPagedTradeSourceEvidence(input)).toMatchObject({
          kind: 'TRADE_SOURCE_DATA_ONLY',
          cutoff: 'PAGED_GOODS_FRONTIER_DATA_ONLY',
          trade: {
            rows: [
              {
                delivered: deal.quantity,
                deliveryStartAt: '4',
                deliveryWindowStatus: 'HOLD',
                deliveryPendingReview: deal.quantity,
                deliveries: [{ timing: 'EARLY' }],
              },
            ],
          },
        });
      }
    });
  });

  it('requires both independently pinned zero receipts at the exact H0 cutoff, even when the Goods page is empty', async () => {
    const { finish, deal } = await tradeFixture(0);
    finish([0], undefined, { observedSimTime: '0' }, 0, (replay) => {
      const { input, originals, amend, bind } = tradeTestOriginals(
        replay,
        deal,
        'zero',
        '0',
      );
      expect(readPostwarPagedTradeSourceEvidence(input)).toMatchObject({
        kind: 'TRADE_SOURCE_DATA_ONLY',
        trade: { dealCount: '0', rows: [] },
      });
      for (const incomplete of [
        { replay },
        { replay, originals },
        { ...input, originals: { contracts: originals.contracts } },
        { ...input, originals: { fills: originals.fills } },
      ])
        expect(readPostwarPagedTradeSourceEvidence(incomplete)).toEqual({
          kind: 'MISSING_TRADE_ORIGINALS',
        });
      for (const patch of [
        { zeroConfirmation: null },
        {
          zeroConfirmation: amend(originals.fills.payload.zeroConfirmation!, {
            sourceRef: 'TEST_UNRELATED',
          }),
        },
        {
          zeroConfirmation: amend(originals.fills.payload.zeroConfirmation!, {
            scope: {
              ...originals.fills.payload.scope,
              admissionRef: 'TEST_STALE',
            },
          }),
        },
        { count: 'UNKNOWN' },
        {
          scope: {
            ...originals.fills.payload.scope,
            prefixFingerprint: 'sha256:' + '5'.repeat(64),
          },
        },
      ])
        expect(() =>
          readPostwarPagedTradeSourceEvidence(
            bind({ ...originals, fills: amend(originals.fills, patch) }),
          ),
        ).toThrow();
      expect(() =>
        readPostwarPagedTradeSourceEvidence({
          ...input,
          expected: {
            ...input.expected,
            trace: {
              ...input.expected.trace,
              snapshotAt: { amount: '1', unit: 'sim_millisecond' },
            },
          },
        }),
      ).toThrow('SAME_COMPLETE_PAGED_OBSERVATION');
    });
  });

  it('reconciles optional originals on the actual Worker frontier and retires the cursor on rejection', async () => {
    const { read, register, finish, fingerprint } = await tradeFixture(4);
    const observe = (digest: string) =>
      finish(
        [2, 3, 4],
        undefined,
        {
          observedSimTime: '3',
          tradeOriginals: { register, expectedRegisterFingerprint: digest },
        },
        4,
      ).goodsFrontier!;
    const result = observe(fingerprint(register));
    expect(result.trade).toEqual(read());
    expect(result.obligations[0]!.transferCommandId).toBe(
      result.trade!.rows[0]!.transferCommandIds[0],
    );
    expect(() => observe('sha256:' + 'f'.repeat(64))).toThrow('exact complete');
    expect(
      finish([4], undefined, { observedSimTime: '3' }, 4).goodsFrontier,
    ).not.toHaveProperty('trade');
  });

  it('retains unreserved, reserved and in-transit commitments without inventing stock, payment or a late fee', async () => {
    for (const n of [2, 3, 4]) {
      const { read, view, register, deal } = await tradeFixture(n);
      const before = distSerialize(view.result);
      const row = read().rows[0]!;
      expect(row).toMatchObject({
        deliveries: [],
        payments: [],
        deliveredUnpaid: { amount: '0' },
        undelivered: { amount: '2', unit: 'tonne' },
        unsettledContractValue: { amount: '6', currency: 'GCU' },
        overdueDelivery: true,
        deliveryLocationId: deal.deliveryLocationId,
      });
      expect(row).not.toHaveProperty('penalty');
      const order = {
        ...deal,
        basis: {
          kind: 'EXECUTED_ORDER',
          fillRef: 'TEST_FILL',
          buyOrderRef: 'BUY',
          sellOrderRef: 'SELL',
        },
      } as const;
      expect(
        read({
          ...register,
          contracts: { ...register.contracts, count: '0' },
          fills: { ...register.fills, count: '1' },
          deals: [order],
        }).rows[0],
      ).toMatchObject({ ...row, source: order.basis });
      expect(distSerialize(view.result)).toBe(before);
    }
  });

  it('joins the actual delivery to its independently applied GCU batch once across Worker pages', async () => {
    const { read, register, finish, view, delivery, destination } =
      await tradeFixture(5);
    const before = distSerialize(view.result);
    const result = read();
    expect(result).toEqual(read(register, finish([2, 3, 4, 5]).view));
    expect(result.rows).toHaveLength(1);
    const batch = delivery.financialPostingBatches[0]!;
    expect(result.rows[0]).toMatchObject({
      deliveries: [
        {
          inventoryPostingId: (
            delivery.inventoryPostings[0] as C.InventoryPosting
          ).postingId,
          simTime: '1',
          titleHolderId: destination.titleHolderId,
          riskBearerId: destination.riskBearerId,
          economicRecognitionId: destination.economicRecognitionId,
          exportCountryId: register.deals[0].sellerCountryId,
          importCountryId: register.deals[0].buyerCountryId,
          quantity: { amount: '2', unit: 'tonne' },
        },
      ],
      payments: [
        {
          financialBatchId: batch.batchId,
          financialBatchFingerprint: batch.fingerprint,
          settlement: { amount: '6', currency: 'GCU' },
        },
      ],
      delivered: { amount: '2' },
      paid: { amount: '6' },
      undelivered: { amount: '0' },
      deliveredUnpaid: { amount: '0' },
      unsettledContractValue: { amount: '0' },
      overdueDelivery: false,
    });
    expect(distSerialize(view.result)).toBe(before);
  });

  it('requires an explicit ordered delivery window even before reservation, without inferring a missing start as zero', async () => {
    const { deal, register, read, view, fingerprint } = await tradeFixture(2);
    const missing = { ...deal, effectiveSimTime: '0' };
    expect(Reflect.deleteProperty(missing, 'deliveryStartAt')).toBe(true);
    expect(() => read({ ...register, deals: [missing] })).toThrow(
      'missing or unsupported fields',
    );
    const at = (start: string) => ({
      ...register,
      deals: [{ ...deal, deliveryStartAt: start }],
    });
    expect(() => read(at('0'))).toThrow('ordered delivery window');
    expect(() => read(at('3'))).toThrow('ordered delivery window');
    expect(() => read(at('01'))).toThrow();
    expect(() => read(at('2'), view, fingerprint(register))).toThrow(
      'exact complete',
    );
    expect(
      read({
        ...register,
        deals: [{ ...deal, effectiveSimTime: '0', deliveryStartAt: '0' }],
      }).rows[0],
    ).toMatchObject({
      deliveryStartAt: '0',
      deliveryWindowStatus: 'OPEN',
      deliveredInWindow: { amount: '0' },
      deliveryPendingReview: { amount: '0' },
    });
  });

  it('holds an early executed order across paged reads, preserving actual ADR-05 transfers and separate payment', async () => {
    const { deal, register, read, view, finish, fingerprint, destination } =
      await tradeFixture(5, '3');
    const before = distSerialize(view.result);
    const order = {
      ...deal,
      basis: {
        kind: 'EXECUTED_ORDER',
        fillRef: 'TEST_WINDOW_FILL',
        buyOrderRef: 'TEST_WINDOW_BUY',
        sellOrderRef: 'TEST_WINDOW_SELL',
      },
      deliveryStartAt: '4',
      deliveryDueSimTime: '5',
    } as const;
    const book = {
      ...register,
      contracts: { ...register.contracts, count: '0' },
      fills: { ...register.fills, count: '1' },
      deals: [order],
    };
    expect(() =>
      read({ ...book, deals: [{ ...order, deliveryStartAt: '0' }] }),
    ).toThrow('ordered delivery window');
    const early = read(book).rows[0]!;
    expect(early).toMatchObject({
      deliveryStartAt: '4',
      deliveryWindowStatus: 'HOLD',
      deliveries: [
        {
          timing: 'EARLY',
          simTime: '3',
          titleHolderId: destination.titleHolderId,
          riskBearerId: destination.riskBearerId,
          exportCountryId: deal.sellerCountryId,
          importCountryId: deal.buyerCountryId,
        },
      ],
      deliveredInWindow: { amount: '0', unit: 'tonne' },
      deliveryPendingReview: deal.quantity,
      delivered: deal.quantity,
      undelivered: { amount: '0' },
      paid: { amount: '6', currency: 'GCU' },
      payments: [{ settlement: { amount: '6', currency: 'GCU' } }],
    });
    const later = { ...book, observedSimTime: '5' };
    expect(
      finish([2, 4, 5], undefined, {
        observedSimTime: '5',
        tradeOriginals: {
          register: later,
          expectedRegisterFingerprint: fingerprint(later),
        },
      }).goodsFrontier!.trade!.rows[0],
    ).toEqual(early);
    expect(distSerialize(view.result)).toBe(before);
  });

  it('compares the actual delivery tick to both inclusive endpoints and keeps late receipts distinct', async () => {
    const { deal, read, register } = await tradeFixture(5, '3');
    const row = (start: string, end: string) =>
      read({
        ...register,
        deals: [{ ...deal, deliveryStartAt: start, deliveryDueSimTime: end }],
      }).rows[0]!;
    for (const [start, end] of [
      ['3', '4'],
      ['2', '3'],
      ['3', '3'],
    ] as const)
      expect(row(start, end)).toMatchObject({
        deliveryWindowStatus: 'FULFILLED',
        deliveries: [{ timing: 'IN_WINDOW' }],
        deliveredInWindow: deal.quantity,
        deliveryPendingReview: { amount: '0' },
      });
    expect(row('1', '2')).toMatchObject({
      deliveryWindowStatus: 'HOLD',
      deliveries: [{ timing: 'LATE' }],
      deliveredInWindow: { amount: '0' },
      deliveryPendingReview: deal.quantity,
      paid: { amount: '6' },
    });
  });

  it('accepts zero only with explicit pinned empty contract and fill registers and no replayed transfer', async () => {
    const { read, register, view, fingerprint, finish } = await tradeFixture(2);
    const empty = {
      ...register,
      contracts: { ...register.contracts, count: '0' },
      deals: [],
    };
    expect(read(empty)).toMatchObject({ dealCount: '0', rows: [] });
    const h0 = finish([0], undefined, undefined, 0).view;
    const initial = { ...empty, head: h0.head, observedSimTime: '0' };
    expect(
      finish(
        [0],
        undefined,
        {
          observedSimTime: '0',
          tradeOriginals: {
            register: initial,
            expectedRegisterFingerprint: fingerprint(initial),
          },
        },
        0,
      ).goodsFrontier?.trade,
    ).toMatchObject({ dealCount: '0', rows: [] });
    expect(() => read({ ...empty, contracts: null as never })).toThrow(
      'exact complete',
    );
    expect(() => read({ ...empty, observedSimTime: '2' })).toThrow(
      'exact complete',
    );
    expect(() =>
      read({ ...empty, seedFingerprint: 'sha256:' + 'b'.repeat(64) }),
    ).toThrow('exact complete');
    expect(() => read(empty, view, fingerprint(register))).toThrow(
      'exact complete',
    );
    expect(() => read({ ...register, deals: [] })).toThrow('complete coverage');
    expect(() =>
      read({ ...empty, fills: { ...empty.fills, count: 'UNKNOWN' } }),
    ).toThrow('complete coverage');
    expect(() => read(empty, { ...view })).toThrow(
      'genuine issued replay view',
    );
    expect(() =>
      read({ ...empty, head: { worldVersion: '0', eventSequence: '0' } }),
    ).toThrow('exact complete');
    const posted = await tradeFixture(3);
    expect(() => posted.read({ ...empty, head: posted.view.head })).toThrow(
      'complete coverage',
    );
  });

  it('rejects unsigned plans, stale versions, changed price, parties, location, tick, duplicate or spliced evidence', async () => {
    const { read, register, deal, view, fingerprint } = await tradeFixture(5);
    for (const changed of [
      { basis: { kind: 'UNSIGNED_PLAN' } },
      { basis: { ...deal.basis, activeSignedVersionRef: 'V2' } },
      {
        basis: {
          ...deal.basis,
          sellerSignatureRef: deal.basis.buyerSignatureRef,
        },
      },
      {
        basis: {
          kind: 'EXECUTED_ORDER',
          buyOrderRef: 'ORDER',
          sellOrderRef: 'ORDER',
          fillRef: 'FILL',
        },
      },
      { buyerCountryId: deal.sellerCountryId },
      { quantity: { ...deal.quantity, amount: '1' } },
      { price: { ...deal.price, amount: '1' } },
      { price: { ...deal.price, currency: 'USD' } },
      { deliveryDueSimTime: '0' },
      { effectiveSimTime: '2' },
      { deliveryLocationId: 'OTHER_PORT' },
      {
        transfers: [
          { ...deal.transfers[0], fingerprint: 'sha256:' + 'd'.repeat(64) },
        ],
      },
      { transfers: null },
      { transfers: [] },
      { transfers: [...deal.transfers, ...deal.transfers] },
      { penalty: '4' },
    ])
      expect(() =>
        read({
          ...register,
          deals: [{ ...deal, ...changed } as C.TradeDealOriginal],
        }),
      ).toThrow();
    expect(() => read({ ...register, deals: [deal, deal] })).toThrow(
      'duplicate',
    );
    expect(() =>
      read({
        ...register,
        contracts: { ...register.contracts, count: '2' },
        deals: [
          deal,
          { ...deal, basis: { ...deal.basis, contractRef: 'OTHER_CONTRACT' } },
        ],
      }),
    ).toThrow('unique committed Goods transfer');
    expect(() =>
      read(
        { ...register, deals: [{ ...deal, deliveryDueSimTime: '5' }] },
        view,
        fingerprint(register),
      ),
    ).toThrow('exact complete');
  });

  it('recognizes only the delivered lot for a partly fulfilled order, never the agreed total', async () => {
    const { deal, register, read } = await tradeFixture(5);
    const order = {
      ...deal,
      basis: {
        kind: 'EXECUTED_ORDER',
        fillRef: 'TEST_FILL',
        buyOrderRef: 'BUY',
        sellOrderRef: 'SELL',
      },
      quantity: { amount: '2.5', unit: 'tonne' },
    } as const;
    const result = read({
      ...register,
      contracts: { ...register.contracts, count: '0' },
      fills: { ...register.fills, count: '1' },
      deals: [order],
    });
    expect(result.rows[0]).toMatchObject({
      quantity: { amount: '2.5' },
      delivered: { amount: '2' },
      paid: { amount: '6' },
      undelivered: { amount: '0.5' },
      unsettledContractValue: { amount: '1.5' },
      deliveredUnpaid: { amount: '0' },
      prepaid: { amount: '0' },
      overdueDelivery: true,
    });
    expect(result.rows[0]!.deliveries[0]!.quantity.amount).toBe('2');
  });

  it('allocates two distinct committed lots to one signed contract without releasing the second in-transit balance', async () => {
    const { f, frames, reserve } = await chain();
    const second = goodsFrame(f, frames, 'RESERVE', undefined, '_SECOND');
    frames.push(second);
    frames.push(goodsFrame(f, frames, 'SHIP', second.command, '_SECOND'));
    const expectedHead = { worldVersion: '7', eventSequence: '7' };
    const opening = prepareFinanceSocialReplayContinuation(
      {
        opening: f.f.ledgers,
        socialCountries: [f.social],
        fxOriginals: f.fxOriginals,
        openingEncumbrances: f.openingEncumbrances,
        expectedHead,
      },
      sha,
    );
    const continuation = appendFinanceSocialReplayPage({
      continuation: opening,
      sha256Hex: sha,
      page: {
        schemaVersion: 'finance-social-replay-page-v1',
        worldId: world,
        seedFingerprint: f.f.seed.fingerprint,
        fromHead: { worldVersion: '0', eventSequence: '0' },
        throughHead: expectedHead,
        expectedHead,
        frames,
        framesSha256: C.canonicalSha256(C.canonicalHashInput(frames), sha),
      },
    });
    try {
      const view = readFinanceSocialReplayContinuation(continuation);
      const { deal, register } = await tradeFixture(5);
      const full = {
        ...register,
        head: expectedHead,
        deals: [
          {
            ...deal,
            quantity: { amount: '4', unit: 'tonne' },
            transfers: [reserve, second].map(({ command }) => ({
              commandId: command.commandId,
              fingerprint: command.fingerprint,
            })),
          },
        ],
      };
      const observe = (r: C.TradeOriginalRegister) =>
        C.readPostwarTradeObligations({
          view,
          observedSimTime: '3',
          register: r,
          expectedRegisterFingerprint: C.canonicalSha256(
            C.canonicalHashInput(r),
            sha,
          ),
          sha256Hex: sha,
        });
      expect(observe(full).rows[0]).toMatchObject({
        transferCommandIds: [
          reserve.command.commandId,
          second.command.commandId,
        ],
        delivered: { amount: '2' },
        undelivered: { amount: '2' },
        paid: { amount: '6' },
        deliveredUnpaid: { amount: '0' },
        unsettledContractValue: { amount: '6' },
      });
      expect(() =>
        observe({
          ...full,
          deals: [
            { ...full.deals[0]!, quantity: { amount: '3', unit: 'tonne' } },
          ],
        }),
      ).toThrow('original terms');
    } finally {
      retireFinanceSocialReplayContinuation(continuation);
    }
  });

  it('distinguishes delivered-unpaid, paid-undelivered and partial receipts and rejects repeats', () => {
    // Independent accounting examples only. A V10 replay cannot be stripped
    // of its actual settlement, which remains atomic in the live reducer.
    const shipment = (id: string, amount: string) => ({
      inventoryPostingId: id,
      quantity: { amount, unit: 'tonne' },
    });
    const payment = (id: string, amount: string) => ({
      financialBatchId: id,
      settlement: { amount, currency: 'GCU' },
    });
    const amounts = (
      goods: ReturnType<typeof shipment>[],
      cash: ReturnType<typeof payment>[],
    ) =>
      tradeReceiptBalances(
        C.Quantity.from('2.5', 'tonne'),
        C.Price.from('3.2', 'GCU', 'tonne'),
        goods,
        cash,
      );
    expect(amounts([shipment('D1', '2.5')], [])).toMatchObject({
      undelivered: { amount: '0' },
      deliveredUnpaid: { amount: '8' },
      prepaid: { amount: '0' },
    });
    expect(amounts([], [payment('P1', '8')])).toMatchObject({
      undelivered: { amount: '2.5' },
      deliveredUnpaid: { amount: '0' },
      prepaid: { amount: '8' },
    });
    expect(
      amounts(
        [shipment('D1', '0.25'), shipment('D2', '0.75')],
        [payment('P1', '0.1')],
      ),
    ).toMatchObject({
      undelivered: { amount: '1.5' },
      deliveredUnpaid: { amount: '3.1' },
      unsettledContractValue: { amount: '7.9' },
    });
    expect(() =>
      amounts([shipment('D1', '1'), shipment('D1', '1')], []),
    ).toThrow('unique positive delivery');
    expect(() => amounts([], [payment('P1', '1'), payment('P1', '2')])).toThrow(
      'unique positive payment',
    );
    expect(() => amounts([shipment('D1', '2.6')], [])).toThrow();
    expect(() => amounts([], [payment('P1', '9')])).toThrow();
  });

  it('discovers each genuine unfinished Goods operation from a complete bounded Worker replay', async () => {
    const { finish, reserve, shipment } = await historyFixture();
    const request = { observedSimTime: '1' };
    const frontier = (n: number, ends: number[]) =>
      finish(ends, undefined, request, n).goodsFrontier!;
    expect(frontier(2, [1, 2]).obligations).toEqual([]);
    const reserved = frontier(3, [1, 2, 3]);
    expect(reserved).toEqual(frontier(3, [3]));
    expect(reserved).toMatchObject({
      classification:
        'COMPLETE_PAGED_GOODS_OBLIGATION_DATA_NOT_EXECUTION_AUTHORITY',
      observedSimTime: '1',
      head: { worldVersion: '3' },
      obligations: [
        {
          transferCommandId: reserve.command.commandId,
          transferFingerprint: reserve.command.fingerprint,
          nextOperation: 'SHIPMENT',
          shipmentId: null,
          quantity: { amount: '2', unit: 'tonne' },
        },
      ],
    });
    const shipped = frontier(4, [1, 2, 3, 4]);
    expect(shipped).toEqual(frontier(4, [4]));
    expect(shipped.obligations).toHaveLength(1);
    expect(shipped.obligations[0]).toMatchObject({
      transferCommandId: reserve.command.commandId,
      nextOperation: 'DELIVERY',
      shipmentId: JSON.parse(shipment.command.canonicalPayload).shipmentId,
    });
    expect(shipped.obligations[0]).not.toHaveProperty('dueSimTime');
    expect(shipped.obligations[0]).not.toHaveProperty('destination');
    expect(frontier(5, [3, 4, 5]).obligations).toEqual([]);
    expect(() => finish([3, 4], undefined, request)).toThrow(
      'actual locked head',
    );
    expect(() =>
      finish([3, 4, 5], undefined, { observedSimTime: '0' }),
    ).toThrow('Goods frontier exceeds observation time');
    expect(finish([5])).not.toHaveProperty('goodsFrontier');
  });

  it('keeps one delivery payment and the same balances across repeated Worker page layouts', async () => {
    const { finish, order, accounts, buyer } = await historyFixture();
    const reference = finish([5]).view.result;
    const single = finish([5], order).goodsHistory!;
    expect(single.delivery?.settlement).toEqual({
      amount: '6',
      currency: 'GCU',
    });
    const delivery = single.delivery!;
    for (const ends of [
      [1, 2, 3, 4, 5],
      [2, 4, 5],
      [3, 5],
      [3, 4, 5],
      [1, 2, 3, 4, 5],
    ]) {
      const { view, goodsHistory } = finish(ends, order);
      const financial = view.result.financialState!;
      const inventory = view.result.inventoryState!;
      expect(view.complete).toBe(true);
      expect(view.pageCount).toBe(String(ends.length));
      expect(goodsHistory).toEqual(single);
      expect(
        financial.appliedBatches.filter(
          (b) => b.batchId === delivery.financialBatchId,
        ),
      ).toEqual([
        {
          batchId: delivery.financialBatchId,
          fingerprint: delivery.financialBatchFingerprint,
        },
      ]);
      expect(financial.appliedBatches).toEqual(
        reference.financialState!.appliedBatches,
      );
      expect(inventory.appliedPostings).toEqual(
        reference.inventoryState!.appliedPostings,
      );
      expect(inventory.appliedPostings).toHaveLength(3);
      expect(inventory.balances).toEqual(reference.inventoryState!.balances);
      expect(
        inventory.balances
          .find((b) => b.account.countryId === buyer)!
          .quantity.toCanonicalValue().amount,
      ).toBe('2');
      expect(
        inventory.balances.filter(
          (b) =>
            b.account.bucket === 'RESERVED' ||
            b.account.bucket === 'IN_TRANSIT',
        ),
      ).toHaveLength(0);
      const balance = (id: string) =>
        financial.positions
          .find((p) => p.account.accountId === id)!
          .netDebitBalance.amount.toFixed();
      expect(balance(accounts.buyerTreasury.accountId)).toBe('2');
      expect(balance(accounts.sellerSettlement.accountId)).toBe('8');
    }
  });

  it('rebuilds one delivery payment after a Worker replay stops immediately after shipment', async () => {
    const journal = await goodsJournal();
    const interrupted = await historyFixture(journal);
    const { order } = interrupted;
    expect(() => interrupted.finish([3, 4], order)).toThrow(
      'complete Core prefix',
    );
    // Decode the same retained journal again, with a fresh ledger and cursor.
    const fresh = await historyFixture(journal);
    const restored = fresh.finish([4, 5], order);
    const complete = interrupted.finish([5], order);
    expect(restored.goodsHistory).toEqual(complete.goodsHistory);
    expect(restored.view.result.financialState).toEqual(
      complete.view.result.financialState,
    );
    expect(restored.view.result.inventoryState).toEqual(
      complete.view.result.inventoryState,
    );
    const delivery = restored.goodsHistory!.delivery!;
    expect(delivery.settlement).toEqual({ amount: '6', currency: 'GCU' });
    expect(
      restored.view.result.financialState!.appliedBatches.filter(
        (b) => b.batchId === delivery.financialBatchId,
      ),
    ).toEqual([
      {
        batchId: delivery.financialBatchId,
        fingerprint: delivery.financialBatchFingerprint,
      },
    ]);
    expect(restored.view.result.inventoryState!.appliedPostings).toHaveLength(
      3,
    );
  });

  it('reads one Goods history before Worker cursor retirement and closes on errors', async () => {
    const { finish, order, reserve, shipment, delivery } =
      await historyFixture();
    expect(finish([5])).not.toHaveProperty('goodsHistory');
    const first = finish([5], order).goodsHistory;
    expect(first).toMatchObject({
      classification: 'COMMITTED_NARROW_GOODS_HISTORY_DATA_ONLY',
      reservation: { commandId: reserve.command.commandId },
      shipment: { commandId: shipment.command.commandId },
      delivery: {
        commandId: delivery.command.commandId,
        settlement: { amount: '6', currency: 'GCU' },
      },
    });
    expect(Object.isFrozen(first)).toBe(true);
    expect(finish([3, 4, 5], order).goodsHistory).toEqual(first);
    expect(() => finish([3], order)).toThrow('complete Core prefix');
    expect(() =>
      finish([3, 5], {
        ...order,
        transferCommandId: shipment.command.commandId,
      }),
    ).toThrow('committed Goods reservation');
    expect(() => finish([5], { ...order, observedSimTime: '0' })).toThrow(
      'exceeds observation time',
    );
    expect(finish([3, 4, 5], order).goodsHistory).toEqual(first);
  });

  it('decodes all five canonical groups and exact three inventory/three financial batches, and rejects a hidden or corrupted row', async () => {
    const { frames, raw, decode } = await goodsJournal();
    const decoded = decode(raw);
    expect(decoded.frames).toHaveLength(5);
    expect(
      decoded.frames.reduce((n, f) => n + f.inventoryPostings.length, 0),
    ).toBe(3);
    expect(distSerialize(decoded.frames)).toBe(
      C.canonicalSerialize(
        frames.map(
          ({
            command,
            events,
            transition,
            receipt,
            inventoryPostings,
            financialPostingBatches,
          }) => ({
            command,
            events,
            transition,
            receipt,
            inventoryPostings,
            financialPostingBatches,
          }),
        ),
      ),
    );
    expect(() =>
      decode({ ...raw, inventory_postings: raw.inventory_postings.slice(1) }),
    ).toThrow('complete actual inventory set');
    expect(() =>
      decode({
        ...raw,
        inventory_postings: raw.inventory_postings.map((p, i) =>
          i === 0
            ? { ...p, fingerprint: `sha256:${'f'.repeat(64)}` as const }
            : p,
        ),
      }),
    ).toThrow('inventory hash');
    expect(() =>
      decode({
        ...raw,
        financial_batches: raw.financial_batches.slice(0, 2),
        financial_batch_count: '2',
      }),
    ).toThrow('one Goods delivery');
  });
});
