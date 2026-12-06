# Public deployment security checklist

This hardening pass is **not a claim of an independent security audit**. Do not
open paid/shared provider access until the configuration below is in place.

## Pages Functions and environment

Deploy the repository with the root `functions/` folder enabled and Pages output
`public` (or `npm run build` / `dist`). Never copy environment files into public/.
The production browser uses `/api/ai/{provider}/...`, including model listing,
streaming chat and vision. Local `node server.js` remains a personal BYOK/static
development server; it is not a substitute for Pages Functions.

In **Cloudflare Pages → Settings → Variables and Secrets**, set:

- `SUPABASE_URL`, `SUPABASE_ANON_KEY`: the Auth project URL and **publishable/anon**
  key, never service_role. Pages runtime requires these deployment env values;
  bundled historical credentials are not a production fallback.
  The server verifies every protected request at that project's `/auth/v1/user`;
  it never trusts a client-supplied user ID, decoded-but-unverified JWT, or auth URL.
- Optional `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`: encrypted server
  secrets. Authenticated `/api/providers/status` returns only three availability
  booleans (no secrets); public `/api/config` does not advertise provider availability.
  A signed-in user's optional personal `X-Provider-Key` takes precedence; otherwise
  inference falls back to the encrypted server key. Status and inference both
  require verified Supabase identity and enforce any configured rate limiter. Availability
  means a key is configured, not that upstream quota/model access is guaranteed.
  The frontend refreshes capabilities on boot and session changes, clears them
  on logout, and offers an optional retry in Settings. Flags are never synced as keys.
  Discovery runs in the background and is never an inference prerequisite.
  Signed-in public clients send directly to the authenticated gateway; status flags
  only prioritize engines and populate Settings badges. Stale false flags, failed
  status requests, and discovery timeouts cannot lock Chat, Builder, tools or vision.
  The gateway resolves optional explicit overrides then current Pages env keys on
  every request. Missing providers return PROVIDER_NOT_CONFIGURED; automatic engine
  chains try alternatives before any tokens arrive. Upstream failures expose only
  provider name and HTTP status, not raw response bodies, headers or credentials. Standalone Images continues
  to use Pollinations and its separate optional credentials unchanged.
- For GitHub OAuth: `GITHUB_CLIENT_ID`, encrypted `GITHUB_CLIENT_SECRET`, encrypted
  `SESSION_SECRET` (at least 32 high-entropy characters generated outside chat).
  Register the exact callback URL:
  `https://abu-ali-agent.pages.dev/api/github/callback`.
  Preview deployments require their own registered OAuth callback/application.

Never paste these secrets into chat, commit them, or put them in config.json.
GitHub OAuth starts from Settings. Ten-minute encrypted state binds the callback
to the Supabase user and browser; the exchange is server-only. The resulting
GitHub token lives in an AES-GCM-encrypted, HttpOnly, Secure, SameSite cookie for
one hour, not browser storage or a redirect URL. Requests must still carry a
verified Supabase access token matching the cookie's user. Logout removes the
Supabase identity, so the cookie cannot be used without signing in as that user.
The OAuth app requests `repo`; use fine-grained connector tokens instead when
narrower repository permissions are needed.

## Temporary missing-binding exception (enabled in wrangler.toml)

`ALLOW_MISSING_API_RATE_LIMITER = "true"` is temporarily enabled in the tracked
Pages configuration. Only an **absent** binding is bypassed. Verified Supabase
identity, same-origin checks, fixed upstream routes, request limits, and response
secret scrubbing remain enforced. Existing limiter bindings still enforce quotas;
broken bindings still fail closed. Without a binding, authenticated users have no
application request quota: upstream costs and abuse exposure increase. This is
not equivalent to distributed rate limiting. Remove the variable or set it to
`"false"` and redeploy to restore the required-binding policy. Provision the
private limiter below before removing this temporary exception.

## Required rate limiter (when temporary exception is disabled)

By default the API requires `API_RATE_LIMITER`. There is **no in-memory public fallback**.
Missing/unavailable limiter → 503; denied IP or verified-user budget → 429 with
`Retry-After: 60`. User-provided `X-Forwarded-For` is never trusted. Only
Cloudflare's `CF-Connecting-IP` is used; keys are SHA-256 hashes.

For Pages, the provided private Worker adapts Cloudflare's native Rate Limiting
API to a standard Pages service binding:

1. Deploy `workers/rate-limiter` with Wrangler using your own Cloudflare login
   (`cd workers/rate-limiter && npx wrangler deploy`). It has no workers.dev or
   public preview route. Default limit: **20 requests per 60 seconds**, separately
   applied to each IP and each verified user. Choose a namespace ID unique within
   your account if `1001` is already in use.
2. In Pages settings add a **service binding** named `API_RATE_LIMITER`, targeting
   `abu-ali-api-limiter`. Redeploy. `wrangler.example.jsonc` shows the equivalent
   Pages config; it is deliberately not activated before the service exists.
3. Apply the binding and secrets to production and any preview environment that
   should be usable. An environment without them stays closed.

A directly supported `.limit()` binding also works. Cloudflare rate limiting is
approximate/per-location, not a hard global billing quota. Set provider spending
caps and Cloudflare WAF/Turnstile rules before a broad public launch; distributed
abuse across many accounts/IPs is not solved by per-user throttling alone.

The gateway accepts fixed provider hosts/routes only, rejects cross-origin
requests, limits JSON bodies to 512 KB (actual streamed byte count), imposes a
10-second body deadline and 8/30/60-second upstream deadlines, disables redirects,
and caps AI output at 4096 tokens / one candidate. Vision payloads over 512 KB
must be downscaled before submission. Upstream HTTP and SSE errors are sanitized;
no upstream error details, cookies or auth headers are forwarded to clients.

## User and database isolation

- Local rows, memory, settings, handoffs and connector bindings are partitioned by
  authenticated user ID. Switching accounts saves the outgoing partition, clears
  memory/dirty queues and restores only the incoming partition. Guest data is
  **not** implicitly adopted/uploaded. Legacy local sessions require fresh login.
- Public guest mode uses a separate empty namespace; old personal guest data is
  not automatically displayed or imported into a public user's session.
- Session changes abort/unmount chat work; sync and storage responses are checked
  against the session epoch before merging. Cross-tab login/logout reloads views.
- Supabase RLS protects projects, conversations, messages, images and the settings
  JSON containing memory/bindings/handoffs. The `20261203_public_boundaries.sql`
  migration adds restrictive ownership policies and related-parent ownership
  checks. It was applied to the existing production Auth project. Apply it to any
  replacement project after the initial schema; do not rerun an applied migration.
- Never use a service-role key in browser config. Keep Storage owner-folder RLS
  from the initial migration. Query filters are defense in depth, **not** a
  replacement for database RLS. Shared project collaboration is not implemented.
- Personal key sync defaults off. Incoming cloud settings cannot silently enable
  it or change the local Auth host. Secret stripping includes private webhook and
  deploy-hook URLs. Backups omit credential fields by default.

## Preview and UI boundaries

Generated previews remain exactly `sandbox="allow-scripts"`, without
`allow-same-origin`. Messages from previews are checked against the actual frame.
Generated code must never execute in the app document. Saved credential controls
show only the last four characters; error presentation removes known credentials,
Bearer/Basic headers and URL credentials/query parameters. Raw error objects are
not logged. Security headers disable object embedding, framing the app, referrers
and unused hardware APIs. The CSP allows inline/HTTPS scripts because srcdoc
previews inherit it; the opaque iframe sandbox, not this permissive script policy,
is the generated-code isolation boundary.

LocalStorage still contains user BYOK/connector secrets and the Supabase session.
It is not an encrypted vault or an XSS-resistant credential store. A malicious
browser extension, compromised same-origin script or someone with access to that
browser profile remains a threat. Use separate browser/OS profiles for mutually
untrusted people on a shared machine. For server-side external-connector vaulting,
add an encrypted per-user backend store before promising stronger protection.

## Verification

```
npm run smoke
npm run test:security
npm run build
npx wrangler pages functions build functions --outdir .cache/pages-functions
```

API tests mock upstreams and limiter bindings. They cover fail-closed defaults,
401/403/413/429 responses, server-key secrecy, sanitized HTTP/SSE errors, OAuth
state/cookie account binding, and public browser routing. Smoke tests cover local
account isolation and the exact preview sandbox. Real provider quotas, OAuth app
registration, production limiter service provisioning and WAF rules must be
verified separately after configuring Cloudflare. This repository session has no
Cloudflare deployment credentials, so it cannot provision those secrets/bindings.

## Temporary owner-only legacy-key migration helper

The Settings migration panel is **disabled and hidden by default**. To enable it
briefly, configure these **non-secret** Pages environment variables and redeploy:

- `OWNER_USER_ID`: the exact Supabase Auth UUID of the studio owner (find it under
  Supabase Authentication → Users). An email address or client-side setting is not
  accepted. There is no first-user/admin-by-default behavior.
- `MIGRATION_EXPORT_ENABLED=true`
- `MIGRATION_EXPORT_UNTIL`: a short-lived ISO-8601 UTC expiry you choose, e.g. a few
  hours after enabling. A missing, invalid or expired timestamp denies access.

Unless the temporary missing-binding exception above is enabled, `API_RATE_LIMITER` must be configured. The migration authorization
endpoint retains the same origin checks, verified Supabase Auth and IP/user
limits as the other API routes; **no auth/rate-limit bypass was added**. A missing
limiter keeps the panel unavailable. This helper cannot bootstrap the limiter
itself. It never reads or returns server environment secrets.

Sign in as that owner on the **original trusted browser profile**, open Settings,
and choose **Reveal & Copy .env for Cloudflare Migration**. Confirm the disclosure,
then use **Copy .env**. Values are placed in a readonly textarea, not HTML markup,
chat, project context, logs, or a saved export file. They clear after two minutes,
on hide/background, account changes or leaving Settings. Clear the clipboard
manually after pasting. Do not source/eval the output as a shell script.

Sources: the active account's in-memory settings, its RLS-protected Supabase
`settings` row (`key=app`, filtered to its verified user ID), its exact local
partition, and the known `abu-ali-studio:v1` / `:public-guest` snapshots. Other
user-ID partitions are never enumerated. A legacy snapshot explicitly attributed
to another user is skipped. Truly unowned pre-authentication browser snapshots
cannot be cryptographically attributed to a user: only proceed on your own
trusted browser, as the confirmation warns. No account-wide administrative
Supabase credential or service-role access is used. If the cloud settings fetch
fails after owner authorization, the panel clearly labels a local-only export.

Current nonempty settings take precedence, then cloud settings, then local
snapshots. Distinct conflicts are retained under `ALTERNATIVE_*` names for manual
review; do not blindly import them as active configuration. Profiles get indexed
`CONNECTOR_<TYPE>_<INDEX>_*` names. Only the server's existing provider keys and
Supabase auth configuration are consumed directly by the current backend; GitHub
PATs/repos, Telegram, webhook and other connector values are migration reference,
not automatically connected server integrations. OAuth client secrets and
`SESSION_SECRET` cannot be derived from a saved GitHub PAT and are not exported.
Neither active Auth access/refresh tokens nor OAuth cookies are included.

After verifying Cloudflare configuration, **Purge Local Legacy Keys After
Migration** asks for confirmation and removes local provider/PAT/image/connector
secrets and private capability URLs. It preserves chats, projects, notes,
bindings, public Supabase URL/anon config and the active login. It leaves other
users' partitions and cloud settings untouched, disables local key sync, and
does not initiate a cloud-settings upsert. Subsequent ordinary settings changes
can still sync stripped settings according to normal sync behavior. Reload
Settings after purging. The purge cannot wipe an existing clipboard or another
browser/backup. Previously stored cloud keys require a separate deliberate cloud
cleanup if desired; the helper does not perform it.

**Finish by setting `MIGRATION_EXPORT_ENABLED=false` (or removing it) and
redeploying.** Expiry also disables access automatically. Remove the temporary
helper code after migration if no longer needed. Tests: `npm run test:migration`
plus the existing smoke/security suites.

## Auth health diagnostics

`GET /api/health` now probes the configured Supabase `/auth/v1/health` with a
3-second timeout. It returns only safe configuration flags, upstream HTTP status,
and limiter mode/readiness. Provider presence flags on this public diagnostic
route are intentional; keys, auth URLs, response bodies and tokens are never
returned. A healthy check does not authenticate a user or verify provider quota.
See [AUTH_HEALTH_DIAGNOSTICS.md](docs/AUTH_HEALTH_DIAGNOSTICS.md) for the contract
and the bounded one-time frontend refresh behavior on session rejection.

## Cloudflare-owned browser configuration

Public deployments use ephemeral `/api/config` values for all Supabase login,
refresh, sync and storage calls. Account/device settings cannot override them.
Settings displays the effective values read-only; sign-in reloads server config.
See [CLOUDFLARE_RUNTIME.md](docs/CLOUDFLARE_RUNTIME.md). Local development retains
its existing settings-based configuration.
