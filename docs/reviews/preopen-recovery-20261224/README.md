# PREOPEN epoch recovery: isolated evidence only

**No production migration, ticket, registration, lease, launch or runtime change is authorized by this document.** The fixture is deliberately synthetic, with its own schema and deterministic test clock, and must never be applied to the production database.

The existing registered PREOPEN owner SQL pins one immutable ticket and registration per world; lease facts use a fixed fencing token of 1. It binds the original writer session and caps every extension at the ticket expiry. The current native ticket issuer binds a 120-second observation. A process restart, lost session or expiry can therefore make an already consumed ticket unrecoverable.

Seoul, 2026-12-24: existing cached PostgreSQL 16.15, ephemeral container, network none, no host ports, no production credentials; 512 MiB limit. `epoch-recovery-fixture.sql` exit 0, marker SYNTHETIC_EPOCH_FIXTURE_PASS, 2 immutable epochs and 4 immutable lease facts. SHA-256 02f0cd211e94f7e6642ce95fc158442b111075521fbbd648e99a3146690e2f77.

Assertions: initial acquire and renew; deny replacement while prior lease active; on expiry require independently distinct approval and new session, increase fence; deny stale writer renewal and approval replay; prevent UPDATE/DELETE of epoch/facts; deny acquisition after nonzero world head. This is test-model evidence, not formal production schema acceptance.

Integration gates:
1. Preserve original history and authority scope. Independent native approval binds exact current image, world/holder/registration, actual PostgreSQL session identity (login OID, PID, backend and server start) and exact admission/source/capacity. Use DB clock and original lock ordering. No caller-supplied clock or synthetic approval table in real routine.
2. Recovery changes must be append-only (new epoch, monotonic fence, exact predecessor and non-overlap); preserve single active world writer; explicitly require H0 world head, no command/event/seat. No stale backend may issue a fact or advance clock. Keep all scoped role ACLs unchanged.
3. Existing `registered-preopen-postgres.ts` hard-codes fence 1 in both reader and Control; `registered-resident-consumer.ts` hard-codes it for the PREOPEN held lease. Bind each host to an independently reviewed epoch/fence and its own registration, not an arbitrary observed token. Add epoch-aware native/current/fact parity and exact renewal with negative tests; do not authorize listener before actual dual readback.
4. Rehearse actual modified owner SQL with production-shaped PG17 and existing original source/admission fixtures; verify concurrent issuance, lost response and writer death, old-fence denial, append-only history, and stopped start/command/clock. Independent review and normal merge, then native protected release. No replay of historical production import or issuer.

Do not merge a source-only evidence branch as if it were the actual repair, and do not dispatch the existing single-use issuer until this recovery path or a formally verified alternative is accepted.

Additional real concurrent test on the same isolated PostgreSQL 16.15 image: first session held the per-world transaction lock while issuing; second session tried another approved session and waited, then was refused because the first lease was active. Marker `SYNTHETIC_CONCURRENT_ISSUANCE_PASS: committed=1 denied=1 history=1 no_overlap`, exit 0. `epoch-recovery-concurrent-fixture.sh` consumes the SQL fixture on stdin in the disposable container. Do not run against an existing database.
