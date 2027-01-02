# PREOPEN renewal and offline host inspection

Review only. The routine body has no definition, caller, installation, role change or credential. The names below describe required owner interfaces. The disposable harness in #254 and the optional resident port in #255 do not supply these interfaces on a real host. Keep PREOPEN on HOLD.

## Before any host start

Run from an immutable, independently checked source checkout using Python 3.11 or later.

```sh
python3 -I -B tools/inspect_preopen_host.py
```

This command reads the reviewed `deploy/registered-node/ci-pair.txt`, kernel TCP tables and host platform. It always prints HOLD and exits 2. A null listener value means unknown. The command opens no socket, contacts no daemon and never starts a service. Optional `--config-dir` checks file metadata only. With a separately authenticated build receipt, supply `--archive` (a local Docker save gzip), `--image-id` (sha256 plus colon and hex), `--export-sha256` (gzip hex) and `--tar-sha256` (uncompressed tar hex) together. Compare both measured byte counts against the retained record. Archive equality cannot attest the loaded image, migration state, runtime identity or readiness.

1. Release owner checks the exact pair, companion migration tree, source archive and build context. Record a retained private single-platform export from the authorized builder. Verify the loaded image ID separately against its configuration digest. A PR smoke and a checksum of a discarded export cannot supply these bytes. The current CI pair predates the resident extension. Require a new reviewed pair containing an actual provider before use.
2. Require the independent catalog witness, protected H0, one authorized import and independent original-batch readback of every expected key and value (490 distinct, none missing, extra or different). Resolve uncertainty by reading the original receipt. No registration or first lease may precede these facts.
3. The host owner binds one service, one process and one authenticated instance. Review the immutable unit and effective overrides. Require no automatic restart, no implicit pull, a pinned image ID, read-only root and configuration directory mounted at `/run/econmind`, non-root Node, dropped capabilities, no new privileges and a private loopback port. Deliver distinct scoped database connections via the approved host secret store. Record references and versions only. Do not use an example configuration, a finite registration, HTTP-only mode or a second renewer. The trusted process must bind the host before `--consume-resident` can work.
4. The authorized owner must separately establish an original continuous registration and initial lease with no earlier lineage. Require independent receipt and state observations before and after the old deadline, unchanged holder, acquisition and fence, increasing renewal time and expiry, closed intake and no business or clock changes. Revoke or lose authority and the host must drain and stay stopped. Preserve all facts on rollback. Reconcile prior outcomes before considering a previously approved compatible image. A generic health response cannot unlock this sequence.

## Database and host owner review

- The only intended call is one bounded READ COMMITTED transaction on the bound session for `extendHeld`. Compare the World, holder, registration, current revision, next ordinal and the three canonical predecessor timestamps. The caller supplies no authority, current time, witness or TTL.
- The database owner must implement `world_v2.lock_preopen_renewal_authority(world)`. Authenticate the direct, unprivileged login and attested instance. Apply the #254 login checks, including SCRAM, login OID, no inherited or administrative path and no group membership. Reject connection replacement. PID alone cannot identify the process. Serialize with revocation and control changes on the same authority row. Revalidate after obtaining the lock and hold it through commit. Every change affecting the decision must participate in this protocol.
- Its single server-owned result must bind the exact release, target, original registration, independent batch receipt, no-prior-lineage finding at first issue, authenticated session, current control, TTL and validity interval. The binding is a 32-byte digest of the approved scope linked to the original immutable fact. Neither caller-supplied counts nor a digest alone prove authorization.
- The owner must provide the immutable `world_v2.preopen_lease_fact` contract. Require one row per World and ordinal, at most one append per World per transaction, no mutation or deletion, and exact linkage to initial issuance. The extension uses the existing 0005 lease then head guard and requires both watermarks at zero. Only a separately reviewed custodian may take these locks. Never give the resident table privileges. Missing authority, owner scope or facts must stop the transaction.
- Use two independently bound, restricted read-only sessions for `readLatestFact` and `readCurrent`. Compare registration, revision and the full lease. Read ordinal from immutable history and revocation and DB observation time from current authority. Report COMMITTED only after commit acknowledgement. A lost acknowledgement, timeout or mismatched readback means HOLD, even across restart. Reconcile the same ordinal without retry.

## Local checks

```sh
python3 -I -B tests/support/test_preopen_host.py
node --test tests/support/preopen-renewal-contract.mjs
```

The second command uses the repository's locked PGlite dependency and pinned migration inputs. Its temporary control function models a result after the authority lock. It cannot prove real login checks, row visibility, competing writers, revocation ordering, protected release, two independent readers or host operation.
