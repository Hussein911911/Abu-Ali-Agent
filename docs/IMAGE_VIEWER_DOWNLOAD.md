# Generated image actions

Shared `public/js/image-actions.js` now powers Chat and Image Studio.

- Root cause found in the download path: `fetch(data:...)` is prohibited by production `connect-src 'self' https:`. Decode base64 locally into a typed Blob; keep CSP and the generation API unchanged.
- PNG/JPEG/WebP/GIF keep their MIME type and corresponding extension. Sanitized Unicode prompt filenames use the `abu-ali-` prefix. The anchor is attached before clicking and object URLs survive for 60 seconds before revocation. No false “downloaded” success message: browsers do not expose whether a user actually saved the file.
- Download setup failures open the in-page viewer with save instructions, never a blank tab. Browsers silently ignoring downloads can use the always-visible long-press/save guidance.
- Native modal dialog provides focus containment, Escape/Close, focus restoration, dark backdrop, centered fit, 100% zoom with scrolling, full prompt, filename, copy, download and regenerate. View cleanup/session changes close it.
- Chat includes Open, Download, Copy prompt and Regenerate; regenerated prompts bypass re-enhancement and explicitly select image intent. No Builder project mutation. Prompt display no longer slices mid-word at 160 characters. Gallery prompt is fully readable with auto direction and wrapping; controls wrap with 44px minimum touch height.
- Full original prompt is available from local message metadata and matching gallery records; legacy cards fall back to their saved caption. Local metadata is not added to the cloud messages schema.

## Verification

`npm run typecheck`, `npm run build`, `npm run test:image-actions` (12), image-rendering (12), media (40), smoke, OAuth, OAuth UI, security, providers, workerd, migration, schema and connection-card suites pass.

Optional `node scripts/image-browser.mjs` (install unsaved playwright-core and @sparticuz/chromium) passes 16 scenarios at 360/390/430/1440px under production CSP: typed base64 conversion, actual successful Blob download event, anchor filename, dark dialog, safe prompt text, zoom/fit, regenerate callback, Escape cleanup and no page overflow; existing decode/truncation/CSP checks retained. The bundled headless shell reports generic suggested filenames, so tests check the anchor download filename separately from download completion. JPEG/WebP unit fixtures test conversion/MIME, not those formats' decoding.

No live provider image generation, physical iOS/Android save-sheet certification or authenticated production download was performed. No auth/OAuth, provider routing defaults, API gateway, secrets or CSP changes.
