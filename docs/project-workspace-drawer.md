# Clean navigation and project workspace drawer

## Navigation

The navigation drawer no longer mounts the WorkspaceSelector card or its Create/Rename controls above New Chat. New Chat, search, grouped owner history and the account footer remain. Workspace IDs, chat activation, Rules, memory isolation and connector bindings remain in the store/server unchanged. Removing the visual selector does not combine any workspaces. Existing workspace management in the title menu and narrow bridge remains compatible; the workspace regression fixture now exercises that bridge rather than removed sidebar controls.

## Project workspace

Open the existing Preview & Code header button or project artifact action. The right panel contains:

- A scoped project picker and Preview / Code / Changes tabs.
- A file list with clickable file viewers, line-block `+ / −` counts and a View all changes action.
- Expandable before/after replacement blocks, rendered only as text, not executable markup.
- A collapsed PRs & Checks section with an explicit read-only refresh.
- GitHub / Supabase / Cloudflare entry points for the current chat, plus existing continue-in-chat and HTML download actions.

Preview remains an `allow-scripts` sandbox without same-origin privileges, with no-referrer. Escape/close returns focus to the opener. Workspace/account changes hide and clear the viewer, snapshots, iframe and remote results. Cleanup aborts remote requests and removes event subscriptions. A late Cloudflare UI import is guarded against an intervening scope change.

## What the changes mean

Pages has no persistent repository checkout or terminal. These are **session-local display comparisons**, never a claim about a Git index or remote working tree:

- Existing projects are snapshotted when the Chat panel mounts. Projects first appearing later compare against an empty local catalog.
- The baseline is ephemeral, sanitized and never synced/persisted. It is discarded when the Chat panel is unmounted or workspace/account changes.
- File viewers/catalogs are bounded to 100 files and 200,000 characters per file. The UI discloses these limits in expandable comparison help. Traversal/absolute file names are excluded.
- Matching prefix/suffix lines are excluded; the intervening block is counted as a replacement. Counts are not guaranteed to be a minimal git/LCS diff. They operate on redacted display content, not private secret values.
- Removed files remain selectable through Changes. An empty comparison is explicitly reported rather than inventing changes.

Viewers, preview and the downloaded HTML copy redact recognizable credentials, known owner keys/profile secrets and IP-like text. No new source snapshot is persisted and the saved project source is not rewritten. Sanitization can affect code/URLs in the displayed/downloaded copy; the UI makes that explicit. This feature introduces no new key storage or credential migration.

## PRs and checks

Opening the drawer does not perform remote I/O. Clicking **تحديث من GitHub** reads only the current chat's OAuth repository:

- Existing authenticated, workspace-bound GitHub gateway, upstream GET `/repos/<bound-repo>/pulls?state=open&per_page=5`.
- Existing read-only `/api/connectors/github/ci` metadata endpoint for `studio-check.yml`.

Only PR numbers, draft/open state, constructed GitHub links and allowlisted workflow states/commit prefixes are shown. Raw titles, logs, artifacts, arbitrary URLs and step output are never displayed or persisted. PRs and checks have independent failure/HTTP-status messages. No run/dispatch, prepare/confirm/execute, merge, push or deploy call is made. Empty/missing metadata is reported honestly.

These are **bound-repository** summaries. The UI explicitly does not claim a PR/run belongs to a particular local project or local diff. Responses are guarded by generation, session epoch, workspace, conversation and active repository/profile identity; closing, switching project/chat, changing settings, or unmounting invalidates pending results. Refresh has no automatic retry or polling.

The existing `/ci` flow remains available for detailed read-only checks and separately confirmed dispatch. Its first live workflow execution remains reserved for the user. Connector buttons open existing scoped dialogs only; authentication, Rules, Auto/fallback, Quick Commands, Background Queue, bounded-local and HMAC-SHA256 plus atomic single-use Supabase JTI write gates are unchanged.

## Verification

- `npm run test:project-drawer`: line changes and bounds, redaction, real mounted file/diff viewer, no request on open, explicit fixed-scope read endpoints, metadata filtering, connector entry, stale-response invalidation and cleanup.
- `node scripts/project-drawer-browser.mjs` after build with optional Chromium/Playwright: actual sidebar/drawer at 360/390/430px, no workspace card, changed files/stats, safe code/diff display, real metadata UI, connector entry and scope invalidation, zero horizontal overflow or automatic writes.
- Existing per-chat, CI, background, closed-loop and clarification browser suites at those mobile widths; the full 12-case workspace/Cloudflare matrix; all package smoke/typecheck/test scripts and production build.
