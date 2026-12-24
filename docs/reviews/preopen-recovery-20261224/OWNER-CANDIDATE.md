# PREOPEN epoch owner review candidate (2026-12-24)

**Not a production migration.** Frozen World main is 845f4073, OS main f760eb2f. This review branch contains independent runtime changes pinned to an explicit fence and SQL design evidence; neither protected main nor production state is changed.

On Seoul's isolated PostgreSQL 16.15 container (network none, no mapped ports, no production credentials, 512 MiB, 0.5 CPU), the following completed with exit 0:
- Exact V09.1 lease adapter: two registrations/four immutable facts, monotonically advancing fence 2, world head 0 / events 0.
- Candidate installation with simulated Supabase role graph, non-superuser postgres installer; owner membership count 0 following installation.
- Four real local SCRAM connections, raw table/owner ACL checks, cross-role denial, missing permit rejection, read-only reader enforcement and zero facts/current state.

The baseline admission/capacity helper functions deliberately return false. Thus these are **installation and negative authorization proofs only**, not positive real-database issuance or release approval. The fixture passwords are public synthetic strings for a disposable, network-isolated database only.

Reproduction: initdb under supabase_admin with trust on Unix socket (only inside the isolated container). Change 127.0.0.1 host all/all HBA line to scram-sha-256. Run baseline as supabase_admin, then connect as postgres for the candidate. Run the SCRAM negative fixture in the same ephemeral cluster. Never execute these fixtures on production.

Next: protected native issuer exact approval and source binding; production-equivalent PG17 ACL/session fixture with actual scope functions, exact readback and positive/negative two-epoch lifecycle; independent review; approved production rollout. No #293 dispatch, no permanent ticket, lease, start, runtime activation or public route changes are authorized by this evidence.

## 22:58 supplemental verification
- Seoul PG17.6 (official image digest 00bc8661...) repeated the initial 761432d8 candidate installation and four-SCRAM negative probes successfully. Production untouched.
- Local disposable PG18.4, using the existing repository's exact 2,255,861-byte source with SHA-256 8c2e002c..., actual original scope functions and actual V09.1 lease, revealed a direct pg_stat_activity field visibility error under the NOLOGIN owner. The redundant direct field comparison was removed; the existing installer-owned read-only scope helper still checks exact backend start and writer identity. Re-run succeeded: two registrations, four immutable facts, old tickets zero, world/version events zero; premature takeover and stale writer denied, proper renewal and recovery accepted. Non-superuser installer history read also correctly denied. This uses synthetic native permits, not native production issuer proof. The corrected candidate needs final PG17 positive retest and independent review before rollout.
- No exact source file was transferred to Seoul; local test used the existing repository source. Both production main refs remain frozen.

## 23:03 native attempt boundary
An expired permit that was never registered must not permanently burn the next fencing token. The additive candidate now permits distinct immutable registration refs/native-run IDs at the same proposed epoch, while registration and facts retain one exact permit FK and one registration per epoch. Registration refuses an overlapping live attempt, stale refs, premature takeover, and old writers. The local actual-source PG18 fixture passed with 3 permits (one expired/unregistered), 2 registrations, 4 facts, old permits 0, head/events 0. A source-only epoch intent review helper binds exact prior registered epoch and any expired unregistered predecessor, prior native run/digest, candidate SQL hash, host/image/config, and bounded authority window. Five Node tests passed. It intentionally cannot authenticate native review, issue any ticket, register, or start. The native protected OS workflow still needs the actual v2 envelope, one-use signed host handoff, same-transaction prior/attempt locks/readback and independent review. No dispatch.
