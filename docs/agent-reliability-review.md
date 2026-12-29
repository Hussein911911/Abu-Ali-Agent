# Agent reliability review

## Scope and outcome

This pass improves shared execution lifecycle, conversational continuity, artifact inspection and reporting. It is not an Arena feature-parity certification, a new foundation model, or proof that arbitrary natural-language requests will be understood correctly. No similarity percentage has been measured.

### Implemented boundaries

- A same-owner session refresh preserves the foreground chat. A changed session epoch or workspace invalidates the panel, aborts pending requests and prevents late code application. Existing fresh-start/history semantics remain intact.
- Throttled rendering, partial-message persistence and streaming preview have explicit cancellation. Final settlement retires pending updates so an older partial response cannot replay over final state.
- Tool selection captures scope before asynchronous provider discovery and checks it after selection. The execution pipeline checks scope after tool awaits and before subsequent actions. Gateway authentication and rate-limit failures are terminal, not successful heuristic fallbacks. Ordinary selector outages still allow the existing heuristic fallback.
- Opening a historical/unapplied artifact no longer writes it into the current project. A read-only source review offers an explicit, local, single-file Apply action. Apply rechecks panel/account/workspace and refuses a file changed while review was open. Opening an artifact already matching current files navigates without rewriting it.
- Explicit analysis-only constraints bypass implementation routing and action-tool preparation in foreground chat, including Builder. This guard covers recognized prohibitions; it is not a complete semantic permission classifier.
- Model context receives bounded application evidence: saved-file counts, unverified browser/backend execution and allowlisted current task statuses. Earlier assistant text is not execution evidence. Context instructions reduce unsupported claims but cannot guarantee every model response is truthful.
- Resuming a background task appends clarification instead of replacing its original user goal. Results are explicitly draft-only; truncated results are visibly incomplete. Error categories reach the safe diagnostic formatter without persisting raw error details.
- The preceding continuity fix remains: contextual implementation after a website plan creates scoped artifacts, manually selected models can save website artifacts, missing-code responses are not reported as completed builds, and GitHub-save inquiries distinguish local storage from verified upload.

## Preserved authorization model

No new automatic upload, parent patch, database execution, merge, workflow dispatch or deployment was added. Server-side selected resources, explicit confirmations, HMAC-bound operation data and the genuine atomic single-use Studio Supabase ledger remain required. A local Apply is not authorization for any remote write. Cancellation does not undo a write already accepted upstream.

## Verification

- Production build and TypeScript checks pass.
- 44 package suites pass, including smoke, security, OAuth, workerd, database planning/UI, task lifecycle, scoped workspaces and mediator routing.
- `test:agent-foundations` adds 19 regression checks: timer cancellation/flush, categorized queue errors, evidence boundaries, refresh, stale completion, historical review/concurrent edits, planning-only, resumed context, truncation, selector auth/rate-limit/scope.
- Smoke now checks that historical inspection preserves current CSS before explicit Apply; its existing save/editor/composed-preview assertions remain after Apply.
- Chromium covers 24 viewport/theme scenarios across implementation flow, continuity and send-button behavior. The implementation-flow scenarios also exercise historical source review and explicit Apply.

Browser scripts require the existing test-only local `playwright-core` and `@sparticuz/chromium` installation; no browser/runtime dependency was added to the app manifest. Provider, OAuth and connector responses in these scenarios are fixtures, not live-service evidence. No workflow was manually dispatched.

## Remaining limitations / follow-up work

- Intent routing and prohibitions still include bounded heuristics. Open-ended semantic intent recognition and a representative dialect/multilingual evaluation corpus remain future work; these fixes do not prove universal follow-up understanding.
- Generated websites are not automatically integration-tested. A rendered sandbox preview is not proof of working authentication, payments, database permissions or production functionality.
- Background jobs are tab-local, draft-only and not durable server jobs. A resumed task retains bounded history, not unlimited conversation memory.
- The evidence block is advisory model context, not a signed execution receipt. Task presentation is tab-local; remote states can change and need fresh inspection.
- Cloudflare Pages Functions do not provide a persistent shell. Generated-project CLI checks need the separately confirmed Actions/external-runner path.
- Supabase setup remains the documented bounded owner-only table workflow, not arbitrary migrations or an anonymous/public ordering backend.
- Six previously identified high-severity dependency advisories have not been remediated in this pass; no forced dependency upgrade was attempted.
- No live provider generation, GitHub upload/merge, Supabase provisioning or production deployment was verified in this pass. Changes remain on the working branch until separately reviewed and authorized for release.
