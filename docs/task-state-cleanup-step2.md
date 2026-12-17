# Cleanup step 2 — scoped task progress and honest actions

## One compact task summary, no new panel

The existing chat surface now has a wrapping, non-interactive status line. Its stage slots share a tab-local, bounded presentation model (`public/js/task-state.js`):

| Slot | What is actually known |
| --- | --- |
| Draft | Clarification questions/planning or foreground generation; draft ready is not applied/external work. |
| Local preview | The local project's content changed; this is not a commit, a check or a remote write. |
| CI | Repository metadata only, waiting for explicit approval, accepted dispatch request, cancelled or unknown. Metadata and a dispatch response are **never** promoted to a passing check for local files. |
| PR | Waiting for approval, opened for review, or merged after the separate confirmed action. |
| Deploy | Waiting for approval, accepted request, read-only monitoring, matched success, failure, or unknown after bounded polling. |

No stage is inferred as successful merely because a later stage is reached. Direct Pages deployment can leave PR and CI unproven. Repository runs can be inspected in `/ci`, but are not silently associated with current local changes or an accepted request. Existing matched-commit / deployment-ID polling in `/workflow` remains the only source for its deployment outcome. This step does not invent a durable task runner, durable diff baseline or automatic CI-run correlation.

Clarification, foreground drafts, CI and workflow use the same stage record for the active chat. Ordinary follow-up chat does not erase an existing task's execution history; a new generation/planning task supersedes the previous draft task. Stage-specific enums reject cross-stage claims. Background jobs contribute a separate draft-only summary in that same line and never advance PR, CI or deploy slots. Existing message details and operation controls remain available as evidence/details, not additional top-level status panels.

## Scope and stale results

- Records are scoped to session epoch, workspace and conversation, capped at 100 entries, in memory only. Browser reload does not restore executable controls or claim completed external work.
- Real account/workspace changes clear the model. Same-owner token refresh preserves it.
- A private local content fingerprint and a narrow non-secret connector-binding signature invalidate CI/PR/deployment associations after project edits, project switches or binding opt-outs. Silent streaming edits are checked too. The fingerprint is a presentation invalidation hint, **not** a security digest or proof of git identity.
- Task/revision handles reject late callbacks after a new draft task or changed local/binding context. Prior requests are not rolled back, cancelled remotely or retried automatically.
- The model contains enums, scope IDs and non-secret identity hints only. It never persists prompts, source, workflow payloads, logs, tokens, keys or approval/JTI IDs, and never authorizes any action.

## Labels audited

- Clarification: **مسودة /plan**, **مسودة أمر النشر**, **مسودة مباشرة**. Clicking only fills the composer; sending is a separate user decision.
- Workflow: **فحص ثم طلب تأكيد إنشاء PR** and **مراجعة وتأكيد نشر Pages الحالي**. Inspection precedes the existing signed confirmation gate. **مراجعة وتأكيد دمج PR** describes the merge-only action, and **مسودة طلب تشخيص وإصلاح** only fills the composer. PR creation and merging remain separate actions; merging may trigger Pages automatically, as the existing confirmation warns.
- Workflow stage labels describe preparing an action summary and independent approval, not prematurely completed writes.
- CI: **مراجعة وتأكيد تشغيل studio-check.yml**. Acceptance is only an accepted request, not a successful run. The disconnected message points to the single header **الربط** entry, not the removed + entry.
- Project actions: **إنشاء PR…** / **مراجعة وتأكيد إنشاء PR** rather than ambiguous Push. Existing builder PR actions contribute to the same task summary.
- Legacy GitHub Pages: **إرشادات Pages** rather than Publish. `enablePages` already rejects direct legacy publishing; the UI now gives guidance only, instead of potentially creating a PR before reaching that rejection. Existing live-site links still only open the site. Cloudflare's distinct confirmed action remains available and reports request acceptance, never invented deployment success.
- Generic per-message activity completion says **انتهت هذه المرحلة فقط** rather than a blanket Done.

## Preserved safety

No backend endpoints, signing, atomic single-use Supabase JTI replay consumption, RLS, authentication, Auto routing/fallback, Workspace Rules, rate limiting, secret format or database migration changes. No user key is deleted, migrated, replaced or automatically exposed. The existing confirmed connector-write path remains authoritative. Background work cannot call writes, apply generated files, merge or deploy. Reads remain reads; `/clarify` chips only draft. No real `studio-check.yml` dispatch is performed by these tests or this release procedure.

## Verification

- Build / TypeScript and all package regression suites, including the new `npm run test:task-state` (stage restrictions, stale task/revision rejection, silent edits, binding opt-out, token refresh, draft-only background, unchanged fixture key, scope reset).
- Existing closed-loop, CI, clarification and background browser suites now also assert the shared status line against actual UI actions and mocked connector responses at 360/390/430px. They retain the original independent confirmation, scope, no-auto-write and overflow assertions.
- Existing cleanup-navigation, project-drawer and chat-workspaces browser suites at all three mobile sizes.
- Full workspace/Cloudflare compatibility matrix runs separately against a stable built tree; rebuilding `dist` while a browser test is using it is not a valid test environment.

Optional browser-test dependencies remain local-only; no new runtime package is introduced.

Final result: build/TypeScript and 31 package regression scripts passed; all seven mobile browser suites passed at 360/390/430px, and the full workspace/Cloudflare matrix passed all 12 scenarios. The matrix now disables CSS transitions/animations in its test fixture (not production) to avoid headless-compositor instability; its real-click, confirmation, isolation and overflow assertions are unchanged.
