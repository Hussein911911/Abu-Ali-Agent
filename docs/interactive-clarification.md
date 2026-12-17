# Interactive clarification in unified Chat

## User experience

Short, open-ended design, architecture, feature-scope and bug-triage requests can start **حوار التوضيح التفاعلي** before inference or tools. For example, `صمم لي موقع` asks what kind of interface is needed. Selecting a store leads to store priorities, while selecting a dashboard leads to reporting/tasks/monitoring priorities. Architecture and triage have their own contextual paths.

Each assistant message asks **one Arabic question**, with two to four fixed, task-family-specific answer chips, a **جواب مخصص** option and **نفّذ مباشرة بأفضل تقدير**. Answer chips safely advance discovery without submitting a model/tool task. Answered controls become disabled; rapid or stale clicks cannot append duplicate answers or modify a replacement flow.

For a custom answer, press **جواب مخصص**, type into the existing composer, then Send. That Send only answers the current discovery question. It does not run inference, create a project, or execute a connector operation. Slash commands always remain commands rather than being silently consumed as custom answers. A different ordinary message, when not in explicit custom-answer mode, remains a normal Chat request or begins a replacement discovery task.

Discovery is deliberately bounded to three questions, not an indefinite interview. The assistant then records the original request and chosen/custom answers as an **initial proposed scope**, explicitly not proof that a bug is diagnosed or code executed. It offers:

- **جهّز /plan**: drafts the collected scope into the existing read-only planning command.
- **جهّز /workflow**: drafts `/workflow`; sending it opens the existing gated pipeline for an already prepared current project and linked repository. It does not generate/publish a new artifact from the answers automatically. The scope summary remains in the thread.
- **مسودة مباشرة**: drafts a proposal request containing the collected scope, conservative assumptions and explicit no-automatic-external-write instructions.

Every follow-up action is **draft-first**. Even **نفّذ مباشرة بأفضل تقدير** only summarizes partial answers and populates a best-estimate draft; its adjacent note makes this clear. It never auto-sends, bypasses confirmation, or dispatches CI. The user can edit and explicitly Send the draft. Best-estimate/no-questions wording prevents a repeated discovery loop.

## Non-intrusive entry and limits

Discovery uses a small deterministic local catalog, not an additional LLM request or hidden tool planner. Recognition is heuristic rather than a universal claim to understand ambiguity: short task-family requests are eligible, while long/detailed requests, concrete HTTP/JS diagnostics, normal greetings, commands, images, and explicit best-estimate/no-questions preferences bypass proactive discovery. Some requests may still need human clarification later; the three-question summary never claims complete certainty.

Use **+ → حوار التوضيح التفاعلي** on the current composer text, or `/clarify <task>`, to request discovery explicitly. Existing Quick Commands remain unchanged, including draft-first `/ci`. Explicit background submission keeps its existing separate proposal/analysis queue behavior; discovery never silently converts a foreground request into a background job.

Chips use native buttons, wrapping flex layout, visible selected/disabled state and mobile tap targets. They are attached to the assistant message stream, not a blocking modal. Discovery state stays with the mounted Chat panel and survives ordinary message rerenders. A new discovery task invalidates the previous task's controls. Workspace/owner changes, conversation changes, deletion, or panel cleanup prevent old controls from acting. Same-owner token refresh is not a new authorization scope.

## Security and persistence

The clarification module does not call fetch, an inference provider, a connector API, a runner or any write/merge/deployment gate. Fixed chip labels are rendered with textContent. User request/custom-answer text is bounded, credential-pattern/known-key redacted, and IP-like text masked before ordinary scoped message persistence. Do not paste raw build logs, private tokens or keys into discovery answers.

Only the ordinary sanitized conversation messages are persisted/synced by the existing store. Live controls, flow authority and callbacks are ephemeral and never reconstructed from arbitrary assistant text, synced metadata, or imported history. Reloading/reopening shows history but no resumable discovery authority; start `/clarify` again when needed. There is no new schema, binding, credential storage, service dependency or server endpoint.

Questions and selected/custom answers are reference context, **not external authorization**. Subsequent model requests still pass through existing Workspace Rules, manual/Auto routing and fallback, authentication and bounded-local rate limiting. External file/PR/merge/deploy/CI dispatch requests still require existing HMAC-SHA256 prepare/confirm/execute approvals and atomic single-use Studio Supabase JTI consumption. Neither choosing a chip nor skipping can consume or manufacture an approval. Cloudflare Pages still has no persistent shell; CLI/tests require the configured external runner.

## Verification

- `npm run test:clarification`: task-family classification and bypasses, one focused question, contextual follow-ups, custom redaction, stale-click protection, draft-only plan/workflow/skip, explicit-send continuation, owner/workspace/remount boundaries and no automatic connector writes.
- `node scripts/clarification-browser.mjs` after build (optional Playwright/Chromium installed): actual Chat at 360/390/430px, custom input, contextual questions, summary/skip drafts, safe explicit Send, workspace invalidation and zero horizontal overflow.
- Existing `/ci`, background and closed-loop browser suites at the same mobile widths, plus the twelve workspace/credential viewport regressions.
- TypeScript/build and all package smoke/test suites. The existing smoke code-generation fixture now explicitly asks for best-estimate/no-questions execution so it continues to test the direct code path; discovery itself has dedicated coverage.

No live Actions workflow is dispatched for these checks. The first manual `studio-check.yml` run remains the user's decision through the confirmed `/ci` flow.
