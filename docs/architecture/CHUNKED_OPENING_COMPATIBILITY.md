# CHUNKED compatibility safety gate (review only)

Apply before any CHUNKED header is installed, in the same protected reviewed
migration. Do not activate Season 1 until all required source consumers are
converted and tested. INLINE behavior remains unchanged.

**Inventory is a known fail-open hazard.** The old validator uses an EXISTS
over inline JSON inventoryEntries. NULL produces no entries and can incorrectly
accept reuse of an opening batch ID. Add an independent BEFORE INSERT trigger
on inventory_posting for PRODUCE_AND_CONSUME, reject CHUNKED Worlds until the
exact opening-batch compact index has been bound and reviewed. Then modify the
actual deployed validator (pin original pg_get_functiondef digest) to check
the immutable opening-batch-id index for CHUNKED and keep existing inline
predicate for INLINE. Verify indexed original batch rejected, novel batch
accepted only after unchanged full validator, absent/mismatched index rejected,
extra/missing index rows rejected before activation. No caller-supplied empty set.

**Office projection:** old publish_postwar_office_projection accepts no
caller-supplied items. Add explicit rejection before any inline parse if mode is
CHUNKED. Replace only with newly reviewed fixed capsule path that pins the exact
canonical source, country/office/dataset, source pointer, canonical items and
admission permit. Retain existing publication identity, JSONB hash, row/page
size limits, ordering and idempotency. Unsupported classes return explicit
error, never blank projection. Existing readers only serve previously published
authorized immutable pages. Do not give those narrow roles raw-chunk access.

**Finance policy:** preserve existing native publisher/issuer/normative rule,
admission and period checks. For CHUNKED read immutable exact government ID
and currency from the 70 verified country identity rows (or the existing
registered finance capacity capsules). For INLINE retain original JSON extraction.
Reject absent/mismatched index. Verify policy output and immutable conflict.

**Social registration:** preserve existing publisher/admission/World lock.
For CHUNKED use immutable verified operating source ID/payload hash and exact
70 country IDs from compact manifest, both one-country and whole-World paths.
Reject absent/mismatched index and out-of-set country. Preserve registration
reference/digest/role/idempotency. INLINE path unchanged.

**ACL reader predicate:** existing postwar_projection_reader_allowed checks raw
opening_seed SELECT not permitted; also deny SELECT raw opening seed chunks
or membership of any raw chunk capability to narrow page readers. No new
human/operator account or broad grant.

**Header-only functions:** runtime admission guard and metadata-only
postwar_projection_admission_header remain identity-based; any actual
canonical hash verification formerly using inline should explicitly bind the
authenticated CHUNKED manifest and independent readback of every byte,
without synthesizing a receipt. #260 capacity capsules require genuine
admission and pinned source bytes and can use chunked identity directly
after this review.

Actual live function definitions must be matched and exact ACL preserved;
repo SQL alone is insufficient to overwrite deployed functions.
