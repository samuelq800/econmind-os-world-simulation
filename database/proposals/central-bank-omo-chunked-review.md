# Central Bank OMO: bounded CHUNKED opening-header compatibility

Review-only source candidate; no migration, account, credential, economic source
adoption, seat, lease, command, clock or production deployment is included.

The original source-owned OMO publisher and startup header compute a raw SHA
from `opening_seed.canonical_payload`. A genuine CHUNKED opening deliberately
leaves that column NULL, so the existing publisher/startup path cannot return
the original canonical digest. Reconstructing the 125 MB opening for each
country would defeat the bounded source representation.

The new renderer accepts only the exact reviewed original custody SQL (SHA-256
`2df239e731e3686524dcb60764906b6e4900266bf5d8d5d326fbf2a8c994a764`).
It splices the fixed header reader into the initial **existing protected**
installer and changes exactly the two raw-digest expressions. The existing
INLINE expression, original source and quote adoption, admission/revocation
locks, writer/reader separation, idempotence, owner, permissions and economic
outcomes remain intact. An unbound or inconsistent CHUNKED manifest rejects;
there is no fallback to a caller-supplied digest or raw chunks.

The helper exposes only the one already-authorized A opening canonical digest,
checks the exact world/seed/replay/native metadata, immutable manifest/source
guards and no manifest-table ACL for browser or OMO owner, and limits EXECUTE to
the original NOLOGIN OMO source owner. It does not expose canonical bytes,
country accounts, inventory, raw chunk or additional row privileges.
The existing protected installer must establish its already-approved role
custody, exact native source/manifest proof and temporary installation scope;
do not independently grant login, broad role membership, CREATE or raw tables
to runtime principals. Do not execute the helper by itself. For an existing
OMO schema the exact owner-controlled replacement route must be separately
reviewed; the fresh installer renderer does not replace installed functions.

Native PostgreSQL 17 regression runs the rendered original custody under a
non-superuser, tests separated publisher/reader roles, exact CHUNKED digest,
unchanged INLINE digest, repeated publication, unauthorized roles/raw-table
access, wrong fingerprint and tamper rejection. Fixture adoption rows are
TEST_ONLY. Optional independently supplied local canonical seed input can also
be rehashed without publishing that input. Generic CI uses bounded synthetic
metadata and does not represent or execute production adoption.

Keep launch HOLD until the actual source/capacity/host proof and economic
coverage are formally complete.
