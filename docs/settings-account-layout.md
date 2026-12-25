# Settings and sidebar account

## User-facing destinations
- Settings: appearance, AI preview behavior, chat-connector guidance, image preferences, backup, and collapsed advanced settings.
- Account: sign in / create account, sync state, manual sync, sign out, auto-sync, and collapsed manual connection diagnostics.
- The account row below conversation history opens account/settings choices. Escape closes the choices and restores focus to the account row.
- Signed-out launch opens Chat; server authentication requirements remain unchanged. No account or credential inheritance is added.

## Implementation boundaries
`app.js` adds the account destination. `settings.js` keeps one shared implementation of account validation and lifecycle handlers; sections outside the chosen destination are hidden and inert, not duplicate account forms. Account changes continue to use the existing session, sync, and owner-isolation implementation. Provider-specific legacy defaults are collapsed. Local data deletion is behind a separate disclosure and retains its confirmation. Migration visibility remains controlled by owner authorization and is tucked inside advanced settings.

No runtime dependencies, deployment configuration changes, secret rotation, external writes, or manual CI workflow dispatch were added.

## Validation
- TypeScript/build and smoke passed.
- All 35 existing test suites passed (fresh-start updated to expect Chat for signed-out startup; smoke updated for separate backup and account destinations).
- New `scripts/settings-account-browser.mjs`: 360/390/430/1440px × dark/light. Checks footer menu/Escape/focus, destination separation, collapsed legacy controls, preference persistence, validation, password toggle, mocked login/sync/logout, hidden unauthorized migration panel, no page errors, no horizontal overflow and no connector writes.
- Related browser suites passed: cleanup navigation, design system, legacy boundary, media cues, button audit, chat workspaces, fresh start.
- Browser login/sync/logout are mocked; these checks do not prove production Supabase connectivity or live external account behavior.
