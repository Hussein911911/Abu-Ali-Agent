# Chat task lifecycle, clarification and RTL

## Behaviour

- Chat starts in background-capable mode; substantial requests and planning/review commands produce proposals in a bounded, cooperative browser-tab queue. Small conversational turns remain lightweight. The composer stays usable, including while a direct response streams. The user can select direct execution, explicitly enqueue any text task, or stop the current response separately. Image attachments use the existing foreground path.
- Lifecycle: `queued → running → needs_input → queued → running → completed/failed`, with cancellation supported before completion. Waiting-for-input jobs do not occupy the physical runner but count against pending capacity. A cancelled, unsettled request retains its physical slot until settlement. Scope invalidation aborts work and fences late results.
- `/clarify` and short ambiguous/decision requests ask focused questions using selectable cards, brief heuristic trade-off notes, custom inline input with Submit, and Skip. Choices prepare a scope/summary, not connector authorization. The summary can explicitly resume its waiting proposal task, or prepare a command draft. Skipping never sends the draft automatically.
- Completion/failure produces one toast and unread task metadata. Viewing acknowledges unread status. Browser notification permission is requested only after opt-in; notification content is generic. Sound is separately opt-in and subject to browser audio restrictions.
- Results offer view, isolated HTML proposal preview, current Changes, draft `/ci`, and draft retry actions. Preview does not update project files. `/ci` still requires its existing draft/confirmation flow. Background inference has no connector-write executor.
- Workflow cards collapse on stop, declined confirmation, terminal failure and completed stages; dismiss also hides the adjacent action bar. The compact task strip reopens the existing card without repeating its reads/writes. Reopening is not approval.
- Physical message geometry is independent of Arabic text direction: user right edge, assistant left edge, readable bounded widths. Text itself retains automatic bidi direction.

## Scope and safety

Queue and unread state are ephemeral, not persistent server jobs or execution evidence. Closing/reloading the tab can lose work; switching account/workspace aborts unfinished work. Drawer/task actions are conversation-scoped. Proposals never apply, merge or deploy automatically. Existing Workspace Rules, Step 3 project snapshot/baseline provenance, confirmation gates, atomic replay ledger and bounded-local limiter are not replaced. No backend/auth/database/secret changes are part of this update.

## Verification

- TypeScript/build, smoke and the existing 32 `test:*` suites passed locally; additional `npm run test:task-lifecycle` covers nine queue transition, resume, bounds, unread and stale-result checks.
- `node scripts/lifecycle-rtl-browser.mjs`: six scenarios, 360/390/430 × dark/light; background-first and live discussion, needs_input/custom Submit, opt-in alerts/unread, CI/retry drafts, workflow dismiss/reopen, exact physical bubble edges, no external writes or horizontal overflow. HTTP/provider responses are mocked, not live inference.
- Existing clarification, closed-loop, background, calm-chat and mediator-loading browser suites pass at all three mobile widths. Workspace browser additionally exercises credentials, workspace isolation and Cloudflare confirmation controls with mocked HTTP.
- These local checks do not establish a deployed baseline. The release PR/main SHA and hosting check must be verified separately after push/merge. The first manual `studio-check.yml` run remains reserved for the user's `/ci`; it was not dispatched here.
