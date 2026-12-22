# PREOPEN lease transaction rehearsal

**TEST_ONLY.** This file accompanies a disposable PG16 experiment. Nothing in
the migration manifest, Registered Node, HTTP routes or workflows installs or
calls it. The SQL uses the existing World lease, lineage triggers and zero
head. The test owns the control row and models authorization. No real release,
opening receipt, host identity or authority is supplied.

## Reproduce

On Linux use Node 24.20.0, the frozen workspace dependencies and the existing
local PG 16.15 reference distribution. Set `ECONMIND_TEST_REFERENCE_PG_ROOT`
to its root containing `usr/lib/postgresql/16/bin`. Run without PG variables or
database URLs as an unprivileged user.

```sh
node tests/support/season1-preopen-lease-postgres.mjs
```

The harness starts a fresh private Unix socket cluster, checks its identity,
applies the pinned first six migration artifacts and uses distinct SCRAM
logins. One backend can exercise the fixture operation. Two independent
readers compare immutable facts and current state. A second connection under
the same login cannot replace the bound backend. The PID and postmaster time
test only this connection lifetime. They do not attest a machine or protect
against PID reuse.

## Contract to review

- Each READ COMMITTED call locks the same control row used for revocation,
  then the lease, then the zero head. All changeable authorization must be
  checked under the actual controller's locks in a real adapter.
- Ordinal zero consumes an existing authorization. It cannot grant one.
  Ordinal one inserts fence 1 only on an empty lineage. Later ordinals extend
  the identical current acquisition before expiry. No recovery or takeover is
  inferred from elapsed time. Facts commit atomically with each step. The
  local transaction ID only prevents combining steps in one transaction.
- The test checks committed visibility across the original expiry and the
  exact changed tables. It also checks rejection of incomplete readback,
  missing lineage clearance, a retained expired lease and revocation while
  waiting. Clock, seat and player interfaces are absent from this fixture.

## Before any release

1. Database and release maintainers must separately approve the authority
   source, limited roles, immutable receipts, coordinated revocation and
   migration with rollback. Preserve the existing finite registration,
   authorization rules and lease history. This fixture cannot be promoted.
2. Require the protected opening sequence and independent confirmation of
   all 490 expected keys and digests on the exact target, release, batch and
   database write time. Fixture counters cannot satisfy that requirement.
3. Bind one attested host instance to a current PREOPEN authorization with
   intake closed. Keep registration and first lease separate. Check both
   read paths past the old expiry on the reviewed build before handoff.
4. On ambiguity, revocation or rollback, stop the loop and keep intake closed.
   Preserve receipts and fencing history. Read the original and current state
   independently. Do not retry a write, clear a lease, resume on cold start or
   activate an older process against that lease.
