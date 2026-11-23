import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { WorldDecimal } from '@econmind/core';
import { registeredFinalRecord as record } from './postwar-registered-final-driver.js';
import { loadPostwarNativeReferenceMarker } from './postwar-native-reference-db.js';

/** Select only the current business run's sealed, empty-installed prefix. */
export async function verifyFreshC10BusinessCheckpoint(input: {
  checkpoint: string;
  businessRunId: string;
  candidate: string;
  companion: string;
}) {
  assert.match(input.businessRunId, /^[a-f0-9-]{36}$/u);
  assert.match(input.companion, /^[a-f0-9]{40}$/u);
  const read = async (relative: string) =>
    JSON.parse(await readFile(path.join(input.checkpoint, relative), 'utf8'));
  const fresh = await read('fresh-native.json');
  assert.equal(fresh.businessRunId, input.businessRunId);
  assert.equal(fresh.formalInstallation, true);
  assert.equal(fresh.candidate, input.candidate);
  assert.equal(fresh.companion, input.companion);
  assert.match(fresh.status, /^PASSED_FORMAL_FRESH_/u);
  assert.equal(fresh.cleanupErrors.length, 0);
  const installed = await read('pg/formal-install.json');
  assert.equal(installed.status, 'INSTALLED_NO_BUSINESS_DATA');
  assert.equal(installed.worldSha, input.candidate);
  assert.equal(installed.companionSha, input.companion);
  assert.equal(installed.historicalDatabaseRead, false);
  assert.equal(installed.historicalCommandsReplayed, false);
  assert.equal(installed.clockObserved, false);
  assert(
    installed.steps.some(
      (s: { path: string }) =>
        s.path === 'database/proposals/postwar-social-application-prefix.sql',
    ),
  );
  assert(
    installed.steps.some(
      (s: { path: string }) =>
        s.path === 'database/proposals/postwar-day-one-fx-quotes-read.sql',
    ),
  );
  const prefix = await read('c10-prefix.json');
  assert.equal(
    prefix.status,
    'RUN_BOOK_SHIP_COMMITTED_WAIT_FOR_ACTUAL_CLOCK_NOT_COMPLETE_LOGISTICS',
  );
  assert.deepEqual(prefix.finalHead, fresh.finalHead);
  assert.deepEqual(
    prefix.stages.map((s: { stage: string }) => s.stage),
    ['RUN', 'BOOK', 'SHIP'],
  );
  for (const stage of prefix.stages)
    assert.equal(stage.result.outcome, 'COMMITTED');
  const sealed = await read('pg/retained-checkpoint.json');
  assert.equal(sealed.resourceState, 'RETAINED_STOPPED');
  assert.equal(sealed.head.world_version, fresh.finalHead.worldVersion);
  assert.equal(sealed.head.event_sequence, fresh.finalHead.eventSequence);
  assert.deepEqual(sealed.economicCounts, fresh.finalCounts);
  const markerPath = path.join(input.checkpoint, 'pg/reference-db.json');
  const marker = await loadPostwarNativeReferenceMarker(markerPath);
  assert.equal(marker.markerPath, markerPath);
  assert.equal(marker.ownershipNonce, sealed.ownershipNonce);
  assert.equal(
    marker.pgDataStorage?.backingDirectory,
    '/tmp/econmind-install-pg-' + marker.ownershipNonce,
  );
  assert.equal(fresh.preparation.cloneDatabase, sealed.templateDatabase);
  return {
    marker,
    head: fresh.finalHead,
    counts: fresh.finalCounts,
    publishedMatches: fresh.social.stages
      .filter(
        (s: { stage: string }) =>
          s.stage === 'MATCH_ACTUAL_FINAL_AND_FIXED_PUBLISHER_RECOVERY',
      )
      .map((s: { actual: { commandId: string } }) => s.actual),
    prefix: prefix.stages.map(
      (s: { original: { request: { commandId: string } } }) =>
        s.original.request.commandId,
    ),
  };
}

/** Reconcile the actual postings selected by these new receipts, including the
 * matching debit/credit asset legs and the booked batch's two stock buckets. */
export function reconcileFreshC10Delivery(
  facts: { financial: { raw: string }[]; inventory: { raw: string }[] },
  book: { request: { payload: unknown } },
  completion: Record<string, unknown>,
) {
  const request = record(
    record(record(book.request.payload).operation).request,
  );
  const payments = (
    completion.stages as {
      action: string;
      result: { commandId: string };
      order?: unknown;
    }[]
  ).filter((s) => s.action === 'PAY_INPUTS');
  const batches = facts.financial.map((item) => JSON.parse(item.raw));
  const wages = payments.map((stage) => {
    const selected = batches.filter(
      (b) => b.causationCommandId === stage.result.commandId,
    );
    assert.equal(selected.length, 1);
    const batch = selected[0];
    const legs = batch.legs as {
      account: {
        accountClass: string;
        accountId: string;
        ownerId: string;
        currency: string;
      };
      direction: string;
      counterpartyAccountId: string;
      amount: { amount: string; currency: string };
    }[];
    assert.equal(legs.length, 6);
    const leg = (accountClass: string, direction: string) => {
      const matches = legs.filter(
        (l) =>
          l.account.accountClass === accountClass && l.direction === direction,
      );
      assert.equal(matches.length, 1);
      return matches[0]!;
    };
    const expense = leg('EXPENSE', 'DEBIT'),
      paid = leg('ASSET', 'CREDIT'),
      payerLiability = leg('LIABILITY', 'DEBIT'),
      payeeLiability = leg('LIABILITY', 'CREDIT'),
      received = leg('ASSET', 'DEBIT'),
      revenue = leg('REVENUE', 'CREDIT');
    assert.equal(expense.account.ownerId, paid.account.ownerId);
    assert.equal(revenue.account.ownerId, received.account.ownerId);
    assert.notEqual(paid.account.ownerId, received.account.ownerId);
    assert.equal(
      payerLiability.account.ownerId,
      payeeLiability.account.ownerId,
    );
    assert.notEqual(
      payerLiability.account.accountId,
      payeeLiability.account.accountId,
    );
    for (const [left, right] of [
      [expense, paid],
      [payerLiability, payeeLiability],
      [received, revenue],
    ] as const) {
      assert.equal(left.counterpartyAccountId, right.account.accountId);
      assert.equal(right.counterpartyAccountId, left.account.accountId);
    }
    for (const l of legs) {
      assert.equal(l.account.currency, batch.settlementCurrency);
      assert.deepEqual(l.amount, paid.amount);
    }
    assert.equal(paid.amount.currency, batch.settlementCurrency);
    assert(new WorldDecimal(paid.amount.amount).isPositive());
    return {
      commandId: stage.result.commandId,
      batchId: batch.batchId,
      payer: paid.account.accountId,
      recipient: received.account.accountId,
      payerBankLiability: payerLiability.account.accountId,
      recipientBankLiability: payeeLiability.account.accountId,
      ...paid.amount,
    };
  });
  assert(wages.length > 0);
  assert.equal(new Set(wages.map((w) => w.currency)).size, 1);
  assert(
    wages
      .reduce((sum, w) => sum.plus(w.amount), new WorldDecimal('0'))
      .equals(String(completion.totalPaid)),
  );
  const deliveries = (
    completion.stages as { action: string; result: { commandId: string } }[]
  ).filter((s) => s.action === 'DELIVER');
  assert.equal(deliveries.length, 1);
  const postings = facts.inventory
    .map((item) => JSON.parse(item.raw))
    .filter((p) => p.causationCommandId === deliveries[0]!.result.commandId);
  assert.equal(postings.length, 1);
  const posting = postings[0];
  assert.equal(posting.operation, 'DELIVER');
  assert.equal(posting.entries.length, 2);
  const transit = posting.entries.find(
    (e: { account: { bucket: string } }) => e.account.bucket === 'IN_TRANSIT',
  );
  const available = posting.entries.find(
    (e: { account: { bucket: string } }) => e.account.bucket === 'AVAILABLE',
  );
  assert(transit && available);
  const quantity = record(request.quantity);
  assert.deepEqual(available.delta, quantity);
  assert(
    new WorldDecimal(transit.delta.amount)
      .negated()
      .equals(available.delta.amount),
  );
  assert.equal(transit.delta.unit, available.delta.unit);
  for (const field of [
    'batchId',
    'commodityId',
    'unit',
    'countryId',
    'titleHolderId',
  ])
    assert.equal(transit.account[field], available.account[field]);
  return {
    wages,
    delivery: {
      commandId: posting.causationCommandId,
      postingId: posting.postingId,
      from: transit,
      to: available,
    },
  };
}
