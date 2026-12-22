# P0 forward correction

This procedure applies when main contains P0 work that lacked valid independent
approval before merge. The Constitution and all higher-level rules control. The
original merge and its review history remain permanent, including missing,
late, dismissed or out-of-scope reviews. A correction can qualify a new version
only. It does not grant an exception, change the original finding, unblock
dependent implementation before approval, or authorize a production operation.

1. Open a separate candidate with an actual corrective change. Identify the
   original PR, exact head and merge, merge time, and prior review decisions
   and times. Preserve this evidence in the new PR and its review scope. Freeze
   the new full commit. A commit that only repeats the old implementation to
   relabel its review does not qualify.
2. Put the scope in
   `docs/governance/forward-corrections/<candidate-pr>.json` in the frozen
   candidate. Use schema `P0_FORWARD_CORRECTION-1` and include
   `original_pull_request`, `original_merge_commit`, `original_merged_at`,
   and `historical_late_approvals` as native review records
   `[review ID, commit SHA, submission time]` in GitHub order.
   Include `implementation`, `sql`, `data_digests` and `permission_diff`
   as four lists of review references. Cover the whole affected boundary from
   the original change through the correction, including inherited behavior
   and interfaces, ordered migrations and their hashes, versioned data and
   digests, and effective privileges, RLS and role differences. Explain and
   substantiate any inapplicable category explicitly. Include the exact
   applicable GitHub check names in `required_checks`. Evidence outside
   GitHub checks and the reason for any inapplicable check belong in the review
   report.
3. Pass all applicable mandatory tests, invariants, security and governance
   checks before review. A qualified independent reviewer must cover the
   complete frozen scope and confirm the mandatory check list is complete.
   The repository owner records the nomination using the existing GitHub
   review-request mechanism for that PR. A native approval must be on the
   exact commit and include a line of the form
   `Forward-Correction-Scope-SHA256: <sha256-of-committed-scope-file>`.
   Approvals must be after successful checks and before merge. A changed
   commit or scope requires checks and a fresh review. The candidate author
   cannot approve their own work.
4. Before merge, use the native evidence check and record the independent
   review in the normal governance process. After merge, verify the exact
   reviewed tree on main. Retain the original incident alongside the new
   decision. The correction can be used for release registration only after
   it passes the separate existing release procedures. Production approval,
   signing authority, environment protections, scoped execution identities,
   rollback and independent readback remain required.

## Native evidence check

With an existing read-only GitHub session, run
`node tools/verify-forward-correction-review.mjs <pr> <commit> <review-id> <reviewer-id>`.
Run it on both sides of merge for the same frozen candidate. It reads the
canonical World repository using GitHub API GETs. The reviewer ID is checked
against GitHub's authenticated review author, collaborator permission and the
repository owner's nomination. Candidate-supplied signatures cannot provide
review evidence. Missing data or inconsistent evidence leaves the correction
unverified. No credential material, production approval or release capability
is emitted.

The command checks repository identity, exact commit, native review,
chronology, scope digest, historical merge dates and late approval records,
and completion of the named GitHub checks. Before merge it requires the live
preview to have current main and the reviewed head as its two parents, and the
preview tree to match the reviewed head tree. Record the returned scope, base,
head, preview and tree with the review. Run the command again if the preview or
base changes. After merge the command checks the reviewed tree and main
ancestry. The reviewer remains responsible for
confirming substantive completeness of the affected scope, that the checks
cover the mandatory boundary, and any supporting evidence outside GitHub.
An evidence match alone does not change repo status or establish production
authorization.
