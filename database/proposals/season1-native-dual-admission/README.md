# Season 1 native two-operator admission / Finance capacity source (review only)

Not included in the migration manifest; no startup or automatic deployment. This
is a narrow companion-release candidate, dependent on OS #230 (verified current
two operators, merged and applied), and the exact source-only atomic H0 + 490
import in OS #231 (currently a draft, must be reviewed, merged, applied and
independently read back first). Keep Season 1 closed. No players, seats, commands,
writer lease, clock or current authorization are created.

## Why this alternative is explicit

All existing runtime registration, capacity and read paths bind the admission
to the same native permit/revocation tables. For the ordinary signed path the
existing validator, caller, signature constraints and authorization logic still
apply. For a genuine two-admin review, a separate typed mode
`DUAL_ADMIN_NATIVE` uses neither a manufactured Ed25519 envelope nor a pretend
dedicated LOGIN. The canonical authorization binds the immutable A receipt,
exact H0 seed and 490 record digests and two real distinct authenticated operator
reviews. The old validator still applies only to the legacy signed path;
the new native validator independently derives all bytes, and existing
consumers still verify permit/admission consistency and revocation. Signed
workers cannot resolve the dual-admin records as signed permits.

## Deployment preconditions

- Protected main-site release and independently reviewed exact deployment SHA.
- The actual production #230 operator guard is installed; first and second
  reviewer must use their own existing signed-in OS sessions through PostgREST.
- Exact #231 A data receipt and immutable H0, still HOLD; no runtime activity.
- Existing PostgreSQL release authority must legitimately ALTER/INSERT the
  native permit (owner `world_v2_admission_owner`). Production postgres is not
  superuser: observed MEMBER true, USAGE/SET false for that owner and for
  finance publisher. The candidate checks the effective owner rights and
  otherwise stops. **Do not add any account, permanently broaden ACL, assume
  inherited role, or skip member checks.** Companion protected release must
  explicitly provision existing scoped authority, inspect the exact grant
  options and restore them, with release audit. No production use of this
  source until owner binding is reviewed.
- Existing Finance budget custody is present; the capacity source table and
  function are absent. The independently reviewed single schema source
  `database/proposals/finance-budget-capacity-source.sql` is the prerequisite;
  do not re-run custody. Its install also needs the existing owner capability.

## Order

1. Review/install this source through the companion chain. Installation leaves
   HOLD intact. Both signed and native permit branches continue to reject
   callers without their genuine respective authorization.
2. Each current operator separately invokes
   `GET /rest/v1/rpc/get_season1_opening_review` with their actual OS Supabase
   JWT (no copied/forwarded JWT or credentials). Confirm review against the
   official release package: exact seed/data SHA and 490 ordered record IDs /
   raw-line SHA-256 pairs. Then use the same actual logged-in session for
   `POST /rest/v1/rpc/confirm_season1_opening_review` with
   `{"p_evidence_sha256":"<actual response digest>"}`. Duplicate same-operator
   review is idempotent; one account cannot satisfy two reviews.
3. Protected authorized release, in a transaction, calls
   `select world_v2.publish_season1_native_dual_admission();` once. It locks
   source/H0/authority, rechecks both active identities, stores typed permit,
   drops precisely the named A HOLD and inserts immutable exact admission as
   one transaction. Unknown response: inspect stored native admission and
   permit before retry; duplicate call refuses. No economic writes.
4. Install the independently reviewed capacity source only. Under the existing
   controlled finance publisher role (legitimate SET authority required),
   generate one bounded and independently reconcilable native call per country:
   `node database/proposals/season1-native-dual-admission/capacity-plan.mjs country <actual admission ref> COUNTRY_01`.
   Process COUNTRY_01 through COUNTRY_70; no fabricated or prefilled hashes,
   no direct balance insert. Each call locks live permit during publication.
5. Generate independent read-only reconciliation with the same actual ref:
   `node database/proposals/season1-native-dual-admission/capacity-plan.mjs readback <actual admission ref>`.
   Require 70 exact keys, exact seed and admission bindings, content hash
   recomputation for every row, no revocation, and active admission. Return
   `rawSourceHashes` only from this actual readback, never from the fixture.

## Verification

PGlite isolated fixture uses synthetic admin UUIDs and synthetic 490 records,
local target/data hash substitution solely in fixture, actual SQL and role
switches. Tests: installation, direct postgres session spoof denial,
non-operator denial, wrong digest, repeated same operator, one reviewer denial,
two distinct authenticated *fixture* identities, typed unsigned permit +
admission, 0 commands and 0 lease, duplicate publish refusal. Native PG17
binary was available but the execution sandbox denied opening a UDS socket;
no native PostgreSQL acceptance is claimed. Capacity-plan unit assertions
verify exact 70 countries and reject invalid admission references/out-of-scope
countries. Actual admission/capacity values remain unverified in production.

### Protected role renderer
Verified production role edges for admission owner, finance source owner and finance publisher: postgres ADMIN=true, INHERIT=false, SET=false, original grantor=supabase_admin. Local PGlite reproduced self-granted temporary edge and exact revoke restoring initial access. Use protected-role-plan.mjs (admission-install, admission-publish, finance-install, finance-country <actual admission ref> COUNTRY_01); each asserts original edges, provisions only the required temporary role option, revokes only its own grantor edge, and checks restoration in the same transaction. After Finance publish, use actual signed-in second admin to invoke GET /rest/v1/rpc/get_season1_finance_capacity_review?p_ref=<actual admission ref>, requiring exactRoster/exactBindings/admissionActive true, revoked false, countryCount 70. No new account or lasting role grant. Review and protected execution still required.

### 20:55 low-memory / owner-lock follow-up
The native Finance operation's original function parsed the 125 MB full opening seed for each country, including a 105 MB adopted operating source. Required replacement for the dual-admin path: run `python database/proposals/season1-native-dual-admission/build-capacity-capsules.py <official archive zip> <temporary capsule-file.json>` offline. It verifies the exact pinned archive, child bytes, canonical full seed SHA and fingerprint, two adopted source payload hashes, financial originals SHA, all 70 actual roster entries and asset/mirror/funding constraints. Output is 70 derived capsules (maximum 2,105 bytes; total 147,026). No persistent DB second truth: each capsule is checked against the per-country exact SHA embedded in the reviewed SQL, then the same native JSONB arithmetic/derived source construction runs under the pre-existing publisher. Use `protected-role-plan.mjs finance-country <actual admission ref> COUNTRY_01 <temporary capsule-file.json>` (and other exact countries). The signed legacy path remains untouched. A's independently verified immutable import receipt and exact stored seed length/replay hash replace repeated full SHA/JSON materializations in admission preview/confirm/publish; this does not substitute for A's real one-time full-byte input and independent readback. The explicit permit-owner security-definer helper acquires the genuine FOR SHARE lock and serializes revocation; only the existing Finance owner may execute, no broad direct UPDATE. The local generator rendered all 70 exact plans; each <=6,004 bytes. Fixture script now expects a new isolated PostgreSQL17 loopback-only instance with cluster_name=econmind_admission_disposable_fixture and bootstrap role supabase_admin, FIXTURE_PORT, FIXTURE_JSONL (official actual 490 JSONL), FIXTURE_CAPSULES (generated). It refuses the wrong cluster, constructs synthetic role/authorization fixtures only, and does not contact production.

The first real PG17 fixture run reached successful DDL/HOLD and restored role baseline, then the no-review rejection hit a 20-second statement timeout while processing individual immutable JSON lines; no complete native pass is claimed. Follow-up uses the exact whole-file SHA plus ordered fixed key list and read actual raw line hashes only for real independent reviews. Publication rechecks the same immutable A data hash/metadata binding and requires both active operator rows to agree on one previously read evidence digest, not reaggregating 490 lines in each guard.
