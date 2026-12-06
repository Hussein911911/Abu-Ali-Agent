# Cloudflare-owned runtime configuration

## Deployment variables

Set these on the same Cloudflare Pages project and environment as the deployed URL, then redeploy:

- `SUPABASE_URL`: HTTPS project origin, no `/rest/v1` needed.
- `SUPABASE_ANON_KEY`: current publishable (`sb_publishable_...`) or legacy anon JWT key, never service_role.
- `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`: encrypted inference keys. At least one is required for AI.
- Optional GitHub OAuth: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`, with the exact production callback `/api/github/callback`.
- `API_RATE_LIMITER` service binding, or the existing explicitly enabled temporary `ALLOW_MISSING_API_RATE_LIMITER="true"` setting.

No migration or database permission change is required for this patch.

## Why old settings could win

Previously bootstrap copied public Supabase configuration into the mutable account settings object. `sbConfig()` then read that settings object for every login, refresh, database and storage operation. Loading another account partition or syncing old account settings could replace the copied values. The gateway and browser could therefore use different project/key configurations.

## New authority boundary

1. Public deployments load `/api/config` with no-store semantics. They do not silently fall back to `config.json` or saved browser settings.
2. `/api/config` returns public Supabase configuration from current Pages env only. The gateway no longer falls back to the bundled historical project/key when env is absent.
3. `runtime.serverSupabase` is ephemeral and frozen, independent of settings, localStorage and account partitions. Only the public project URL and public key enter it. Private Supabase keys are withheld.
4. `sbConfig()` uses this deployment configuration in public mode for login, refresh, sync, REST and storage. Account settings cannot override it. Local development retains existing BYOK/custom Supabase settings behavior.
5. Settings displays the effective deployment values read-only and persists only the email field for public deployments. Sign-in/sign-up reload server configuration, allowing retry after transient bootstrap failure or a changed deployment.
6. AI chat/builder/vision still go directly to the authenticated same-origin gateway, where current env keys are resolved for every request. Optional explicit personal provider overrides remain supported. No secret provider keys are included in bootstrap responses.
7. GitHub OAuth remains server-owned and connectors retain their independent scoped authorization. Pollinations standalone image generation remains its existing separate service; the Groq/Gemini/OpenRouter keys do not grant Pollinations credits.

`/api/health` is the diagnostic source for deployed env presence and Supabase reachability. If required env values are absent, setup now fails explicitly instead of quietly using an obsolete bundled public key. This does not repair an actually invalid/revoked key or an upstream network outage.

## Verification

Regression tests cover stale device/account settings, account logout, read-only effective configuration display, withheld secret keys and explicit runtime reload. Existing provider, security, smoke, migration and schema suites remain in use. Wrangler compiles the Pages Functions without changing bindings or deploying resources.
