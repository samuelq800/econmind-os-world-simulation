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

The review CONTINUOUS owner/lease handoff is now supplied below; the stable-key
due-stage adapter, post-settlement scheduler completion and real production
business consumer remain unbound. Do not activate or grant either clock writer/read port until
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

The owner SQL review artifact is now present; true host-bound economic
producer/consumer and durable live successor remain outstanding.
The existing PREOPEN owner cannot satisfy this by relaxing zero-head/PID
checks. The worker adapter is a safe SQL seam; missing routine fails closed,
no grant, no automatic callsite switch or production operation.

## Owner and attestation release order

1. Splice `database/proposals/continuous-owner/preopen-bridge.sql` into the
   initial protected #262 installer under the temporary PREOPEN owner, **before**
   resetting that role and withdrawing temporary CREATE/membership grants.
   Do not try to reconstruct those grants after installation.
2. Install the two #261 clock proposals, then
   `continuous-owner/registered-continuous-owner.sql`, then
   `continuous-owner/registered-host-attestation.sql`. These create no ticket,
   live host, lease, opening data, player authorization or season start.
3. A protected release must bind the reviewed exact image/source and actual
   qualification + restart receipt digests, ticket SHA, clock/control/sole-
   consumer and due adapter. The immutable host release row is **not** populated
   by this proposal. Digests are not a substitute for independently validating
   the actual approved build/run artifacts; no synthetic receipt belongs here.
4. The real due adapter's owner validates its current exact scope via
   `world_v2.assert_continuous_due_consumer_ownership(world, registration,
   due_adapter_sha256, lock)`. The function must actually verify the registered
   stable-key producer/sole business consumer and durable receipt/recovery state.
   **That economic owner verifier has not been implemented; absent it, HOLD.**
5. The release explicitly grants only the exact non-elevated continuous worker
   the `observe_continuous_host_pulse` RPC. The trusted composed host, after
   validating its bound due adapter/consumer, publishes its pulse on the same
   registered direct SCRAM DB session at bounded intervals below 15 seconds.
   No caller timestamps, ready Boolean or token can substitute for that session.
   Its pulse sequence CAS rejects duplicate writes. Owner assertion is dynamic:
   actual worker+writer PID, source/ticket/release hashes, expiry, current due
   ownership, pulse age, and explicit revocation. Once RUNNING, an interrupted
   pulse cannot rearm after a gap. An actual replacement PID requires an
   explicit new successor/continuity contract, not implemented here.
6. Disposable native PG17 tests exercise exact role/PID, missing proof/pulse,
   stale pulse, CAS, revoked due owner, atomic START rollback, one durable
   transfer, lease renewal, business cutoff and invalidation. The due-ownership
   oracle is explicitly synthetic; these tests do not qualify a deployed
   image or open a real Season. No production grant or ticket in this package.

The very first missing implementation is the due owner mapping: Core scheduled
records have event ID/type/time/priority/idempotency only, while economic source
publishers require real domain originals (rent lease+period, industry
schedule command + source grants, social plan + source grant). There is no
generic privilege to create those Commands from scheduler strings. The
existing sole consumer handles durable canonical commands, not arbitrary
scheduled records. Do not map by string similarity or manufacture a
COMMITTED receipt. Use exact domain publisher after linked original and actual
queue-head validation; durable receipt completion is a separate clock CAS.

## Durable due-command/receipt bridge

Install `continuous-owner/registered-due-receipt.sql` after the persistent
clock/owner/attestation artifacts. It uses the existing immutable canonical
`command_submission`, `command_queue`, `command_receipt`, and
`authoritative_event` tables. Stable due key hashes the world + immutable
start receipt + exact scheduler event original, never transient clock revision.
The exact V2 scheduler ordering is time, 000/100/200 priority, then event ID.
The protected domain owner `stage_continuous_due_intent` must resolve/stage
one actual original in the same transaction and return its pinned command ID,
fingerprint and due key. **No generic publisher exists or is installed here.**
Once a mapping is durably linked it is reused, never reissued. BACKLOG only
when the mapped pending automatic Command is the exact due FIFO head.
COMMITTED plus FINALIZED and actual causation events are required before a
separate immutable completion fact and scheduler head CAS. Rejected, claimed,
unknown, non-FIFO or unavailable mappings remain HOLD. Completion is not
inferred from enqueue, and one completion per fresh turn protects the order.
The Core runtime adapter revalidates actual completion against
`completeDueSimulationEvent` and rereads persisted head. A separate bounded
pulse port enforces exact release SHA and returns only DB-observed sequence/time;
unknown outcome halts rather than retry. Neither port binds itself to a host.

Native PG17 disposable fixture tests include missing publisher HOLD, stable
same mapping on repeated stage, no completion before receipt, reject receipt
without actual matching event, atomic completion and stale CAS refusal. This
uses minimal fixture schema and explicitly synthetic domain publisher/owner;
real family-specific source enrollment and actual worker integration remain
missing. No production deployment, ticket, release record, scoped grant,
activation or start is implied.

### First actual Industry mapping (still not full domain qualification)

`continuous-owner/industry-due-publication-link.sql` is a narrow resolver for
`INDUSTRY_FIRST_DAY_WORK_DUE_V1`: exact COMMITTED schedule command + actual
`INDUSTRY_FIRST_DAY_RUN_SCHEDULED_V1` causation, scheduler ID = immutable
schedule command ID, deadline = original endsAtSimTime, priority = 000, stable
key derived from the canonical run fingerprint. The trusted continuous Node
can call the existing `createPostwarIndustryWorkPublisher` (its real separate
source/publisher roles and Core derivation), then the SQL linker reads the
existing immutable Industry publication record and verifies its actual
canonical command. Publication before link is recoverable through the
publisher's existing deterministic ID and readback; no replacement command
can be created after unknown outcomes. Queue availability is the actual
published command sim time, bounded between scheduler due time and current
clock. The SQL linker itself never inserts a command or queue row.

This is **one family, not complete season scheduling**. Durable registration of
scheduler entries from newly committed schedules and a genuine complete
source/sole-consumer proof are not supplied. Rent discovery/publication in
this repository is explicitly isolated test-only, not a production publisher.
Other domain families, current production source roles, same scoped worker
session, real control/lease supervisor plus recovery barrier, actual
registered Node composition, reviewed restart successor and owner attestation
remain mandatory. Do not set `assert_continuous_due_consumer_ownership` true
or issue a host release merely because this one mapping passes a fixture.

### Atomic registration from new committed Industry runs

After the actual Industry linking proposal, install
`continuous-owner/industry-schedule-registration.sql` before an actual
continuous START. A COMMITTED Industry RUN receipt under the exact continuous
worker captures one immutable schedule intent in the same business
transaction. The trigger does not affect finite or pre-START execution; if a
RUNNING binding is revoked or scope/causation/deadline mismatches, the
economic commit itself rolls back. It does not modify the locked business
clock cutoff. The next resident turn drains the actual pending intent before
advancing, with one schedule-entry CAS/fact, deterministic Core
`scheduleSimulationEvent` recheck and independent checkpoint readback.
Clock advancement itself denies any undrained intent. There is no retrospective
opening schedule from supplied JSON, arbitrary event time or dummy receipt.
Completed-fact lineage and registration facts coexist under one monotonic
checkpoint revision, bounded by the existing serialized Core size limit.

`registered-domain-coverage.sql` supplies the full-season dynamic owner gate.
The protected release must bind exact actual publisher/source roles, live
distinct PID custody, source originals and SQL definition hashes. The
Industry verifier checks the actual source and receipt-capture trigger and
its immutable source list, current revocations and registered source/publisher
role permissions. Missing registration, missing scope, elevated/aliased
principal, revoked source or absent function denies. Full-season readiness
requires at least the daily settlement operation, Industry work/wage,
Social match, beneficial rent, and Trade delivery families; one family cannot
certify the full product. No row or role is provisioned here. Additional
families need reviewed actual owner implementations. The repo ADR-01
explicitly leaves E02–E18 operation logic outside V06; the existing rent due
publisher is isolated CI/local only. Those gaps remain real production
blockers, even if the Industry fixture passes. Initial scheduler content
must be derived from actual approved source, not an empty-array readiness
claim. The registered Node caller must still be wired to actual scoped
session, source, sole consumer, recovery and restart custody.

Disposable PG17 test evidence verifies the receipt/intent and checkpoint
atomicity, actual SQL source binding and missing coverage/role checks using
isolated fixture records; this neither qualifies a production publisher nor
opens the season.
