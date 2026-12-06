# Health succeeds but session verification fails

A successful `/auth/v1/health` response checks service liveness, not the current user's session. `/auth/v1/user` may still return an HTTP error or encounter a transport failure. The existing AUTH_UNAVAILABLE code covered both situations and the browser hid that distinction.

This patch keeps authentication fail-closed while returning only safe metadata for auth errors: `service: "supabase"` and `upstreamStatus` (integer when received, null for no HTTP response). No URLs, JWTs, raw Supabase bodies or exception messages are returned. HTTP 429 is classified as AUTH_RATE_LIMITED with Retry-After: 60; rejected/expired tokens remain 401. HTTP 5xx continues to be an auth availability failure, now displaying the actual status in the browser.

Provider fallback previously retried shared gateway authentication failures on other AI providers. That cannot repair the shared identity gate and can multiply verification traffic. Chat/builder, tool-code and vision fallback now stop on auth/session/limiter failures, while retaining provider-specific fallback and the existing one-time session refresh.

Real workerd tests reproduce healthy liveness combined with user-verification 500 and 429 responses. Browser tests prove accurate status display and no multi-provider retry amplification. This is improved diagnosis and retry behavior, not evidence that the current production Supabase user endpoint returned any particular HTTP status. Deployment and one real request are still needed to identify the remaining live failure.
