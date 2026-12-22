# Season 1 persistent start candidate

The World API accepts only the OS origin `https://econmind.group`, exactly one
Bearer authorization header, and the existing two-operator OS access RPC.
Use the fixed production project and an **anon/publishable** API key, never a
server secret or service-role key:

- `ECONMIND_ENV=production`
- `WORLD_LAUNCH_PRODUCTION_PROJECT_REF=vimksjrhaxdpnkvgsavz`
- `WORLD_SEASON1_ADMIN_API_ENABLED=true`
- `WORLD_SEASON1_ADMIN_SUPABASE_PUBLISHABLE_KEY=<existing public key>`

This does not activate player lobby or intake. Default is disabled. The SQL
artifact is **review-only until the actual opening and host registrations are
complete**. No deployment script automatically executes it or creates the
binding. Do not deploy over unresolved upstream admissions or create a fake
readiness record.

Before adopting the single immutable binding, review and verify the actual
A-line batch and other administrator's read-only exact result, opening
admission, registration hash, current fence 1 lease with a real renewal,
and all 70 finance capacity source originals. For capacity_sha256, join the
70 exact ordered lines `country_id:source_sha256` with LF (no trailing LF)
and SHA-256 the UTF-8 bytes. Pin the actual published registered-node launch
candidate hash. Derive preopen_scheduler from actual Core schedule and use
`serializeSimulationSchedulerState(startSimulationSeason(state))` for
running_scheduler; the only change must be PREOPEN to RUNNING. Do not replace
the real scheduler with an empty fixture. Adopt only through existing controlled
release authority; only the actual registered consumer role may receive
EXECUTE on `world_v2.read_season1_runtime_clock(text,text)`. No new account or
unrestricted grant. The registered Seoul process independently queries this
function via its actual worker role, validates the Core state and SHA, and
must match the Supabase result.

GET /v1/admin/season-1/status returns HTTP 200:
`{"status":"hold","readinessVersion":null}`,
`{"status":"ready","readinessVersion":"<server CAS>"}`, or
`{"status":"started","readinessVersion":null,"receipt":{"id":"...","sha256":"...","committedAt":"...Z"}}`.

The POST /v1/admin/season-1/start requires an explicit user gesture, a JSON body
`{"readinessVersion":"<server CAS>"}` and Idempotency-Key (16–128 portable
ASCII characters). The database serializes the one start, revalidates real
current prerequisites, rejects stale readiness/competing keys, and commits the
actual Core RUNNING state and UTC origin together with its immutable receipt.
It does not acquire or renew a lease, seed data, record an OS decision,
alter player permissions or create queue entries. No response is success until
the API independently reads the identical receipt from both Supabase
and the registered worker database. HTTP 409 is a changed-version conflict;
HTTP 503 after POST means outcome unknown and must not be automatically retried.
Use GET to recover. Non-200 and hold keep the button disabled.

Scope limit: this is the real initial persistent start operation and host readback,
not the continuous simulated-time advancement/automatic due-event scheduler.
The previous MANUAL_FINITE worker still has a fixed cutoff; ongoing advancing
clock integration must be reviewed and attached before adopting the binding.
No binding, SQL, clock start, or production operation is performed by this PR.

## CONTINUOUS handoff (required; not installed)

Main #255 provides a resident loop, and #262 provides a separate PREOPEN owner
that refuses any MANUAL_FINITE registration, nonzero head, business commands,
seats, and any replacement PID. Those are intentional safety constraints;
neither permits a RUNNING consumer. This version removes the MANUAL_FINITE
readiness dependency. The production start stays HOLD until a separately
reviewed actual CONTINUOUS executor installs the private owner contract:

`world_v2.season1_continuous_execution_authority(world, registration, operation, lock) -> jsonb`

The owner must verify real live role/PID, source binding, opening proof, actual
registration/lease/fence and revision, and the bound Core clock and sole due
consumer, retaining their locks when `lock=true`. Return exact worldId,
registrationRef, registrationSha256, holderId, fencingToken (text), controlRevision
(text), validFrom, validUntil, mode, intake, startReceiptId, activeFrom and
consumerBound/clockWriterBound/restartSafe booleans based only on **real owner
observations**, never HTTP inputs or a manually asserted ready value. Operations:
PRESTART and START while closed/prestart, READ_CLOCK and ADVANCE_CLOCK on the
actual registered role. An authorized successor must preserve the immutable
startReceiptId; activeFrom must prove uninterrupted active coverage of the
prior checkpoint, otherwise advancement rejects rather than silently counting a
gap. Existing owner release must bind a genuinely authorized successor, not
reuse #262's live-session ticket. Do not grant this function to browser roles.

The review SQL `season1-runtime-clock-continuous.sql` adds bounded persistent
checkpoint bytes and compact, immutable advance facts. Clock time comes only
from database time at 10 ticks/ms (Core v1), with predecessor revision/hash CAS,
exact start lineage and active fence. A restart cannot create a new start
receipt. The actual Core resident clock port validates its independent persisted
readback and deterministic Core state, and invokes only a separately bound
stable-key due-work adapter. Pending work stays pending on clock advancement.
One port invocation cannot retry an ambiguous write.

The actual CONTINUOUS owner/lease handoff, stable-key due-stage adapter,
post-settlement scheduler completion and real production business consumer
remain unbound. Do not activate or grant either clock writer/read port until
those are reviewed. PREOPEN cannot inherit that authorization. This is a
restart-safe mechanics candidate, not a runnable live continuous season.

## Implementable owner/worker handoff contract

1. Stage without activation: a reviewed CONTINUOUS successor separately adopts
   immutable #262 ticket batch, target, release, witness, actual admitted seed,
   exact read-only capacity roots, live worker PID/backend_start/server_start,
   image/config and existing unexpired fence. No MANUAL_FINITE registration.
   Prove actual scheduler and stable-key due-stage/receipt adapter binding;
   no flag confers authority. Initially PREOPEN/CLOSED.
2. Atomic transfer: START locks successor control, exact #262 predecessor
   registration, last immutable renewal fact and lease, then admission/capacity
   authorities and world head. Recheck admin and CAS; write once-only start
   receipt + successor RUNNING control together. Revoke PREOPEN registration
   in same commit, preserving live holder/fence and lease; no dual writer.
   A replacement PID needs a reviewed successor, exact committed start/clock
   head and active coverage. After expiry use existing monotonic fencing
   takeover only following controlled recovery. Keep intake CLOSED.
3. Running renewal: dedicated continuous owner validates live successor/PID,
   exact last lease fact, current fence and start receipt (not zero head).
   Extend lease and append immutable fact atomically; compare two independent
   scoped readers. Unknown outcome halts, no automatic reissue.
4. Transaction cutoff: implement world_v2.lock_continuous_world_command_execution
   (world,worker,registration) as owner-guarded SQL granted only to the actual
   continuous worker. Lock current authority, start receipt, clock checkpoint
   and active lease in the business transaction. Return one canonical
   registration_text/registration_sha256 row: schemaVersion
   world-continuous-execution-registration-v1, controlMode CONTINUOUS, mode
   RUNNING, existing seed/admission/clock/control/sole-consumer pins, extra
   startReceiptId, clockRevision, clockFactSha256, controlRevision, fencingToken.
   The review worker constructor selects that exact routine, rejects old
   MANUAL_FINITE/PREOPEN values and reuses existing WeakMap single-consumer
   registry and canonical transaction before/after comparison. Hold same
   locked cutoff for every call; recheck expiry/revocation before commit.
5. Queue integration: RegisteredResident.advanceAndStage invokes actual
   continuous clock plus registered stable due publisher. CURRENT only after
   inspecting exact FIFO; BACKLOG only after durable staging same stable key.
   Existing sole worker commits economic receipt; only verified committed
   result may complete due work under scheduler CAS. Beneficial-rent
   clockBindingRef and industry source commit proofs depend on immutable
   clock/control/sole-consumer pins; retain originals across successor,
   with new current cutoff digest separately. Intake stays CLOSED until
   separately authorized release.

The owner SQL and true host-bound economic producer/consumer remain outstanding.
The existing PREOPEN owner cannot satisfy this by relaxing zero-head/PID
checks. The worker adapter is a safe SQL seam; missing routine fails closed,
no grant, no automatic callsite switch or production operation.
