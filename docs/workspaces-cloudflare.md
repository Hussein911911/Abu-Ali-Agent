# Workspaces and server-side Cloudflare connector

## User flow

Open the sidebar → **مساحات العمل** to create, rename or switch. Existing rows
without a workspace stay in **المساحة الرئيسية** (`primary`). Switching invalidates
in-flight context/approval UI and opens New Chat with no active project. Reload
retains the selected workspace but still opens New Chat, never an old thread.
History, project pickers, linked-context pickers and available connector profiles
are scoped. Images and global model/preferences remain account-wide by design.

Names are synced in the existing owner-scoped `settings/app` JSON; projects and
conversations carry `workspace_id`. Names merge by ID/timestamp to preserve
concurrently created workspaces. Existing row/settings sync retains its normal
last-write-wins behavior. This is personal context separation, not team membership
or a new account authorization boundary. Account RLS remains authoritative.

Native connector selections become workspace defaults for new chats. Explicit
per-chat toggles override defaults. Linked handoff chats inherit context but NOT
connector authorization. GitHub/Supabase OAuth sessions have workspace-specific
encrypted HttpOnly cookies (primary keeps backward-compatible cookie names).
Approvals bind workspace as well as owner, provider session and selected target.
On another device, reconnect OAuth if that device lacks its private session.

## Cloudflare setup

Connectors → **ربط Cloudflare الآمن** (also available in Builder next to Push).
Supply Account ID and a user API Token, not an email/global API key. Grant only
the necessary account resources: Cloudflare Pages Read/Edit to list/inspect/deploy
Pages, Workers Scripts Read to inspect Workers; optional KV/R2 read permissions
for their existing list actions. Worker-only read tokens are supported. Missing
permissions are actionable errors; lists show partial-permission warnings.

The browser sends the token once in the authenticated same-origin connect POST,
clears its password field immediately, and never saves it in localStorage/settings
or receives it back. Pages verifies active token/account access and AES-GCM seals
it using the existing SESSION_SECRET before writing to the Studio DB vault. Only
ciphertext is stored. Vault RLS is owner-scoped, and the sealed data additionally
binds owner/workspace. Status/resources/read/selection APIs return allowlisted
metadata only, never raw upstream objects or credential/env values. Rotation of
SESSION_SECRET requires reconnecting. Vault sessions expire after 90 days; token
revocation/expiry remains enforced upstream. Disconnect removes only this
workspace's connection; no external project is deleted.

Select an existing Pages project or Worker. Read actions include resource lists,
recent deployment status/branch/commit/created_at, and environment variable names
(all values masked). Workers do not expose Git branch/commit through this endpoint;
those fields are null rather than invented. UI offers paginated resource lists.

`trigger_deployment` works ONLY for the selected Pages project. It uses the same
prepare → explicit confirmation → confirm → execute HMAC-SHA256/JTI flow as
GitHub/Supabase. New builds use the verified production branch; retry accepts a
failed/cancelled deployment ID and displays that deployment's branch/commit.
No Worker deployment, arbitrary provider URL, global API key, deploy-hook bypass,
automatic retry or unattended deployment is allowed. Requests are consumed
atomically in the existing Studio replay ledger before upstream writes. A success
message means **deployment requested**, not **deployment finished**; inspect
recent deployments for completion. Chat and Builder both use this guarded path.

## Database migrations

- `20261206_workspaces_cloudflare.sql`: additive workspace columns/indexes and
  owner/workspace encrypted credential vault. Existing application data preserved.
- `20261207_cloudflare_vault_privileges.sql`: explicitly removes provider default
  TRUNCATE/TRIGGER/REFERENCES grants before granting CRUD. TRUNCATE bypasses RLS,
  so it must not be left behind by Supabase default privileges. The first migration
  also includes this hardening for clean installs; the follow-up covers databases
  where an initial version was already applied.

Both were applied to production `hqrprutdylqjjhceprxk`, matched to the public
production `/api/config` and ACTIVE_HEALTHY project. Production metadata confirms
RLS, owner policy, primary defaults and limited grants. A rollback-only production
transaction verified owner access, cross-user read/update denial and absence of
excess grants, with no retained test credentials or changes to user content.

## Validation

`npm run test:workspaces-cloudflare` covers workspace/account/context isolation,
legacy primary data, metadata restore, no client credential persistence, real
PostgreSQL migrations/RLS/default-privilege hardening, authenticated HTTP routes,
AES-GCM vault, permissions, safe response projection, HMAC/JTI guarded deployment,
retry, replay and changed-target denial. Provider HTTP is mocked.

`node scripts/workspaces-browser.mjs` covers real Chromium at 360/390/430/1440:
sidebar create/rename/switch/reload, project/history isolation, Cloudflare token
form, target selection, masked env names, cancel/confirmed deployment, no token
in browser storage, and no document horizontal overflow. Existing context/cache
browser scenarios and all regression suites are also run. Optional browser deps:
`npm install --no-save --package-lock=false playwright-core @sparticuz/chromium`.

No actual customer Cloudflare token or live deployment through the NEW connector
was available for testing. Local tests do not certify physical devices or account
permissions. Deployment status for this Studio update is checked separately.
