# Fresh launch and refined response style

## Launch behavior

`app.js` resets only the initial UI tab and active conversation after loading persisted/account configuration and before mounting a view. A signed-in launch/reload opens Chat with `conversationId: null`, regardless of the previously selected tab/chat. Existing chat rendering already treats null as New Chat and creates no conversation row until needed. The React navigation drawer and legacy mobile drawer already default closed; tests confirm this without adding new layout/state logic.

History, messages, projects, images, model preferences, project selection and connector configuration are preserved. Explicitly opening history during the session still works. Builder and Image Studio remain available through navigation. No store/sync schema, backend routes or database logic changed. The existing public signed-out Settings/sign-in gate and session-change behavior remain intact; fresh launch is not an auth bypass.

## Response guidance

`response-style.js` is a shared user-facing instruction block included in Chat and Builder system prompts and general (user-facing) vision replies. It encourages:

- Warm, respectful language matching the user, with natural Iraqi Arabic when appropriate.
- Answer-first, readable paragraphs and purposeful headings/lists, with detail proportional to the request.
- Usually no emoji, at most one or two tasteful emojis in ordinary replies; sober sensitive/error responses.
- One relevant practical tip or next step where useful, not a forced sign-off, unrelated upsell or boilerplate question.
- Accurate reporting of uncertainty, limitations and verified actions, with polite recovery guidance.
- Existing confirmation requirements and exact-format/code contracts taking priority.

Technical image/code planning, tool-routing JSON, surgical patch JSON and build-specific vision briefs do not receive conversational decoration. Builder's complete-file/code-block requirement and 1–3 sentence prose budget remain explicit. No routing or tools changed. These are response instructions, not a guarantee of live provider output quality; no canned suggestions are appended to streamed content.

## Validation

- TypeScript, production build and diff whitespace checks pass.
- `npm run test:fresh-start`: five isolated real-app jsdom boot scenarios (saved Chat/Builder/Images/Settings and signed-out). Confirms preserved data/model/project selection, no blank chat row or startup write for an already-configured fixture account, explicit history reopening/New Chat, unchanged sign-in gate and shared style contracts. Tests actual general vision request payload and excludes the technical vision brief from prose style guidance.
- Optional `node scripts/fresh-start-browser.mjs`: built app with production CSP/CSS, mocked account/config/sync/providers at 360/390/430/1440px. Checks launch, history search/reopen, reload after selected chat/Builder/Image Studio, closed drawer, preserved rows/model and no horizontal overflow. Existing media-cues browser (four viewports) and image-browser (16 scenarios) also pass. Install unsaved playwright-core and @sparticuz/chromium; build first.
- Existing smoke, media 40, media-cues 37, image-actions 12, image-rendering 12, OAuth 49, OAuth UI 28, connection-card 6, security 88, providers 62, workerd 19, migration 30 and schema 43 suites pass.

No live provider quality evaluation, physical-device certification or live production account was used. No CSS, auth/OAuth, image gateway, store, sync or database files changed.
