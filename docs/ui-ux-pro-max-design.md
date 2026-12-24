# Abu Ali Studio — Ink & Brass

## Direct source, not a generic theme

Inspected the actual [nextlevelbuilder/ui-ux-pro-max-skill repository](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill), pinned at **96cb393334889490f551333ebbc0257852df712e**. Downloaded that exact archive for inspection; no third-party agent instructions were installed in this project, no runtime dependency was added, and no upstream code runs in production. Its MIT notice is retained at `docs/third-party/ui-ux-pro-max-LICENSE`.

Source links below are pinned to the inspected version:

| Source | Applied rule / local implementation |
|---|---|
| [SKILL.md](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/96cb393334889490f551333ebbc0257852df712e/.claude/skills/ui-ux-pro-max/SKILL.md) and [quick-reference.md](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/96cb393334889490f551333ebbc0257852df712e/.claude/skills/ui-ux-pro-max/references/quick-reference.md) | Contrast ≥4.5 for normal text, visible focus, keyboard navigation, no horizontal overflow, reserve loading space, progressive disclosure, reduced motion. Common presentation layer is `src/studio-design-system.css`. |
| [token-architecture.md](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/96cb393334889490f551333ebbc0257852df712e/.claude/skills/design-system/references/token-architecture.md), [primitive-tokens.md](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/96cb393334889490f551333ebbc0257852df712e/.claude/skills/design-system/references/primitive-tokens.md), [semantic-tokens.md](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/96cb393334889490f551333ebbc0257852df712e/.claude/skills/design-system/references/semantic-tokens.md) | 4px base with 8/12/16/24/32/48 spacing tiers, 12/14/16/20/28 typography, purpose-based surface/text/action tokens per theme; aliases bridge legacy components without backend changes. |
| [styles.csv](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/96cb393334889490f551333ebbc0257852df712e/src/ui-ux-pro-max/data/styles.csv), `minimalism-and-swiss-style` (`rtl_level: full`) | Whitespace, strong hierarchy, one accent, minimal effects, no decorative gradients. Rounded corners deliberately retained for an approachable Arabic personal studio rather than copying the style's square-corner recommendation literally. |
| [ux-guidelines.csv](https://github.com/nextlevelbuilder/ui-ux-pro-max-skill/blob/96cb393334889490f551333ebbc0257852df712e/src/ui-ux-pro-max/data/ux-guidelines.csv): Keyboard Navigation, Focus Appearance, Streaming, Confirmation Dialogs | Accessible drawer headings, active-chat `aria-current`, modal focus containment/return, genuine streaming without fake pacing, no loss of live stream node or chronological message order during concurrent clarification. Existing external confirmation gates remain authoritative. |

### Searches performed against the actual repository

Used its Python search tool with public, non-sensitive design descriptions only:

- `AI productivity workspace calm --design-system -p 'Abu Ali Studio'`: flat, typography-first direction was relevant. The suggested landing-page hero/video layout was **not** appropriate to an existing workspace and was not applied. Teal/orange and a remote Inter font were not adopted: the app retains Babylonian brass branding and its Arabic-capable local system font stack.
- `minimal flat --domain style --rtl`: matched the mirrorable minimalism style above.
- `drawer navigation focus --domain ux`: keyboard, sticky navigation and focus rules.
- `streaming chat feedback --domain ux`: stream actual tokens rather than wait on a long spinner; no artificial character delays.
- `chat suggestion quick action --domain web` had no verified component match. A narrower UX query returned feedback and destructive-confirmation guidance, not a suggestion-card recipe. The two-tier suggestion title/description and clarification radio treatment are **local adaptations** of hierarchy, spacing and disclosure rules, not claimed upstream components.

## Local design contract

- **Identity:** ink canvas, slightly raised graphite panels, warm brass actions; chalk/ivory light theme. Accent is reserved for key actions, focus and selected context. Normal provider labels stay neutral.
- **Tokens:** `--studio-space-*`, `--studio-text-*`, `--studio-radius-*`, `--studio-fast/enter/ease`; semantic `--studio-canvas/surface/raised/text/muted/line/control/accent`. A drawer width and reading measure are shared component constraints. This scoped compatibility layer loads last after existing workspace CSS; no new app shell or panels.
- **Drawers:** 80px heading rhythm, small uppercase context, 16px title, clear metadata, dividers, 44px principal controls, non-colour active state, useful empty-state title/help. History keeps New Chat/Search/History/account. Connectors remains the single header entry. Project preview remains local and sandboxed; skeletons carry no project secrets or fabricated progress.
- **Reading:** 16px body, generous Arabic line height, 72ch assistant measure, physically right-aligned users and left-aligned assistants even in RTL. Metadata is subordinate but readable. Code stays LTR and scrolls inside its block; quote and before/after blocks get clear boundaries and text labels.
- **Pacing:** existing 120ms stream paint batching retained. Only newly presented messages enter (200ms opacity/4px movement); stream repaints do not reanimate. Readers who scroll up are not snapped back by background changes. All animation/transition is disabled under reduced motion. No pretend thinking delay.
- **Suggestions:** short titles and explanatory secondary text, restrained icon cues and expandable additional starters. Clarification options have radio-like selection affordance, trade-offs and inline custom input. They do not authorize writes. Terminal publish cards remain collapsed/dismissible and reopenable from the task strip.

## Verification and limits

`node scripts/design-system-browser.mjs` exercises welcome, empty/selected history, connectors, empty project drawer and expanded settings at 360/390/430 × dark/light. It measures representative computed text contrast (≥4.5), checks keyboard focus, principal composer targets, reduced-motion styles, concurrent stream-node identity and DOM/store chronological order, and asserts zero connector writes and viewport overflow. Screenshots are temporary test artifacts, not committed fixture data. This is targeted contrast testing, **not** a claim of complete WCAG certification.

The existing lifecycle RTL browser suite additionally verifies exact physical bubble edges and workflow collapse/reopen. Existing regression/security suites cover workspace isolation, app-safe-v2, Workspace Rules, bounded-local, and confirmation boundaries. No authorization, secret storage, replay-ledger, rate-limit, database or deployment-gate implementation was changed. No manual `studio-check.yml` dispatch is used.

Local source/tests are not deployed evidence. Release SHA and Cloudflare production checks are verified separately after merge.

### Release validation run

- TypeScript/build and smoke: PASS.
- All 33 pre-existing `test:*` suites: PASS; new `test:design-system`: PASS (50 semantic contrast pairs, attribution/motion/dependency checks).
- New design-system browser: PASS, six viewport/theme scenarios with five surface captures each.
- Lifecycle RTL browser: PASS, six viewport/theme scenarios.
- Existing calm-chat, mediator-loading, clarification, closed-loop and background browsers: PASS at all three mobile widths.
- Workspace browser: PASS, all 12 viewport/credential-mode scenarios (including desktop).
- Provider/connector HTTP is mocked in browser acceptance. This does not claim live-provider inference or an end-to-end production write test.
