/**
 * Independent in-memory review only. The registered V1 due reader counts
 * paid periods, so it cannot supply an installment or a cashless accrual.
 * Require the complete held prefix, paired Core ledger and Core statement
 * separately. This module has no reader, command, queue or write capability.
 */
import { createHash } from 'node:crypto';
import {
  BENEFICIAL_HOUSING_RENT_COMMAND,
  BENEFICIAL_HOUSING_RENT_EVENT,
  BENEFICIAL_RENT_COLLECTION_COMMAND as collection,
  BENEFICIAL_RENT_COLLECTION_EVENT as recorded,
  aggregateBeneficialHousingLiquidClaim,
  canonicalDecimal,
  canonicalHashInput,
  canonicalSerialize,
  canonicalSha256,
  Money,
  prepareV08FinancialLineageCheck,
  readBeneficialRentStatement,
  rebuildV08LedgersFromLineage,
  sameBeneficialRentJournalHeads,
  SimTime,
  validateFinalReceiptForCommand,
  type BeneficialHousingLease,
  type FinancialLedgerState,
  type OpeningSeed,
  type V08AuthoritativeLedgerTransition,
} from '@econmind/core';
import {
  FINANCE_SOCIAL_REPLAY_PAGE_LIMITS,
  readFinanceSocialReplayContinuation,
  readFinanceSocialReplayContinuationView,
  type FinanceSocialReplayContinuation,
} from '@econmind/core/finance-social-replay-continuation';
import {
  advancePostwarPagedCurrentProof,
  createPostwarPagedCurrentProof,
  readPostwarPagedCurrentProof,
  retirePostwarPagedCurrentProof,
} from './postwar-paged-current-proof.js';
import type { BoundedPostwarCanonicalFrame } from './bounded-postwar-fx-postings.js';
import {
  consumeBeneficialHousingRentSource,
  type BeneficialHousingRentSourceData,
  type PreparedBeneficialHousingRentSource,
} from './postwar-beneficial-housing-rent-source.js';

import { BOUNDED_POSTWAR_PREFIX_LIMITS } from './bounded-postwar-canonical-prefix.js';
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const id = (data: unknown) =>
  canonicalSha256(canonicalHashInput(data), sha).slice(7, 55).toUpperCase();
function invalid(reason: string): never {
  throw Error('RENT_READBACK_REVIEW:' + reason);
}
function same(actual: unknown, expected: unknown, reason: string) {
  if (canonicalSerialize(actual) !== canonicalSerialize(expected))
    invalid(reason);
}
export type RentReadbackFrame = V08AuthoritativeLedgerTransition &
  Pick<BoundedPostwarCanonicalFrame, 'receipt' | 'events'>;
export interface RentReadbackInput {
  readonly preparation: PreparedBeneficialHousingRentSource;
  readonly seed: OpeningSeed;
  readonly head: Readonly<{
    worldId: string;
    worldVersion: string;
    eventSequence: string;
  }>;
  readonly countryId: string;
  readonly observedSimTime: string;
  readonly frames: readonly RentReadbackFrame[];
  readonly financial: FinancialLedgerState;
  /** Compared byte for byte only after reconstructing all amounts from originals. */
  readonly coreStatement: unknown;
}

function schedule(lease: BeneficialHousingLease) {
  const start = BigInt(lease.startTick),
    end = BigInt(lease.endTick),
    step = BigInt(lease.periodTicks);
  const principal = Money.from(
    canonicalDecimal(
      Money.from(lease.rentPerHouseholdPerPeriod, lease.currency).amount.times(
        lease.households,
      ),
    ),
    lease.currency,
  );
  return {
    lease,
    start,
    end,
    principal,
    due: (period: bigint) => start + (period + 1n) * step,
    matured: (at: bigint) =>
      at <= start ? 0n : ((at < end ? at : end) - start) / step,
    recorded: 0n,
    closed: 0n,
    paid: Money.from('0', lease.currency),
    partial: Money.from('0', lease.currency),
  };
}

// The review takes one already bounded packet, never an unlimited history.
// Larger prefixes require a separately issued paged source. Reject before
// replaying or copying any command, event or ledger arrays.
function checkReviewPacket(frames: readonly RentReadbackFrame[]) {
  const limit = BOUNDED_POSTWAR_PREFIX_LIMITS;
  if (frames.length > limit.events) invalid('PAGED_REPLAY_REQUIRED');
  let events = 0,
    bytes = 0;
  for (const frame of frames) {
    events += frame.events.length;
    if (
      events > limit.events ||
      frame.transition.events.length !== frame.events.length
    )
      invalid('PAGED_REPLAY_REQUIRED');
    const payloadBytes = Buffer.byteLength(frame.command.canonicalPayload);
    if (payloadBytes > limit.commandBytes) invalid('PAGED_REPLAY_REQUIRED');
    bytes += payloadBytes;
    for (const event of frame.events) {
      const size = Buffer.byteLength(event.canonicalPayload);
      if (size > limit.eventBytes) invalid('PAGED_REPLAY_REQUIRED');
      bytes += size;
    }
    if (bytes > limit.prefixBytes) invalid('PAGED_REPLAY_REQUIRED');
  }
}
/** One country's private beneficial leases. Sibling business effects must
 * already be verified by the mixed replay owner. Include every sibling in
 * V08 reconstruction and in the tenant's available balance at each payment. */
export function reviewContinuousRentReadback(input: RentReadbackInput) {
  const source = consumeBeneficialHousingRentSource(input.preparation);
  const rights = source.receipts.find((r) => r.countryId === input.countryId);
  const { head, frames, seed, financial } = input;
  checkReviewPacket(frames);
  const now = SimTime.fromTicks(input.observedSimTime).ticks;
  if (
    !rights ||
    source.seedFingerprint !== seed.fingerprint ||
    head.worldId !== source.worldId ||
    head.worldVersion !== String(frames.length) ||
    financial.worldVersion !== head.worldVersion ||
    head.eventSequence !== (frames.at(-1)?.events.at(-1)?.sequence ?? '0')
  )
    invalid('EXACT_HELD_HEAD_REQUIRED');

  // Rebuild checks genuine seed, transitions, contiguous event sequence,
  // complete posting bindings, unique IDs and one version per transition.
  const rebuilt = rebuildV08LedgersFromLineage({
    seed,
    transitions: frames,
    sha256Hex: sha,
  });
  const actual = aggregateBeneficialHousingLiquidClaim(financial, rights);
  same(rebuilt.financial, financial, 'LEDGER_MISMATCH');
  // A no-cash event leaves identical public positions and posting arrays.
  if (!sameBeneficialRentJournalHeads(rebuilt.financial, financial))
    invalid('RENT_JOURNAL_HEAD_MISMATCH');
  const review = beginReview(source, rights, now, true);
  for (const frame of frames) review.append(frame);
  return review.finish(
    head,
    actual,
    input.coreStatement,
    input.observedSimTime,
  );
}

// Review resource budget only. Four full page equivalents, independent of
// page splits. Never truncate a prefix or use this as a contractual horizon.
const reviewCount = BigInt(4 * FINANCE_SOCIAL_REPLAY_PAGE_LIMITS.events);
const reviewBytes = 4 * FINANCE_SOCIAL_REPLAY_PAGE_LIMITS.bytes;

/** Pure size accounting. Start with the two brackets of an empty H0.
 * Each nonempty page contributes its contents and, after the first, one
 * comma. No full-history string or array is ever constructed. */
export function createRentReadbackByteCounter() {
  let bytes = 2;
  return (frames: readonly RentReadbackFrame[]) => {
    checkReviewPacket(frames);
    if (frames.length) {
      const size = Buffer.byteLength(canonicalSerialize(frames));
      bytes += size - (bytes === 2 ? 2 : 1);
    }
    if (bytes > reviewBytes) invalid('PAGED_REVIEW_BUDGET_EXCEEDED_HOLD');
    return bytes;
  };
}

/** Borrow the owner's live H0 continuation, then each successful append in
 * order. Never retain pages, take custody of the cursor or return a partial
 * review. A failed check requires restarting from a genuine H0. */
export function preparePagedContinuousRentReadback(
  input: Pick<
    RentReadbackInput,
    'preparation' | 'seed' | 'countryId' | 'head' | 'observedSimTime'
  > & {
    readonly opening: FinanceSocialReplayContinuation;
  },
) {
  const { preparation, seed, countryId, opening } = input;
  const source = consumeBeneficialHousingRentSource(preparation);
  const rights = source.receipts.find((r) => r.countryId === countryId);
  const { worldId, worldVersion, eventSequence } = input.head;
  const expectedHead = { worldVersion, eventSequence };
  const simTime = SimTime.fromTicks(input.observedSimTime);
  const initial = readFinanceSocialReplayContinuationView(
    readFinanceSocialReplayContinuation(opening),
    sha,
  );
  const seedFingerprint = source.seedFingerprint;
  if (
    !rights ||
    source.worldId !== worldId ||
    initial.worldId !== worldId ||
    initial.seedFingerprint !== seedFingerprint ||
    seed.fingerprint !== seedFingerprint ||
    seed.seedId !== source.seedId ||
    initial.chainFingerprint !==
      canonicalSha256(
        canonicalHashInput({
          schemaVersion: 'finance-social-replay-origin-v1',
          worldId,
          seedFingerprint,
          expectedHead,
        }),
        sha,
      )
  )
    invalid('EXACT_PAGED_OPENING_REQUIRED');
  same(initial.expectedHead, expectedHead, 'EXACT_HELD_HEAD_REQUIRED');
  if (BigInt(worldVersion) > reviewCount || BigInt(eventSequence) > reviewCount)
    invalid('PAGED_REVIEW_BUDGET_EXCEEDED_HOLD');
  const countBytes = createRentReadbackByteCounter();
  const initialOrigins = initial.result.beneficialHousingRentOrigins;
  const initialFinancial = initial.result.financialState;
  if (!initialFinancial || initialOrigins?.length !== source.receipts.length)
    invalid('EXACT_RENT_ORIGINS_REQUIRED');
  // The mixed continuation carries the same genuine country receipt objects
  // throughout. Bind all of them at H0, including countries with no payments.
  const receipts = new Map(initialOrigins.map((o) => [o.countryId, o.receipt]));
  for (const r of source.receipts) {
    const original = receipts.get(r.countryId);
    if (!original) invalid('EXACT_RENT_ORIGINS_REQUIRED');
    same(original, r, 'EXACT_RENT_ORIGINS_REQUIRED');
  }
  const ledger = prepareV08FinancialLineageCheck({ seed, sha256Hex: sha });
  same(
    initialFinancial,
    source.openingFinancial,
    'EXACT_RENT_OPENING_LEDGER_REQUIRED',
  );
  if (
    !sameBeneficialRentJournalHeads(initialFinancial, source.openingFinancial)
  )
    invalid('EXACT_RENT_OPENING_LEDGER_REQUIRED');
  ledger.check(initialFinancial);
  const review = beginReview(source, rights, simTime.ticks, false);
  let proof = createPostwarPagedCurrentProof(opening);
  let active = true;
  return Object.freeze({
    append(continuation: FinanceSocialReplayContinuation) {
      if (!active) invalid('FRESH_PAGED_REVIEW_REQUIRED');
      active = false;
      try {
        if (consumeBeneficialHousingRentSource(preparation) !== source)
          invalid('SAME_LIVE_PREPARATION_REQUIRED');
        const view = readFinanceSocialReplayContinuationView(
          readFinanceSocialReplayContinuation(continuation),
          sha,
        );
        proof = advancePostwarPagedCurrentProof({ proof, continuation });
        const financial = view.result.financialState;
        const origins = view.result.beneficialHousingRentOrigins;
        const origin = origins?.find((o) => o.countryId === countryId);
        if (
          !financial ||
          !origin ||
          origins?.length !== receipts.size ||
          origins.some((o) => receipts.get(o.countryId) !== o.receipt)
        )
          invalid('EXACT_RENT_ORIGINS_REQUIRED');
        // Mixed frames expose unknown posting arrays. Only borrow them after
        // Core checked the complete page. V08 checks every binding again.
        const frames = view.lastPage.frames as readonly RentReadbackFrame[];
        countBytes(frames);
        for (const frame of frames) {
          ledger.append(frame);
          review.append(frame);
        }
        ledger.check(financial);
        if (!view.complete) {
          active = true;
          return null;
        }
        const { coverage } = readPostwarPagedCurrentProof(proof);
        const statement = readBeneficialRentStatement(
          {
            receipt: origin.receipt,
            state: origin.state,
            financialBefore: financial,
            simTime,
          },
          sha,
        );
        const result = review.finish(
          { worldId, worldVersion, eventSequence },
          aggregateBeneficialHousingLiquidClaim(financial, rights),
          statement,
          String(simTime.ticks),
        );
        // No unlimited journal or per-command data crosses the page boundary.
        return Object.freeze({
          classification: 'PAGED_RENT_READBACK_REVIEW_ONLY' as const,
          head: result.head,
          seedFingerprint,
          statement: result.statement,
          oldestUnpaid: result.oldestUnpaid,
          nextUnrecorded: result.nextUnrecorded,
          pageCount: coverage.pageProof.pageCount,
          frameCount: coverage.pageProof.frameCount,
          prefixFingerprint: coverage.prefixFingerprint,
        });
      } finally {
        if (!active) retirePostwarPagedCurrentProof(proof);
      }
    },
  });
}

function beginReview(
  source: BeneficialHousingRentSourceData,
  rights: BeneficialHousingRentSourceData['receipts'][number],
  now: bigint,
  keepJournal: boolean,
) {
  const genesisReceiptFingerprint = rights.fingerprint,
    currency = rights.originalAccount.currency;
  const zero = Money.from('0', currency);
  const balances = new Map<string, Money>(
    rights.subaccounts.map((s) => [
      s.account.accountId,
      Money.from(s.openingAmount, currency),
    ]),
  );
  const accounts = new Map(
    rights.subaccounts.map((s) => [s.groupId, s.account]),
  );
  const leases = new Map(rights.leases.map((l) => [l.leaseId, schedule(l)]));
  const commands = new Set<string>();
  const journal: Readonly<{
    obligationId: string;
    leaseId: string;
    periodIndex: string;
    dueSimTime: string;
    commandId: string;
    eventId: string;
    principalAdded: string;
    paid: string;
    batchId: string | null;
    outstanding: string;
  }>[] = [];
  let paymentIndex = 0n,
    startedV2 = false,
    lastTick = 0n;
  function rent(frame: RentReadbackFrame, v2: boolean) {
    const { command, events, financialPostingBatches: batches } = frame,
      event = events[0];
    const payload = JSON.parse(command.canonicalPayload) as {
      leaseId?: string;
    } | null;
    const leaseId = payload?.leaseId,
      row = leaseId && leases.get(leaseId);
    if (
      !leaseId ||
      !row ||
      !event ||
      command.officeId !== null ||
      events.length !== 1 ||
      event.eventType !== (v2 ? recorded : BENEFICIAL_HOUSING_RENT_EVENT) ||
      event.correctsEventId !== null ||
      event.simTime.ticks !== command.simTime.ticks ||
      frame.inventoryPostings.length ||
      (!v2 && startedV2)
    )
      invalid('RENT_FRAME_MISMATCH');
    const { lease, principal } = row,
      { tenantGroupId, landlordGroupId, genesisRightsRef } = lease;
    const tenant = accounts.get(tenantGroupId)!,
      landlord = accounts.get(landlordGroupId)!;
    const tenantAccountId = tenant.accountId,
      landlordAccountId = landlord.accountId;
    const cash = balances.get(tenantAccountId)!;
    const funded = cash.amount.greaterThan(0);
    const index = funded ? row.closed : row.recorded,
      periodIndex = String(index);
    const at = row.due(index),
      tick = command.simTime.ticks;
    if (at > tick || at > row.end) invalid('OUTSIDE_DUE_PERIOD');
    if (v2) {
      startedV2 = true;
      for (const other of leases.values()) {
        if (other.lease.tenantGroupId !== tenantGroupId) continue;
        const due = other.due(funded ? other.closed : other.recorded);
        if (
          due <= other.end &&
          (due < at || (due === at && other.lease.leaseId < leaseId))
        )
          invalid('OLDEST_ACTIONABLE_REQUIRED');
      }
    }
    const prior = funded ? row.partial : zero,
      remaining = principal.subtract(prior);
    const transfer = cash.amount.lessThan(remaining.amount) ? cash : remaining;
    if (!v2 && !transfer.amount.equals(principal.amount))
      invalid('V1_FULL_PAYMENT_REQUIRED');
    const amount = canonicalDecimal(transfer.amount),
      outstanding = canonicalDecimal(remaining.subtract(transfer).amount);
    const ref = id({
      receipt: genesisReceiptFingerprint,
      leaseId,
      periodIndex,
    });
    const obligationId = 'RENT_DUE_' + ref,
      dueSimTime = String(at);
    const batchId = !funded
      ? null
      : v2
        ? 'BATCH_BENEFICIAL_RENT_COLLECTION_' +
          id({
            receipt: genesisReceiptFingerprint,
            payment: String(paymentIndex),
            family: collection,
          })
        : 'BATCH_BENEFICIAL_RENT_' + ref;
    const newCharge = index === row.recorded,
      priorPaid = canonicalDecimal(prior.amount);
    const key = v2
      ? 'RENT_COLLECT_' + id({ obligationId, newCharge, priorPaid })
      : 'BENEFICIAL_RENT_' + ref;
    const scope = { genesisReceiptFingerprint, leaseId, periodIndex };
    const parties = { tenantAccountId, landlordAccountId, currency };
    const expectedCommand = v2
      ? {
          schemaVersion: 'beneficial-rent-collection-command.v2',
          ...scope,
          obligationId,
          priorPaid,
          newCharge,
          amount,
        }
      : { schemaVersion: 'beneficial-housing-rent-command.v1', ...scope };
    const expectedEvent = v2
      ? {
          schemaVersion: 'beneficial-rent-collection-event.v2',
          obligationId,
          charge: newCharge
            ? {
                obligationId,
                leaseId,
                periodIndex,
                dueSimTime,
                genesisRightsRef,
                tenantGroupId,
                landlordGroupId,
                ...parties,
                principal: canonicalDecimal(principal.amount),
              }
            : null,
          payment: batchId
            ? { obligationId, batchId, amount, ...parties }
            : null,
          outstanding,
        }
      : {
          schemaVersion: 'beneficial-housing-rent-event.v1',
          ...scope,
          tenantGroupId,
          landlordGroupId,
          ...parties,
          amount,
        };
    if (
      command.idempotencyKey !== key ||
      command.canonicalPayload !== canonicalSerialize(expectedCommand) ||
      event.canonicalPayload !== canonicalSerialize(expectedEvent)
    )
      invalid('RENT_ORIGINAL_MISMATCH');
    if (batches.length !== (batchId ? 1 : 0)) invalid('CASH_POSTING_REQUIRED');
    if (batchId) {
      const batch = batches[0]!;
      if (batch.batchId !== batchId || batch.settlementCurrency !== currency)
        invalid('CASH_POSTING_REQUIRED');
      same(
        batch.legs,
        [
          {
            legId: batchId + '_CREDIT',
            account: tenant,
            direction: 'CREDIT',
            amount: transfer,
            counterpartyAccountId: landlordAccountId,
          },
          {
            legId: batchId + '_DEBIT',
            account: landlord,
            direction: 'DEBIT',
            amount: transfer,
            counterpartyAccountId: tenantAccountId,
          },
        ],
        'EXACT_TRANSFER_REQUIRED',
      );
      if (v2) paymentIndex++;
      row.paid = row.paid.add(transfer);
      row.partial = prior.add(transfer);
      if (outstanding === '0') {
        row.closed++;
        row.partial = zero;
      }
    }
    if (newCharge) row.recorded++;
    if (keepJournal)
      journal.push(
        Object.freeze({
          obligationId,
          leaseId,
          periodIndex,
          dueSimTime,
          commandId: command.commandId,
          eventId: event.eventId,
          principalAdded: newCharge ? canonicalDecimal(principal.amount) : '0',
          paid: amount,
          batchId,
          outstanding,
        }),
      );
  }
  function append(frame: RentReadbackFrame) {
    const { command, transition, receipt, events } = frame;
    validateFinalReceiptForCommand({ command, transition, receipt });
    if (
      commands.has(command.commandId) ||
      receipt.outcome !== 'COMMITTED' ||
      receipt.idempotencyKey !== command.idempotencyKey ||
      receipt.reasonCode !== null ||
      receipt.simTime.ticks !== command.simTime.ticks ||
      command.expectedWorldVersion !== transition.worldVersionBefore ||
      command.simTime.ticks < lastTick ||
      command.simTime.ticks > now
    )
      invalid('EXACT_COMMITTED_HISTORY_REQUIRED');
    commands.add(command.commandId);
    same(events, transition.events, 'EVENT_SET_MISMATCH');
    lastTick = command.simTime.ticks;
    const v2 = command.commandType === collection,
      isRent = v2 || command.commandType === BENEFICIAL_HOUSING_RENT_COMMAND;
    if (isRent) {
      if (command.countryId === rights.countryId) rent(frame, v2);
      else {
        const other = source.receipts.find(
          (r) => r.countryId === command.countryId,
        );
        if (
          !other ||
          JSON.parse(command.canonicalPayload)?.genesisReceiptFingerprint !==
            other.fingerprint
        )
          invalid('FOREIGN_RENT_SOURCE');
      }
    }
    if (
      !isRent &&
      (events.some(
        (e) =>
          e.eventType === recorded ||
          e.eventType === BENEFICIAL_HOUSING_RENT_EVENT,
      ) ||
        frame.financialPostingBatches.some((b) =>
          b.batchId.startsWith('BATCH_BENEFICIAL_RENT_'),
        ))
    )
      invalid('UNBOUND_RENT_EFFECT');
    for (const batch of frame.financialPostingBatches) {
      for (const leg of batch.legs) {
        const account = leg.account.accountId,
          before = balances.get(account);
        if (before === undefined) continue;
        if (isRent && command.countryId !== rights.countryId)
          invalid('FOREIGN_RENT_TRANSFER');
        const after =
          leg.direction === 'DEBIT'
            ? before.add(leg.amount)
            : before.subtract(leg.amount);
        balances.set(account, after);
      }
      for (const leg of batch.legs)
        if (balances.get(leg.account.accountId)?.amount.isNegative())
          invalid('OVERDRAWN_HOUSEHOLD');
    }
  }
  return { append, finish };
  function finish(
    head: RentReadbackInput['head'],
    actual: ReturnType<typeof aggregateBeneficialHousingLiquidClaim>,
    coreStatement: unknown,
    observedSimTime: string,
  ) {
    for (const a of actual.subaccounts)
      if (
        a.availableAmount !==
        canonicalDecimal(balances.get(a.account.accountId)!.amount)
      )
        invalid('BALANCE_MISMATCH');
    const statement = Object.freeze({
      worldId: head.worldId,
      countryId: rights.countryId,
      genesisReceiptFingerprint,
      worldVersion: head.worldVersion,
      observedSimTime,
      leases: Object.freeze(
        [...leases.values()].map((row) => {
          const {
            lease,
            closed,
            recorded,
            paid,
            partial,
            principal,
            start,
            end,
          } = row;
          const matured = row.matured(now);
          const due = Money.from(
            canonicalDecimal(principal.amount.times(String(matured))),
            currency,
          );
          return Object.freeze({
            leaseId: lease.leaseId,
            tenantGroupId: lease.tenantGroupId,
            landlordGroupId: lease.landlordGroupId,
            genesisRightsRef: lease.genesisRightsRef,
            contractState:
              now < start ? 'NOT_STARTED' : now >= end ? 'EXPIRED' : 'ACTIVE',
            currency,
            principal: canonicalDecimal(principal.amount),
            maturedPeriods: String(matured),
            closedPeriods: String(closed),
            recordedPeriods: String(recorded),
            totalDue: canonicalDecimal(due.amount),
            totalPaid: canonicalDecimal(paid.amount),
            outstanding: canonicalDecimal(due.subtract(paid).amount),
            paidOnOldest: canonicalDecimal(partial.amount),
            oldestDueSimTime: closed < matured ? String(row.due(closed)) : null,
            nextUnrecordedSimTime:
              recorded < matured ? String(row.due(recorded)) : null,
          });
        }),
      ),
    });
    same(coreStatement, statement, 'CORE_STATEMENT_MISMATCH');
    // Explicit due-period indices distinguish an old debt from the next new
    // charge. The final-day lease legitimately restarts its index at zero.
    function first(when: 'oldestDueSimTime' | 'nextUnrecordedSimTime') {
      let result: Readonly<{
        leaseId: string;
        periodIndex: string;
        dueSimTime: string;
      }> | null = null;
      for (const row of statement.leases) {
        const tick = row[when];
        if (
          tick !== null &&
          (!result ||
            BigInt(tick) < BigInt(result.dueSimTime) ||
            (tick === result.dueSimTime && row.leaseId < result.leaseId))
        ) {
          result = Object.freeze({
            leaseId: row.leaseId,
            periodIndex:
              when === 'oldestDueSimTime'
                ? row.closedPeriods
                : row.recordedPeriods,
            dueSimTime: tick,
          });
        }
      }
      return result;
    }
    return Object.freeze({
      classification: 'RENT_READBACK_REVIEW_ONLY' as const,
      head: Object.freeze({
        worldId: head.worldId,
        worldVersion: head.worldVersion,
        eventSequence: head.eventSequence,
      }),
      seedFingerprint: source.seedFingerprint,
      statement,
      oldestUnpaid: first('oldestDueSimTime'),
      nextUnrecorded: first('nextUnrecordedSimTime'),
      journal: Object.freeze(journal),
    });
  }
}
