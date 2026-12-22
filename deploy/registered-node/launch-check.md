# Season 1 panel evidence handoff (candidate)

The staging Cloudflare Worker is the HOLD host. Its health or Workers Paid
subscription is not evidence of an admitted World. The registered Node image
is a separate runtime. A deployment must supply its immutable configuration
and seed/artifacts, scoped PostgreSQL credentials, and a working database lease.
Its writable state stays in PostgreSQL, never the container filesystem.

This branch adds an explicitly invoked `--publish-launch-check` action to the
registered image, against the RPC in econmind-os draft PR #153. The image
records its source revision at build. On a separately authorized rollout, supply
`WORLD_LAUNCH_PRODUCTION_PROJECT_REF` (must match the registered runtime's
issuer) and `WORLD_LAUNCH_SUPABASE_SERVER_KEY` through the server secret store.
Never put the latter in an image or browser bundle. Do not enable it in the
existing Cloudflare HOLD workers. Retain the sanitized structured evidence log,
whose digest identifies the exact report in the panel.

The one-shot action starts the registered HTTP assembly only for the probe,
verifies the configured database and the active registered execution scope
(including admitted seed, model, registration/revocation and current lease),
publishes the scoped observed result, and closes the assembly. The ordinary
HTTP and consumption actions do not publish this evidence. This operation
only writes the dashboard check row; it never opens entry, registers a runtime,
consumes a player command, or starts/advances the clock.

Not part of this change: provisioning a Cloudflare Container/Node host,
installing RPCs, binding secrets, admission, wiring the panel decision to a
durable clock activation operation, or executing the first-player acceptance.
Do not deploy this candidate as if those steps were finished.

## Verify the panel decision without starting the clock

After the matching, service-only OS RPC has been deployed, explicitly run the
registered node with `--verify-launch-decision <evidence-sha256> <checked-at>`
after its absolute configuration path. Use the digest from this node's retained
report and the exact server-stamped UTC timestamp shown in the panel's current
check. Deployment configuration must bind `WORLD_LAUNCH_EXPECTED_OPERATOR_ID`
to the one administrator actually authorized for this release. Never accept
that identity from the browser or from a CLI argument.

The node recomputes the candidate digest, checks current production
registration and writer lease, and reads only the approved evidence tuple.
`DECISION_VERIFIED` is a read-only receipt that an exact, unexpired decision
exists, not an admission permit or an activation receipt. Missing, invalid, or
expired evidence stays on HOLD. This command never changes player entry,
consumes a command, or starts the clock.
