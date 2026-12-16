# Mobile message Markdown

The shared renderer (`public/js/markdown.js`) is used by chat and Builder prose.
On screens below 640px, Markdown tables keep a minimum width of 560px inside a
bounded, touch-scrollable horizontal region. The page/message must not widen.
Headers stay on one line; cells and their links/code use normal word breaking,
not inherited emergency word wrapping. Longer tables can grow beyond 560px.
The region has a bilingual accessible name, keyboard focus and a visible focus
ring; native horizontal keyboard/touch scrolling remains available.

`<br>`, `<br/>`, `<br />` (case insensitive) normalize to newline characters in
each inline prose field before HTML rendering. Normalization intentionally happens
after structural parsing so a break cannot split a table row or create a new list
item. The renderer emits safe break elements; other raw HTML remains escaped.
Literal inline/fenced code, artifact source/copy payloads, and generated project
files are not rewritten. This is not an HTML-enabled Markdown mode.

Paragraphs, list items, headers/cells, headings and blockquotes use `dir="auto"`.
Message CSS applies `unicode-bidi: plaintext`, logical text alignment, relaxed
line-height and logical list padding. Each cell/paragraph chooses its own base
direction; code blocks retain their existing behavior. Shared user-facing response
instructions prefer short labeled sections/bullets over wide tables and forbid
raw HTML breaks in prose. JSON/patch/tool-planning contracts are unchanged.

Validation:
- `npm run test:markdown-layout`: HTML escaping, all break spellings, table/list
  integrity, direction attributes, code preservation, Builder and prompt guidance.
- Build, then `node scripts/markdown-browser.mjs`: Chromium at 360/390/430/1440px,
  actual message styles, table/scroll geometry, single-word integrity, keyboard
  scroll, auto RTL/LTR base directions, computed line-height and no page overflow.
  Optional dependencies: `npm install --no-save --package-lock=false playwright-core @sparticuz/chromium`.
- Existing build/typecheck and regression suites, including connector HMAC/JTI,
  workspace isolation, auth, model routing and image rendering, remain green.

No data migration or changes to API/auth/connectors/routing are needed.
