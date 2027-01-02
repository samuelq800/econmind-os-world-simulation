# Atomic WORK/WAGE custody and six-family registration

Source review only. No production install, business-data publication, role grant, ticket, host release, lease, or START. Frozen baseline World main 1fc50330b455de8076c420cb9e96683d4a4a7f4d.

The existing six-family helper inserts family rows and calls each real verifier; it has no code to prepare the immutable WORK scope and WAGE custody rows. The new wrapper writes those three relations, calls the existing six-family registration, which pins each exact verifier definition before invoking WORK/WAGE or another family in a single statement within the independently approved successor transaction. Any failure, including a missing other family, rolls back all writes. The wrapper is a postgres-only READ COMMITTED invoker; it grants nothing. The source artifact aborts immediately unless a separately reviewed installer binds the exact body.

The protected installer must first hold the existing World/authority/revocation lock ordering and verify the independently approved native manifest and exact current ticket. It must bind the complete authorized Industry country/facility/source list and count/digest to the actual original source readback (not merely hash a caller-selected subset), plus exact WORK publisher and scope-helper definitions, ten WAGE definition hashes, complete STAGE hash, each family verifier hash, and the real distinct publisher session identity. The caller cannot fabricate the approved list or collect credentials in this component. Existing WORK/WAGE verifiers perform the actual role, live session, source hashes, scope, ACL, trigger, and revocation checks.

WORK/WAGE first-day sources may include only the original approved first-day, power staff and water staff originals. No new recipe, facility, payment, job contract, wage, or trade term is inferred from the ledger or supplied as a placeholder.

The other four actual family registration verifiers (DAILY_SETTLEMENT, SOCIAL_MATCH, BENEFICIAL_RENT, TRADE_DELIVERY), composed STAGE, additional custody, independently approved business originals, and native protected installer are not implemented by this change. This is not permission to bypass those gates: the existing aggregator rejects any absent/false/misbound verifier. The existing host release/start controls remain unchanged.

The PGlite fixture runs the actual wrapper and existing aggregate registration with disposable tables and expressly synthetic family verifier predicates. It proves atomic rollback for incomplete scope, wrong hash, publisher overlap, missing family, wrong stage pin, existing control, revoked EXECUTE, and attempted repetition, including rollback of a fixture successor ticket inserted in the same transaction. The optional hard-coded local Unix-socket PG17 fixture additionally requires a non-superuser postgres with role creation and BYPASSRLS, a fixture-named cluster/database, and empty schemas. It exercises actual FUNCTION EXECUTE ACL and the same rollback tests. Family/source readiness predicates remain synthetic, not production custody or actual business-source/publisher-session proof.

Local supplementary native evidence: disposable PostgreSQL 17.12 single-user
fixture, SET SESSION AUTHORIZATION postgres with NOSUPERUSER, CREATEROLE and
BYPASSRLS, actual catalog EXECUTE denial and missing-family rollback. Native
result: work, scope, wage and family rows all 0, no SQL error. Blank lines in
dollar-quoted bodies were normalized solely for the single-user input delimiter.
The Unix-socket server was not available in the sandbox; this is not a live
multi-session publisher, revocation-lock, or production proof.

PG17 native fixture also explicitly switched the restricted session to the disposable authenticated role (fixture-only SET membership). The actual function call refused EXECUTE with insufficient_privilege; session_user=postgres, current_user=authenticated, has_function_privilege=false.
