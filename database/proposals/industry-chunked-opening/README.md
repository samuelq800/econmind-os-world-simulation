# Industry CHUNKED opening source: review only

The existing Industry original registrar expects an inline canonical seed. A CHUNKED opening intentionally retains a null inline payload, so the old registrar fails closed before it can bind the operating and financial sources. These proposals preserve the old INLINE branch and provide a bounded, per-country source path for CHUNKED storage.

**Not a deployment.** Neither file is referenced by a migration, workflow, release, runtime startup or automatic installer. No production capsule, account data, admission receipt, credential, new principal, role grant, player seat, command, clock or launch decision is included.

## Proposed review and activation sequence

1. Review the original Industry source custody and the CHUNKED opening representation. Use the exact existing protected opening artifact and original source validation, not a caller-supplied hash. Independent reviewers must regenerate each compact country's facility/region/recipe pointers, roster and exact financial account/deposit pair and compare the 70-country digest list against the immutable opening manifest. Bind world ID, seed ID/fingerprint, canonical digest, exact operating/financial source hashes, physical owner receipt/checksums/mapping pins, and protected release receipt. No raw chunk privileges to any Industry principal.
2. Under the existing native protected installer, create the compact manifest and immutable compact country table, insert only the independently approved manifest and exact 70 rows, and verify full readback. A manifest hash binds metadata and the exact ordered COUNTRY_01 through COUNTRY_70 list. Each row independently binds its bytes. The reader re-hashes manifest and all bounded country rows on read, checks the original seed fingerprint and exact native A run/authorization/release manifest digests, and rejects even consistently rehashed wrong rosters or source runs. The installation actor, ownership and existing opening RLS are separate production acceptance checks. A database hash alone is not independent source approval.
3. Only a separately approved narrow EXECUTE permission on the reader may be needed for the existing NOLOGIN Industry source owner. Do not grant it to a player, generic service role, or publisher; never grant direct reads of compact tables, the raw seed payload or raw chunks. The reader independently checks immutable admission/permit/revocation and manifest/source/seed/country completeness. The existing registrar retains its original admission locks and role checks; the PL/pgSQL branch does not create admission or operating approval.
4. Carefully review the replacement of the original registrar against the old exact body and actual deployed owner/ACL. For a fresh approved installation, render the original Industry DDL with the exact replacement function body **before** its existing `ALTER FUNCTION ... OWNER` and original ACL statements; preserve those statements and the original role graph. Do not transfer ownership to an unrelated actor, or assume a non-superuser installer can replace an already owner-bound function. An existing installation requires the actual approved owner-controlled replacement path. Activate this registrar only after compact input and reader are proven. Test both the existing INLINE path and CHUNKED path, including idempotence, misbinding, tampered original source bytes, incomplete country manifest, wrong role, revoked admission and immutable rows. Do not silently weaken the original branch or move identities across worlds.
5. Source custody is not a facility operation approval or a working economic runtime. Independent production acceptance, all applicable country-role operations, original source custody and actor/lease checks remain required. Formal launch remains separate.

## Review evidence

The source-driven test uses separately authorized opening data retained in the project's private evidence store; it is deliberately not included here. The proposal has been exercised in disposable database fixtures with synthetic admission only. The old INLINE path and native non-superuser installation/ownership remain important independent review gates. No hosted or production acceptance is claimed by this proposal.

### Fresh installation evidence (review only)

The exact source-only fresh renderer in `../helpers/render-industry-fresh-original.mjs`
requires the original three reviewed byte digests and retains original CREATE,
owner and ACL statements. The exact fresh catalog readback script checks the
registered body, owner, ACL, forced RLS and immutable trigger/policy boundaries;
it does not grant reader EXECUTE or invoke the registrar. Run the source-only
Node tests using `node --test tests/support/industry-fresh-original-review.test.mjs`.
The ordinary schema packager explicitly rejects the protected paths and exact
source digests. No production inputs, authorizations or execution are included.
