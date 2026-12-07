import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { planForwardCorrectionStatus } from '../../tools/plan-forward-correction-status.mjs';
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

function openFixture() {
  const evidence = fixture();
  const sha = '6'.repeat(40);
  const base = 'f'.repeat(40);
  Object.assign(evidence.pull, {
    state: 'open',
    merged: false,
    merged_at: null,
    mergeable: true,
    merge_commit_sha: sha,
  });
  Object.assign(evidence.pull.head, { repo: { id: 1360383200 } });
  Object.assign(evidence.pull.base, { sha: base });
  return {
    ...evidence,
    openPreview: {
      main: { name: 'main', commit: { sha: base } },
      previewRef: { ref: 'refs/pull/2/merge', object: { sha } },
      preview: {
        sha,
        parents: [{ sha: base }, { sha: evidence.candidate }],
        tree: { sha: evidence.candidateTree },
      },
      reviewedTree: evidence.candidateTree,
    },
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
    const evidence = openFixture();
    expect(verifyForwardCorrectionReview(evidence)).toMatchObject({
      baseSha: evidence.pull.base.sha,
      previewSha: evidence.openPreview.preview.sha,
      treeSha: evidence.candidateTree,
      productionAuthorized: false,
    });
  });

  it.each([
    [
      'no verified preview',
      (e) => {
        delete e.openPreview;
      },
    ],
    [
      'main has moved',
      (e) => {
        e.openPreview.main.commit.sha = '0'.repeat(40);
      },
    ],
    [
      'the preview tree differs from the reviewed tree',
      (e) => {
        e.openPreview.preview.tree.sha = '0'.repeat(40);
      },
    ],
  ])('the manual pre-merge verifier rejects %s', (_name, change) => {
    const evidence = openFixture();
    change(evidence);
    expect(() => verifyForwardCorrectionReview(evidence)).toThrow(
      'FORWARD_CORRECTION_PREVIEW_NOT_EXACT',
    );
  });

  it('preserves the absent #226 approval separately from the reviewed successor', () => {
    const evidence = openFixture();
    const scope = JSON.parse(evidence.scopeBytes);
    // Public historical pins and synthetic candidate approval / preview.
    Object.assign(scope, {
      original_pull_request: 226,
      original_merge_commit: '676b61543c266f0eb5bb2d0c10690c7f8d4172bf',
      original_merged_at: '2026-12-07T13:21:45Z',
      historical_late_approvals: [],
    });
    Object.assign(evidence.history, {
      number: scope.original_pull_request,
      head: { sha: 'dba8f101f437b79c43f26d21bf6d3222ad87da28' },
      merge_commit_sha: scope.original_merge_commit,
      merged_at: scope.original_merged_at,
    });
    evidence.scopeBytes = JSON.stringify(scope);
    const digest = createHash('sha256')
      .update(evidence.scopeBytes)
      .digest('hex');
    evidence.reviews[0].body = `Forward-Correction-Scope-SHA256: ${digest}`;
    evidence.historicalReviews = [];
    expect(verifyForwardCorrectionReview(evidence).scopeSha256).toBe(digest);
    evidence.historicalReviews.push({
      id: 666,
      state: 'APPROVED',
      commit_id: evidence.history.head.sha,
      submitted_at: '2026-12-07T13:21:44Z',
    });
    expect(() => verifyForwardCorrectionReview(evidence)).toThrow(
      'FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED',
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

describe('trusted pre-merge status plan', () => {
  function planFixture() {
    const { openPreview, ...evidence } = openFixture();
    return {
      evidence,
      ...openPreview,
      openPulls: [evidence.pull],
      mandatoryChecks: ['scope', 'native-postgres'],
      trustedSubmission: {
        event: 'pull_request_review.submitted',
        repositoryId: 1360383200,
        pullRequest: evidence.pull.number,
        reviewId: evidence.reviewId,
        reviewer: evidence.expectedReviewer,
        headSha: evidence.candidate,
        state: 'approved',
        submittedAt: evidence.reviews[0].submitted_at,
        bodySha256: createHash('sha256')
          .update(evidence.reviews[0].body)
          .digest('hex'),
      },
    };
  }

  it('only proposes a status for the current same-tree preview', () => {
    const input = planFixture();
    expect(planForwardCorrectionStatus(input)).toMatchObject({
      mode: 'DRY_RUN_NO_STATUS_PUBLISHED',
      proposedStatus: {
        sha: input.preview.sha,
        context: 'EconMind World / P0 scope approval',
        state: 'success',
      },
      productionAuthorized: false,
    });
  });

  it.each([
    [
      'empty approval body',
      'FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED',
      (f) => {
        f.evidence.reviews[0].body = '';
      },
    ],
    [
      'review body edited after the captured submission',
      'FORWARD_STATUS_SUBMISSION_UNVERIFIED',
      (f) => {
        f.evidence.reviews[0].body += '\nEdited after approval';
      },
    ],
    [
      'REST-only memo claiming an approval without a submitted event',
      'FORWARD_STATUS_SUBMISSION_UNVERIFIED',
      (f) => {
        f.trustedSubmission.event = 'pull_request_review.edited';
      },
    ],
    [
      'dismissed approval',
      'FORWARD_CORRECTION_REVIEW_MISMATCH',
      (f) => {
        f.evidence.reviews[0].state = 'DISMISSED';
      },
    ],
    [
      'rerun after approval',
      'FORWARD_CORRECTION_CHECKS_UNVERIFIED',
      (f) => {
        f.evidence.checks[0].completed_at = '2026-12-06T01:04:00Z';
      },
    ],
    [
      'missing mandatory check declaration',
      'FORWARD_STATUS_MANDATORY_CHECK_MISSING',
      (f) => {
        f.mandatoryChecks.push('required-suite');
      },
    ],
    [
      'duplicate head',
      'FORWARD_STATUS_HEAD_NOT_UNIQUE',
      (f) => {
        f.openPulls.push({ ...f.evidence.pull, number: 3 });
      },
    ],
    [
      'changed base',
      'FORWARD_STATUS_PREVIEW_NOT_EXACT',
      (f) => {
        f.main.commit.sha = '4'.repeat(40);
      },
    ],
    [
      'different preview tree',
      'FORWARD_STATUS_PREVIEW_NOT_EXACT',
      (f) => {
        f.preview.tree.sha = '4'.repeat(40);
      },
    ],
    [
      'already merged PR',
      'FORWARD_STATUS_OPEN_REVIEW_REQUIRED',
      (f) => {
        f.evidence.pull.merged = true;
      },
    ],
  ])('refuses %s', (_name, reason, mutate) => {
    const input = planFixture();
    mutate(input);
    expect(() => planForwardCorrectionStatus(input)).toThrow(reason);
  });
});
