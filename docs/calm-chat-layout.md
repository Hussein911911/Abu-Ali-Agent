# Calm chat layout and neutral assistant identity

## Presentation-only changes

- Neutral dark/light surface tokens, crisp borders and quieter typography. New Chat has two quick prompts; the remaining prompts sit under a native keyboard-accessible “View more · المزيد” disclosure.
- Compact header retains sidebar navigation, workspace actions/rules, one connector entry and Project Drawer. An icon-only New Chat calls the existing isolated-chat bridge. It is disabled in settings.
- Composer retains attachments/actions, mode and Send/Stop behavior without adding connector entries or panels. Mobile input uses 16px text and safe-area padding.
- Unified task state is a collapsed native disclosure by default. Its summary prioritizes a failed/waiting/working/monitoring stage, and expansion preserves the complete draft/local/CI/PR/deploy facts plus draft-only background disclaimer. Live updates retain disclosure state and keyboard focus. No execution state or authorization semantics changed.

## Provider-name policy

Normal message footers show Abu Ali rather than the fulfilled engine name. Thinking/status labels never render the engine tag, and routing mode text/title is `Auto` or `يدوي`. The selection toast is neutral as well. Actual fulfilled-provider metadata and routing/fallback behavior are unchanged.

Manual engine/model selection remains available only after opening the model picker and explicitly expanding **Advanced · إعدادات المحرك**. This is optional configuration, not a normal-turn routing badge. Advanced details remain open while switching engines. Popovers reposition after size changes so expanded controls remain reachable on narrow screens.

This policy covers application-generated identity/status chrome; user-authored text or an answer specifically discussing an AI provider is not censored.

## Security boundary

No API, authentication, credential, schema, sync, provider-routing or confirmation-gate implementation changes. Dedicated conversation workspaces, app-safe-v2 secret-free settings sync, Workspace Rules, bounded-local/configured limiter, HMAC-SHA256 and atomic Supabase single-use jti approvals retain their existing contracts. Tests use intercepted synthetic HTTP; no live studio-check workflow was dispatched.

## Local verification

- TypeScript check and production build.
- Smoke and all 31 test:* regression scripts.
- New `node scripts/calm-chat-browser.mjs`: 360/390/430px, both themes, expandable prompts/task facts, provider-neutral historical footers and active streaming status, manual-mode title, explicit advanced provider access, header New Chat isolation and zero horizontal overflow/external writes.
- Existing navigation cleanup, chat workspaces, legacy boundary, project drawer, closed loop, GitHub CI, background, clarification and NVIDIA browser suites.
- Workspace/Cloudflare browser compatibility: 12 combinations (360/390/430/1440px × personal/server_env/server_env_account), including real UI fallback with neutral success footer while verifying the actual Groq→Gemini HTTP sequence in the fixture.

Production deployment is verified separately using the Cloudflare check attached to the merged commit, not inferred from these local results.
