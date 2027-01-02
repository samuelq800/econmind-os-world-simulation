/** Read-only preparation over the caller's still-live paged result. The source
 * owner must supply both complete books and their independent pins. Foundation
 * facts check data lineage, never a signature's authenticity or write rights. */
import { createHash } from 'node:crypto';
import {
  canonicalHashInput,
  canonicalSerialize,
  canonicalSha256,
  foundationFactPayload,
  Price,
  readInternationalContractFoundationSnapshot,
  readPostwarTradeObligations,
  SimTime,
  type BookFill,
  type FoundationFact,
  type FoundationTraceRequest,
  type InternationalContractFoundationSnapshot,
  type TradeDealOriginal,
  type TradeOriginalRegister,
} from '@econmind/core';
import { readPostwarPagedCurrentProof } from './postwar-paged-current-proof.js';
import type { PostwarPagedFinanceSocialReplay } from './postwar-paged-finance-social-replay.js';

type Replay = Pick<
  PostwarPagedFinanceSocialReplay,
  'view' | 'currentProof' | 'seedPins' | 'goodsFrontier'
>;
type Terms = Omit<TradeDealOriginal, 'basis' | 'transfers'>;
interface ContractOriginal {
  readonly snapshot: InternationalContractFoundationSnapshot;
  readonly terms: FoundationFact<Terms>;
  readonly signatures: readonly Readonly<{
    countryId: string;
    signatureRef: string;
    versionRef: string;
    termsFactRef: string;
  }>[];
  readonly transfers: TradeDealOriginal['transfers'];
}
interface FillOriginal {
  readonly fill: BookFill;
  readonly execution: FoundationFact<
    Pick<Terms, 'price' | 'deliveryLocationId'> & { readonly fillRef: string }
  >;
  readonly transfers: TradeDealOriginal['transfers'];
}
type BookScope = Replay['seedPins'] & {
  readonly head: TradeOriginalRegister['head'];
  readonly prefixFingerprint: string;
};
type Book<K extends string, T> = FoundationFact<
  Readonly<{
    kind: K;
    scope: BookScope;
    count: string;
    /** A separate business record is mandatory for an empty register. */
    zeroConfirmation: FoundationFact<
      Readonly<{
        kind: K;
        scope: BookScope;
        sourceRef: string;
        count: '0';
      }>
    > | null;
    records: readonly T[];
  }>
>;
export interface PostwarTradeSourceOriginals {
  readonly contracts: Book<'ACTIVE_SIGNED_CONTRACTS', ContractOriginal>;
  readonly fills: Book<'EXECUTED_ORDERS', FillOriginal>;
}
export interface PostwarTradeSourcePins {
  readonly trace: FoundationTraceRequest;
  readonly contractsFingerprint: string;
  readonly fillsFingerprint: string;
  /** Canonical register order is contracts first, then fills, each in source order. */
  readonly registerFingerprint: string;
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
function invalid(s: string): never {
  throw Error('POSTWAR_TRADE_SOURCE:' + s);
}
function fields(record: object, expected: string) {
  if (Object.keys(record).sort().join(' ') !== expected)
    invalid('EXACT_ORIGINAL_FIELDS_REQUIRED');
}

function contractDeal(
  trace: FoundationTraceRequest,
  row: ContractOriginal,
): TradeDealOriginal {
  fields(row, 'signatures snapshot terms transfers');
  const c = readInternationalContractFoundationSnapshot(row.snapshot);
  const terms = foundationFactPayload(trace, row.terms, 'trade contract terms');
  fields(
    terms,
    'buyerCountryId commodityId deliveryDueSimTime deliveryLocationId deliveryStartAt effectiveSimTime price quantity sellerCountryId',
  );
  if (
    c.status !== 'ACTIVE' ||
    c.activityType !== 'Commodity Supply Agreement' ||
    c.activeSignedVersionRef !== c.versionRef ||
    c.partyRefs.length !== 2 ||
    !row.terms.predecessorFactRefs.includes(c.stateRef) ||
    !c.structuredTerms.some((t) => t.valueFactRef === row.terms.factRef) ||
    row.signatures.length !== 2
  )
    invalid('ACTIVE_SIGNED_COMMODITY_VERSION_REQUIRED');
  const signature = (party: string) => {
    const s = row.signatures.find((s) => s.countryId === party);
    if (
      !s ||
      !c.partyRefs.includes(party) ||
      s.versionRef !== c.versionRef ||
      s.termsFactRef !== row.terms.factRef ||
      c.approvals.some(
        (a) =>
          a.approvalRef === s.signatureRef || a.decisionRef === s.signatureRef,
      )
    )
      invalid('BILATERAL_SIGNATURES_ON_EXACT_TERMS_REQUIRED');
    return s.signatureRef;
  };
  return {
    ...terms,
    transfers: row.transfers,
    basis: {
      kind: 'ACTIVE_SIGNED_CONTRACT',
      contractRef: c.contractRef,
      versionRef: c.versionRef,
      activeSignedVersionRef: c.activeSignedVersionRef,
      sellerSignatureRef: signature(terms.sellerCountryId),
      buyerSignatureRef: signature(terms.buyerCountryId),
    },
  };
}

function fillDeal(
  trace: FoundationTraceRequest,
  row: FillOriginal,
): TradeDealOriginal {
  fields(row, 'execution fill transfers');
  const { fill: f, execution } = row;
  fields(
    f,
    'askLimit bidLimit buyOrderRef buyerCountryRef commodityId deliveryEndAt deliveryStartAt fillRef matchedAt quantity sellOrderRef sellerCountryRef sellerReservationRef',
  );
  const e = foundationFactPayload(trace, execution, 'order execution');
  fields(e, 'deliveryLocationId fillRef price');
  const { price } = e;
  // V21 quotes use GCU per canonical commodity unit even before a transfer.
  // Core checks the quantity unit against the commodity registry.
  if (price.currency !== 'GCU' || price.perUnit !== f.quantity.unit)
    invalid('ORDER_LIMIT_UNITS_REQUIRED');
  const limit = (l: BookFill['askLimit']) => {
    if (l.currency !== price.currency || l.perUnit !== price.perUnit)
      invalid('ORDER_LIMIT_UNITS_REQUIRED');
    const value = Price.from(l.amount, l.currency, l.perUnit).amount;
    if (!value.greaterThan(0)) invalid('POSITIVE_ORDER_LIMIT_REQUIRED');
    return value;
  };
  const amount = Price.from(price.amount, price.currency, price.perUnit).amount;
  const matched = SimTime.fromTicks(f.matchedAt.amount);
  const start = SimTime.fromTicks(f.deliveryStartAt.amount);
  const end = SimTime.fromTicks(f.deliveryEndAt.amount);
  // TRADE-U0228. A reservation or a bid/ask pair is not a cash execution price.
  if (
    e.fillRef !== f.fillRef ||
    !execution.predecessorFactRefs.includes(f.fillRef) ||
    !f.sellerReservationRef ||
    f.fillRef === f.sellerReservationRef ||
    [f.fillRef, f.buyOrderRef, f.sellOrderRef, f.sellerReservationRef].includes(
      execution.factRef,
    ) ||
    [f.matchedAt, f.deliveryStartAt, f.deliveryEndAt].some(
      (t) => t.unit !== 'sim_millisecond',
    ) ||
    matched.ticks > start.ticks ||
    start.ticks > end.ticks ||
    amount.lessThan(limit(f.askLimit)) ||
    amount.greaterThan(limit(f.bidLimit))
  )
    invalid('EXECUTION_AT_AGREED_PRICE_REQUIRED');
  return {
    basis: {
      kind: 'EXECUTED_ORDER',
      fillRef: f.fillRef,
      buyOrderRef: f.buyOrderRef,
      sellOrderRef: f.sellOrderRef,
    },
    sellerCountryId: f.sellerCountryRef,
    buyerCountryId: f.buyerCountryRef,
    commodityId: f.commodityId,
    quantity: f.quantity,
    price,
    effectiveSimTime: f.matchedAt.amount,
    deliveryStartAt: f.deliveryStartAt.amount,
    deliveryDueSimTime: f.deliveryEndAt.amount,
    deliveryLocationId: e.deliveryLocationId,
    transfers: row.transfers,
  };
}

/** No database calls, inferred empty books, or caller-supplied delivery flags.
 * Missing inputs remain unknown. Inconsistent evidence fails closed. */
export function readPostwarPagedTradeSourceEvidence(input: {
  readonly replay: Replay;
  readonly originals?: Partial<PostwarTradeSourceOriginals>;
  readonly expected?: PostwarTradeSourcePins;
}) {
  const { replay, originals, expected } = input;
  if (!originals?.contracts || !originals.fills || !expected)
    return Object.freeze({ kind: 'MISSING_TRADE_ORIGINALS' as const });
  const { view, currentProof, seedPins, goodsFrontier } = replay;
  const { coverage } = readPostwarPagedCurrentProof(currentProof);
  const { trace } = expected;
  // A page-chain proof binds the prefix, not the current clock. Never use
  // a book's self-declared cutoff alone, even to report a zero register.
  if (goodsFrontier === undefined)
    return Object.freeze({ kind: 'UNVERIFIED_TRADE_CUTOFF' as const });
  if (
    goodsFrontier.worldId !== view.worldId ||
    goodsFrontier.seedFingerprint !== view.seedFingerprint ||
    canonicalSerialize(goodsFrontier.head) !== canonicalSerialize(view.head) ||
    trace.snapshotAt.amount !== goodsFrontier.observedSimTime ||
    view.worldId !== seedPins.worldId ||
    view.seedFingerprint !== seedPins.seedFingerprint ||
    !seedPins.seedId ||
    !seedPins.admissionRef ||
    coverage.prefixFingerprint !== view.chainFingerprint ||
    coverage.pageProof.frameCount !== view.frameCount ||
    coverage.pageProof.pageCount !== view.pageCount
  )
    invalid('SAME_COMPLETE_PAGED_OBSERVATION_REQUIRED');
  const scope = {
    ...seedPins,
    head: view.head,
    prefixFingerprint: coverage.prefixFingerprint,
  };
  const used = new Set<string>();
  function consume(id: string) {
    if (!id || used.has(id)) invalid('DISTINCT_ORIGINALS_REQUIRED');
    used.add(id);
  }
  function check<K extends string, T>(book: Book<K, T>, kind: K, pin: string) {
    if (canonicalSha256(canonicalHashInput(book), sha) !== pin)
      invalid('INDEPENDENT_SOURCE_PIN_REQUIRED');
    const payload = foundationFactPayload(trace, book, kind);
    fields(payload, 'count kind records scope zeroConfirmation');
    const { count, records, zeroConfirmation: zero } = payload;
    consume(book.factRef);
    if (
      payload.kind !== kind ||
      canonicalSerialize(scope) !== canonicalSerialize(payload.scope) ||
      !Array.isArray(records) ||
      String(records.length) !== count
    )
      invalid('EXACT_COMPLETE_BOOK_REQUIRED');
    if (count === '0') {
      if (
        !zero ||
        !book.predecessorFactRefs.includes(zero.factRef) ||
        canonicalSerialize(
          foundationFactPayload(trace, zero, 'business zero'),
        ) !==
          canonicalSerialize({
            kind,
            scope,
            sourceRef: book.sourceRef,
            count: '0',
          })
      )
        invalid('BUSINESS_ZERO_ORIGINAL_REQUIRED');
      consume(zero.factRef);
    } else if (zero !== null) invalid('NONEMPTY_BOOK_CANNOT_CONFIRM_ZERO');
    return { sourceRef: book.sourceRef, count };
  }
  const { contracts, fills } = originals;
  const register: TradeOriginalRegister = {
    schemaVersion: 'complete-trade-originals-v1',
    worldId: view.worldId,
    seedFingerprint: view.seedFingerprint,
    head: view.head,
    observedSimTime: trace.snapshotAt.amount,
    contracts: check(
      contracts,
      'ACTIVE_SIGNED_CONTRACTS',
      expected.contractsFingerprint,
    ),
    fills: check(fills, 'EXECUTED_ORDERS', expected.fillsFingerprint),
    deals: [
      ...contracts.payload.records.map((r) => {
        if (!contracts.predecessorFactRefs.includes(r.snapshot.stateRef))
          invalid('CONTRACT_STATE_LINEAGE_REQUIRED');
        consume(r.terms.factRef);
        r.signatures.forEach((s) => consume(s.signatureRef));
        return contractDeal(trace, r);
      }),
      ...fills.payload.records.map((r) => {
        if (
          !r.execution ||
          !fills.predecessorFactRefs.includes(r.execution.factRef)
        )
          invalid('FILL_EXECUTION_LINEAGE_REQUIRED');
        consume(r.execution.factRef);
        return fillDeal(trace, r);
      }),
    ],
  };
  return Object.freeze({
    kind: 'TRADE_SOURCE_DATA_ONLY' as const,
    cutoff: 'PAGED_GOODS_FRONTIER_DATA_ONLY' as const,
    trade: readPostwarTradeObligations({
      view,
      observedSimTime: register.observedSimTime,
      register,
      expectedRegisterFingerprint: expected.registerFingerprint,
      sha256Hex: sha,
    }),
  });
}
