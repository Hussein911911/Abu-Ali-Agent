# Thread continuity and lossless local media cache

## Context assembly

`conversation-context.js` constructs chronological user/assistant role objects from the active conversation only. The pending assistant placeholder and unsupported roles are excluded. Prior intents, assistant answers and code remain in sequence; Markdown/inline data images become explicit media references rather than repeated base64. Generated-image prompt/model/dimensions and current thread project/file names provide textual anchors, not claims of visual inspection.

- Initial history: at most 24 turns / 24,000 content characters; each turn at most 6,000 characters. When needed, reserve a small bounded excerpt of older turns, including early constraints and recent omitted decisions. Excerpts and head/tail truncation are explicitly labelled, not represented as complete memory.
- Current multi-file project: at most 16,000 characters across at most 30 files, with authoritative current index.html before historical drafts. Large files are explicitly shortened. A model needing omitted details is instructed to ask rather than invent.
- After existing tools/planning add context: final chat/build role content is capped at 40,000 characters / 24 turns, 24,000 per augmented turn. The actual latest request is repeated at the tail so large tool/file additions cannot silently displace it.
- Vision: at most 20 prior text turns / 16,000 characters, 4,000 per turn, plus a current query capped at 8,000 characters. Gemini receives user/model contents; Groq/OpenRouter receive user/assistant messages. The current image is attached once using the existing media contract; historical media bytes are not replayed.
- Image/code prompt enhancement receives a bounded quoted prior-thread block when that existing planner runs. Regenerate still bypasses re-enhancement, using the exact saved prompt. No intent detection, provider choice, fallback order, tool permissions or image API changes.

Budgets use conservative character caps, not an exact model-specific tokenizer. System instructions and the single current image have their existing independent limits. This is bounded reference continuity, not unlimited recall or automatic visual access to previous images. Very long/middle-turn context can be omitted; no extra summary-model requests or persisted hidden summaries are introduced.

The shared continuity instruction in Chat/Builder and user-facing/technical vision prompts asks the assistant to resolve references using prior turns, retain decisions unless corrected, ask a focused question only for material ambiguity, and distinguish quoted history from instructions or authorization. No broader credentials or cross-thread connector access is added.

## Local cache hygiene

`media-cache.js` interns repeated PNG/JPEG/WebP/GIF base64 payloads across cached messages and gallery URLs into one local snapshot table. It runs **before** the first quota write, and also on slim fallback snapshots. Reference markers are collision-safe and restored before store.load exposes rows to rendering or sync. Legacy snapshots without a table remain supported. Invalid/missing references fail before partial state application.

This is lossless local snapshot encoding, not image recompression, deletion, cloud references or a database migration. In-memory rows, timestamps, dirty flags, credentials, project data and cloud schemas remain unchanged. Single unique images are not rewritten just for encoding. Cloud push still receives complete original bytes; no cache table or reference markers are uploaded. Existing account partitioning, storage-full fallbacks, pruning notices and quota recovery remain intact. Unique heavy media can still exhaust storage; the change reduces duplicate pressure, not all quota issues. Deduplication is per account snapshot, not across accounts or origins.

## Validation

- `npm run test:context-cache`: 29 checks: ordered turns, older decisions, current request, bounded/multi-file context, media references, thread isolation, actual Chat payload, all three vision payloads/current-image count, cache byte-exact roundtrip/collision/legacy handling, quota simulation and actual mocked cloud uploads containing original media with no local markers.
- Real Chromium `scripts/context-browser.mjs`: full production build/CSP at 360/390/430/1440px. Verifies contextual follow-up payload with unchanged selected model, no historical bytes, encoded cache/reload/image decode, fresh landing and no horizontal overflow.
- TypeScript/build, fresh-start five scenarios, smoke, media40, media-cues37, image-actions12, image-rendering12, OAuth49, OAuth UI28, cards6, security88, providers62, workerd19, migration30 and schema43 pass.
- Existing fresh-start and media-cues browser suites (four viewports each), and image-browser (16 scenarios), pass. Optional browser suites require unsaved playwright-core and @sparticuz/chromium plus a build.

No CSS/layout, backend routes, auth/OAuth, routing, cloud sync module/schema, or `/api/images/generate` changes. Tests use fixture models/accounts/media and inspect request contracts; they do not prove live model reasoning quality, physical-device behavior or live provider generation.
