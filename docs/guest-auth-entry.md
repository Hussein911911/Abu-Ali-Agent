# Guest authentication entry

- Signed-out visitors get header Log in / Create account actions. Mobile uses a separate header row so composer and navigation controls do not overlap.
- In public mode, guest send is intercepted before clarification, background dispatch, CI/workflow handling, conversation creation, message recording, or AI calls. The bottom sheet reuses the existing email/password authentication implementation. No unsupported Google/social sign-in is advertised.
- Draft handoff is explicit and memory-only while the sheet is open. Closing it leaves the text in the existing composer but clears the pending handoff. Reload does not retain the handoff. Navigation, workspace changes, sign-out, and other account transitions close it.
- Successful guest sign-in resumes in a fresh chat scope with only the typed text in the composer. It does not send automatically and does not transfer files, connectors, rules, history, project selections, or credentials. Attachments need to be reattached. The user reviews and sends again.
- The sheet has a labeled modal dialog, backdrop, initial focus, keyboard focus loop, Escape/close handling, inert background, restored focus, bounded scrollable height, reduced-motion support, and theme-aware colors.

## Validation
- Build/typecheck, smoke and all 35 existing test suites passed.
- `scripts/guest-auth-browser.mjs`: 360/390/430/1440px × dark/light; header entry points, signup mode, focus trap, Escape/focus return, normal and background-send guest gating, no guest message/conversation or AI calls, no draft in localStorage, validation, authentication error/retry, text-only resume, explicit resend, no page errors or horizontal overflow.
- Existing eight-case settings/account and six-case button-audit browser suites passed.
- Authentication and AI calls in browser tests are mocked. No production authentication guarantee, secrets changes, backend auth changes, external writes, merge or deployment performed.
