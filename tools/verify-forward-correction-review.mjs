/** Read-only verification of native GitHub evidence for a World P0 correction. */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = 'repos/samuelq800/econmind-os-world-simulation';
const repoId = 1360383200;
const commit = /^[a-f0-9]{40}$/u;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/u;
const id = (value) => Number.isSafeInteger(value) && value > 0;
const time = (value) => (timestamp.test(value ?? '') ? Date.parse(value) : NaN);
const digest = (value) => createHash('sha256').update(value).digest('hex');
const fail = (reason) => {
  throw Error(reason);
};

function verifyNativeReview({ pull, reviews, reviewId, candidate }) {
  if (
    !commit.test(candidate) ||
    pull.base?.repo?.id !== repoId ||
    pull.base?.ref !== 'main' ||
    pull.draft !== false ||
    pull.head?.sha !== candidate
  )
    fail('FORWARD_CORRECTION_CANDIDATE_MISMATCH');
  const review = reviews.find((item) => item.id === reviewId);
  if (
    !review ||
    review.state !== 'APPROVED' ||
    review.commit_id !== candidate ||
    !Number.isFinite(time(review.submitted_at))
  )
    fail('FORWARD_CORRECTION_REVIEW_MISMATCH');
  if (
    (pull.merged && !(time(review.submitted_at) < time(pull.merged_at))) ||
    (!pull.merged && pull.state !== 'open')
  )
    fail('FORWARD_CORRECTION_REVIEW_NOT_BEFORE_MERGE');
  const reviewer = review.user?.id;
  const latest = reviews
    .filter(
      (item) =>
        item.user?.id === reviewer &&
        ['APPROVED', 'DISMISSED', 'CHANGES_REQUESTED'].includes(item.state),
    )
    .at(-1);
  if (
    !id(reviewer) ||
    !id(pull.user?.id) ||
    reviewer === pull.user.id ||
    latest?.id !== reviewId
  )
    fail('FORWARD_CORRECTION_REVIEWER_NOT_INDEPENDENT');
  return review;
}

export function verifyForwardCorrectionReview({
  pull,
  candidate,
  expectedReviewer,
  reviews,
  reviewId,
  timeline,
  permission,
  checks,
  scopeBytes,
  history,
  historicalReviews,
  mergedTree,
  candidateTree,
  mergeOnMain,
}) {
  const review = verifyNativeReview({ pull, reviews, reviewId, candidate });
  if (
    pull.merged &&
    (!commit.test(pull.merge_commit_sha ?? '') ||
      !commit.test(candidateTree ?? '') ||
      mergedTree !== candidateTree ||
      mergeOnMain?.merge_base_commit?.sha !== pull.merge_commit_sha ||
      !['identical', 'ahead'].includes(mergeOnMain.status))
  )
    fail('FORWARD_CORRECTION_MERGE_NOT_EXACT');
  const reviewer = review.user.id;
  const owner = pull.base.repo.owner?.id;
  const nomination = timeline
    .filter(
      (event) =>
        event.requested_reviewer?.id === reviewer &&
        ['review_requested', 'review_request_removed'].includes(event.event) &&
        time(event.created_at) < time(review.submitted_at),
    )
    .at(-1);
  if (
    !id(owner) ||
    reviewer !== expectedReviewer ||
    nomination?.event !== 'review_requested' ||
    nomination.actor?.id !== owner ||
    permission?.user?.id !== reviewer ||
    !['admin', 'maintain', 'write'].includes(permission.permission)
  )
    fail('FORWARD_CORRECTION_REVIEWER_NOT_QUALIFIED');

  const scope = JSON.parse(scopeBytes);
  const scopeSha256 = digest(scopeBytes);
  const groups = ['implementation', 'sql', 'data_digests', 'permission_diff'];
  const allowedFields = [
    'schema_version',
    'original_pull_request',
    'original_merge_commit',
    'original_merged_at',
    'historical_late_approvals',
    'required_checks',
    ...groups,
  ];
  const archivedReviews = historicalReviews
    .filter(
      (item) =>
        item.state === 'APPROVED' &&
        time(item.submitted_at) >= time(history.merged_at),
    )
    .map(({ id, commit_id, submitted_at }) => [id, commit_id, submitted_at]);
  if (
    scope.schema_version !== 'P0_FORWARD_CORRECTION-1' ||
    Object.keys(scope).length !== allowedFields.length ||
    !allowedFields.every((field) => Object.hasOwn(scope, field)) ||
    !id(scope.original_pull_request) ||
    scope.original_pull_request === pull.number ||
    history.number !== scope.original_pull_request ||
    history.merged !== true ||
    history.merge_commit_sha !== scope.original_merge_commit ||
    history.merged_at !== scope.original_merged_at ||
    JSON.stringify(scope.historical_late_approvals) !==
      JSON.stringify(archivedReviews) ||
    history.head?.sha === candidate ||
    !Number.isFinite(time(history.merged_at)) ||
    !groups.every(
      (key) =>
        Array.isArray(scope[key]) &&
        scope[key].length > 0 &&
        scope[key].every(
          (entry) =>
            typeof entry === 'string' &&
            entry.trim() !== '' &&
            entry.trim() !== 'N/A',
        ),
    ) ||
    !review.body
      ?.split(/\r?\n/u)
      .includes(`Forward-Correction-Scope-SHA256: ${scopeSha256}`)
  )
    fail('FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED');

  const requiredChecks = new Set(
    Array.isArray(scope.required_checks) ? scope.required_checks : [],
  );
  const applicableChecks = checks.filter(
    (check) => check.conclusion !== 'skipped' || requiredChecks.has(check.name),
  );
  if (
    !Array.isArray(scope.required_checks) ||
    scope.required_checks.length === 0 ||
    new Set(scope.required_checks).size !== scope.required_checks.length ||
    !scope.required_checks.every((name) =>
      checks.some((check) => check.name === name),
    ) ||
    applicableChecks.length === 0 ||
    applicableChecks.some(
      (check) =>
        check.head_sha !== candidate ||
        check.app?.slug !== 'github-actions' ||
        check.status !== 'completed' ||
        check.conclusion !== 'success' ||
        !(time(check.completed_at) < time(review.submitted_at)),
    )
  )
    fail('FORWARD_CORRECTION_CHECKS_UNVERIFIED');

  return {
    status: 'NATIVE_REVIEW_EVIDENCE_MATCHED',
    candidate,
    reviewId,
    reviewer,
    scopeSha256,
    productionAuthorized: false,
  };
}

export function readWorldGithub(route, entries) {
  const args = [
    'api',
    '--hostname',
    'github.com',
    '--method',
    'GET',
    `${repo}/${route}`,
  ];
  if (entries) args.push('--paginate', '--jq', `${entries} | @base64`);
  try {
    const output = execFileSync('gh', args, {
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      timeout: 20000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return entries
      ? output
          .trim()
          .split('\n')
          .filter(Boolean)
          .map((line) =>
            JSON.parse(Buffer.from(line, 'base64').toString('utf8')),
          )
      : JSON.parse(output);
  } catch {
    fail('FORWARD_CORRECTION_GITHUB_EVIDENCE_UNAVAILABLE');
  }
}

export function readForwardCorrectionEvidence(
  number,
  candidate,
  reviewId,
  expectedReviewer,
) {
  const api = readWorldGithub;
  if (
    !id(number) ||
    !id(reviewId) ||
    !id(expectedReviewer) ||
    !commit.test(candidate ?? '')
  )
    fail('FORWARD_CORRECTION_USAGE_PR_COMMIT_REVIEW_ID_REVIEWER_ID');
  const route = `pulls/${number}`;
  const pull = api(route);
  if (pull.number !== number) fail('FORWARD_CORRECTION_CANDIDATE_MISMATCH');
  const reviews = api(`${route}/reviews?per_page=100`, '.[]');
  const review = verifyNativeReview({ pull, reviews, reviewId, candidate });
  const login = review.user?.login;
  if (!/^[a-z0-9][a-z0-9-]{0,38}$/iu.test(login ?? ''))
    fail('FORWARD_CORRECTION_REVIEWER_NOT_QUALIFIED');
  const content = api(
    `contents/docs/governance/forward-corrections/${number}.json?ref=${candidate}`,
  );
  if (content.encoding !== 'base64' || typeof content.content !== 'string')
    fail('FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED');
  const scopeBytes = Buffer.from(content.content, 'base64');
  const scope = JSON.parse(scopeBytes);
  if (!id(scope.original_pull_request))
    fail('FORWARD_CORRECTION_SCOPE_OR_HISTORY_UNVERIFIED');
  const merge = pull.merge_commit_sha;
  if (pull.merged && !commit.test(merge ?? ''))
    fail('FORWARD_CORRECTION_MERGE_NOT_EXACT');
  return {
    pull,
    candidate,
    reviewId,
    expectedReviewer,
    reviews,
    timeline: api(`issues/${number}/timeline?per_page=100`, '.[]'),
    permission: api(`collaborators/${login}/permission`),
    checks: api(
      `commits/${candidate}/check-runs?per_page=100`,
      '.check_runs[]',
    ),
    scopeBytes,
    history: api(`pulls/${scope.original_pull_request}`),
    historicalReviews: api(
      `pulls/${scope.original_pull_request}/reviews?per_page=100`,
      '.[]',
    ),
    mergedTree: pull.merged ? api(`git/commits/${merge}`).tree?.sha : null,
    candidateTree: pull.merged
      ? api(`git/commits/${candidate}`).tree?.sha
      : null,
    mergeOnMain: pull.merged ? api(`compare/${merge}...main`) : null,
  };
}

function main([number, candidate, reviewId, expectedReviewer, ...extra]) {
  if (extra.length)
    fail('FORWARD_CORRECTION_USAGE_PR_COMMIT_REVIEW_ID_REVIEWER_ID');
  const result = verifyForwardCorrectionReview(
    readForwardCorrectionEvidence(
      Number(number),
      candidate,
      Number(reviewId),
      Number(expectedReviewer),
    ),
  );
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
      ((/^FORWARD_CORRECTION_[A-Z_]+$/u.test(code ?? '') && code) ||
        'FORWARD_CORRECTION_EVIDENCE_INVALID') + '\n',
    );
    process.exitCode = 1;
  }
}
