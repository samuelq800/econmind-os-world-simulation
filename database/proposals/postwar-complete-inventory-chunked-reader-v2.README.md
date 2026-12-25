# Complete inventory V2 - exact existing H0 reader adapter

Depends on the separately reviewed #336 capsule proposal and complete 70-country
production readback after protected release. This is a source-only dependent
candidate. The installation sentinel deliberately rejects direct execution.

The existing World repository V1 reader, Social wrapper, seat admission-once
and document-readability function are matched byte-for-byte to their observed
production body SHA-256. The adapter verifies exact V1 OID, owner, ACL,
definer, search_path, volatility and dependency pins; it only adds the
INDUSTRY/TRADE opening-inventory-entries branch after the original seat, H0 and
document-readability checks. No new reader authority, table privileges,
runtime route or public entry is granted. The existing Social wrapper and other
datasets are untouched. Missing, revoked or invalid capsule returns UNAVAILABLE
without legacy fallback. Version changes force STALE. Non-H0 returns STALE
through the unchanged original check.

Native local fixture: actual official source release 70 countries / 863 rows,
synthetic seats and infrastructure. The exact existing V1, Social wrapper,
seat admission and document reader bodies run in a disposable PG17 container
with no network, 512 MiB / one CPU as a synthetic nonprivileged reader login.
140/140 office reads match complete source, pagination, stale version,
empty offset, missing seat, missing capsule, peer parent revocation and non-H0
deny/fail closed; original V1 ACL and function OID are preserved. No production
read or publication is represented by the fixture.

The private helper must retain exact owner-only EXECUTE and have no other
non-superuser effective SET/INHERIT route to the owner. Disposable tests add
unexpected EXECUTE, direct SET, and indirect INHERIT, verify installation
rejects all three, then roll back all fixture-only grants. The source pointer
uses the existing API v2 shape, identifies both direct inventory sources
separately from operating adoption context, and binds country and prior
source version/document. SQL-level source metadata is tested for all 140
responses; this is not a substitute for a production API acceptance test.
