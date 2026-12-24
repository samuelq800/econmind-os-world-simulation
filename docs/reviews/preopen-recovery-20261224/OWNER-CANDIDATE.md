# PREOPEN epoch owner review candidate (2026-12-24)

**Not a production migration.** Frozen World main is 845f4073, OS main f760eb2f. This review branch contains independent runtime changes pinned to an explicit fence and SQL design evidence; neither protected main nor production state is changed.

On Seoul's isolated PostgreSQL 16.15 container (network none, no mapped ports, no production credentials, 512 MiB, 0.5 CPU), the following completed with exit 0:
- Exact V09.1 lease adapter: two registrations/four immutable facts, monotonically advancing fence 2, world head 0 / events 0.
- Candidate installation with simulated Supabase role graph, non-superuser postgres installer; owner membership count 0 following installation.
- Four real local SCRAM connections, raw table/owner ACL checks, cross-role denial, missing permit rejection, read-only reader enforcement and zero facts/current state.

The baseline admission/capacity helper functions deliberately return false. Thus these are **installation and negative authorization proofs only**, not positive real-database issuance or release approval. The fixture passwords are public synthetic strings for a disposable, network-isolated database only.

Reproduction: initdb under supabase_admin with trust on Unix socket (only inside the isolated container). Change 127.0.0.1 host all/all HBA line to scram-sha-256. Run baseline as supabase_admin, then connect as postgres for the candidate. Run the SCRAM negative fixture in the same ephemeral cluster. Never execute these fixtures on production.

Next: protected native issuer exact approval and source binding; production-equivalent PG17 ACL/session fixture with actual scope functions, exact readback and positive/negative two-epoch lifecycle; independent review; approved production rollout. No #293 dispatch, no permanent ticket, lease, start, runtime activation or public route changes are authorized by this evidence.
