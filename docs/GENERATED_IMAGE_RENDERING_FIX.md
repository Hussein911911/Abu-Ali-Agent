# Generated image payload/rendering fix

## Diagnosis and contract

The gateway returns a binary image response with a whitelisted Content-Type, not a JSON base64 wrapper or a remote URL. The client reads a Blob and persists a `data:image/{type};base64,...` src in message/gallery content. That URL is not an object URL, so gallery object-URL revocation cannot invalidate it. `public/_headers` already permits `img-src 'self' https: data: blob:`; it was not loosened or changed.

The confirmed validation defect was that a short PNG header/truncated body could pass server signature checks and become a ready image/message without any browser decode. Existing tests used header-only/fake payloads and jsdom does not decode images. This reproduces the symptom, but the exact bytes from the reported production failure were not captured; no unsupported claim about a particular live provider payload is made.

## Implementation

- `imageBlobSource` normalizes MIME, verifies nonempty/bounded bytes and constructs one canonical base64 URL. That exact URL is used for verification, storage and rendering.
- `verifyImageSource` loads/decodes the image and checks nonzero natural dimensions **before** `generateImage` returns and Chat/Studio marks ready. It handles abort, a 15-second decode deadline, browser decode errors and explicit CSP violations. No temporary Blob URL is required for verification.
- Precise safe errors identify `IMAGE_PAYLOAD_EMPTY`, `IMAGE_MIME_INVALID`, `IMAGE_PAYLOAD_INVALID`, `IMAGE_TOO_LARGE`, `IMAGE_READ_FAILED`, `IMAGE_SRC_INVALID`, `IMAGE_DECODE_FAILED`, `IMAGE_DIMENSIONS_INVALID`, `IMAGE_DECODE_TIMEOUT`, or `IMAGE_CSP_BLOCKED`. They never include base64 bytes, credentials or raw provider error bodies.
- Markdown-generated image elements are held in placeholders until other inline formatting finishes. Rich captions cannot rewrite verified src attributes. Generated-image alt text is fixed; caption remains separate.
- A later failure on a persisted/remote assistant image replaces the message with `IMAGE_RENDER_FAILED`, removes the broken image/success claim/Open/Download controls, and marks matching gallery records errored. The error persists on reload. User attachment failures replace only the thumbnail with an inline error.

## Verification

- `npm run test:image-rendering`: 12 source/canonical-byte/error/timeout/abort/CSP/markdown/CSP-header checks.
- `npm run test:media`: 40 integration/DOM checks, including empty binary responses, pre-ready decode failure and late-render persisted fallback.
- Full smoke now uses a **valid** 1x1 PNG fixture instead of arbitrary `imgdata`. jsdom decode remains explicitly mocked; it is not evidence of image validity.
- `node scripts/image-browser.mjs`: 12 **real Chromium** checks at viewport widths 360, 390, 430 and 1440. Actual source modules and production CSP are exercised with a real valid PNG (decodes, natural dimensions and exact src preserved), a truncated PNG (fails before ready), and an intentionally restrictive CSP (reports IMAGE_CSP_BLOCKED). This is an isolated rendering-path test, not a screenshot audit of the entire production workspace or live provider generation.
- Optional browser harness on Linux: `npm install --no-save --package-lock=false playwright-core @sparticuz/chromium`, then `node scripts/image-browser.mjs`. These are not production dependencies; the harness extracts the bundled serverless libraries for Chromium in the sandbox.

TypeScript, production build, OAuth49/UI28/security88/providers62/workerd19/migration30/schema43/connector-cards6 and smoke also pass. Existing auth/OAuth/model routing/layout and image provider key requirement are unchanged. Live generation still requires a valid configured image credential; no credential was provisioned or live generation claimed.
