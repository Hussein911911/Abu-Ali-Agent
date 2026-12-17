# Cleanup step 1: one navigation/account/connector surface

## Product entry points

- The sidebar contains New Chat, Search, grouped conversation history and an account identity footer. The redundant Chat navigation row, Terms/Privacy utility block and footer Connectors trigger are removed.
- The account footer opens existing Account/Settings. The header instead displays the current conversation/project title and its actions. It no longer presents account identity as a project menu trigger. In Settings the title action is disabled, so account preferences do not open project/workspace actions.
- New Chat is available from the sidebar, not duplicated in the header menu. Existing Workspace Rules, workspace switching and project actions remain in the title menu.
- **الربط / اتصالات المحادثة** in the header is the single visible top-level connector entry. It opens the existing connectors modal; no new panel or route is introduced. Its primary cards show GitHub repository/branch, Supabase project and Cloudflare Pages/Worker target and the existing read-only live connection/guard status for the current chat. Other integrations are retained under advanced details.
- Connector management is removed from the + menu, project drawer, sidebar utilities, hidden OAuth service-pill header and Settings connection cards. Settings points to the header instead of rendering another Connect/Switch surface. Legacy manual settings and all user keys remain untouched and available under their existing advanced controls.

Connecting a service inside the unified modal opens its existing OAuth/Cloudflare dialog. The parent modal closes first, avoiding stacked connection dialogs. Sequential metadata reads stop on account/workspace changes or close. Existing server checks still determine authorization; a saved label is not proof of access.

Opening connectors before the first message creates the conversation in the already reserved chat scope and remounts the composer against that same conversation. Sending afterward cannot silently create a second conversation with different bindings.

## Composer and drawer

The + menu is grouped into attachments, quick actions (clarify, background, publish) and chat context helpers. The separate visible background-send button and repeating connector-context strip are hidden in the unified product shell. Background remains available from + and via `/background` / `/bg`; slash shortcuts remain available from the existing quick-command control. The Auto pill is now simply **Auto**; routing, manual provider selection, fallback and actual fulfilled-provider response notes are unchanged.

The project drawer has one **Changes** tab; the redundant View all changes button is removed. Preview, Code, files, before/after comparisons, explicit PR/check reads, HTML download and continue-in-chat remain. Per-service connector buttons are removed from this panel because the header owns that entry.

Labels now match behavior:

- **جهّز مسودة بأفضل تقدير** replaces the misleading clarification skip label. Its behavior remains draft-only, never auto-send or execute.
- **نشر المشروع** replaces the long closed-loop label, without changing `/workflow`, its actions, or its confirmations.
- Settings labels the old provider preference as a legacy-path preference and separately explains that new chats start in Auto and can be changed individually.
- Connector copy says keys are **displayed masked**, not that masking is storage encryption. Dashboard links say **لوحة الخدمة**, distinct from authorizing/binding a service.

## Preserved boundaries

No user key is purged, replaced, migrated or automatically revealed. No secret-storage format, database table/migration, auth rule, server endpoint, rate-limiter or confirmation implementation changes. Existing per-chat workspaces, profile bindings and opt-outs remain. Account/workspace scope changes still invalidate pending UI work. Workspace Rules, Auto/manual/fallback, quick commands, `/ci`, `/clarify`, `/background` and publish confirmation gates remain available.

HMAC-SHA256 approval signing, authenticated server-side checks, atomic single-use Supabase JTI replay consumption, owner RLS, server_env credential exclusions and bounded-local behavior are unchanged. Native OAuth still runs in the existing server-managed path. No live `studio-check.yml` dispatch is performed; first live run remains the user's confirmed `/ci` decision.

This step intentionally does not implement the separate task-state-machine, durable diff-baseline or legacy-secret migration roadmap steps. Existing source/display-comparison and repository-metadata limitations remain as documented.

## Verification

- `npm run build` / TypeScript and all package smoke/test suites.
- `node scripts/cleanup-navigation-browser.mjs`: actual app at 360/390/430px; account-only sidebar/footer, no header New Chat, one connector entry, three scoped service targets/statuses, no connector triggers in + or drawer, grouped helpers, compact Auto composer, one diff entry, Settings explanation, unchanged fixture key, and no automatic writes or horizontal overflow. Includes opening connections before sending and retaining the same conversation afterward.
- Existing OAuth UI regressions still exercise authorization, scope capture, selection, disconnect and forged-message rejection through the existing OAuth event contract rather than removed header pills.
- Existing background tests use the surviving grouped + action; clarification uses the renamed draft button; project-view tests use the surviving Changes tab. Other behavior assertions remain.
- Existing per-chat, project drawer, clarification, background, CI and closed-loop browser suites at all three mobile widths, plus the full workspace/Cloudflare viewport/credential matrix.

No new runtime dependency is required. Optional browser-test packages are local-only and not added to the lockfile.
