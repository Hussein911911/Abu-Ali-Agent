# Compact generated-image messages

Generated Chat image cards now keep the image prominent and collapse the long generation caption into a native `details` disclosure labelled **Prompt**. The full prompt stays available in auto-direction escaped text, Copy prompt, the image viewer, and Regenerate. Stored messages/images are not rewritten or migrated.

Recognition and extraction live in presentation-only `generatedImageMessage` in `media-cues.js`. Original local image prompt metadata takes precedence, then matching gallery prompt, then the legacy saved caption. The intro and actual Markdown image stay visible. Ordinary unrecognized image explanations and user attachments keep their prior rendering; errors without an image never become generated cards.

Existing action selectors and handlers are retained. Generated cards use short desktop labels (Open, Save, Prompt, Redraw), and four 44px icon buttons at widths up to 430px. Each has a specific tooltip and accessible name (Open image, Download image, Copy prompt, Regenerate image). The footer retains time and resolution with compact type, an accessible role glyph, and icon-only Copy message. Unrelated messages, Image Studio gallery, the full-screen viewer, palette, auth/OAuth, model routing and image gateway behavior are unchanged.

## Validation

- TypeScript and production build pass.
- `test:media-cues`: 37 checks, including closed-by-default disclosure, legacy caption extraction, exact prompt metadata precedence, ordinary image prose preservation, no error-card false positive and compact accessible footer.
- Existing media 40, image-actions 12, image-rendering 12, smoke, OAuth 49, OAuth UI 28, connection-cards 6, security 88, providers 62, workerd 19, migration 30 and schema 43 pass.
- Optional real Chromium `scripts/media-cues-browser.mjs`: 360/390/430/1440px with actual Chat/Gallery modules, production CSS/CSP and built React chrome. Tests long English/Arabic prompt with HTML-like text, collapsed default and keyboard expansion, exact full-prompt clipboard write, wrapped expansion without overflow, single-row 44px mobile actions, exact prompt sent on Regenerate through a mocked image gateway, viewer downloads, nested icon clicks and navigation. Original image-browser suite still passes its 16 scenarios.
- Optional browser tests require unsaved playwright-core and @sparticuz/chromium, and `npm run build` first. They use fixtures/mocked authentication, not live provider generation or physical iOS/Android save-sheet certification.
