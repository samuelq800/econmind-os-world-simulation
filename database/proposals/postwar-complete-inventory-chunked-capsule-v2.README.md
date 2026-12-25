# Complete opening inventory / CHUNKED — review only

No production installation, grants, game start, history change, or new account is
authorized by this proposal. The original 1120 capsule manifest, legacy document
guard, and previous financial-only 140 documents are untouched.

The official release archive is fixed by its full SHA-256; the child is fixed
by length, raw SHA, canonical intent SHA, and Core fingerprint. The two official
inventory source payload hashes are recomputed using Core's canonical preimage.
All 70 countries, 863 rows (619 adopted financial + 244 official supply) and
unique entry IDs are required. The offline packet is not checked in or uploaded.
The SQL's 70 native JSONB digests are derived exclusively from that release
with PostgreSQL 17 (not from production row-level evidence).

The review-only proposal contains a fail-closed installation sentinel. Its
candidate one-row-per-country bounded derivative uses the existing Supabase
database, not a new service. Publication requires the exact CHUNKED manifest
and 62 existing chunk receipts, H0, unrevoked actual admission, the existing
publisher role and exact 140 original parent document/page hashes, counts,
offsets and revocation state. The rows are pinned to native official hashes;
a duplicate identical publication returns the same hash without a write.
The separate internal read helper has no new public, reader, or runtime grant.
Existing consumer bodies/call paths must be independently reviewed and adapted
using exact catalog/body pins before any production activation. Trade rights
are not inferred or created by this inventory derivative.

Local native fixture: PostgreSQL 17.10, no network, 512 MiB, 1 CPU. Infrastructure
and role fixtures are synthetic; the 863 source rows are actual official release
data. Both Industry and Trade reads match all 70 countries and original
financial subset; idempotency, immutability, H0, bad input, revocation and ACL
checks pass. This is not evidence of production installation or readiness.

The private read primitive is a static opening source after H0, not a current
inventory or player-facing interface; the existing H0-only authorized reader
adaptation separately rejects non-H0. The one independently reviewed #333 hardened fence body (SHA-256 `7f2bbc3f64171012d39c1401fa708d24199924fa942725413482efaae0a13d5b`)/owner/ACL
is a hard prerequisite and must exist in production before protected installation.
The isolated fixture executes that exact hardened candidate with synthetic prerequisite relations; wrong trigger event mask, wrong arguments and missing world initialization must fail closed, and a real fixture revocation must increment the fence. Synthetic fence infrastructure is not a production fence/ACL proof. The fixed
owner cannot UPDATE, DELETE, or TRUNCATE the capsule (negative fixture tests).
A separately approved restricted-installer test is mandatory before activation:
exact parent-table/column REFERENCES for all four FKs, scoped owner transition,
temporary membership/CREATE only as necessary, complete before/after role/ACL
restoration, exact real catalog/RLS/body checks. No grant is supplied by this
proposal and the superuser fixture must not be interpreted as deployability.
