# Compact UI icon cues

Presentation-only refinement of the existing interface. No new tool execution, keyboard shortcuts, provider calls, connection changes or backend changes.

## Scope

- Existing currentColor inline SVG style reused for Chat title, role avatars/metadata, timestamps, engine status tag, handoff and Preview/Code shortcuts.
- Open image, Download, Copy prompt and Regenerate retain labels, selectors and handlers, with small decorative icons. Viewer zoom swaps both its label and icon safely even when clicking nested SVG/label elements.
- Image Studio Gallery/options/model/time labels get small cues. Icon-only gallery controls retain tooltips and gain explicit accessible names.
- Existing sidebar navigation glyphs and workspace panel/chevron are crisp SVGs; React header/sidebar actions remain unchanged. No OAuth dialogs or connector logic altered.
- Ready Chat images show a compact resolution badge inside the existing metadata row. Gallery reuses its existing resolution badge. Reduced aspect ratio is exposed in title and accessible description, not a separate wider badge/row. Missing or invalid dimensions produce no misleading badge. Size reflects the stored generation dimensions, not a claim about decoded pixel dimensions.
- Existing containers, palette, padding, margins, gaps, touch sizes and layout rules remain unchanged. Only 12px icon sizing/alignment and compact badge rules are appended. Icons inherit foreground color and are hidden from screen readers; visible control labels remain intact and role avatars have accessible labels.

## Validation

- TypeScript and production build pass.
- `npm run test:media-cues`: 28 checks covering ratio reduction, invalid metadata, escaping, real Chat/Gallery rendering, role/control labels, title updates, size badges and nested viewer clicks.
- Existing media 40, image-actions 12, image-rendering 12, smoke, OAuth 49, OAuth UI 28, security 88, providers 62, workerd 19, migration 30, schema 43 and connection-card 6 suites pass.
- Optional `node scripts/media-cues-browser.mjs`: real Chromium at 360/390/430/1440px, actual Chat/Gallery modules with both production CSS layers and CSP. Verifies controls/badges stay inside containers, no horizontal page overflow, unchanged computed surrounding color/spacing tokens when decorations are removed, nested SVG/label clicks, successful viewer download event, Escape cleanup and built React navigation/panel actions. Install unsaved `playwright-core @sparticuz/chromium` and run `npm run build` first.
- Existing optional image-browser regression: 16 scenarios pass.

Tests use fixture images/mocked identity. No live provider generation or physical iOS/Android certification is claimed. Auth, OAuth, model routing, generation gateway and CSP files were not changed.
