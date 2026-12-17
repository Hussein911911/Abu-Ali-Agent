# Cleanup step 3 — one drawer snapshot and a task/project baseline

## Snapshot contract

`project-snapshot.js` captures one immutable, redacted display snapshot from the current scoped project row. The Project Drawer derives its catalog, code viewer, local comparison, composed iframe document and HTML download from that snapshot. Export uses the already displayed snapshot, not a second read of the mutable project row. A real browser download regression compares the downloaded bytes with the iframe's `srcdoc` at 360/390/430px.

`project.html` is the authoritative index document, matching the existing project composer. A legacy conflicting `files['index.html']` no longer silently replaces only the code/diff version while preview uses `html`; it is ignored in the display snapshot and explicitly disclosed. Saved fields are never rewritten or migrated. CSS/JS composition uses exactly the redacted file strings shown in Code, in deterministic filename order. Download is labeled composed HTML, not an unmodified multi-file source archive.

The old drawer download called `downloadText` with filename/content reversed. The new actual-download test found this pre-existing defect; export now uses the correct text-first contract.

The display safety policy still redacts known credentials and raw IPs. Consequently a redacted snapshot can intentionally differ from saved source; the visible note says so. No secret is copied into a new storage location or silently removed from the user's project/settings. Sanitization is applied before composition, consistently across all drawer outputs, and stored baseline strings are re-sanitized against current credential settings before comparison.

## Streaming and source changes

The store emits a local `project-before-change` observation before `patchRow` mutates a project (and before immutable `putRow` replacement). This captures the pre-edit baseline even if the drawer was not open. `project-snapshot` is emitted after the new row is stored, including `silent` streaming updates. It has no network or persistence side effect beyond the existing row save. Both the drawer and unified task status observe it, so local edits cannot leave a stale CI/deploy proof on screen until the final non-silent update.

Normal project/sync notifications still refresh the viewer. A task-baseline change refreshes an open drawer immediately. Changing the active chat's linked project clears pending repository metadata and follows the newly linked project. Explicit selection of another existing project remains possible, but does not borrow the active chat's repository status.

## Baseline lifecycle

- Baselines live outside the view component, keyed by account, workspace, conversation and project ID. Closing/reopening the drawer, Settings/chat remounts, project switches and same-owner token refresh do not reset an existing baseline.
- A new foreground task's existing `taskHandle(..., {fresh:true})` explicitly anchors its linked project's baseline to the pre-task local state. Newly created projects capture their pre-edit state before their first content mutation.
- This is a bounded browser-tab baseline, not a durable server task log. Browser reload starts a new local baseline; the expanded explanation states this. Real sign-out/account changes purge baseline memory. Returning to the same account after sign-out does not restore it.
- Limits: 100 files, 200,000 characters/file, 2,000,000 characters/current snapshot; 24 baselines with a combined 4,000,000-character budget. When the baseline budget is full, comparison becomes explicitly unavailable instead of evicting/rebasing another task silently.
- Invalid/unsafe names and truncated/unsupported file content mark the display as incomplete. The UI shows a warning, disables preview/export and does not show partial diff totals as complete. The saved source remains unchanged. Empty-file additions/deletions still appear as file changes even with zero changed lines.

All statistics are **local replacement-block comparisons**, not server `git diff`, Git's exact algorithm or a working-tree/commit proof. The baseline origin is shown in the existing drawer; no new panel is added.

## Repository status is not task proof

PRs and `studio-check.yml` summaries are explicitly headed **حالة المستودع فقط — مو إثبات فحص الملفات المحلية**. PR numbers and safe run status/commit hints remain repository metadata, including when a run says success. They never promote the task's CI slot or certify unpushed edits. There is no automatic metadata fetch or dispatch.

Refreshing while another project's files are selected is refused until the user opens its associated conversation. Pending results are guarded by account/session epoch, workspace, chat, selected project, current chat/project link, connector binding and request generation. Local updates clear the metadata view rather than retaining a misleading association. Raw upstream titles/logs are still not displayed.

## Preserved boundaries

No database migration, auth/RLS, Workspace Rules, routing/fallback, rate-limit mode, signing, JTI consumption, confirmation flow or key-storage changes. No new runtime dependency, route or panel. Existing iframe sandbox/referrer restrictions remain. No real connector writes or `studio-check.yml` dispatch were performed during testing/release preparation.

## Verification

- Build / TypeScript and all 32 package smoke/test scripts pass.
- New `test:project-snapshot`: 15 checks for canonical source, immutable/redacted composition, silent updates, remount/token-refresh stability, explicit task anchoring, project separation, empty-file additions, limits, unchanged fixture key and sign-out purge.
- Enhanced drawer browser suite: actual HTML download equals iframe document, CSS/JS composition, duplicate index handling, silent updates, Settings/chat remount baseline retention, repository-only status, sandboxing, no automatic writes and zero overflow at 360/390/430px.
- Existing cleanup-navigation, chat-workspaces, closed-loop, CI, clarification and background browser suites pass at all three mobile widths.
- Full workspace/Cloudflare compatibility matrix passes all 12 viewport/credential scenarios.
