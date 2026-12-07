import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyForwardCorrectionReview } from '../../tools/verify-forward-correction-review.mjs';

function fixture() {
  const candidate = 'b'.repeat(40);
  const oldHead = 'a'.repeat(40);
  const oldMerge = 'c'.repeat(40);
  const merge = 'd'.repeat(40);
  const tree = 'e'.repeat(40);
  const oldMergedAt = '2026-12-05T01:00:00Z';
  const historicalReviews = [
    {
      id: 31,
      state: 'APPROVED',
      commit_id: oldHead,
      submitted_at: '2026-12-05T01:01:00Z',
    },
  ];
  const scope = {
    schema_version: 'P0_FORWARD_CORRECTION-1',
    original_pull_request: 1,
    original_merge_commit: oldMerge,
    original_merged_at: oldMergedAt,
    historical_late_approvals: [
      [31, oldHead, historicalReviews[0].submitted_at],
    ],
    implementation: ['worker.ts and imported shared runtime'],
    sql: ['fixed migration and down migration (digests in release manifest)'],
    data_digests: ['model and source digests in release manifest'],
    permission_diff: ['before/after table ACL and RLS comparison'],
    required_checks: ['scope', 'native-postgres'],
  };
  const scopeBytes = JSON.stringify(scope);
  const digest = createHash('sha256').update(scopeBytes).digest('hex');
  return {
    candidate,
    reviewId: 41,
    expectedReviewer: 19,
    scopeBytes,
    pull: {
      number: 2,
      base: { ref: 'main', repo: { id: 1360383200, owner: { id: 5 } } },
      head: { sha: candidate },
      user: { id: 8 },
      state: 'closed',
      draft: false,
      merged: true,
      merged_at: '2026-12-06T01:05:00Z',
      merge_commit_sha: merge,
    },
    reviews: [
      {
        id: 41,
        user: { id: 19 },
        state: 'APPROVED',
        commit_id: candidate,
        submitted_at: '2026-12-06T01:03:00Z',
        body: `Forward-Correction-Scope-SHA256: ${digest}`,
      },
    ],
    timeline: [
      {
        event: 'review_requested',
        actor: { id: 5 },
        requested_reviewer: { id: 19 },
        created_at: '2026-12-06T01:00:00Z',
      },
    ],
    permission: { user: { id: 19 }, permission: 'write' },
    checks: scope.required_checks.map((name) => ({
      name,
      app: { slug: 'github-actions' },
      head_sha: candidate,
      status: 'completed',
      conclusion: 'success',
      completed_at: '2026-12-06T01:02:00Z',
    })),
    history: {
      number: 1,
      head: { sha: oldHead },
      merged: true,
      merge_commit_sha: oldMerge,
      merged_at: oldMergedAt,
    },
    historicalReviews,
    mergedTree: tree,
    candidateTree: tree,
    mergeOnMain: { status: 'ahead', merge_base_commit: { sha: merge } },
  };
}

describe('P0 forward correction native evidence', () => {
  it('matches a separate timely nomination, exact review, scope and passing checks without granting a release', () => {
    const evidence = fixture();
    expect(verifyForwardCorrectionReview(evidence)).toMatchObject({
      status: 'NATIVE_REVIEW_EVIDENCE_MATCHED',
      candidate: evidence.candidate,
      reviewer: 19,
      productionAuthorized: false,
    });
  });

  it('checks the open exact candidate before the normal merge procedure', () => {
    const evidence = fixture();
    Object.assign(evidence.pull, {
      state: 'open',
      merged: false,
      merged_at: null,
    });
    expect(verifyForwardCorrectionReview(evidence).productionAuthorized).toBe(
      false,
    );
  });

  it('retains every declared check and disregards unselected specialist suites', () => {
    const evidence = fixture();
    evidence.checks.push({
      ...evidence.checks[0],
      name: 'unselected specialist',
      conclusion: 'skipped',
    });
    expect(verifyForwardCorrectionReview(evidence).status).toBe(
      'NATIVE_REVIEW_EVIDENCE_MATCHED',
    );
    evidence.checks[0].conclusion = 'skipped';
    expect(() => verifyForwardCorrectionReview(evidence)).toThrow(
      'FORWARD_CORRECTION_CHECKS_UNVERIFIED',
    );
  });

  it.each([
    [
      'a late approval',
      'FORWARD_CORRECTION_REVIEW_NOT_BEFORE_MERGE',
      (e) => {
        e.reviews[0].submitted_at = '2026-12-06T01:06:00Z';
      },
    ],
    [
      'equal merge/review timestamps',
      'FORWARD_CORRECTION_REVIEW_NOT_BEFORE_MERGE',
      (e) => {
        e.reviews[0].submitted_at = e.pull.merged_at;
      },
    ],
    [
      'review on the historical version',
      'FORWARD_CORRECTION_REVIEW_MISMATCH',
      (e) => {
        e.reviews[0].commit_id = e.history.head.sha;
      },
    ],
    [
      'a different final tree',
      'FORWARD_CORRECTION_MERGE_NOT_EXACT',
      (e) => {
        e.mergedTree = 'f'.repeat(40);
      },
    ],
    [
      'an impostor listing the expected reviewer in the body',
      'FORWARD_CORRECTION_REVIEWER_NOT_QUALIFIED',
      (e) => {
        e.reviews[0].user.id = 21;
        e.reviews[0].body += '\nSigned by reviewer 19';
      },
    ],
    [
      'a nomination impersonating the owner',
      'FORWARD_CORRECTION_REVIEWER_NOT_QUALIFIED',
      (e) => {
        e.timeline[0].actor.id = e.pull.user.id;
      },
    ],
    [
      'the candidate author approving their own work',
      'FORWARD_CORRECTION_REVIEWER_NOT_INDEPENDENT',
      (e) => {
        e.pull.user.id = e.reviews[0].user.id;
      },
    ],
    [
      'a subsequently dismissed review',
      'FORWARD_CORRECTION_REVIEWER_NOT_INDEPENDENT',
      (e) => {
        e.reviews.push({ ...e.reviews[0], id: 42, state: 'DISMISSED' });
      },
    ],
    [
      'a review with a different scope digest',
      'FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED',
      (e) => {
        e.reviews[0].body = `Forward-Correction-Scope-SHA256: ${'f'.repeat(64)}`;
      },
    ],
    [
      'a correction hiding the original late approval',
      'FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED',
      (e) => {
        const scope = {
          ...JSON.parse(e.scopeBytes),
          historical_late_approvals: [],
        };
        e.scopeBytes = JSON.stringify(scope);
        e.reviews[0].body =
          'Forward-Correction-Scope-SHA256: ' +
          createHash('sha256').update(e.scopeBytes).digest('hex');
      },
    ],
    [
      'a scope fabricating a production issuer or signed approval',
      'FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED',
      (e) => {
        const scope = {
          ...JSON.parse(e.scopeBytes),
          production_signed_by: 'invented signer',
        };
        e.scopeBytes = JSON.stringify(scope);
        e.reviews[0].body =
          'Forward-Correction-Scope-SHA256: ' +
          createHash('sha256').update(e.scopeBytes).digest('hex');
      },
    ],
    [
      'a check with a spoofed publisher',
      'FORWARD_CORRECTION_CHECKS_UNVERIFIED',
      (e) => {
        e.checks[0].app.slug = 'untrusted';
      },
    ],
    [
      'a missing required check',
      'FORWARD_CORRECTION_CHECKS_UNVERIFIED',
      (e) => {
        e.checks.pop();
      },
    ],
    [
      'a check that passed after approval',
      'FORWARD_CORRECTION_CHECKS_UNVERIFIED',
      (e) => {
        e.checks[0].completed_at = '2026-12-06T01:04:00Z';
      },
    ],
  ])('rejects %s', (_name, code, alter) => {
    const evidence = fixture();
    alter(evidence);
    expect(() => verifyForwardCorrectionReview(evidence)).toThrow(code);
  });
});
