/** ADR-05 reconciliation, data only. The source owner must supply the digest
 * of the complete effective-contract and executed-order registers independently
 * at the same cutoff. It is an integrity check, never signature verification,
 * a new authority, publication, inventory movement or Financial Posting. */
import { canonicalSha256, type Sha256Hex } from '../commands/command.js';
import {
  readFinanceSocialReplayContinuationView,
  type FinanceSocialReplayContinuationView,
  type FinanceSocialReplayHead,
} from '../commands/finance-social-replay-continuation.js';
import { DOMAIN_ERROR_CODES, DomainError } from '../errors.js';
import { commodityId, countryId, inventoryLocationId } from '../ids.js';
import { Money, Price, Quantity, SimTime } from '../numeric/index.js';
import { COMMODITY_REGISTRY } from '../registries/fixed-catalog.js';
import {
  canonicalHashInput,
  canonicalSerialize,
} from '../serialization/canonical.js';
import { parseNarrowTreasuryGcuTransferTerms } from './narrow-treasury-gcu-transfer.js';

type Basis =
  | Readonly<{
      kind: 'ACTIVE_SIGNED_CONTRACT';
      contractRef: string;
      versionRef: string;
      activeSignedVersionRef: string;
      sellerSignatureRef: string;
      buyerSignatureRef: string;
    }>
  | Readonly<{
      kind: 'EXECUTED_ORDER';
      fillRef: string;
      buyOrderRef: string;
      sellOrderRef: string;
    }>;

export interface TradeDealOriginal {
  readonly basis: Basis;
  readonly sellerCountryId: string;
  readonly buyerCountryId: string;
  readonly commodityId: string;
  readonly quantity: Readonly<{ amount: string; unit: string }>;
  readonly price: Readonly<{
    amount: string;
    currency: string;
    perUnit: string;
  }>;
  readonly effectiveSimTime: string;
  /** Inclusive first agreed delivery tick. Never inferred from a reservation. */
  readonly deliveryStartAt: string;
  readonly deliveryDueSimTime: string;
  readonly deliveryLocationId: string;
  /** Each committed leg is allocated once. An explicit empty list leaves
   * the entire contract outstanding, without inventing an inventory hold. */
  readonly transfers: readonly Readonly<{
    commandId: string;
    fingerprint: string;
  }>[];
}

export interface TradeOriginalRegister {
  readonly schemaVersion: 'complete-trade-originals-v1';
  readonly worldId: string;
  readonly seedFingerprint: string;
  readonly head: FinanceSocialReplayHead;
  readonly observedSimTime: string;
  readonly contracts: Readonly<{ sourceRef: string; count: string }>;
  readonly fills: Readonly<{ sourceRef: string; count: string }>;
  readonly deals: readonly TradeDealOriginal[];
}

function invalid(reason: string): never {
  throw new DomainError(
    DOMAIN_ERROR_CODES.TRANSITION_EVIDENCE_INVALID,
    'Trade reconciliation: ' + reason,
  );
}

function ref(value: string): string {
  if (
    typeof value !== 'string' ||
    !/^[A-Za-z][A-Za-z0-9._:-]{0,255}$/u.test(value)
  )
    invalid('original reference required');
  return value;
}
function tick(value: string): bigint {
  if (typeof value !== 'string') invalid('explicit simulation tick required');
  return SimTime.fromTicks(value).ticks;
}
function exact(value: object, keys: string) {
  const fields = keys.split(' ');
  if (
    !value ||
    Object.keys(value).length !== fields.length ||
    fields.some((k) => !Object.hasOwn(value, k))
  )
    invalid('missing or unsupported fields');
}
function sourceKey(basis: Basis): string {
  if (basis.kind === 'ACTIVE_SIGNED_CONTRACT') {
    exact(
      basis,
      'kind contractRef versionRef activeSignedVersionRef sellerSignatureRef buyerSignatureRef',
    );
    if (
      ref(basis.versionRef) !== basis.activeSignedVersionRef ||
      ref(basis.buyerSignatureRef) === ref(basis.sellerSignatureRef)
    )
      invalid('both signatures on the active contract version required');
    return 'contract:' + ref(basis.contractRef);
  }
  if (basis.kind === 'EXECUTED_ORDER') {
    exact(basis, 'kind fillRef buyOrderRef sellOrderRef');
    if (
      new Set([
        ref(basis.fillRef),
        ref(basis.sellOrderRef),
        ref(basis.buyOrderRef),
      ]).size !== 3
    )
      invalid('executed fill and two distinct orders required');
    return 'fill:' + basis.fillRef;
  }
  invalid('signed effective contract or executed order required');
}

/** Internal data fold for separately verified journal receipts. Only the
 * replay adapter below establishes their identity and allocation. */
export function tradeReceiptBalances(
  quantity: Quantity,
  price: Price,
  deliveries: readonly {
    readonly inventoryPostingId: string;
    readonly quantity: TradeDealOriginal['quantity'];
  }[],
  payments: readonly {
    readonly financialBatchId: string;
    readonly settlement: Readonly<{ amount: string; currency: string }>;
  }[],
) {
  let delivered = Quantity.from('0', quantity.unit);
  const stockIds = new Set<string>();
  for (const d of deliveries) {
    const amount = Quantity.from(d.quantity.amount, d.quantity.unit);
    if (
      stockIds.has(ref(d.inventoryPostingId)) ||
      !amount.amount.greaterThan(0)
    )
      invalid('unique positive delivery receipt required');
    stockIds.add(d.inventoryPostingId);
    delivered = delivered.add(amount);
  }
  const zero = Money.from('0', price.currency);
  let paid = zero;
  const batchIds = new Set<string>();
  for (const p of payments) {
    const amount = Money.from(p.settlement.amount, p.settlement.currency);
    if (batchIds.has(ref(p.financialBatchId)) || !amount.amount.greaterThan(0))
      invalid('unique positive payment receipt required');
    batchIds.add(p.financialBatchId);
    paid = paid.add(amount);
  }
  const undelivered = quantity.subtract(delivered);
  const unsettled = price.multiply(quantity).subtract(paid);
  if (undelivered.amount.isNegative() || unsettled.amount.isNegative())
    invalid('effects outside agreed amounts');
  // MASTER-U1590 and TRADE-U0258: contract exposure is not a due bill.
  // Report the goods-price component only, never inferred fees or penalties.
  const delta = price.multiply(delivered).subtract(paid);
  return Object.freeze({
    delivered: Object.freeze(delivered.toCanonicalValue()),
    paid: Object.freeze(paid.toCanonicalValue()),
    undelivered: Object.freeze(undelivered.toCanonicalValue()),
    unsettledContractValue: Object.freeze(unsettled.toCanonicalValue()),
    deliveredUnpaid: Object.freeze(
      (delta.amount.isNegative() ? zero : delta).toCanonicalValue(),
    ),
    prepaid: Object.freeze(
      (delta.amount.isNegative()
        ? zero.subtract(delta)
        : zero
      ).toCanonicalValue(),
    ),
  });
}

/** Reconciles the existing narrow Goods stream without broadening its writers.
 * A missing source/scope is an error, never a zero count. Old V10 commits
 * carry two distinct journal proofs, checked independently even when atomic. */
export function readPostwarTradeObligations(input: {
  readonly view: FinanceSocialReplayContinuationView;
  readonly observedSimTime: string;
  readonly register: TradeOriginalRegister;
  readonly expectedRegisterFingerprint: string;
  readonly sha256Hex: Sha256Hex;
}) {
  const view = readFinanceSocialReplayContinuationView(
    input.view,
    input.sha256Hex,
  );
  const { financialState, inventoryState, narrowGoodsTransfers } = view.result;
  const r = input.register;
  const now = tick(input.observedSimTime);
  if (
    !view.complete ||
    !inventoryState ||
    !financialState ||
    !narrowGoodsTransfers ||
    inventoryState.worldVersion !== view.head.worldVersion ||
    financialState.worldVersion !== view.head.worldVersion ||
    (view.lastPage.frames.at(-1)?.command.simTime.ticks ?? 0n) > now
  )
    invalid('complete Goods and Finance replay at cutoff required');
  if (
    !r ||
    r.schemaVersion !== 'complete-trade-originals-v1' ||
    canonicalSha256(canonicalHashInput(r), input.sha256Hex) !==
      input.expectedRegisterFingerprint ||
    r.worldId !== view.worldId ||
    r.seedFingerprint !== view.seedFingerprint ||
    canonicalSerialize(r.head) !== canonicalSerialize(view.head) ||
    r.observedSimTime !== input.observedSimTime ||
    !Array.isArray(r.deals) ||
    !r.contracts ||
    !r.fills ||
    ref(r.contracts.sourceRef) === ref(r.fills.sourceRef)
  )
    invalid('exact complete original registers at replay head required');
  exact(
    r,
    'schemaVersion worldId seedFingerprint head observedSimTime contracts fills deals',
  );
  exact(r.contracts, 'sourceRef count');
  exact(r.fills, 'sourceRef count');
  const transfers = new Map(
    narrowGoodsTransfers.map((entry) => [
      entry.transfer.commandId as string,
      entry,
    ]),
  );
  const stock = new Map(
    inventoryState.appliedPostings.map((p) => [
      p.postingId as string,
      p.fingerprint,
    ]),
  );
  const cash = new Map(
    financialState.appliedBatches.map((b) => [
      b.batchId as string,
      b.fingerprint,
    ]),
  );
  const seen = new Set<string>();
  let contracts = 0;
  const rows = r.deals.map((deal: TradeDealOriginal) => {
    exact(
      deal,
      'basis sellerCountryId buyerCountryId commodityId quantity price effectiveSimTime deliveryStartAt deliveryDueSimTime deliveryLocationId transfers',
    );
    const key = sourceKey(deal.basis);
    if (seen.has(key)) invalid('duplicate trade original');
    seen.add(key);
    if (deal.basis.kind === 'ACTIVE_SIGNED_CONTRACT') contracts++;
    const quantity = Quantity.from(deal.quantity.amount, deal.quantity.unit);
    const price = Price.from(
      deal.price.amount,
      deal.price.currency,
      deal.price.perUnit,
    );
    const effective = tick(deal.effectiveSimTime);
    const start = tick(deal.deliveryStartAt);
    const deadline = tick(deal.deliveryDueSimTime);
    if (start < effective || deadline < start)
      invalid(
        'ordered delivery window from contract activation or match required',
      );
    if (
      countryId(ref(deal.sellerCountryId)) ===
        countryId(ref(deal.buyerCountryId)) ||
      COMMODITY_REGISTRY.get(commodityId(ref(deal.commodityId))).unit !==
        quantity.unit ||
      !quantity.amount.greaterThan(0) ||
      !price.amount.greaterThan(0) ||
      canonicalSerialize(deal.quantity) !== canonicalSerialize(quantity) ||
      canonicalSerialize(deal.price) !== canonicalSerialize(price) ||
      effective > now
    )
      invalid('effective bilateral terms and exact registered units required');
    inventoryLocationId(ref(deal.deliveryLocationId));
    if (!Array.isArray(deal.transfers))
      invalid('explicit transfer list required');
    let allocated = Quantity.from('0', quantity.unit);
    const matched = deal.transfers.map(
      (link: TradeDealOriginal['transfers'][number]) => {
        exact(link, 'commandId fingerprint');
        const entry = transfers.get(link.commandId);
        if (
          !entry ||
          entry.transfer.fingerprint !== link.fingerprint ||
          entry.transfer.simTime.ticks < effective ||
          !transfers.delete(link.commandId)
        )
          invalid('unique committed Goods transfer required');
        const terms = parseNarrowTreasuryGcuTransferTerms(entry.transfer);
        allocated = allocated.add(terms.quantity);
        if (
          terms.sellerCountryId !== deal.sellerCountryId ||
          terms.buyerCountryId !== deal.buyerCountryId ||
          terms.commodityId !== deal.commodityId ||
          !terms.quantity.amount.greaterThan(0) ||
          allocated.amount.greaterThan(quantity.amount) ||
          canonicalSerialize(terms.price) !== canonicalSerialize(price)
        )
          invalid('original terms differ from committed Goods transfer');
        return { entry, terms };
      },
    );
    // ADR-05 preserves actual stock, title and financial history. Only the
    // delivery tick (never reservation, shipment or observation time) proves
    // timely performance. Hold exceptions without ordering a second shipment.
    let deliveredInWindow = Quantity.from('0', quantity.unit);
    let deliveryPendingReview = Quantity.from('0', quantity.unit);
    const deliveries = Object.freeze(
      matched.flatMap(({ entry, terms }) => {
        const delivery = entry.deliveryEvidence;
        if (!delivery) return [];
        const destination = entry.deliveredTo;
        if (
          !destination ||
          destination.physicalLocationId !== deal.deliveryLocationId ||
          destination.titleHolderId === entry.reservation.titleHolderId ||
          destination.riskBearerId === entry.reservation.riskBearerId ||
          !destination.economicRecognitionId ||
          stock.get(delivery.inventoryPostingId) !==
            delivery.inventoryPostingFingerprint ||
          !stock.delete(delivery.inventoryPostingId)
        )
          invalid(
            'unique delivered stock, exact location and ADR-05 transfer required',
          );
        const at = tick(delivery.simTime);
        const timing =
          at < start ? 'EARLY' : at > deadline ? 'LATE' : 'IN_WINDOW';
        if (timing === 'IN_WINDOW')
          deliveredInWindow = deliveredInWindow.add(terms.quantity);
        else deliveryPendingReview = deliveryPendingReview.add(terms.quantity);
        return [
          Object.freeze({
            transferCommandId: entry.transfer.commandId,
            inventoryPostingId: delivery.inventoryPostingId,
            inventoryPostingFingerprint: delivery.inventoryPostingFingerprint,
            simTime: delivery.simTime,
            timing,
            titleHolderId: destination.titleHolderId,
            riskBearerId: destination.riskBearerId,
            economicRecognitionId: destination.economicRecognitionId,
            exportCountryId: deal.sellerCountryId,
            importCountryId: deal.buyerCountryId,
            quantity: Object.freeze(terms.quantity.toCanonicalValue()),
          }),
        ];
      }),
    );
    const payments = Object.freeze(
      matched.flatMap(({ entry }) => {
        const payment = entry.paymentEvidence;
        if (!payment) return [];
        // One batch can settle only one transfer, regardless of its leg count.
        if (
          cash.get(payment.financialBatchId) !==
            payment.financialBatchFingerprint ||
          !cash.delete(payment.financialBatchId)
        )
          invalid('unique separately applied Financial Posting required');
        return [
          Object.freeze({
            transferCommandId: entry.transfer.commandId,
            ...payment,
          }),
        ];
      }),
    );
    const balances = tradeReceiptBalances(
      quantity,
      price,
      deliveries,
      payments,
    );
    return Object.freeze({
      source: Object.freeze({ ...deal.basis }),
      sellerCountryId: deal.sellerCountryId,
      buyerCountryId: deal.buyerCountryId,
      commodityId: deal.commodityId,
      quantity: Object.freeze(quantity.toCanonicalValue()),
      price: Object.freeze(price.toCanonicalValue()),
      effectiveSimTime: deal.effectiveSimTime,
      deliveryStartAt: deal.deliveryStartAt,
      deliveryDueSimTime: deal.deliveryDueSimTime,
      deliveryLocationId: deal.deliveryLocationId,
      transferCommandIds: Object.freeze(
        matched.map(({ entry }) => entry.transfer.commandId),
      ),
      deliveries,
      payments,
      ...balances,
      deliveredInWindow: Object.freeze(deliveredInWindow.toCanonicalValue()),
      deliveryPendingReview: Object.freeze(
        deliveryPendingReview.toCanonicalValue(),
      ),
      deliveryWindowStatus: !deliveryPendingReview.amount.isZero()
        ? ('HOLD' as const)
        : balances.undelivered.amount === '0'
          ? ('FULFILLED' as const)
          : ('OPEN' as const),
      overdueDelivery: balances.undelivered.amount !== '0' && now > deadline,
    });
  });
  if (
    transfers.size ||
    String(contracts) !== r.contracts.count ||
    String(rows.length - contracts) !== r.fills.count
  )
    invalid(
      'complete coverage of contracts, fills and committed Goods required',
    );
  return Object.freeze({
    classification: 'TRADE_RECONCILIATION_DATA_ONLY' as const,
    worldId: view.worldId,
    seedFingerprint: view.seedFingerprint,
    head: view.head,
    observedSimTime: input.observedSimTime,
    registerFingerprint: input.expectedRegisterFingerprint,
    dealCount: String(rows.length),
    rows: Object.freeze(rows),
  });
}
