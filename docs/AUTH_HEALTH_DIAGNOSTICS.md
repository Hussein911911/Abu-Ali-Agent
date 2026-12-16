# Supabase Auth verification and health diagnostics

## Verification contract

The gateway normalizes the configured URL with `trim().replace(/\/+$/, '')` and retains compatibility with pasted `/rest/v1`, `/auth/v1`, and `/storage/v1` suffixes. It requires an HTTPS project origin, with no embedded credentials, query or fragment. Identity and health now use the same configuration helper.

Both newer `sb_publishable_...` keys and legacy JWT anon keys are passed unchanged (except surrounding whitespace) in the `apikey` header. The user's access token, not the API key, is sent as `Authorization: Bearer <access-token>`. API keys are not decoded or treated as user sessions. Supabase verifies the token remotely at `/auth/v1/user`; no client-supplied identity, cookie, or unverified claims grant access.

Missing/malformed bearer headers return 401 `AUTH_REQUIRED`. Supabase 401/403 returns 401 `SESSION_EXPIRED`. A rejected verification request (400) returns `AUTH_REQUEST_INVALID`; a missing endpoint (404) returns `AUTH_ENDPOINT_NOT_FOUND`. Actual transport failures, timeouts, and server errors remain `AUTH_UNAVAILABLE` / `AUTH_TIMEOUT`, not fake expired-session responses. The frontend refreshes and retries exactly once for explicit gateway session errors, guarded against logout/account changes. A provider failure or auth outage does not trigger a refresh/replay.

There is no evidence that `sb_publishable_` itself caused the reported live outage: the previous gateway already sent keys using the correct header. The compatibility tests now prove both formats and exact outbound headers. Production egress, service health, or incorrect configured project/key cannot be repaired by pretending an unverified session is valid. Use health diagnostics after deployment to distinguish these cases.

## GET /api/health

Public, no-store diagnostic endpoint with a bounded 3-second request to the server-configured `/auth/v1/health`. It sends only the configured `apikey`, never a caller's bearer or cookies. It never returns URLs, keys, access tokens, raw responses or exception messages.

Fields:

- `supabaseConfigured`: exactly `Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY)`. Bootstrap fallback remains supported, so this flag can be false even if the fallback responds.
- `supabaseReachable`: true when the health check returns a successful HTTP status. It does not prove the current user's session is valid.
- `supabaseStatus`: actual HTTP status, or null if no HTTP response was received.
- `supabaseCheck`: `OK`, `AUTH_HEALTH_FAILED`, or a bounded safe configuration/transport code.
- `providers`: boolean env-presence flags for groq, gemini and openrouter, as requested. These do not test quota or model access. Inference still requires nonblank keys.
- `githubOAuthConfigured`: presence of client ID and secret; not a full OAuth/session-secret probe.
- `rateLimiterMode`: `native`, `service`, `bounded-local`, or `unavailable`. The old `bypass` mode has been removed. `rateLimiterReady` indicates a usable limiter implementation, not a distributed quota guarantee; `bounded-local` is per-isolate best effort. Existing bindings are never bypassed, and are not actively consumed by health checks.
- `ok`: auth health successful and a binding or explicit missing-binding bypass configured. Does not promise that every external feature works.

Health returns HTTP 200 for a diagnostic report even when a component is unhealthy. Inspect the fields, not just the endpoint's HTTP status. Provider availability is deliberately public on this diagnostic route at the owner's request; `/api/providers/status` and inference remain authenticated.

Suggested interpretation:

- `supabaseStatus: null`, `AUTH_UNAVAILABLE`/`AUTH_TIMEOUT`: no HTTP response; check Cloudflare egress and Supabase availability.
- HTTP 401/403 on health: check the configured project and publishable/anon key locally in the dashboard; never send the secret to chat.
- HTTP 404: check project origin/route.
- HTTP 5xx: upstream service unhealthy.
- Healthy diagnostics but session 401: use automatic refresh or sign in again; do not bypass identity verification.

No RLS, schema, connector authorization, rate-limit enforcement, or secret masking changes are made by this patch.
