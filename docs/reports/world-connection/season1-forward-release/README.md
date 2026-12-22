# Season 1 forward release candidate

Status **Prepared for review after World #223.** Issue #224 tracks the formal
release application awaiting admission. This commit adds the immutable source,
data, SQL and access-control verification missing from a release registration
based only on the original PR number. It adds no production registration.

## Fixed review scope

- [Inventory](inventory.json) records all 15 paths changed by World #222 and
  the full Git objects for the Worker, API, Core, runtime configuration,
  migrations, original model assets and build inputs. It records the original
  merge and late approval verbatim. The ordered proposals are separately
  pinned, including both detached transaction wrappers.
- The source register and conversion contain 70 × 7 exact keys. The verifier
  checks their ordered equality, verifies that only the conversion metadata
  was added to the opening records, and reconstructs the reference SHA-256
  over all 490 keys and per-record hashes. All 490 historical pending
  authorization states remain preserved.
- The permissions inventory records static DDL changes relative to the
  23-migration baseline, with the full SQL pinned. This is review evidence for
  the NOLOGIN roles, owners, role grants, RLS policies and definer functions.
  A qualified review and existing release process still have to verify
  effective grants, identities and the actual target before production.
- [Scope draft](scope-draft.json) can be copied to
  `docs/governance/forward-corrections/<candidate-pr>.json` once there is an
  authorized successor PR. Reviewers must complete that PR's applicable
  mandatory check list and review all inherited paths and the new verifier.
  This draft supplies neither a PR number nor a replacement historical approval.

## Verification

Run the new entry point with the exact committed full World revision:

```sh
python3 -B tools/office-connection/verify-season1-forward-release.py "$(git rev-parse HEAD)"
```

The command reconstructs the inventory using Git objects. It rejects source,
schema or data drift, the wrong revision, reordered record keys or SQL, and a
review draft that loses history or no longer binds the same inventory. It
emits metadata only and opens no database or network session. The previous
isolated install and readback apply to equal pinned inputs, with links in the
inventory.

This branch depends on the still-unmerged World #223 policy. World still
needs a new, exact, independently reviewed release candidate with passing
applicable checks before merge. OS #163 review and exact protected
registration, the real target/H0 readback, enrolled release identities and
a trusted import-only authorization remain separate prerequisites.

## Checks for the numbered scope

The successor scope declares the eight jobs from the specialist governance,
Season 1 conversion, Office connection and V09 workflows. The committed
inventory is checked in the new Season 1 job using the actual pull-request
number. It therefore fails when the numbered scope is missing or differs
from the frozen draft. The read-only review verifier rejects a skipped
required job. The specialist workflow also reports intentionally unselected
suites as skipped; those jobs are outside this release scope.

The unchanged trusted-country runtime sources are covered by the recorded
same-byte #222 checks and the pinned complete source objects. Reuse here
does not qualify the prior merge or replace a declared check on the new PR.

## Correction after World #225

The new review scope uses the actual #225 merge as its immediate predecessor
and preserves both native review records in [the frozen history](review-history-225.json).
The #225 approval preceded the merge, so it is not a late approval. Its body
was empty and carried no scope digest. The older #222 approval remains
recorded with its actual late timestamp. Neither history is reclassified.

A successor's numbered scope is derived from the original locked inputs and
the frozen evidence for both incidents. The native review verifier is the
pre-merge gate under the current procedure. The prospective status planner
only reads evidence and reports a plan, so it is outside the list of checks
that must finish before the approval. An installed trusted status publisher
and a matching branch rule would be separate changes. No production
registration or protection is enabled by this amendment.
