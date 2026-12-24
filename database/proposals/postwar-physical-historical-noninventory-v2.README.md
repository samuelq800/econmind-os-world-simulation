# Historical physical non-inventory reader — isolated source review

Production catalog read on 2026-12-25 showed the fixed physical history function
absent. Read-only aggregate of the H0 immutable documents confirmed exactly
70 documents / 122 rows INDUSTRY regional capacity; 70 / 122 CAPTAIN regional
capacity; 70 / 1464 CAPTAIN public-service summary. No reimport is necessary
for these three existing source scopes.

This fresh candidate narrows the existing physical opening facts SQL to those
three scopes only. It explicitly rejects inventory, which must use #338's
complete 863-row historical reader; no fallback to the older incomplete
inventory documents. All existing seat, admission, immutable H0, revocation,
version, page hash, row bound and byte limit checks remain. The new function
requires the exact current seat function and #338 historical reader bodies,
existing NOLOGIN owner/reader and schema usage; no schema or role grants
are added. The exact output body and two EXECUTE ACL entries are checked.
The review-only sentinel prevents direct installation. Protected deployment
requires an independently approved exact installer and production readback.

The disposable 512 MiB no-network PG17 fixture derives the 210 documents
and 1708 rows from the pinned official release; aggregate matches production.
Fixture infrastructure stages synthetic local documents for read verification,
restoring its synthetic publication guard before any read. It does not verify
or change the production publication guard or prove production data equality.
At synthetic H3, 210/210 exact pages, 210/210 pagination and stale version,
wrong inventory route, no seat, revocation and role drift denied.
#337 and #338 native checks run before this fixture. No production mutation,
runtime activation, current-state claim, or START is authorized by this review.
