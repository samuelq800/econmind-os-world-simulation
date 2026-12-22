# Finance/Social bounded source: exact CHUNKED opening header

Review-only source candidate. The existing bounded child publication already
retains 70 canonical country hashes and both exact Finance/Social publishers.
No new country table, economic policy, membership or producer is needed.

The original verifier computes raw SHA from `opening_seed.canonical_payload`.
For a CHUNKED opening the column is NULL. SQL `NULL <> expected` is UNKNOWN,
so the old verifier's IF can accept a valid pinned input without checking the
stored canonical manifest. A disposable PostgreSQL 17 test reproduces this
specific gap with the existing original publisher, then rolls it back.

The renderer locks the exact original proposal bytes, splices a bounded
protected A manifest header function before the original verifier, selects
it only when the old inline field is NULL, and changes the original raw SHA
comparison to NULL-safe `IS DISTINCT FROM`. The existing INLINE expression,
country pins, original publisher roles, admission/permit locks, all source
and capacity output bytes, idempotence/revocation and original ACL remain
intact. The helper returns a single already-authorized digest and has EXECUTE
only for the existing NOLOGIN Finance source owner (which already owns the
verifier). No raw manifest/chunk SELECT, new principal, broad grant, account,
production seed, registration, seat, command, lease or start is created.

Use this renderer only in the existing protected fresh source installation
chain after the independently verified immutable A manifest. An already
installed function needs its actual owner-controlled replacement review.
Do not run this candidate or grant it to general application roles by itself.

Independent local derivation rehashed the 125,315,740-byte actual opening,
verified all 74 source envelope hashes and exact original financial document,
checked reciprocal treasury balances and all original funding/position/cohort
country scopes, and reproduced the existing 70/70 beneficial-child country
digest pins. Largest derived country document is 167,808 bytes, below the
existing 512 KiB limit. Data files are generated privately from the already
published official archive, not committed or uploaded. The existing 70
manifest pins are the final byte comparison.

Disposable PG17 regression tests actual original NULL SHA bypass, restored
manifest rejection, both original bounded publishers for 70 countries,
exact capacity and mixed scope readback, 70 Social registrations, idempotence,
wrong role and tampered manifest/source rejection. All admission and role
records are TEST_ONLY, not production authority. This does not implement
unapproved daily-settlement mappings or trade delivery windows.
