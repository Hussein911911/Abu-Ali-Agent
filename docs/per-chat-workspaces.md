# Account identity, Auto, and chat-owned workspaces

## Normal Chat behavior

The main header shows the authenticated user's `user_metadata.full_name` / `name`, falling back to their email (including Gmail). This is display data only, escaped by React, never an authorization identity. The conversation title remains separate. Workspace management is in the title menu and sidebar; the account footer no longer adds a duplicate Account & Settings label. No Google/Gmail authorization or mail access is added.

Launching Studio or choosing either New Chat action reserves a clean UUID workspace **before** opening a connector. It clears active conversation and project selection, but creates no empty conversation DB row. An entirely unused clean reservation can be reused; a scope containing rules, a project, a connector, or a conversation is not reused. Workspace metadata can sync to the existing authenticated settings row during startup; startup does not create an artifact, PR, deployment or workflow run.

The first conversation in a chat reservation uses that UUID for both `id` and `workspace_id`. The new chat's provider/model defaults are `auto` / `auto` even if account settings previously selected a manual provider. An explicit per-conversation model selection still persists and is restored when reopening that conversation. Auto's existing task routing, fallback and actual-successful-provider reporting are unchanged.

The history drawer is now an **account-owned navigation index across chats**. Opening a row activates that conversation's workspace and project before rerendering. This does not make account-wide history a source of tool context: `getRow`, active projects, Workspace Rules and connector resolution remain workspace-scoped. Existing owner partitions, sync owner filtering, and server RLS continue to separate accounts. Workspace changes increment the existing operation epoch, invalidating stale model/connector/confirmation work.

New Chat never copies connector profiles or server credentials, Workspace Rules, project selection, or remembered preferences. Automatic memory capture/recall is now workspace-scoped as well; old memories with no scope belong to `primary`. The Rules editor offers **نسخ قواعد من مساحة أخرى → نسخ إلى المسودة** only for another owner workspace with valid rules. Copying does not save/apply until the user chooses Save, and never transfers connections or secrets.

## Existing chats and explicit links

Existing shared-workspace chats are isolated lazily when selected through history: `workspace_id` becomes the conversation UUID and a chat workspace metadata entry is recorded. Messages are preserved. If a project was attached, its content/files are cloned to a new project UUID in that scope, leaving the original untouched. GitHub deployment/repository pointers on the copy are cleared. Rules and connector authorization are **not silently copied** from the old shared scope. A migration notice explains reconnecting and optional copying of rules. The old workspace and its connections remain available; no external resource is deleted or disconnected.

An explicitly linked child created from the UI gets a separate workspace too. Only its user-selected parent reference and sanitized summary are available across scopes. Its explicit `parentWorkspaceId` reference allows the existing inspect/confirmed-local-parent-patch flow to continue, not credential inheritance or connector authorization. Source-owner checks and account partitioning still apply; redaction checks known profiles across owner workspaces. A normal new chat has no such reference. Legacy low-level/shared-workspace helper fixtures and manually managed workspaces remain compatible; isolation is established by the Chat entry/navigation lifecycle rather than changing every legacy store helper's contract.

## Connectors and secrets

GitHub repository/branch, Supabase public project context, and Cloudflare Pages project remain in the existing workspace-scoped profiles and per-conversation bindings. Switching history activates the correct scope, so inherited defaults are inherited **within that chat's scope**, never from the previously active chat. OAuth sessions remain server-encrypted and bound to owner + workspace. A copied legacy chat requires reconnect/selection in its new scope; a selected resource name is not proof of authorization. Existing manual legacy settings are not migrated or copied by this feature. A Supabase publishable/anon key is public project configuration, not a management/service-role token.

No raw management/provider secret is introduced by the new workspace metadata, identity, or rule-copy path. Cloudflare `server_env` credentials still never enter client state or DB storage. Existing authentication, least-privilege connector endpoints, owner/workspace checks, bounded-local rate limiting, HMAC-SHA256 approvals and genuine atomic single-use Supabase JTI replay consumption are unchanged. Merely selecting another chat cannot prepare/confirm/execute a write. The first live `studio-check.yml` dispatch remains reserved for the user's confirmed `/ci` action.

## Database boundaries

Workspaces reuse existing `projects.workspace_id`, `conversations.workspace_id`, and owner-scoped `settings` metadata; there is no new global workspace registry or elevated credential. The existing owner RLS isolates `user_id = auth.uid()` for reads/writes. Same-account workspaces are context partitions, **not separate authenticated principals**: the account owner can intentionally navigate/copy their own data.

Migration `20261208_chat_workspace_fence.sql` adds an idempotent **restrictive** conversation policy: an attached project must have both the authenticated owner and the same workspace as its conversation. It preserves existing restrictive owner policies and does not rewrite customer rows. Null project references remain valid. Project copies upload before their referencing conversation using the existing sync order. Historical cross-workspace associations, if any, are not deleted; they must be detached or isolated before a future conversation update can pass the new relationship fence.

## Verification

- `npm run test:chat-workspaces`: clean reservation, Auto versus saved manual choice, account-wide navigation versus scoped context, A/B project/rules/memory/three-connector isolation, draft-only rule copying, per-chat manual selection restoration, owner reload/account boundaries, safe legacy project cloning, explicit linked-child references, real PostgreSQL matching-workspace acceptance and cross-workspace/foreign-owner RLS denial.
- `node scripts/chat-workspaces-browser.mjs` after build with optional Playwright/Chromium: real Chat at 360/390/430px, clean Gmail display, Auto default, A/B exact targets and branch, scoped `/ci` requests, navigation and reload, zero horizontal overflow and zero write/dispatch calls.
- All package smoke/typecheck/test suites; CI, background, clarification and closed-loop mobile suites; full workspace/Cloudflare viewport matrix.

Updated legacy fixtures explicitly reopen history by activating its workspace, select a manual provider when testing that manual path, and distinguish owner navigation history from scoped tool rows. Reload tests now expect a fresh chat and explicitly reopen a saved scope before testing its retained connection/rules.
