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

The top bar displays the active workspace name on its own ellipsized line above
the current chat/project title. Its menu also offers workspace switching; the
sidebar remains the create/rename management surface. Long Arabic/English names
stay bounded on mobile. The composer `+` menu lists Connections, Supabase,
GitHub, Cloudflare, Attach image or file, and linked context together.

Native connector selections become workspace defaults for new chats. Explicit
per-chat toggles override defaults. Linked handoff chats inherit context but NOT
connector authorization. GitHub/Supabase OAuth sessions have workspace-specific
encrypted HttpOnly cookies (primary keeps backward-compatible cookie names).
Binding a native connector to a chat now starts with its effective inherited
profiles (rather than an empty list), replaces only the same native provider,
and preserves other inherited connectors. Explicit per-chat opt-outs still win.
GitHub profiles retain the verified default branch when supplied by OAuth;
Cloudflare account identity stays server-side while profiles carry safe target
name/kind only. Explicit Cloudflare target selection also binds the active chat
when it already has per-chat overrides. Linked handoff context still does not
automatically grant connector authorization.

Approvals bind workspace as well as owner, provider session and selected target.
On another device, reconnect OAuth if that device lacks its private session.

## Cloudflare setup

Connectors → **ربط Cloudflare الآمن** (also available in Builder next to Push).

### Secure connection card

Opening Cloudflare from Connectors/Builder first shows the same visual secure
card vocabulary as GitHub/Supabase: Studio/Cloudflare badges, secure-connection
heading, primary continue/check action, secondary **Already authorized? Continue**,
and the server-backed security footer. Both actions recheck authenticated status
before proceeding into account/Pages/Worker selection for the active workspace.
The selector highlights the active workspace, a single **ربط الهدف بالمساحة**
primary button and compact **النشرات / تحديث** secondary actions. Pagination,
masked environment-name reads, guarded deploy/retry, disconnect, manual account
ID and personal-token controls remain inside closed advanced sections.
**تحديث** refreshes the selector and safe metadata without
triggering a deployment. Existing deployment actions still require confirmation.

**Open Cloudflare dashboard ↗** is a fixed external HTTPS link with
`noopener noreferrer`, not a new OAuth flow or token-exchange endpoint. Logging
into that dashboard does not grant this Studio new permissions; Continue always
checks the existing server/vault connection. No environment token input exists.
If no connection is configured, the existing personal-token fallback remains
available after continuing. A server-backed selector also keeps an explicit
advanced personal override; its form is created only on opt-in, removed when
collapsed, and uses an accurate personal-token disclosure instead of the
server-only footer. Environment credentials are never returned or copied.

The card reuses OAuth visual classes with Cloudflare-scoped layout rules. The
existing modal lifecycle is retained, with a named dialog, keyboard focus trap,
close/Escape handling and session/workspace epoch checks. Its shared-stack z-index
keeps later deployment-confirmation dialogs above it. Mobile actions have 44–48px
touch targets; selectors/content are constrained to the card width.

`npm run test:cloudflare-ui` covers card/actions, safe dashboard link, status-only
launcher, continue/refresh, opt-in personal disclosure, recovery, focus restoration
and late session responses. `scripts/workspaces-browser.mjs` additionally checks
card bounds, branding, no default token input, both continue buttons and keyboard
focus wrapping in all 12 viewport/credential scenarios below.

### Automatic Pages environment connection

Configure **Production** Pages Functions secrets/variables `CLOUDFLARE_API_TOKEN`
and optionally `CLOUDFLARE_ACCOUNT_ID`, then redeploy. They are read exclusively
from the request's server `env`; no build-time/public JS injection, settings,
localStorage, or `/api/config` export is used. A saved personal token for the same
owner/workspace takes precedence; an invalid personal connection fails closed
rather than silently switching accounts. Without one, authenticated status returns
`connected: true, source: "server_env"` and safe selection/guard metadata. This
means a credential is available, not a promise that its provider permissions are
valid; actual reads verify Cloudflare access and report missing permissions.

With an account ID, users immediately choose Pages/Worker targets without entering
a token. Without it, the drawer lists accounts (requires Account Read permission),
then accepts a selection or manual **Account ID only** if discovery is unavailable.
A single discovered account is verified automatically. For later account pages,
use the account ID field (`GET accounts?page=N` is also supported). Server-configured
account IDs cannot be overridden without explicitly connecting a personal token.
An optional collapsed personal-token form remains available.

The environment credential is used only in memory for Cloudflare Authorization.
It is **never persisted, even inside encrypted vault data**. Only an encrypted
owner/workspace/account/target marker is stored in the existing RLS vault, with
its normal 90-day expiry. Missing environment credentials disconnect that marker;
expired/corrupt ciphertext requires clearing/reconnecting rather than ignoring
vault errors. Each user/workspace gets an independent selection. Removing a
personal connection restores the environment default; clearing an environment
selection does not remove the deployment-wide secret. Environment rotation,
account changes and target revisions invalidate outstanding approvals; HMAC and
atomic single-use JTI deployment confirmation remain mandatory.

**Sharing boundary:** the environment token grants every authenticated Studio user
access to its permitted Cloudflare resources. Workspace isolation separates saved
selections, not Cloudflare permissions. Use a narrowly scoped token and restrict
Studio access accordingly; no anonymous access or new service-role key is added.
No new database migration is required for this fallback.

### Personal token option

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
retry, replay and changed-target denial, environment fallback/precedence, account
discovery, credential-free encrypted markers, token rotation, account changes and
owner/workspace isolation (65 checks). Provider HTTP is mocked. Real workerd also
checks environment status/resources and upstream-only credential forwarding.

`node scripts/workspaces-browser.mjs` covers real Chromium at 360/390/430/1440:
sidebar create/rename/switch/reload, project/history isolation, Cloudflare token
form plus automatic server-env connection with/without account ID (12 scenarios),
target selection, masked env names, cancel/confirmed deployment, no token
in browser storage, and no document horizontal overflow. Existing context/cache
browser scenarios and all regression suites are also run. Optional browser deps:
`npm install --no-save --package-lock=false playwright-core @sparticuz/chromium`.

No actual customer Cloudflare token or live deployment through the NEW connector
was available for testing. Local tests do not certify physical devices or account
permissions. Deployment status for this Studio update is checked separately.

## Binding readback and safe resource diagnostics

The saved server selection is authoritative. Resource pagination pins that target
in the selector even when it is absent from page one, including after reload or
refresh. After select POST the UI reads status and checks workspace/name/kind and
revision before changing local profile/bindings or acknowledging success. Failed
resource loads clear stale choices and disable binding; retries remain available.
A saved target absent from a list does not grant new access: the server still
verifies the target live on select/read/write.

Resource listing returns `resourceErrors` for partial failures and an allowlisted
`CLOUDFLARE_RESOURCES_FAILED` response if both lists fail. Each diagnostic has
`resource` (pages/workers), a fixed safe `code`, normalized `httpStatus`, and
`upstreamStatus` only when a real upstream HTTP response exists. The UI displays
the API response status for total failure and each resource diagnosis, including
Cloudflare HTTP status where known. Permissions (401/403), throttling (429),
not-found (404), service failures, network/timeout, denied redirects and malformed
payloads are not all labeled permission errors. No raw provider error text,
headers, request URLs, tokens or ciphertext is included. Partial warnings survive
successful bind feedback. Auth, RLS, HMAC/JTI and rate-limiter rules are unchanged.

Regression coverage reproduces later-page selection/readback, refresh/reload,
failed readback with no local profile replacement and refresh/reload on
360/390/430/1440px. Safe 500/403 mixed errors and retry are additionally checked
on 360/390/430px. Provider HTTP is mocked; live token permissions are
not certified by these tests. No database migration is required.


### Pages list HTTP 400 investigation (2026-12-03)

Resources used `GET /client/v4/accounts/{accountId}/pages/projects?per_page=50&page=N`.
Cloudflare's Go SDK documents a maximum **10** for Pages `per_page`:
https://github.com/cloudflare/cloudflare-go/blob/main/pages/project.go (`ProjectListParams`).
The endpoint and pagination parameter names are correct, but 50 exceeds that limit.
Resources now requests Pages with `per_page=10`; Workers keeps `per_page=50`.
The shared page index is normalized to an integer 1–100. The existing More action
continues paging both lists independently by that index and deduplicates results.
Connect's access probe already uses `per_page=1` and is unchanged.

Account resolution is unchanged: saved personal credentials/account take precedence;
server mode uses configured `CLOUDFLARE_ACCOUNT_ID`, otherwise the workspace's saved
account marker. A missing/invalid account fails locally with 409 before resources.
Both resource lists and direct target verification use the same resolved account and
credential. A successful direct Pages target read therefore argues against a missing
account or blanket Pages denial, but does not independently prove live list access.
No account discovery, credential fallback, select persistence or confirmation/HMAC/jti
logic is changed. No token/ciphertext inspection or live authenticated provider test
was performed. The old oversized request is reproduced as a mock 400 before the fix;
the corrected request passes the enforcing fixture. Unexpected remaining 400s retain
safe upstream 400/API 502 diagnostics without exposing provider error bodies. Partial
success stays HTTP 200 with per-resource warnings, so usable Workers are not discarded;
502 for the overall resources call occurs when both resource lists fail with a service
class error, while 502 inside a resource diagnostic describes that individual failure.

### Verified binding completion UX

Cloudflare enters a dedicated `تم الربط ✓` state only after select → independent
status readback → local workspace binding all succeed. It shows escaped target,
workspace and credential-source labels (never credential values). Return after
1200ms, Return now, and Stay actions share an ephemeral presentation helper.
Stay restores the selector including partial-resource warnings and deployment
controls. Errors stay in the selector with its existing bind/refresh retry actions;
no success timer is started on errors. Existing local/manual connector save forms
use the same completion treatment; OAuth authorization and deployment confirmations
are deliberately not interpreted as target-binding success.

Return closes the overlay without creating a new chat or changing the active chat.
A dismissible 12-second status note is inserted next to the chat messages, not into
conversation history, model context, localStorage or cloud sync. Without an active
conversation its copy correctly describes workspace inheritance for a new chat.
The timer checks session epoch, workspace and conversation before returning; modal
close clears Cloudflare's timer. Notes clear on session/workspace/chat changes.
No backend credential, auth, HMAC, atomic-jti, routing or schema changes are needed.
