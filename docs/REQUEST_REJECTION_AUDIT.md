# Gateway rejection and session audit

## Scope and evidence

Inspected `functions/api/[[path]].js`, every `public/js/**` caller and all existing suites. This investigation uses source and reproduced mock requests, not production request logs. A screenshot containing only `REQUEST_REJECTED` cannot establish which exception happened in production. No live credentials, tokens, or private account content were collected.

## Where REQUEST_REJECTED originated

There was exactly one producer: the outer catch in `onRequest` in `functions/api/[[path]].js`. No browser module generated that literal. `public/js/ai.js:apiError` parsed the server error, and `chat.js` displayed it in the message error/toast; agent/tool fallbacks could pass it through.

That catch collapsed these distinct paths into the same text:

- `bodyJSON`: wrong/missing content type/body, streamed size over 512000 bytes, JSON syntax errors, body read/cancellation errors. `Content-Length` over the limit was separately returned as `REQUEST_TOO_LARGE` before the catch.
- Payload mutation: JSON scalars/arrays were not checked before assigning token-limit fields; primitive payloads could throw TypeError. Null bypassed mutation and was sent upstream without a body.
- Identity: Supabase fetch/timeout/redirect failure, malformed successful JSON, invalid environment URL/type. An ordinary Supabase 401/403 already returned `SIGN_IN_REQUIRED`, not `REQUEST_REJECTED`.
- Limiter: thrown binding failures or malformed binding response JSON (missing bindings and explicit unavailable responses had their own catch exception).
- Provider: fetch/timeout/redirect failure or non-JSON successful response parsed by `safeProviderResponse`. Upstream non-2xx responses already returned `PROVIDER_REQUEST_FAILED` with a safe HTTP status.
- OAuth/GitHub: missing/short SESSION_SECRET, absent/invalid/encrypted/expired cookie, crypto/decode errors, invalid URL/body fields, exchange/network/JSON errors.
- Any unexpected programming/runtime exception.

Errors after a successful SSE response begins are different: the stream reader sanitizes provider events and terminates with `Provider stream ended`; these do not pass through the outer request catch.

## Confirmed defects and fixes

1. **Loss of rejection provenance (reproduced).** Auth network failure, malformed auth response, provider network failure, invalid successful provider response and malformed client JSON all produced the misleading generic error. They now have bounded, static codes with correct HTTP statuses. Raw exceptions/URLs/upstream bodies are never returned or logged. Unknown exceptions return `INTERNAL_GATEWAY_ERROR`, not a claim that the user's credentials/payload were rejected.
2. **Concurrent refresh race (reproduced).** Several consumers (status, agent, tools) could refresh the same rotating refresh token concurrently. Refresh is now single-flight within a session epoch. Successful refreshes are shared; transient auth 5xx failures no longer erase the session. Definitive 400/401/403 refresh failures still expire the session. Epoch guards prevent late refresh results crossing logout/account changes. Expiry accepts milliseconds and Supabase seconds.
3. **Protocol validation compatibility (reproduced).** Bearer scheme and JSON media-type comparisons were case-sensitive. They are now case-insensitive; additional Bearer whitespace is normalized. All access tokens are still verified by the configured Supabase `/auth/v1/user`, never by trusting decoded claims or user IDs.
4. **Payload validation (reproduced).** Null/scalar/array JSON now fails explicitly as `INVALID_PAYLOAD` instead of crashing or silently sending no body. Object payloads used by chat, builder, planning, connector planning, patches and vision remain accepted. Byte limit (512000), time limit, fixed routes and output-token caps remain enforced; provider-specific message/content schemas remain upstream-validated rather than imposing a narrower incompatible local schema.

## Session/cookie contract

AI requests send the Supabase **access token** in `Authorization: Bearer ...`. A supplied personal provider key goes only in `X-Provider-Key`; server env keys never enter the browser. AI routes do not require an OAuth cookie or SESSION_SECRET. GitHub routes separately require their encrypted HttpOnly cookie bound to the same verified Supabase user. Cookies alone cannot authorize AI. The server auth project is pinned to its configuration, not a browser-selected URL. Auth project mismatch still correctly rejects; it is not bypassed.

## Current error contract

- 400: `INVALID_CONTENT_TYPE`, `INVALID_JSON`, `INVALID_PAYLOAD`, existing invalid-route codes.
- 401: `SIGN_IN_REQUIRED` after missing/invalid/expired access token.
- 408: `REQUEST_BODY_TIMEOUT`.
- 413: `REQUEST_TOO_LARGE` for header or streamed byte cap.
- 429: existing quota error and Retry-After behavior.
- 502: `AUTH_INVALID_RESPONSE`, `PROVIDER_INVALID_RESPONSE`, sanitized upstream HTTP failures.
- 503: `AUTH_NOT_CONFIGURED`, `AUTH_UNAVAILABLE`, `AUTH_TIMEOUT`, `PROVIDER_UNAVAILABLE`, `PROVIDER_TIMEOUT`, existing limiter/configuration failures, or `INTERNAL_GATEWAY_ERROR` as a final safe fallback.

The browser displays friendly descriptions plus the safe code. It does not replace these failures with a request to add a local key or refresh Settings.

## Security and deployment

No RLS/schema/connector permissions were changed. Origin checks, route pinning, size/token limits, limiter enforcement and the explicit temporary missing-binding opt-in remain intact. Missing OAuth cookies remain fail-closed. Deploy and reproduce once if the production failure persists: the safe code now identifies the stage without asking for a token, cookie, secret or private request body. The exact original live exception remains unproven without that evidence.
