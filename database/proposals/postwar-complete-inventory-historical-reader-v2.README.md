# Historical complete opening inventory V2 — source review only

The deployed catalog read on 2026-12-25 found no existing
read_postwar_inventory_provenance_v2_page and no legacy provenance table.
The existing API routes a non-H0 INDUSTRY/TRADE opening inventory request
to that fixed function; #337 deliberately retains the original H0-only
gate. This separate _fresh_ reader never rewrites the existing H0 function,
legacy 619-row documents, the 1120 publication guard, or the 863-row capsule.

The currently authorized seat and immutable admission select the country
and document before the owner-only capsule helper; historical origin is
H0, not a claim of current inventory or live financial authority. Both
parent documents must still match and be unrevoked. The existing API
pins the before/after seat, labels the result ADMITTED_IMMUTABLE_OPENING_FACTS
and separates opening origin from its observed head. No new runtime role,
table SELECT grant, API route or direct helper EXECUTE is introduced.
The new function has precisely the intended existing projection-reader
EXECUTE grant, and remains uninstalled unless the protected release
procedure separately approves it. Wrong catalog/ACL fails closed; a
review-only sentinel explicitly prohibits direct deployment.

Prerequisites: #336 protected 70-country capsule publication and independent
readback, #337 exact H0 reader deployment, then a separately reviewed
catalog/ACL and protected install. Neither this source review nor its
synthetic PG17 fixtures authorize runtime operations, START, or imply
production readiness. Non-inventory historical routes remain a separate
existing source/install review.

Local isolation used actual official 70-country/863-row source, synthetic
H3 head and synthetic signed ES256 subjects. The existing HTTP service
returned 140/140 exact historical pages and 1726 rows, 140/140 bound
pagination checks, H0 origin 0/0 and observed head 3/3. Wrong origin,
audience and no-seat were denied; a revoked peer document gave 503.
284 actual loopback requests, balanced pool. No production data changed.
The native fixture additionally proves exact row equality, version
staleness, unchanged original H0 deny, helper ACL drift rejection
and repeat-install rejection in disposable PG17.
