# Auto task routing and provider failover

Auto inference preferences (filtered/reordered by ephemeral server capabilities or
existing personal overrides):

| Task | Order |
| --- | --- |
| Daily chat | Groq llama-3.3-70b-versatile → Gemini → OpenRouter → NIM general |
| Code / repo diffs | NIM qwen/qwen2.5-coder-32b-instruct → Gemini → OpenRouter → Groq |
| Deep reasoning / architecture / planning | NIM deepseek-ai/deepseek-r1 → Gemini → OpenRouter → Groq |
| Files / long text (24k characters+) | Gemini → Groq → OpenRouter |
| Image understanding | Gemini → Groq vision → OpenRouter vision |

`classifyTask` selects inference kind without granting tools/connector authority.
Code and explicit kinds win over automatic classification; latest user repo/diff
and reasoning cues specialize Chat. Existing multimodal image analysis remains a
separate vision tool; actual image *generation* remains on the existing image API,
not a text-provider fallback. File attachments are still normalized to supported
text, not arbitrary binary uploaded to incompatible providers. Existing context
budgets/payload limits remain; this change does not promise unlimited context.

Status flags remain display/ordering metadata, never authorization. When status is
missing/stale, the gateway can evaluate remaining eligible server routes; NIM still
requires its authenticated server capability. No automatic selection of unsupported
vision-only NIM models. Model presets are curated; live model entitlement is not
claimed by these mock-based tests.

Auto streams try each eligible provider at most once before any text is delivered.
Retryable failures include upstream 429/500/502/503/504, timeout/network, unavailable
provider/model, and provider-specific authorization. Gateway auth/session/shared
limiter errors and invalid payloads stop immediately. Known upstream status is
retained internally for classification, not shown as raw error details. User stop,
session changes, or any already-delivered token prevent retry to avoid duplicating
text or code. Empty answers also fail rather than producing a false success.
Manual provider selection stays single-provider. Final Auto failures are presented
as a short safe retry message; shared auth diagnostics remain actionable.

Patch/fix tool code uses the same NIM-first preference. Each code attempt has a
20-second budget inside its 95-second overall tool budget. Vision gets 40 seconds
per candidate inside 125 seconds overall, allowing the next provider to run after
a timeout instead of inheriting an already-aborted attempt. Tool writes/deployments
are never replayed by inference fallback; their confirmation flow is unchanged.

A compact provider-allowlisted completion note shows the successful provider beside
the assistant response, including image analysis and surgical patches. It contains
no credentials or error text and is outside message content/model context. The
metadata is local message presentation only (not a new Supabase column/migration).

Security: same-origin authenticated gateway, server environment keys, owner and
workspace scopes, model routing controls, HMAC-SHA256 and atomic single-use jti gates
are unchanged. No server key reads/copies, new client secrets or DB secret writes.

Verification: provider tests exercise task chains/classification and a 4-task ×
7-failure matrix (429,500,502,503,504,timeout,network), auth/limiter hard stops,
partial-stream no-retry, missing NIM and existing provider discovery behavior.
Mobile Chromium cases additionally mock Groq 429 → Gemini SSE completion and check
the actual provider note and overflow at 360/390/430px across credential modes.
