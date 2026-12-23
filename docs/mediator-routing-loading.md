# Groq mediation, activity gating and scoped loading

## Auto request flow

- Greetings and quick Q&A use the existing fast Groq-first chat chain directly. No rewrite pass or tool-planner inference is performed simply because the chat has connectors. Historical files do not force a greeting onto a heavy route.
- Code/diffs, multi-file edits, workflow drafts, architecture/reasoning and document-context requests receive one bounded, non-streamed Groq rewrite before specialist generation. The brief contains Goal, Scope, Constraints, Expected output and Verification, in the user's language.
- Rewriting inference uses the existing authenticated, same-origin AI gateway and server credential handling. The browser orchestrates the existing eligible-engine chain; there is no new public unauthenticated endpoint, separate Worker or secret store.
- The original request, system constraints, context and Workspace Rules remain in place. The brief is bounded to 3,000 characters and explicitly marked reference-only, not authorization. It cannot choose connector permissions, execute a write or bypass a confirmation.
- A Groq upstream outage/timeout can fall back to the original request. Gateway/auth/rate-limiter failures are terminal. Scope changes and cancellation before/during mediation prevent specialist dispatch. Existing no-retry-after-first-token behavior is retained.
- Explicit manual engine selections still bypass Auto mediation and remain behind Advanced. Images retain their dedicated image-prompt path. Deterministic tool/workflow actions retain their existing confirmation paths rather than acquiring authority from a rewritten prompt.

## Activity UI

Quick turns do not create analysis records or a new unified task record, and do not show planning/thinking status strips. The assistant system instructions also ask for direct answers without an analysis announcement. Attachments, requested code/file work, architecture plans, tool reads, explicit background jobs, workflows and CI retain factual live activity. If a real connector tool is selected later, its result can enable activity at that point. Existing historical activity is not deleted.

Provider/model tags remain hidden in normal chat chrome; neutral Abu Ali / Auto / manual labels are unchanged.

## Loading and connector hierarchy

- Static, data-free initial boot skeleton while configuration loads.
- Data-free chat-history and Project Drawer paint placeholders, released after the first local snapshot paint without artificial network or data delays. Scope/disposal cleanup removes pending placeholders.
- Actual async repository metadata reads show a busy skeleton until completion/error, with generation/scope guards discarding stale results.
- Connector health reads run independently in parallel. Each service has its own loading skeleton, service-health badge and separately labelled target for this conversation. Updating health does not rebuild forms or steal focus. Old-scope/old-generation results are discarded.
- Targets shown in the drawer remove URL credentials, queries and fragments and use existing display redaction. Loading shells never embed user data or credentials. Boot/render/sync failures do not display raw internal exception text.
- Dark/light tokens, reduced-motion support, compact advanced controls, wrapping and per-chat scope notices remain usable at 360/390/430px.

## Verification

- TypeScript, production build, smoke and all 32 test:* scripts.
- `test:mediator-routing`: 28 focused checks for direct quick answers, structured Arabic/English mediation, original-input preservation, non-streamed briefs, specialist ordering, historical-context gating, outage fallback, terminal gateway limits, scope cancellation and no credential overrides.
- Project Drawer regression adds a data-free async skeleton assertion and retains stale-result rejection (13 checks).
- `node scripts/mediator-loading-browser.mjs`: boot/history/project skeletons, real UI quick-turn versus complex routing, no analysis cards on greetings even with bound connectors, separate service status/target, both themes and zero writes/overflow at 360/390/430px.
- Existing calm-chat, navigation, chat-workspaces, legacy-boundary, project-drawer, closed-loop, GitHub-CI, background, clarification, NVIDIA and workspace browser suites. Workspace matrix covers 12 viewport/Cloudflare credential combinations.
- HTTP in browser tests is intercepted synthetic fixture traffic. No live studio-check dispatch. No schema changes, user-key deletion or alteration of app-safe-v2 sync, authentication, workspace fences, bounded-local limiter, HMAC-SHA256 or atomic Supabase single-use jti ledger.

A successful local run is not production proof. Cloudflare's deployment check must separately succeed on the merged commit.
