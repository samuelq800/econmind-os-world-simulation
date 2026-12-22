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
