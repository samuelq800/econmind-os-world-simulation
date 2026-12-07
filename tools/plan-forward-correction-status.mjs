/** Read-only reference for a trusted, separately installed status publisher.
 * This executable reads evidence and prints a plan. It cannot publish status. */
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  readForwardCorrectionEvidence,
  readWorldGithub,
  verifyForwardCorrectionReview,
} from './verify-forward-correction-review.mjs';

const sha = /^[a-f0-9]{40}$/u;
const repositoryId = 1360383200;
const context = 'EconMind World / P0 scope approval';
const season1MandatoryChecks = [
  'P0 governance evidence',
  'Season 1 forward release inventory',
  'replay',
  'import-readback',
  'contracts-and-clients',
  'registered-node-image',
  'Disposable PostgreSQL V09/V10 evidence',
  'Isolated official pnpm check',
];
const requireEvidence = (valid, code) => {
  if (!valid) throw Error(code);
};

export function planForwardCorrectionStatus({
  evidence,
  main,
  previewRef,
  preview,
  reviewedTree,
  openPulls,
  mandatoryChecks,
  trustedSubmission,
}) {
  const { pull, candidate } = evidence;
  requireEvidence(
    pull.state === 'open' && pull.merged === false && pull.draft === false,
    'FORWARD_STATUS_OPEN_REVIEW_REQUIRED',
  );
  const sharedHead = Array.isArray(openPulls)
    ? openPulls.filter((item) => item.head?.sha === candidate)
    : [];
  requireEvidence(
    pull.head?.repo?.id === repositoryId &&
      sharedHead.length === 1 &&
      sharedHead[0].number === pull.number,
    'FORWARD_STATUS_HEAD_NOT_UNIQUE',
  );

  requireEvidence(
    main?.name === 'main' &&
      sha.test(main.commit?.sha ?? '') &&
      pull.base?.sha === main.commit.sha &&
      pull.mergeable === true &&
      previewRef?.ref === `refs/pull/${pull.number}/merge` &&
      sha.test(previewRef.object?.sha ?? '') &&
      previewRef.object.sha === pull.merge_commit_sha &&
      preview?.sha === previewRef.object.sha &&
      preview.parents?.length === 2 &&
      preview.parents[0].sha === pull.base.sha &&
      preview.parents[1].sha === candidate &&
      sha.test(reviewedTree ?? '') &&
      preview.tree?.sha === reviewedTree,
    'FORWARD_STATUS_PREVIEW_NOT_EXACT',
  );

  const scope = JSON.parse(evidence.scopeBytes);
  requireEvidence(
    Array.isArray(mandatoryChecks) &&
      mandatoryChecks.length > 0 &&
      Array.isArray(scope.required_checks) &&
      mandatoryChecks.every((name) => scope.required_checks.includes(name)),
    'FORWARD_STATUS_MANDATORY_CHECK_MISSING',
  );
  const verified = verifyForwardCorrectionReview(evidence);
  const review = evidence.reviews.find(({ id }) => id === verified.reviewId);
  const bodySha256 = createHash('sha256')
    .update(review.body, 'utf8')
    .digest('hex');
  requireEvidence(
    trustedSubmission?.event === 'pull_request_review.submitted' &&
      trustedSubmission.repositoryId === repositoryId &&
      trustedSubmission.pullRequest === pull.number &&
      trustedSubmission.reviewId === verified.reviewId &&
      trustedSubmission.reviewer === verified.reviewer &&
      trustedSubmission.headSha === candidate &&
      trustedSubmission.state === 'approved' &&
      trustedSubmission.submittedAt === review.submitted_at &&
      trustedSubmission.bodySha256 === bodySha256,
    'FORWARD_STATUS_SUBMISSION_UNVERIFIED',
  );
  return {
    mode: 'DRY_RUN_NO_STATUS_PUBLISHED',
    pullRequest: pull.number,
    headSha: candidate,
    baseSha: pull.base.sha,
    testMergeSha: preview.sha,
    treeSha: reviewedTree,
    scopeSha256: verified.scopeSha256,
    reviewId: verified.reviewId,
    reviewBodySha256: bodySha256,
    reviewer: verified.reviewer,
    proposedStatus: {
      sha: preview.sha,
      context,
      state: 'success',
    },
    productionAuthorized: false,
  };
}

function main([pull, head, review, reviewer, ...extra]) {
  requireEvidence(extra.length === 0, 'FORWARD_STATUS_INVALID_ARGUMENTS');
  const evidence = readForwardCorrectionEvidence(
    Number(pull),
    head,
    Number(review),
    Number(reviewer),
  );
  requireEvidence(
    evidence.pull.state === 'open' && !evidence.pull.merged,
    'FORWARD_STATUS_OPEN_REVIEW_REQUIRED',
  );
  const api = readWorldGithub;
  const previewRef = api(`git/ref/pull/${evidence.pull.number}/merge`);
  requireEvidence(
    sha.test(previewRef?.object?.sha ?? ''),
    'FORWARD_STATUS_PREVIEW_NOT_EXACT',
  );
  const result = planForwardCorrectionStatus({
    evidence,
    main: api('branches/main'),
    previewRef,
    preview: api(`git/commits/${previewRef.object.sha}`),
    reviewedTree: api(`git/commits/${head}`).tree?.sha,
    openPulls: api('pulls?state=open&base=main&per_page=100', '.[]'),
    mandatoryChecks: season1MandatoryChecks,
    // Direct REST can diagnose the evidence but cannot attest the original
    // body on the authenticated submitted event. Only the publisher can.
    trustedSubmission: null,
  });
  process.stdout.write(JSON.stringify(result) + '\n');
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    const code = error?.message;
    process.stderr.write(
      (/^FORWARD_(STATUS|CORRECTION)_[A-Z_]+$/u.test(code ?? '')
        ? code
        : 'FORWARD_STATUS_EVIDENCE_INVALID') + '\n',
    );
    process.exitCode = 1;
  }
}
