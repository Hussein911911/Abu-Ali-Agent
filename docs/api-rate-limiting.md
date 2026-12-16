# API rate limiting

All `/api/*` requests except `/api/health` are limited before route work by a SHA-256 hash of Cloudflare's `CF-Connecting-IP`. Authenticated routes additionally limit the verified Supabase user ID, so changing IP does not reset a user's quota. Never trust a client-supplied user ID or forwarded-IP header. Hash inputs are scoped by tier and identity type and salted using SESSION_SECRET (or an isolate-random salt when absent). Raw IPs and credentials are not stored or returned by the limiter.

## No binding: bounded local protection

Pages works without provisioning additional infrastructure. `rateLimiterMode: bounded-local` uses fixed 60-second windows per isolate:

| Tier | IP requests | Verified-user requests |
| --- | ---: | ---: |
| AI chat/completion and image generation | 30 | 12 |
| GET/read and connector request inspection | 180 | 90 |
| Connector mutations | 60 | 20 |
| Other API requests | 120 | 60 |

Both applicable checks must pass. Rejected downstream requests may still consume an earlier check. At most 5,000 hashed counters are retained per isolate, expired entries are swept, and a full map rejects new identities instead of evicting active quotas. Health is exempt; config is not exempt. The legacy ALLOW_MISSING_API_RATE_LIMITER flag has no effect.

**This is best-effort abuse protection, not a globally coordinated quota or billing cap.** Cold starts, multiple isolates and deployments reset or multiply available quotas. Shared-IP users share the IP cap. For strict aggregate budgets, provision a coordinated store/service and provider spending caps. No persistent distributed store is silently emulated.

## Existing bindings

An `API_RATE_LIMITER` exposing native `limit({key})` or service `fetch()` is authoritative. Existing configured binding quotas apply instead of the table above; identity/tier keys remain separate. AI verified-user requests consume three binding tokens, other checks one. The optional Worker example has its own configured 20/minute quota. See `wrangler.binding.example.jsonc` and `workers/rate-limiter/`. Binding exceptions, invalid responses, or service timeouts fail closed with LIMITER_UNAVAILABLE; there is no silent downgrade to local limits. Service requests time out after three seconds. No new Worker or binding is required for bounded-local mode.

## Responses and chat

Quota exhaustion returns HTTP 429, a safe JSON error with code RATE_LIMITED and retryAfter seconds, plus standard Retry-After. Local retry time reflects the fixed window; existing bindings conservatively return 60 seconds. Chat displays a concise Iraqi Arabic retry message using Retry-After. Gateway quota rejection stops Auto fallback (which would otherwise spend more quota); an upstream provider 429 remains eligible for existing provider fallback rules.

## Verification

Run `npm run test:api-rate-limiter`, `npm run test:security`, `npm run test:providers`, `npm run test:workerd`, `npm run typecheck`, and `npm run build`. `node scripts/workspaces-browser.mjs` covers 360/390/430px modes including a 37-second quota message, one gateway attempt and no horizontal overflow. Broad media and connector fixtures use accepting mock bindings so unrelated integration cases do not exhaust real local quotas. Quota tests use fake clocks and rejecting bindings, never live provider traffic. Production `/api/health` reports the active limiter mode without exposing keys, subjects or counters.

Authentication, workspace authorization, HMAC approvals and atomic single-use JTI execution remain independent mandatory gates. Rate limiting never authorizes a write.
