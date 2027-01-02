# Season 1 administrator API contract

These routes belong to the registered Seoul World API, behind the existing
approved HTTPS ingress. The base URL is deployment configuration, not the
static Pages origin or a new Cloudflare account. Do not route them to the
HOLD Worker or publish them via a new public/CORS mapping in this change.

- GET /v1/admin/season-1/status: read-only. A connected implementation
  verifies the Supabase session and the two server-pinned active administrator
  identities. Only it may return the current state (`hold`, `ready` or
  `started`). A missing authority or failed read must not be reported as
  either `ready` or `started`.
- POST /v1/admin/season-1/start: explicit administrator gesture only. A
  connected implementation verifies the same identity from the signed
  session, not a browser-supplied user ID. Require an idempotency key and the
  current server-issued readiness version. In the production activation
  transaction, recheck the exact opening receipt, runtime registration,
  writer lease and pre-start state. Return success only after readback of the
  committed start receipt. Duplicate requests for the same committed start
  return its original receipt. A changed version or pinned candidate returns
  conflict and does not change the clock. Do not modify player entry, seats,
  or Team Lobby.
- Both reserved routes currently return 503, `SEASON1_START_NOT_REGISTERED`.
  The result reveals neither identity nor World state. No handler parses
  user input, acquires a lease, or writes anything. Responses are no-store.
  Wrong methods return 405. The site must keep Start disabled for every
  non-200 response and must not automatically retry a start.

The OS route is /admin/world/launch/. The frontend can bind the read route
once an approved host is configured. No web route, successful HTTP response
or recorded decision is evidence that the season clock started.
