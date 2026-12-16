# Workspace Rules / قواعد المشروع

## UI and storage

Open the active workspace title menu → **قواعد المشروع / Workspace Rules**.
The editor shows its workspace name, 3000-character counter, Save, Clear-and-save,
and Mobile-first / React+TypeScript / concise Iraqi Arabic starter presets. Presets
append once without replacing a draft. Closing without Save discards the draft.
Workspace/session changes close the editor, clear its textarea and invalidate late
status updates. Save applies locally immediately; only a completed, clean sync
acknowledges cloud persistence. Offline/error states clearly say local/pending and
Save retries. Guest use is local until sign-in; existing account isolation prevents
silently adopting another account's/guest's rules.

No new table or migration is needed. Rules use the existing authenticated settings
JSON, logically keyed by `(user_id, key='app', value.workspaces[workspace_id].rules)`.
Workspace IDs are the same stable IDs already used by chat/project/connector scopes;
legacy workspace is `primary`. There is no global/shared rules record. Save updates
that workspace's timestamp, preserving its name and other metadata. Clearing stores
an explicit empty string so deletion survives reload/sync rather than falling back
to another workspace. Rules follow the existing local-first settings sync/backup
and per-workspace last-write-wins merge, not a new secrets storage mechanism.
Concurrent edits to the same workspace follow the existing timestamp policy; this
is not a collaborative text editor or a new compare-and-swap API.

Live read-only catalog verification confirmed `public.settings` RLS enabled,
SELECT/INSERT/UPDATE/DELETE policies using/checking `auth.uid() = user_id`, and only
CRUD grants for `authenticated` (no anon grants or TRUNCATE). No production settings,
rules, token or ciphertext values were read or modified. PostgreSQL regression tests
prove one owner can persist workspace-keyed rules, another cannot read/overwrite or
forge the owner, and identical workspace IDs remain separate between users.

## Prompt boundary

The common `streamChat` and `visionAnalyze` adapters append one bounded preferences
block to the existing system instructions. This covers Auto and manual providers,
code/patch tools, image understanding and existing threads/new chats in the active
workspace without editing message history. Snapshotting session epoch before await
prevents a switched session/workspace from sending the old snapshot. Normal chat
selection still uses the existing workspace-scoped store. Linked chats/handoffs do
not supply rules; only the active workspace's saved rules are read.

Preferences explicitly cannot override safety, output/tool protocols, authentication
or external write/deploy confirmation. They do not authorize tools or import linked
credentials. User text is JSON-quoted, not interpolated as HTML, executable code,
headers or URLs. Existing model/provider routing and HMAC-SHA256 + atomic single-use
jti protection are unchanged.

Rules are non-secret guidance: no provider/connector credential field is ever read
or copied. The editor warns against passwords/keys. Validation rejects recognizable
credential prefixes, auth headers/assignments and long opaque token-like strings;
invalid or oversized imported rules are omitted from prompts and sanitized on cloud
upload even when legacy key-sync is enabled. This guard is not a universal DLP system:
users should never enter secrets into project guidance.

## Verification

- `npm run test:workspace-rules`: 26 checks for scoped provider/vision payloads,
  presets, validation/limits, local/cloud distinction, upload key, clear/retry,
  workspace changes and cross-account reload behavior.
- Schema audit includes five real PostgreSQL rules/RLS checks (48 total).
- Existing provider, auth, security, confirmations, sync, image and legacy builder
  regression suites remain enabled.
- Mobile Chromium checks use the header action, save/preset, reload persistence,
  inspect actual Groq/Gemini fallback inference bodies for the correct rules, then
  switch workspace and verify omission. 360/390/430px, zero horizontal overflow;
  existing desktop1440 connector/workspace regression coverage retained. Provider
  HTTP and authenticated Supabase writes are mocked; live checks are catalog-only.
