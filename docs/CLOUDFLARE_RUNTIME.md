# Cloudflare-owned runtime configuration

## Deployment variables

Set these on the same Cloudflare Pages project and environment as the deployed URL, then redeploy:

- `SUPABASE_URL`: HTTPS project origin, no `/rest/v1` needed.
- `SUPABASE_ANON_KEY`: current publishable (`sb_publishable_...`) or legacy anon JWT key, never service_role.
- `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `NVIDIA_API_KEY`: encrypted inference keys. At least one is required for AI.
- Optional GitHub OAuth: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `SESSION_SECRET`, with the exact production callback `/api/github/callback`.
- `API_RATE_LIMITER` native/service binding when provisioned; otherwise the bounded per-isolate limiter enforces local quotas. The old `ALLOW_MISSING_API_RATE_LIMITER` flag is ignored. See `docs/api-rate-limiting.md` for limits and distributed-enforcement caveats.

No migration or database permission change is required for this patch.

## Why old settings could win

Previously bootstrap copied public Supabase configuration into the mutable account settings object. `sbConfig()` then read that settings object for every login, refresh, database and storage operation. Loading another account partition or syncing old account settings could replace the copied values. The gateway and browser could therefore use different project/key configurations.

## New authority boundary

1. Public deployments load `/api/config` with no-store semantics. They do not silently fall back to `config.json` or saved browser settings.
2. `/api/config` returns public Supabase configuration from current Pages env only. The gateway no longer falls back to the bundled historical project/key when env is absent.
3. `runtime.serverSupabase` is ephemeral and frozen, independent of settings, localStorage and account partitions. Only the public project URL and public key enter it. Private Supabase keys are withheld.
4. `sbConfig()` uses this deployment configuration in public mode for login, refresh, sync, REST and storage. Account settings cannot override it. Local development retains existing BYOK/custom Supabase settings behavior.
5. Settings displays the effective deployment values read-only and persists only the email field for public deployments. Sign-in/sign-up reload server configuration, allowing retry after transient bootstrap failure or a changed deployment.
6. AI chat/builder/vision still go directly to the authenticated same-origin gateway, where current env keys are resolved for every request. Optional explicit personal provider overrides remain supported for the original providers; NVIDIA NIM is server-only and ignores browser key overrides. No secret provider keys are included in bootstrap responses.
7. GitHub OAuth remains server-owned and connectors retain their independent scoped authorization. Pollinations standalone image generation remains its existing separate service; the Groq/Gemini/OpenRouter keys do not grant Pollinations credits.

`/api/health` is the diagnostic source for deployed env presence and Supabase reachability. If required env values are absent, setup now fails explicitly instead of quietly using an obsolete bundled public key. This does not repair an actually invalid/revoked key or an upstream network outage.

## Verification

Regression tests cover stale device/account settings, account logout, read-only effective configuration display, withheld secret keys and explicit runtime reload. Existing provider, security, smoke, migration and schema suites remain in use. Wrangler compiles the Pages Functions without changing bindings or deploying resources.

## NVIDIA NIM

Set `NVIDIA_API_KEY` as a **Production Pages secret** and redeploy. Never put it
in public/config.json, Wrangler plaintext vars, browser settings, or a build-time
VITE variable. `/api/providers/status` returns only the boolean `nvidia` presence
flag after authentication. The key is read from runtime env per request and used
only for `Authorization: Bearer …` at the fixed
`https://integrate.api.nvidia.com/v1` upstream. NVIDIA supports authenticated
`GET /api/ai/nvidia/models` and `POST /api/ai/nvidia/chat/completions`; arbitrary
paths, redirects, anonymous calls and client key overrides are not allowed.
JSON/SSE errors and payloads pass through existing secret scrubbing. Existing
auth, limiter enforcement/bypass policy and output caps remain unchanged.

When configured, the model picker exposes three curated text presets:
- `deepseek-ai/deepseek-r1`: deep reasoning / planning.
- `qwen/qwen2.5-coder-32b-instruct`: code generation.
- `nvidia/llama-3.1-nemotron-70b-instruct`: general text.

Availability/entitlements can vary by NVIDIA account; presets are not a claim of
live verification. Models can be refreshed or custom IDs supplied in the picker.
Auto chat remains Groq-first; code retains Gemini first, then NIM Qwen,
OpenRouter, Groq. Explicit deep-reasoning requests (e.g. “reason carefully”,
“step by step”, “تفكير عميق”) prefer NIM R1, then existing providers. Internal
Groq tool-selection planning is unchanged. Nonconfigured NIM is omitted from
Auto chains and selectors. Runtime metadata is ephemeral and resets on logout.
NIM is text-only here: existing vision and image generation routes are untouched.
Reasoning-only SSE deltas are not displayed as answer text; an empty final answer
fails into existing fallback. Fallback stops after answer text or shared auth
failure, avoiding duplicate answers and repeated auth requests.

Validation: `npm run test:nvidia` (gateway security), `npm run test:providers`
(routing/streaming), `npm run test:workerd` (real Pages-compatible runtime),
and optional `node scripts/nvidia-browser.mjs` after build and installation of
`playwright-core @sparticuz/chromium` with `--no-save --package-lock=false`.
Browser scenarios cover 360/390/430/1440px. Provider HTTP is mocked; actual NIM
permissions, latency and model availability require a configured production key.
No database migration or connector approval changes are needed.
