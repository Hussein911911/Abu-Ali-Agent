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
  key, never service_role. Defaults are the existing public bootstrap config.
  The server verifies every protected request at that project's `/auth/v1/user`;
  it never trusts a client-supplied user ID, decoded-but-unverified JWT, or auth URL.
- Optional `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`: encrypted server
  secrets. `/api/config` advertises only provider names, never their values. If no
  server key is set, an authenticated user's own key can be supplied via the
  proxy's `X-Provider-Key` header. Shared server keys take precedence.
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

## Mandatory rate limiter (fail closed)

The API requires `API_RATE_LIMITER`. There is **no in-memory public fallback**.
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
