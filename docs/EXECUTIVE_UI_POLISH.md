# Executive mobile-first workspace polish

- Production signed-out startup opens the existing Settings authentication surface, styled as a centered obsidian glass card. Navigation to local workspace remains available; no new auth gate or authorization privileges were added.
- Existing signIn/signUp/signOut functions remain in place. Email/password now use a real autocomplete form, mobile 16px inputs, a reveal toggle for the entered password only, and inline validation/error feedback. Server deployment config and advanced manual fields remain separate.
- Header has navigation drawer, centered Chat/Builder segment, and a compact Supabase/GitHub status + account cluster. Drawer retains Images, Settings and conversation history access. Keyboard Escape/focus trapping is supported.
- Existing model selector was moved into the composer without changing routing. Attachments, connector controls, stop/send and confirmations remain wired to their original handlers. Composer remains in the flex chat pane bottom, including on mobile.
- Existing Builder Chat/Code/Preview panes remain intact; their mobile switcher gets sticky styling and 44px targets.
- Settings connection cards read only server status/public resource metadata; Switch opens the existing native OAuth picker. Disconnect uses the existing endpoint, explicit confirmation and local unlink. Manual fields are collapsed, not removed.
- No gateway authentication, OAuth endpoint, callback, token encryption or multi-model routing changes.

## Verification

Build/typecheck, smoke (including autofill/toggle/inline validation/collapsed manual fields), OAuth 49, OAuth UI 15, connection cards 6, security 88, providers 62, workerd 17, migration 30 and schema 43 checks pass. DOM tests do not establish real-device pixel rendering. CSS uses compact header labels at mobile widths and bounded drawer/dialog/popover widths for 360–430px screens. Live visual testing and real OAuth account consent are still recommended after Pages deployment. Existing four development dependency audit findings are unchanged.
