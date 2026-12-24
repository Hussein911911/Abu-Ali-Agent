# Compact composer and unified connector target sheets

Uses the established Ink & Brass tokens and the pinned UI UX Pro Max source documented in `ui-ux-pro-max-design.md`. No runtime dependencies or remote assets were added.

## Composer

- Slash commands and chat connections are 44×44 SVG icon controls inside the composer toolbar, alongside attachment/actions, neutral model selection and send. The input can still grow independently; the tools remain one compact row at 360/390/430.
- Accessible names, native title tooltips, slash disclosure state, keyboard navigation and visible focus are preserved. The input delegates its focus ring to the enclosing composer surface.
- The former separate slash button and duplicate header connector entry are removed. Settings directs users to the in-chat icon. Header New Chat, history/account and project controls remain available.

## One catalog-driven pattern

`CONNECTOR_TYPES` / `CONNECTOR_CATALOG` drive every card, including GitHub, Supabase, Cloudflare, n8n, Telegram and REST. Every main card has exactly one chat-scoped switch and one target-selector icon. There are no nested profile toggles or extra Connect/dashboard links on the main cards.

Selecting a target **does not turn on a disabled connector**. An enabled connector retains enablement when its target changes. Turning off removes all profiles of that service from the active chat's binding list, without deleting profiles, stored secrets or remote resources. Turning on binds only the explicitly chosen profile. A missing target opens the picker instead of guessing.

`settings.connectors.targets[conversationId][type]` stores only an opaque selected profile ID, independently of `bindings[conversationId]`. Existing bound profiles remain discoverable as a legacy fallback. Profile lookup and conversation lookup are scoped to the active workspace. New Chat/reload retains the existing clean-start policy; reopening the original chat restores its target and toggle state.

## In-place picker and fixed adapters

The selector changes the body of the same connector dialog to a matching sheet with back navigation, search, real loading skeleton, helpful empty/error states and retry. Selection is a button with a selected state, not an authorization card. Local profile setup/edit/delete is progressively disclosed behind Advanced and retains the existing consent form and service-role restrictions.

`connector-targets.js` contains fixed adapters:

- GitHub: authorized repository pages and server-side repository selection.
- Supabase: organization/project metadata and server-side project selection. Only the existing public anon/publishable key is returned through the established bridge; OAuth credentials remain server-side.
- Cloudflare: Pages/Worker metadata, pagination, partial-resource warning, server-side selection and matching workspace/target/revision readback before local metadata persistence. No server_env token is requested or stored in the browser.
- Other catalog connectors: explicitly saved local profiles through the same row/selector pattern. A future remote service needs a fixed list/select adapter, never an API route supplied by resource data.

Search filters the fetched pages; it is not a claim of searching an entire remote account. Cloudflare offers an additional page until the API returns an empty page. Account authorization or server-account setup is available from the picker Advanced disclosure through the existing secure setup flow. This deliberately closes the parent dialog to avoid nested focus traps. Existing Cloudflare publish/diagnostic controls remain there and keep their separate explicit confirmations.

## Safety

Epoch, workspace, active-chat and picker-generation guards fence late list/selection effects, back navigation, account changes and chat switches. Browser gateway helpers also capture workspace before awaiting token refresh and re-check it after response. Target selection changes connection metadata only; it never calls prepare/confirm/execute/dispatch or applies project files. HMAC/single-use-jti authorization, Workspace Rules, bounded-local limiting and app-safe-v2 projection remain unchanged. The safe sync projection strips secrets as before; the new target map contains IDs only. No database or secret migration is required.

## Verification

- `npm run test:connector-targets`: target-versus-enable semantics, replacement, separate chat selections, missing/foreign profiles, secret-free projection, stale selection and delayed response fencing, catalog row shape and scope cleanup.
- `node scripts/composer-connectors-browser.mjs`: 360/390/430 × dark/light, single-row geometry, slash drafting, all six card patterns, three remote pickers, skeleton/search/empty/retry, target persistence on reopening after reload, New Chat isolation, stale picker closure and zero external writes/horizontal overflow.
- Existing smoke now tests the selector-before-toggle flow and advanced manual form's service_role rejection. OAuth UI expects no duplicate header entry. Workspace/mediator browser fixtures enter the new selector/setup and loading paths while preserving their confirmation and isolation assertions.
- Full build/regression and existing mobile suites are run before release. Browser provider/connector HTTP is mocked; local checks are not evidence of live-provider calls or production writes. Production deployment is verified separately by the exact merged main SHA's Cloudflare check. The user's first manual studio-check dispatch remains reserved for `/ci`.

### Local release results

TypeScript/build and smoke passed. All 35 registered unit/regression suites passed, including 16 new target-selection checks. All nine browser scripts passed: composer-connectors, design-system, lifecycle-rtl, calm-chat, mediator-loading, clarification, closed-loop, background and workspaces. The new composer suite covers six mobile/theme scenarios; workspaces covers all 12 viewport/credential scenarios. Final scoped-enable refinements were rebuilt and rechecked with the new browser suite, smoke, OAuth UI and target tests. No studio-check dispatch, database migration or secret operation was performed.
