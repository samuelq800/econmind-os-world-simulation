# Existing-catalog H0 and Season 1 simulation review

Source proposal only. No migration, dispatch, production registration, self-enrollment or unhold entry point. Never execute the test harness on an existing database.

## What changes

The compiler verifies exact observer, initialization, companion and 490 inputs before generating new bytes. Preserve the predecessor evidence in OS for World merges c809a0e2b5ddb54ac577faada9c19f729e4e6a53, d646d9e6568e7497f5f18284d0a62b1bef03dbc7 and 48a805c4826b84a3820b9a5d29c7ab52a5d93a48. None authorizes the newly generated programs.

Use the compiler's exported `profile` for the pre-attachment catalog. Its read-only `attachConflicts` query lists occupied names required by the forward program and the OS receipt splice. Observe, enroll and attach stop before their first DDL with `SEASON1_ATTACH_CONFLICT` (42710) if any are occupied. Preserve the objects and reconcile earlier transactions independently. A clear result neither reserves names nor authorizes a retry.

1. Observe requires an independently approved before profile. The fixture learns its pins by rollback solely for testing. A real registrar may never derive the accepted profile from the live target on first use. Compare exact engine version, schema, role edges, owner capabilities, RLS, ACL, constraints, indices, trigger functions, all scoped counts and 23 ledger entries. Require a fresh external witness and revalidation of the actual post-install objects. Compare PG minor-version deparsing separately. No catalog digest proves absence of concurrent privileged DDL.
2. Enroll runs a new owner-authorized control in the same H0 installation transaction. The admission owner validates the graph under ACCESS EXCLUSIVE and installs one validated CHECK excluding only the fixed World. The old six tables keep their OIDs, RLS, ACLs and publication code. No new grants on those six tables. The original H0 initializer retains its ticket checks. The new NOLOGIN owner still requires ledger SELECT for locking, head and seed access and only world_id reads on three activity tables.
3. Attach keeps the pinned simulation import, validation, revocation checks and fixed-World trigger. It skips recreating the existing admission and execution objects. The registrar validates the expected relation OID and held profile and attaches that extra trigger to the original admission table. The restricted new 490 owner uses column privileges and fixed seed RLS. Review its head UPDATE(world_id) for row locking, transient schema CREATE and bootstrap role lifecycle independently. Recheck the final effective privileges after installation.
4. Before import, heap activity in any of the scoped relations blocks this conservative pre-start path, including dead pages or activity for another World. Empty heap checks can cause false refusals. Later source and receipt reads check a local validated exclusion on the pinned ordinary admission table without relying on RLS-filtered counts. They still work after another World publishes. This exclusion proof is valid only while the hold remains in force. No admission, lease, settlement or clock authority follows from a receipt.

## First installation

Call `reviewObserverProgram({before, blocked, target, binding, registrar, expires})` offline with the two approved catalog profiles, target and observation binding digests, existing registrar OID and canonical UTC expiry. This returns only the observer installation SQL. It neither connects nor authorizes execution. Installing that SQL is a separate, signed owner operation that creates the logins. Never predict their OIDs.

After commit, independently attest the installed observer and its identity, including effective privileges through PUBLIC. As the fixed observer login, use `REPEATABLE READ READ ONLY` and `select world_v2.observe_season1_h0_enrollment()`. Require the exact target and binding, scoped roles, the independently verified catalog and the raw absent-companion result (`ticketRows: null`). Neither observation digest replaces either approved catalog profile.

Supply the returned `writerOid` and `readerOid` as `writer` and `reader` to `reviewPrograms` with the same profiles, target, binding and registrar, the operation's approved expiry, and the verified `sourceReader` and `admissionOid`. Numeric input validation cannot attest a role. Validate the same pair again after enrollment with the installed catalog, empty ticket and exact ACL. Each operation requires fresh authority bound to the reviewed compiler bytes.

## Required independent decisions

The operator must first approve the new owner DDL and bounded hold, including the recovery design. Without that decision the proposal is blocked. No separate preparatory DDL is required if the combined transaction and affected owner are authorized. Table locks cover only their objects and transactions. Neither the profile nor a role snapshot serializes shared role DDL. Require independent governance and evidence covering owners, privileged sessions, grants and membership changes throughout the release. Stop without that assurance.

After independent source review, exact head CI and merge, pin the new scope, merge tree, generated SQL, witness version and receipt contract in OS. Bind native actor, trigger, reviewed SHA, run, attempt 1, job, check, approval for that run, exact target, ledger, manifest, batch, expiry, fresh independent keys and durable one-use ticket. The extra signature format here never substitutes for native authorization. The fixture uses local keys, simulated outer enrollment and an in-memory operation set. The OS wrapper, provider bindings and production ACLs have not been installed or verified.

## Two independent read paths

The signed permit's `readerRole` remains the H0 audit login. Its only simulation read entry is `read_season1_simulation_receipt(text)`. The receipt definer calls the source routine internally. It never requires a direct source grant for that login. The normal head and Worker source consumer receives only `read_season1_simulation_source(text)` for simulation reads. It cannot fetch the receipt. Neither reader can access the attachment table directly or import records.

The compiler now requires a distinct, previously approved `sourceReader` role OID on the exact target, bound by the new signed attachment. The registrar must independently verify the role's name, identity and approved projections, and authorize the separate source grant. The existing OS registration only supplies the receipt grant for the independent reader. Stop if either binding is missing. A second connection under the same login is insufficient. The isolated fixture reuses its existing API head login as the normal consumer and creates a new connection for receipt verification. It rejects overlapping rights, including the old combined grant, and repeats both checks after restart. No fixture role identifies a production principal.

## Separate future recovery contract

HOLD recovery and admission authorization are a separate follow-up. This proposal supplies neither operation. The rollback-only missing-constraint test detects a broken HOLD and cannot authorize or demonstrate recovery. No automatic expiry or release is implemented. Require a separate, independently reviewed owner operation with fresh one-use authority and a signed recovery plan bound to this hold, database, exact OIDs and reviewed routines. Reconcile any uncertain claim by independent read only.

In a single transaction, lock the ledger, head, admission relation and relevant permit and revocation records in reviewed order. Serialize new revocations by also locking the revocation table against insertion. Check H0, the independently verified 490 receipt and target, idle status, both permit chains, hold definition and all original controls. Before lifting only this CHECK, install and verify a reviewed replacement for the held-only source status query with actual fixed-World visibility under the existing admission owner, plus an appropriate read permission boundary. Keep both original admission validation and the simulation guard. Verify no new broad ACL, no bypass and no business writes. Record the exact old and new catalog evidence, unit of authorization and database time in the approved append-only release audit in that transaction. Roll back on any difference. Independently read the committed audit and catalog before any separate admission action. A missing or uncertain receipt cannot authorize a retry or opening. This procedure needs its own approval and tests.

## Isolated replay

Use Node 24.20.0 and the built, locked World runtime at 4831f00cb0006141f19d28a1e8b51dd0dbabbefd with pg 8.16.3. Use the independently verified fixed candidate seed. Preload only the pinned PostgreSQL image. Run in a disposable checkout with no production settings.

```sh
env -i PATH="$PATH" bash tests/support/run-season1-existing-h0.sh "$frozen" "$seed" baseline
env -i PATH="$PATH" bash tests/support/run-season1-existing-h0.sh "$frozen" "$seed"
```

The API test extracts the exact head query without starting an HTTP server. The Worker uses the real import and two readback paths, including a lost acknowledgment and a PostgreSQL process restart. The terminal synthetic legacy control test exercises another World under its original publication function and rolls back publication. Nothing here certifies the settlement process, a production host, native Actions approvals or production data.
