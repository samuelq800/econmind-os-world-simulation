# EconMind World private Cloudflare Container staging

This is an isolated, opt-in transport rehearsal for the Workers Paid account:
one Durable Object, one private container image, the same Node base and port
as the registered node. It does not replace either existing HOLD Worker, expose
a public route, receive player traffic, require secrets or permit Internet egress.
The configuration is not included in any production deployment workflow.

The container is intentionally a probe, not a registered economy runtime.
A service-binding request to `/healthz` checks the actual container port;
`/readyz` always returns HTTP 503/HOLD, even when the port is reachable.
POST, other paths and query strings cannot reach the container. This image never
starts the clock or opens a database connection.

Local contract checks: `node --test deploy/cloudflare-container-staging/probe.test.mjs`.
An actual Cloudflare rehearsal is separate: use the paid account and the
[Cloudflare Containers prerequisites](https://developers.cloudflare.com/containers/get-started/),
review and explicitly deploy just this private staging configuration, and
verify it through a separately authorized private service binding. Do not
enable workers.dev or attach a public route to make it testable.

To move from transport rehearsal to a real privately staged registered node,
provide the immutable image and reviewed non-production artifacts for
`deploy/registered-node`, and bind only non-production credentials through
Cloudflare's secret store. Verify staging admission, exact database and
registration/lease before adding a forwarding path. Never infer admission
from this probe. Production targeting and clock activation are not part of
this configuration.
