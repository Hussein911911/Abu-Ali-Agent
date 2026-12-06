# Confirmed Workers transport failure behind AUTH_UNAVAILABLE

## Reproduction

The gateway's shared `upstream()` passed `redirect: 'error'` to every outbound fetch (Supabase health/user verification, AI inference and GitHub OAuth/API). The deployment's compatibility configuration does not opt into `fetch_redirect_error`.

A local Wrangler/workerd probe returned this exception before making an outbound request:

```
TypeError: Invalid redirect value. Use "follow" or "manual". To use "error", enable the fetch_redirect_error compatibility flag.
```

The identical probe with `redirect: 'manual'` reached the allowed test host and returned HTTP 200. No production credentials were used. The old gateway caught this TypeError and mapped it to `AUTH_UNAVAILABLE`, explaining why diagnostics had `supabaseConfigured: true` and a null HTTP status despite a healthy Supabase service. Node fetch supports `error`, and previous Node tests mocked fetch, so those tests and the bundler could not detect this runtime mismatch.

## Fix and security

Use Workers-supported `redirect: 'manual'` and explicitly reject every 3xx response before consuming or forwarding it. Never follow Location and never forward a token/key to a redirected host. Rejections have bounded scope codes, e.g. `AUTH_REDIRECT_DENIED` or `PROVIDER_REDIRECT_DENIED`. Existing authentication, origin restrictions, env-only Supabase config, quota behavior, timeouts and secret scrubbing remain unchanged. No extra compatibility flag or deployment secret is needed.

## Real-runtime regression coverage

`npm run test:workerd` executes the actual gateway source inside Miniflare/workerd, with outbound service responses stubbed at the network boundary (not by replacing the Worker's fetch). This preserves native RequestInit validation. It fails against the old gateway and passes after the fix.

Coverage: actual health probe, exact auth headers, authenticated provider discovery, inference for all three providers, redirect rejection/no credential forwarding, expired sessions and anonymous denial. The npm workerd binary currently supports compatibility dates through 2026-08-06, so the test uses that supported date with no redirect-error opt-in. Production wrangler.toml is unchanged. A separate local Wrangler probe reproduced the runtime exception using the repository's configured date as well.

The fix resolves this reproduced code defect. Live health/inference still require deployment and valid configured keys; passing tests is not a claim of already-verified production inference.
