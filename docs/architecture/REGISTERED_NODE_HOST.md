# Registered Node host candidate

This is an implementation candidate, not a production deployment certificate.
The dedicated entry is `apps/world-api/dist/registered-main.js`. It assembles
fixed source readers, the registered execution clock, one shared consumer,
bounded HTTP read/intake/recovery and derived publication. It does not install
SQL, create identity or control records, initialize a World or advance the
Clock. Default startup does not consume. Missing or revoked originals fail closed.

## Build and configuration

Use the repository-pinned Node and pnpm versions, the frozen lockfile and the
same immutable World and companion migration-catalog commits used in acceptance.

```sh
pnpm install --frozen-lockfile
pnpm --filter @econmind/core build
pnpm --filter @econmind/world-worker build
pnpm --filter @econmind/world-api build
ECONMIND_ENV=staging node apps/world-api/dist/registered-main.js /run/econmind/node.json
```

Start with `config/registered-node.example.json`. Replace every placeholder
with the existing admitted World, seed, deployment, country source hashes and
reviewed role bindings. The seed file is mounted separately, limited to 256 MiB,
checked against its exact byte SHA256, then parsed by Core. Neither its hash nor
its opening fingerprint can substitute for database admission. `contentHash`
is the opening fingerprint; it is not the seed-file hash or canonical document
hash. All country selectors must come from the actual adopted source.

Configure these secrets directly in the hosting platform, not in JSON or chat:

- `WORLD_NODE_READ_DATABASE_URL`
- `WORLD_NODE_INTAKE_DATABASE_URL`
- `WORLD_NODE_SOURCE_DATABASE_URL`
- `WORLD_NODE_WORKER_DATABASE_URL`
- `WORLD_NODE_PUBLICATION_DATABASE_URL`

The five bindings require distinct least-privilege login principals. TLS
certificate verification is mandatory; URL `ssl*` overrides are rejected.
Each pool is bounded to two connections. Initial provisioning, role membership
and production publication remain separate reviewed operations. No credentials
or memberships are created by this service.

The reader's explicit actor-registry scope must match this World. Existing
Supabase subjects are mapped to explicitly registered World actor identities;
there is no UUID-derived actor fallback. Seat/capability authorization remains
independently required for each command.

## Startup and operation

HTTP preparation validates the fixed sources before listening. The formal
shared issuer requires an actual current `MANUAL_FINITE` execution registration,
matching World/seed/admission/worker, bounded validity and revocation checks.
Its current simulation time comes from that registration, not wall time or an
operator-provided callback. Transactions hold and recheck the control record.

For a PREOPEN HTTP host, explicitly append `--preopen-http` after the
absolute configuration path. This mutually exclusive action never invokes the
consumer, publication, renewal, or clock paths. It continuously closes new
Office command intake using the existing definitive source-unavailable
rejection; original receipt recovery and the ordinary read/health paths retain
their existing authorization. It rejects enabled lobby or country-navigation
configuration. This action does **not** create an execution registration,
first lease, continuous host binding, or start permission. All actual startup
admission and service prerequisites still apply. The existing health recovery
label reflects a closed intake, not a successful launch. Never enable it with
an example configuration or use its health response as admission evidence.

Default process startup leaves the consumer unstarted. A separately controlled
server integration may call the returned service's `consumer.consumeOnce()` for
one finite step. Formal consumers remain `PREPARED` between such steps and
recheck the real execution registration on every call. `startPreparation()` is
a local/CI activation API and is deliberately rejected by formal consumers;
do not invoke it to start a registered host. There is no public HTTP
administrative execution endpoint. These methods retain
the same FIFO consumer and writer lease. Process-level uniqueness supplements,
and does not replace, database writer fencing.

An operator may explicitly append `--consume N` to the registered entry for one
finite batch of 1–1000 steps on that same consumer. It stops at an idle queue or
the requested limit; it never starts a background polling loop. Each step still
requires the current `MANUAL_FINITE` registration and lease. BLOCKED, FAILED,
unknown outcomes and unavailable derived publication stop the host through its
existing graceful shutdown. Resolve the original FINAL/derived publication
before restarting; this option never submits a replacement command. Ordinary
HTTP startup, source publication and Clock remain separate operations.

`--consume-while-serving N` explicitly selects the same finite batch and FIFO
for a host that should keep serving light reads if settlement needs recovery.
It does not run after idle or exhaustion and does not restart itself. The same
HTTP service and bounded reader pool remain available during the batch; between
completed steps the consumer yields to ready I/O without sleeping. On BLOCKED,
FAILED, an unknown outcome, or an unconfirmed derived publication, this mode
stops consumption, reports recovery required, and refuses new submissions at
`POST /v1/office-command`. It does not cancel submissions already dispatched.
Authorized original receipt recovery, HTTP probes, and available reads remain
on their existing routes and authorization. In this degraded mode health reports
`postwarSharedConsumer.commandIntake: RECOVERY_REQUIRED`; shutdown exits
unsuccessfully so the failure is not lost. Recover the original against its
receipt before restarting through the approved operator procedure. Do not use a
process restart as an automatic retry, or configure two host writers.

SIGINT/SIGTERM stop HTTP acceptance, drain requests and the shared consumer, and
close owned pools. An unknown COMMIT outcome must be resolved through the
original command's permanent receipt. Never replay a fresh economic command
just because its derived-page publication failed; use derived publication retry.

## Release and recovery requirements

Before production: approve the exact candidate SQL/role package in the companion
repository, rehearse it on a disposable clone with the existing Supabase
Auth/mail/Realtime/Storage/cron configuration, record actual actor/control/source
bindings, and run current-version native and browser acceptance. A successful
build, startup, protocol fixture or historical green CI is insufficient.

Retain the prior deploy artifact, immutable source pins, migration catalog and
database checkpoint. Stop intake and drain before replacing the process. Roll
back application artifacts only after checking compatibility with committed
events; use append-only control/identity revocation when required. Never reset a
World, delete authoritative history or run an automatic down migration.

The entry assembles Finance, Social, Treasury FX and Captain. Optional fixed
`install: { "centralBankOmo": true, "trade": true }` configuration also installs
Central Bank OMO and narrow Treasury-GCU Trade borrowers on that same consumer.
Omitting this object leaves these two families uninstalled. Installation grants
no source or command authority: the existing admitted securities, quotations,
trade originals, three-party approvals and exact role bindings are still
required. No security, quote, route, mandate or opening balance is synthesized.
The Central Bank country set is the explicit `countries` list, with no default
country fallback. Automatic Trade shipment/delivery uses the same global FIFO;
it is not a user-submit command family or a second consumer.

Industry installation and actual browser/real-database operation chains remain
separate acceptance requirements. Protocol routing tests or isolated Core/SQL
tests do not establish that every office operation is connected.

### Industry task publication

When `install.industry` is enabled, the host also requires
`WORLD_NODE_INDUSTRY_PUBLICATION_DATABASE_URL`, configured directly in the
platform secret store. It must use a distinct, reviewed Industry publisher
principal; the host does not create credentials, grant membership, or reuse the
read/worker/current-projection publisher principal. Its pool has the same TLS
verification, two-connection maximum, timeouts and joined shutdown as the other
pools. Without Industry installation the binding is neither read nor opened.

`publishDueIndustryWork({countryId, facilityId, runId})` is an explicit finite
server operation on the issued shared connection. It derives work from the
actual committed schedule, current employees, existing bookings and registered
server clock, then queues one canonical automatic command. It recovers an
existing publication first. It does not start Clock, start a consumer loop or
turn a schedule into completed work. The same FIFO consumer and atomic cutoff
execute the queued command. Deployment still requires the selected SQL, role
enrollment review and actual source publication; a configured URL is not proof
of readiness.

`publishIndustryDueWage({countryId, facilityId, runId})` uses the same separate
Industry publisher binding for an explicit finite task based on actual committed
WORK. It accepts no amount, actor override or caller clock. Wage settlement uses
the shared FIFO and fixed current-source cutoff; scheduling a wage task does not
prove payment or production. Existing publication/FINAL recovery precedes new
issuance. These task issuers are server methods, not browser command families.

### First-day Industry utility installation

`install.industryUtilities: true` explicitly selects the adopted first-day
POWER, WATER and internal LOGISTICS connections and requires `install.industry:
true`. Existing configurations that omit the flag keep their previous behavior.
The example selects all office families; its placeholder pins must still be
replaced with the actual reviewed bindings. Enabling a flag does not install
SQL, register originals, grant roles, publish service orders or start consumption.
Only existing admitted, country-scoped sources and actually recorded labour,
payment and resource movements may produce a delivery. The source adapter takes
its opening calendar from the immutable opening evidence, never the server's
wall clock or a new user-supplied date.

### Explicit first-day water-right publication

The registered entry exposes the existing fixed publisher as a separate,
one-shot operator action. Use the actual committed RUN's country, facility and
run identifiers; the following syntax contains placeholders, not source data:

```sh
node apps/world-api/dist/registered-main.js /run/econmind/node.json \
  --publish-water-grant COUNTRY_NN FACILITY_ID EXISTING_RUN_ID
```

This requires the already reviewed Industry publisher binding, admitted utility
original, live writer/Clock registration and a committed RUN. It accepts no
quota, owner, source hash, actor or simulation-time override. The existing fixed
publisher derives the exact original regional industrial quota, same OP and
first-day period, and checks the current source, head and run before queuing.
It neither registers a missing source nor grants additional water allocation.

`QUEUED` means the original automatic command was durably published; it is not
proof of a committed water right. `FINAL` means the existing publication already
has a final receipt; inspect that receipt's outcome rather than assuming it
committed. The output preserves its original command ID and fingerprint. Actual
grant execution remains in the sole FIFO consumer and delivery still requires
actual service work, wages and power. Browser GRANT submission remains forbidden.
This action closes its service after publication and does not start consumption
or advance Clock. It cannot be combined with `--consume`.

An uncertain publication result stops without retry. Preserve the exact country,
facility and run scope and inspect the original publication/receipt; an explicit
invocation with that same scope uses the existing recovery-first publisher.
Never change the RUN or manufacture a new command ID to bypass an unknown
outcome. These entry tests do not establish native GRANT or delivery acceptance.

## Recover current pages after a committed command

If a command has a committed FINAL but derived publication failed, retain that
original command ID and explicitly rebuild its authorized current pages:

```sh
node apps/world-api/dist/registered-main.js /absolute/node-config.json \
  --recover-publication ORIGINAL_COMMITTED_COMMAND_ID
```

This uses the existing receipt-bound `retryDerivedPublication` service. It
verifies the immutable command and COMMITTED receipt, then rechecks current
registered country scope, source, head and the separate restricted publisher.
It does not enqueue, consume or resend a command, initialize a World, advance
Clock, or change authoritative financial/inventory records. Publication may be
partly completed when an error occurs; retry the same original ID after fixing
the cause. `UNAVAILABLE` exits unsuccessfully and is not a completed readback.
The action cannot be combined with consumption or water-grant publication and
drains its service on completion. Ordinary FINAL recovery remains read-only.

### Same-origin player seat

An authenticated Companion page can mount the shipped country office iframe
under its own HTTPS origin. The parent reads `POST /v1/current-seat` with the
ordinary player's website session and offers only its active office bindings.
The iframe exposes `EconMindPlayerSeat.bind` when its country runtime loads.
The parent supplies its live SDK auth provider, that seat receipt, the selected
country and office, and the configured deployment reference. Credentials stay
in the SDK and the authenticated requests. The iframe URL contains only the
public country and office selection. The same HTTPS origin must route World
read, intake and recovery paths to the registered execution host. World rechecks
the player's seat and reads the authorized current page before displaying it.

The Finance drawer keeps the most recent confirmed Treasury FX request in the
current tab's session storage. The recovery endpoint requires its exact original
intent, including the account and quote references and local amount. Storage is
partitioned by authenticated subject, World, admitted source and office seat.
It contains no password, bearer, server balance or receipt. After signing back
in to the same seat in the same tab, choose **查询上次换汇回执**. This only recovers
through the authenticated server endpoint. Closing the tab or clearing site
data can remove the saved request. Cross-device recovery requires the original
request. Browsers with storage disabled retain manual recovery.

## Linux container

Run these commands from the matching World checkout. Set `WORLD_SHA` and
`COMPANION_SHA` to the two full commits from the paired release record.
Check the companion migration checkout against `COMPANION_SHA` separately.
The image label records the expected catalog. It cannot attest the target database.

```bash
set -o pipefail
image="econmind-registered:$WORLD_SHA"
deploy/registered-node/context.sh "$WORLD_SHA" |
  docker build -f deploy/registered-node/Dockerfile \
    --build-arg WORLD_REVISION="$WORLD_SHA" \
    --build-arg COMPANION_REVISION="$COMPANION_SHA" -t "$image" -
docker image inspect --format '{{.Id}} {{.Config.User}} {{json .Config.Labels}}' "$image"
docker run --rm --read-only --network none --entrypoint node "$image" \
  --input-type=module -e "import {loadPostwarSourceContext} from './apps/world-worker/dist/preparation/postwar-source-context.js'; const c = await loadPostwarSourceContext(process.cwd()); console.log(c.loaded.validatedFiles.length, Object.keys(c.loaded.inputs.source.datasets).length)"
```

The offline source check currently verifies 93 pinned files including 34
selected datasets. The build context comes from the named Git commit and
includes only the three services' compilation inputs, workspace manifests
and the reviewed source files in [the inventory](../../deploy/registered-node/sources.txt).
The Dockerfile pins the Linux Node base by digest and installs production
dependencies from the same frozen lock used for compilation.

Start with [the configuration template](../../config/registered-node.example.json).
For an isolated rehearsal set its issuer, JWKS, project, origins, country,
World, role and immutable source pins to that environment's actual values.
Mount the completed configuration as `/run/econmind/node.json` together with
the separately admitted seed and any selected rent artifacts, read-only and
readable by the image's `node` user. Bind `ECONMIND_ENV` and the scoped
database URLs listed above through the host's secret store. Industry also
requires its independent publication principal. If needed, mount the
verified private CA and set `NODE_EXTRA_CA_CERTS` to its file path.
For the Season 1 lobby use both explicit flags `WORLD_LOBBY_API_ENABLED`
and `WORLD_LOBBY_COUNTRY_NAVIGATION_ENABLED` with the matching
`WORLD_LOBBY_SUPABASE_PROJECT_REF`, `WORLD_LOBBY_SUPABASE_URL` and
`WORLD_LOBBY_SUPABASE_PUBLISHABLE_KEY`. Apply the paired migration and
verify member RPC access before enabling navigation.

For a rehearsal on a trusted host, set `CONFIG_DIR` to the absolute path
of the mounted files and `RUNTIME_ENV_FILE` to a separate private file
injected by the secret store. This example uses configured port 4101.

```bash
docker run -d --name world-registered --read-only --cap-drop ALL \
  --security-opt no-new-privileges --stop-timeout 45 \
  --mount "type=bind,src=$CONFIG_DIR,dst=/run/econmind,readonly" \
  --env-file "$RUNTIME_ENV_FILE" -p 127.0.0.1:4101:4101 "$image"
curl --fail --silent --show-error http://127.0.0.1:4101/healthz
curl --fail --silent --show-error http://127.0.0.1:4101/readyz
```

Use the default command for the HTTP replica. Keep the probe and host
port private behind the existing TLS gateway. Check the listening event
for the expected World and `consumerStarted: false`, `clockStarted: false`.
The readiness endpoint can succeed before a player's seat and database
operation have been verified. Exercise ordinary login, country, seat,
command and original FINAL recovery in the isolated environment. Prove
one durable settlement across restart before granting traffic. A separate
reviewed finite consumer is required to settle commands.

Record the immutable image ID or registry digest, both revisions, admitted
source pins and secret **binding names** in the private release record.
Keep the prior image, configuration and paired database checkpoint. To
replace the process, stop ingress and use `docker stop --time 45
world-registered` to deliver SIGTERM directly to Node. Inspect its exit
status and logs for drain or shutdown failure. Resolve uncertain commits
by their original receipt. Restore the previous image digest and matching
config only after verifying their compatibility with the current catalog
and committed events, then repeat readiness and authorized readback
before reopening the gateway.

For an isolated Office connection image check, dispatch from World `main`
with the full `world_revision` and `companion_revision` in the reviewed
[`ci-pair.txt`](../../deploy/registered-node/ci-pair.txt). Its third field is
the companion commit’s `supabase/migrations` Git tree. Review a new line in
place of the current one for each subsequent pair. The workflow revision may
be newer than the selected World source. PR checks exercise the PR head
against the catalog pin and do not qualify the selected pair for release.

The workflow logs the image ID and export checksum without uploading the
image or plan. For transfer use a separately authorized build and private
retention path. Check both revision labels and the retained bytes before use.
Mount configuration and secrets separately. Loading an image does not
activate the service or season.
