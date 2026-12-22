# Day-one FX: exact CHUNKED source compatibility (review-only)

The original day-one FX custody compares the retained source map and raw SHA
by parsing the former INLINE canonical payload. Production CHUNKED opening
has deliberately NULL inline bytes. Parsing or reconstructing the 125 MB
canonical seed in the source publisher is neither necessary nor appropriate.

This source renderer pins the exact reviewed original custody bytes and
replaces just those two checks for CHUNKED storage. The existing protected
A-line manifest and immutable seed/source lineage are checked, including
the exact independent canonical bytes/row count/replay/native references.
The complete retained-source map is bounded to 74 entries, 11,043 UTF-8
bytes and exact canonical SHA-256
`00bf5cb63fbc40fc4bf24252c1cebcbe1832e2eea0e73cf7539a8452b4ea382f`.
The new assertion returns no source data. It grants no raw table/chunk access,
no login or new principal; the existing NOLOGIN original FX source owner
alone can execute its narrow check. Original publisher vs reader separation,
admission locks, policy/owner approval pins, canonical quote validation,
immutable duplicate/quote checks, revocation, and INLINE branch are retained.
The pre-existing canonical JSON routine must be installed. The renderer is
review-only: it is not a migration, production grant, or installation command.

Independent local reproduction from the actual approved public opening
archive rehashed the entire 125,315,740-byte canonical child, verified each
of its 74 source envelope payload hashes, matched the original financial
office document and all retained rate documents, then derived 70 quote DTOs
using the existing Core quote constructor. The resulting 119,788-byte
publication matches the independently verified exact digest
`002f1a605c12157c87a8c62e9798c9fc7add7969aabbdb48f1c91ee35d9de8a6`.
The CI downloads the pre-existing public release and validates the original
artifact checksum before repeating the extraction/derivation. It does not
commit quote/financial source documents or upload generated publication data.

A disposable PostgreSQL 17 non-superuser fixture exercises the original
publisher and reader with the real derived document and synthetic TEST_ONLY
admission. It checks original INLINE routing in a rolled back compatibility
fixture, actual CHUNKED 70/70 readback, duplicate idempotence, tampered map
and manifest rejection, separated reader/publisher and no raw manifest SELECT,
plus quote revocation. This gives no production adoption authority.

Use the existing protected source installation/owner graph only after
independent review of the actual release. The approved day-one policy is
valid only 0–86400000 simulation ticks. This is not daily settlement,
trade delivery, host qualification or release of the Season 1 start gate.
