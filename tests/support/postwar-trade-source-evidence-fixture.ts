/** TEST_ONLY source records, never actual contract, signature or business approval. */
import {
  createFoundationFact,
  canonicalHashInput,
  canonicalSha256,
  type FoundationFact,
  type TradeDealOriginal,
  type TradeOriginalRegister,
} from '@econmind/core';
import type {
  PostwarTradeSourceOriginals,
  readPostwarPagedTradeSourceEvidence,
} from '../../apps/world-worker/src/persistence/postwar-trade-source-evidence.js';
import { mixedSha as sha } from './finance-social-fx-replay-fixture.js';

type Input = Parameters<typeof readPostwarPagedTradeSourceEvidence>[0];
export type TradeTestPage = Input['replay'];
const tick = (amount: string) => ({ amount, unit: 'sim_millisecond' });
const hash = (value: unknown) =>
  canonicalSha256(canonicalHashInput(value), sha);

export function tradeTestOriginals(
  replay: TradeTestPage,
  deal: TradeDealOriginal,
  mode: 'contract' | 'fill' | 'zero',
  observedSimTime: string,
) {
  const { basis: b, transfers, ...terms } = deal;
  if (b.kind !== 'ACTIVE_SIGNED_CONTRACT')
    throw Error('TEST_CONTRACT_REQUIRED');
  const trace = {
    traceRef: 'TEST_TRACE',
    calculationVersion: 'TEST_V1',
    snapshot: {
      lineageRef: 'TEST_LINEAGE',
      sourceVersion: 'TEST_SOURCE_V1',
      snapshotRef: 'TEST_SNAPSHOT',
      snapshotHash: 'b'.repeat(64),
      predecessorSnapshotHash: null,
    },
    snapshotAt: tick(observedSimTime),
  };
  const fact = <T>(
    factRef: string,
    predecessor: string,
    payload: T,
    sourceRef = 'TEST_TERMS',
  ) =>
    createFoundationFact({
      trace,
      factRef,
      sourceRef,
      predecessorFactRefs: [predecessor],
      payload,
    });
  const scope = {
    ...replay.seedPins,
    head: replay.view.head,
    prefixFingerprint: replay.view.chainFingerprint,
  };
  const contract: PostwarTradeSourceOriginals['contracts']['payload']['records'][number] =
    {
      snapshot: {
        contractRef: b.contractRef,
        stateRef: 'TEST_STATE',
        activityType: 'Commodity Supply Agreement',
        partyRefs: [deal.buyerCountryId, deal.sellerCountryId],
        versionRef: b.versionRef,
        version: { amount: '1', unit: 'contract_version' },
        status: 'ACTIVE',
        structuredTerms: [
          {
            termRef: 'TEST_TERM',
            fieldRef: 'TEST_SUPPLY',
            valueFactRef: 'TEST_VALUE',
            subtypeSchemaVersionRef: 'TEST_V1',
          },
        ],
        noteText: null,
        requiredOfficeRefs: ['TEST_TRADE'],
        approvals: [
          {
            approvalRef: 'TEST_APPROVAL',
            officeRef: 'TEST_TRADE',
            versionRef: b.versionRef,
            status: 'APPROVED',
            decisionRef: 'TEST_DECISION',
          },
        ],
        activeSignedVersionRef: b.versionRef,
      },
      terms: fact('TEST_VALUE', 'TEST_STATE', terms),
      signatures: [
        {
          countryId: deal.sellerCountryId,
          signatureRef: b.sellerSignatureRef,
          versionRef: b.versionRef,
          termsFactRef: 'TEST_VALUE',
        },
        {
          countryId: deal.buyerCountryId,
          signatureRef: b.buyerSignatureRef,
          versionRef: b.versionRef,
          termsFactRef: 'TEST_VALUE',
        },
      ],
      transfers,
    };
  const fillBasis = {
    kind: 'EXECUTED_ORDER',
    fillRef: 'TEST_FILL',
    buyOrderRef: 'TEST_BUY',
    sellOrderRef: 'TEST_SELL',
  } as const;
  const order: PostwarTradeSourceOriginals['fills']['payload']['records'][number] =
    {
      fill: {
        fillRef: fillBasis.fillRef,
        buyOrderRef: fillBasis.buyOrderRef,
        sellOrderRef: fillBasis.sellOrderRef,
        buyerCountryRef: deal.buyerCountryId,
        sellerCountryRef: deal.sellerCountryId,
        commodityId: deal.commodityId,
        quantity: deal.quantity,
        matchedAt: tick(deal.effectiveSimTime),
        deliveryStartAt: tick(deal.effectiveSimTime),
        deliveryEndAt: tick(deal.deliveryDueSimTime),
        askLimit: { ...deal.price, amount: '2' },
        bidLimit: { ...deal.price, amount: '4' },
        sellerReservationRef: 'TEST_HOLD',
      },
      execution: fact('TEST_EXECUTION', fillBasis.fillRef, {
        fillRef: fillBasis.fillRef,
        price: deal.price,
        deliveryLocationId: deal.deliveryLocationId,
      }),
      transfers,
    };
  const contracts = mode === 'contract' ? [contract] : [];
  const fills = mode === 'fill' ? [order] : [];
  const originals: PostwarTradeSourceOriginals = {
    contracts: fact(
      'TEST_CONTRACTS',
      contracts.length ? 'TEST_STATE' : 'TEST_EMPTY_CONTRACTS',
      {
        kind: 'ACTIVE_SIGNED_CONTRACTS' as const,
        scope,
        count: String(contracts.length),
        records: contracts,
        zeroConfirmation: contracts.length
          ? null
          : fact(
              'TEST_EMPTY_CONTRACTS',
              'TEST_CONTRACT_CLOSURE',
              {
                kind: 'ACTIVE_SIGNED_CONTRACTS' as const,
                scope,
                sourceRef: 'TEST_CONTRACT_REGISTER',
                count: '0' as const,
              },
              'TEST_BUSINESS',
            ),
      },
      'TEST_CONTRACT_REGISTER',
    ),
    fills: fact(
      'TEST_FILLS',
      fills.length ? 'TEST_EXECUTION' : 'TEST_EMPTY_FILLS',
      {
        kind: 'EXECUTED_ORDERS' as const,
        scope,
        count: String(fills.length),
        records: fills,
        zeroConfirmation: fills.length
          ? null
          : fact(
              'TEST_EMPTY_FILLS',
              'TEST_ORDER_CLOSURE',
              {
                kind: 'EXECUTED_ORDERS' as const,
                scope,
                sourceRef: 'TEST_FILL_REGISTER',
                count: '0' as const,
              },
              'TEST_BUSINESS',
            ),
      },
      'TEST_FILL_REGISTER',
    ),
  };
  const register: TradeOriginalRegister = {
    schemaVersion: 'complete-trade-originals-v1',
    worldId: scope.worldId,
    seedFingerprint: scope.seedFingerprint,
    head: scope.head,
    observedSimTime: trace.snapshotAt.amount,
    contracts: {
      sourceRef: 'TEST_CONTRACT_REGISTER',
      count: String(contracts.length),
    },
    fills: { sourceRef: 'TEST_FILL_REGISTER', count: String(fills.length) },
    deals:
      mode === 'zero'
        ? []
        : [mode === 'contract' ? deal : { ...deal, basis: fillBasis }],
  };
  const bind = (books: PostwarTradeSourceOriginals) => ({
    replay,
    originals: books,
    expected: {
      trace,
      registerFingerprint: hash(register),
      contractsFingerprint: hash(books.contracts),
      fillsFingerprint: hash(books.fills),
    },
  });
  const amend = <T>(original: FoundationFact<T>, patch: Partial<T>) =>
    createFoundationFact({
      trace,
      factRef: original.factRef,
      sourceRef: original.sourceRef,
      predecessorFactRefs: original.predecessorFactRefs,
      payload: { ...original.payload, ...patch },
    });
  return { contract, order, originals, bind, amend, input: bind(originals) };
}
