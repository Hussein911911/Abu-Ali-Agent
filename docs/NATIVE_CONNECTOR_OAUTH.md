# Native workspace connectors

## Deployment configuration

Cloudflare Pages build command: `npm run build`; output directory: `dist` (also set in wrangler.toml). Node >=18. Production credentials must be configured in the Pages environment, never the browser or repository:

- SUPABASE_OAUTH_CLIENT_ID / SUPABASE_OAUTH_CLIENT_SECRET (Supabase Management OAuth application, not the Studio authentication project's public key)
- GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET (GitHub OAuth application)
- SESSION_SECRET: random secret of at least 32 characters; rotating it invalidates encrypted connector sessions.

Register these **exact** production callback URLs with the respective applications:

- https://abu-ali-agent.pages.dev/api/connectors/supabase/callback
- https://abu-ali-agent.pages.dev/api/connectors/github/callback

Preview domains need their own registered callbacks/credentials. Keep the existing SUPABASE_URL and SUPABASE_ANON_KEY for Studio sign-in unchanged. Missing configuration produces structured CONNECTOR_OAUTH_NOT_CONFIGURED responses, not a broken dashboard redirect.

## Flow and limits

Authenticated POST authorize creates a short-lived, encrypted launch ticket. The popup GET uses secure random state and S256 PKCE; the callback exchanges the code server-side. Management access/refresh tokens live only in authenticated-encrypted HttpOnly Secure SameSite=Lax cookies bound to the Studio user. This avoids a database migration but is a **browser session**, not cross-device persistent connector storage. Sessions expire after seven days, refresh when supported, and reject oversized token payloads rather than falling back to client storage. There is no separate distributed nonce store; consumed browser state cookies and the provider's single-use authorization code protect callback replay.

Only public project URL and anon/publishable key enter the existing scoped Supabase profile. Management tokens never enter the profile/store. GitHub tools proxy server-side and are restricted to explicitly selected repositories (last twelve per browser session). Switching selections does not silently retarget existing conversation profiles. Existing confirmation prompts still guard writes. Selecting a connector never changes the Studio authentication project.

Disconnect clears connector session cookies and removes local OAuth profiles/bindings; it does not delete provider resources or revoke a provider-side grant. Provider account settings can revoke the grant. OAuth access scopes remain subject to the applications' provider configuration. Existing manual connector profiles remain available.

## Validation

`npm run build`, `npm run typecheck`, `npm run test:oauth`, `npm run test:oauth-ui`, and existing security/providers/migration/schema/workerd/smoke suites. OAuth tests mock network responses; UI tests execute the built React bundle in jsdom. Workerd health checks verify the gateway runtime, not a live account login/inference.

No production deployment or live provider consent was performed for this change. Verify callbacks with real accounts after configuring environment variables, including popup blocked/cancelled, org/project and private repo selection, switching, disconnect, and Studio account changes. Responsive CSS covers 360–430px and desktop; real Chromium visual validation was blocked in this sandbox by missing libnspr4.so. Do not interpret DOM tests as a completed device screenshot audit.

`npm audit --omit=dev` reports zero vulnerabilities. Full audit reports four high findings in existing Miniflare test tooling and its transitive dependencies; npm suggests a major downgrade, which was not applied blindly.

## GitHub redirect URI verification and troubleshooting

On `https://abu-ali-agent.pages.dev`, both the authorize query and token exchange
send this exact decoded `redirect_uri` (no trailing slash):

```text
https://abu-ali-agent.pages.dev/api/connectors/github/callback
```

The authorize query encodes it as:

```text
redirect_uri=https%3A%2F%2Fabu-ali-agent.pages.dev%2Fapi%2Fconnectors%2Fgithub%2Fcallback
```

Construction uses `new URL('/api/connectors/github/callback', new URL(request.url).origin).href`.
No environment override, forwarded-host header or caller-provided redirect is used.
Preview/custom domains intentionally generate their own origin and need a separately
registered callback; use the production domain when testing the production OAuth App.

The Settings GitHub button now opens the same native connector popup as the toolbar.
`POST /api/github/start` is a compatibility alias for the native authorize handler;
it no longer initiates the old `/api/github/callback` flow. The old callback handler
is retained only for already in-flight historical requests, not new authorizations.

If GitHub still says the redirect URI is not associated with the application, check
that the `client_id` in the GitHub authorization URL belongs to the **same OAuth App**
whose callback you configured. Production `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`
must come from that app, not an older app or a GitHub App registration. After changing
Cloudflare Production environment variables, redeploy Production, close any old popup,
and start a fresh login on the production domain. Never share the client secret or
an authorization code. Local tests verify URL construction and exchange consistency;
they do not prove the deployed environment has the intended app credentials.
