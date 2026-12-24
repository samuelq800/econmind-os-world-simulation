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
