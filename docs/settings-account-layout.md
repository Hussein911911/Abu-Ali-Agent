# Settings shortcut and minimal account

## Current destinations
- A standalone, icon-only Settings button sits beside the account identity below conversation history. It has an accessible label, keyboard activation, visible focus, and a 44×44px target.
- The account row opens Account directly; there is no account/settings disclosure menu or duplicated “account and settings” caption.
- Settings contains appearance, AI behavior, chat-connector guidance, image preferences, backup, and collapsed advanced preferences.
- Account contains email/password sign-in or account creation when signed out; when signed in it contains the account identity and sign-out. No manual sync action, sync timestamp/status, auto-sync switch, legacy key-sync switch, project URL, public-key field, or manual connection disclosure is rendered.

## Boundaries
`account-view.js` is a separate minimal implementation using the established Supabase authentication module. `settings.js` no longer builds a hidden account form or connection-credential fields. The owner migration/export panel is no longer mounted on the normal Settings surface; its underlying authorization implementation is unchanged. Existing optional GitHub/image legacy preferences are not modified or deleted by this account cleanup.

This is removal of UI, not deletion/rotation of credentials or cloud data. Background sync settings, session isolation, backend authentication requirements, connector confirmation, and storage protections are unchanged. Session-driven sync still belongs to `sync.js`. No dependencies or deployment configuration changed.

## Validation
- Build/typecheck, smoke and all 35 existing test suites passed.
- `settings-account-browser.mjs`: 360/390/430/1440px × dark/light; direct Settings shortcut/keyboard/target size, distinct destinations, absence of account connection/sync controls from DOM, preference persistence, invalid form feedback, password toggle, mocked sign-in/sign-out, zero page errors, no overflow, no connector writes.
- Related browser coverage passed: legacy boundary, media cues, cleanup navigation, design system, and six-case button audit.
- Browser auth and service calls are mocked; production login/connectivity and live external writes are not asserted. No merge or deployment was performed for these changes.
