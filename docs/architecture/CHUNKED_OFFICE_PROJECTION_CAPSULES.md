# Bounded opening Office projection capsules (source-only)

Depends on the reviewed CHUNKED opening payload and compact derivative schemas,
including the explicit legacy publication preactivation guards. This proposal
does not modify the migration manifest, install a runtime, open player intake,
publish production records, allocate a lease, alter an account, or start a clock.

## Derivation

The offline generator reads an independently reviewed complete seed artifact,
checks exact raw bytes, canonical bytes and fingerprint, and derives the fixed
existing H0 projection selections. It emits a private JSONL asset and derivative
manifest. The approved scope is 70 countries × 16 exact office/dataset pairs.
The manifest's expected rows are ordered
`[country_id,office_id,dataset,content_bytes,capsule_sha256]` tuples.
The capsule text includes the source revision/ID/payload hash, canonical seed
pins, original source pointer and ordered selected items.

```sh
python3 tools/derive-opening-office-projection-capsules.py \
  --seed <verified-seed-json> --raw-sha256 <raw-pin> \
  --canonical-sha256 <canonical-pin> --fingerprint <seed-fingerprint> \
  --reviewed-publisher-body-sha256 <reviewed-body-pin> \
  --output-dir <fresh-private-output-directory>
```

This generator is not a source verifier or a release authority. Inputs must be
the exact bytes previously verified through the canonical/Core and controlled
opening source process; a self-supplied hash is insufficient. Keep actual
artifacts and approval pins on the private protected release path, not in a
public PR, fixture or workflow log. The native importer must independently
regenerate and compare the derivative digest, exact tuple list and all capsule
bytes before the protected atomic transaction inserts them.

## Adapter and activation boundary

The SQL template deliberately contains three unmaterialized body digest pins.
Use `renderOfficeProjectionAdapter` only with the independently approved exact
existing publisher, derivative manifest guard and legacy preactivation guard
body digests. Its output is still a review candidate, not deployable authority.
The migration verifies current function ownership, SECURITY DEFINER boundary,
search path and exact body, and the exact existing projection trigger.
Do not run a rendered template by itself or infer approval from its checksum.

Install only within the later protected reviewed transaction that installs the
complete compact derivative and verifies source/admission scope. The existing
INLINE branch remains unchanged. CHUNKED reads individually sealed bounded
capsules, not a reconstructed large payload; the publisher checks exact
manifest and chunk metadata completeness, current H0 and nonrevoked admission,
and recomputes the original native PostgreSQL JSONB document and page hashes,
document ref, source version, row order and 100-row/48 KB pagination.
The raw capsule transport digest is **not** the final PostgreSQL JSONB hash.

The projection-specific preactivation trigger is replaced by a more specific
guard that admits only exact matching verified CHUNKED documents. Finance and
Social preactivation guards stay intact. Existing owner/ACL and exact-world
RLS boundaries remain; page readers cannot read raw capsules or seed chunks.
The projection owner receives chunk metadata only, not chunk content.
No new login, public grant or runtime write privilege is introduced. Enrollment
of an existing approved importer remains separately reviewed and scoped.

The read-only PREOPEN resident can verify and renew its lease while player
seats and command intake remain closed. Complete office projection publication
and actual bounded readback are still necessary before opening the corresponding
player office pages; this source-only proposal does not establish any such
acceptance or authorize RUNNING.

## Isolated native regression

The native fixture uses only a fresh disposable PG17 cluster and synthetic seed
sources. It compares the existing repository publisher, unchanged INLINE branch
and CHUNKED branch across all 16 office/dataset combinations, including empty
and multi-page cases; the complete 1120-scope roster, mismatch, missing chunk,
revocation, immutability and ACL refusals are also covered. Run on a Linux
development host with installed dependencies and a local PostgreSQL 17 binary
directory, never against an existing database:

```sh
ECONMIND_PROJECTION_TEST_PG_BIN=/absolute/path/to/pg17/bin \
  node tests/support/chunked-opening-office-projection-native.mjs
```
