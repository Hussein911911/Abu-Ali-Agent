# ⚡ أبو علي — Abu Ali Studio

**أبو علي (Abu Ali)** is a single, cohesive personal AI agent inside a **private, single-user studio** — AI chat, a website builder with live preview, and an AI image generator, with automatic **GitHub** and **Supabase** persistence. **Groq is the primary engine/orchestrator**: it plans, enhances prompts and answers fast chat directly, then delegates specialized work behind the scenes — **Gemini / OpenRouter** for websites & complex code, and the **image generator** for pictures — with automatic fallbacks so the agent never gets stuck. Dark mode, gold & neon-blue, fully responsive on mobile and desktop.

![stack](https://img.shields.io/badge/runtime-Node%2018%2B-f6c945) ![deps](https://img.shields.io/badge/runtime%20dependencies-0-3fd0ff)

## ✨ Features

| Area | What you get |
|---|---|
| **🤖 أبو علي Agent** | One unified identity across Chat, Builder, headers, empty states and system prompts (first-person «أنا أبو علي»). **Auto (أبو علي — Groq Primary)** is the default mode: Groq orchestrates planning/routing and fast chat; website & complex-code requests go to Gemini → OpenRouter → Groq, image requests go to the built-in image tool (Groq enhances the prompt first). Only configured providers are used, with graceful fallback on rate limits / missing keys / network errors. Live Arabic status pill: **«أبو علي يخطط… → يفكر… → يكتب… → يعمل… / يعدّل… / يفحص… / يبحث… / يزامن… / يحلل الصورة…»**, compact on mobile & desktop, cleared cleanly when done |
| **🔌 External Connectors** | Arena-style connector system, **scoped per conversation**: a Connectors (الكونكترات) button with a live badge sits in every Chat/Builder composer and opens a mobile-friendly drawer bound to the current conversation ID. Catalog: **GitHub** (repos/files/commits/PRs/push), **Supabase** (tables/schema/queries/storage/insert/delete), **Cloudflare** (Pages deployments, Workers, KV/R2, deploy hooks), **n8n/Webhooks**, **Telegram** bots, and **Custom REST APIs** — each with one-tap access to the official dashboard/token page plus an inline bind form. Multiple saved accounts per type; Chat A can use Project 1's Supabase + GitHub while Chat B uses entirely different ones. Secrets are masked (last 4 only), redacted from every error/log/message, and synced only with key-sync enabled. `service_role` and Cloudflare Global API Keys are rejected at save time. Every external write/deploy needs a one-tap confirmation banner; reads run smoothly. The preview iframe stays strictly `sandbox="allow-scripts"` (opaque origin — it can never read tokens or storage). Groq sees **only** the active conversation's connectors and routes them automatically with live statuses: «أبو علي يتصل بـ Supabase…», «أبو علي يزامن مع GitHub…», «أبو علي يراجع Cloudflare…», «أبو علي يشغّل الأداة…» |
| **🧰 Modular Toolset** | Groq automatically selects & invokes six tools behind the scenes (`tools.js`): **`patch_code`** — surgical search/replace edits that preserve every other feature & data, with automatic fallback to full generation when a block can't be matched («يعدّل»); **`fix_preview_error`** — captures runtime/console errors from the sandboxed preview iframe and offers one-tap (or automatic) repair via a targeted patch («يفحص» → «يعدّل»); **`read_url`** — fetches & extracts clean readable text from links/docs with a strict timeout and reader-proxy/offline fallback («يبحث»); **`memory_store`** — persists user preferences, design conventions & project rules across sessions (synced via the Supabase settings row, quota-aware local fallback) («يخطط» / «يفكر»); **`github_tool`** — reads files, inspects repo structure, or pushes/commits updates on request («يزامن» / «يعمل»); **`vision_to_ui`** — attach a screenshot/sketch and a vision model (Gemini/Groq) turns it into a responsive build brief («يحلل الصورة» → «يعمل»). Every tool respects configured keys, enforces strict timeouts, and degrades gracefully |
| **AI Chat** | Auto (أبو علي) or manual Gemini · Groq · OpenRouter with instant model switching, SSE streaming, stop button, Markdown + code blocks with copy, Arabic/English (auto RTL), conversation history. Asking for a website in chat builds it into a new project with Preview/Code cards; asking for an image paints it inline and saves it to the gallery |
| **Website Builder** | Prompt → complete `index.html` with **live preview** (desktop / tablet / mobile viewports), syntax-highlighted code editor (CodeMirror, vendored), iterative AI edits streamed into the preview, download / open in new tab. Code is auto-extracted from ` ```html/css/js ` fences, `<file name="…">` tags, or bare HTML — saved to the project (state + Supabase) and rendered instantly, no manual clicks. Multi-file projects (`styles.css`, `script.js`, …) get a file switcher, are composed into the preview, and push to GitHub as real files. Stalled models time out with a clear error instead of hanging. **Chat stays clean**: generated code renders as compact artifact cards (file name, size, saved/cut-short status, Preview / Code / Copy quick actions) instead of raw code dumps. The Code tab has a toolbar (always-visible file switcher, size/line meta, one-click copy) with a full-height scrollable editor on mobile and desktop — guaranteed `min-height` layout, a `ResizeObserver` that re-measures CodeMirror on pane/viewport changes, and an automatic plain-text fallback if CodeMirror fails to load or initialize, so the editor is never an empty box. Truncated generations (provider `finish_reason: length`, unclosed code blocks, unfinished HTML) surface a warning chip + **Continue build** button so you always know whether the build completed |
| **Image Studio** | Text → image via Pollinations (Flux, Turbo, GPT Image, Nano Banana…), size presets, seeds, prompt enhancement, instant gallery, download, copy URL, regenerate, **insert straight into any project** |
| **GitHub sync** | Auto-creates repos and pushes `index.html` + README on save (debounced) or on demand; one-click **GitHub Pages** publishing |
| **Supabase sync** | Projects, chats, messages, images and settings auto-sync to your own Supabase project (RLS-protected, per-user). Generated images are backed up to a private Storage bucket. Local-first: everything works offline and syncs when connected |
| **Mobile** | Bottom tab bar (Chat · Builder · Images · Settings), Builder sub-tabs (Chat · Preview · Code), drawer conversation list, safe-area aware |

## 🚀 Run it

```bash
npm start          # zero runtime dependencies — Node 18+
# open http://localhost:3000
```

That's it. The server is a tiny static file server; **all AI / Supabase / GitHub / Pollinations calls happen directly from your browser** (each of those APIs supports CORS), so your secret keys never touch this server.

Optional bootstrap: copy `data/config.example.json` → `data/config.json` and fill in your Supabase URL + publishable key; the Settings page then pre-fills itself. (This file is git-ignored.)

## 🔑 First-time setup (inside the app)

1. **Settings → AI Providers** — paste at least one free key:
   - Groq: <https://console.groq.com/keys> (primary engine — add this first; Auto mode uses `openai/gpt-oss-120b` for chat and `openai/gpt-oss-20b` for fast planning)
   - Gemini: <https://aistudio.google.com/apikey>
   - OpenRouter: <https://openrouter.ai/settings/keys> (`openrouter/free` router = $0)
   - Use **Test** to verify, and the ↻ button in the model picker to fetch the provider's live model list. Any custom model ID can be added.
2. **Settings → Supabase Cloud Sync** — URL + publishable key are pre-filled in the Arena preview. Enter any email + password and tap **Create account** (email auto-confirm is enabled on the project, so it's instant), then everything syncs automatically. Sign in with the same account on your other devices.
3. **Settings → GitHub** — paste a personal access token (classic with `repo` scope, or fine-grained with *Contents + Pages + Administration* read/write). The owner is auto-detected. Auto-push is on by default.
4. **Images** work with no key (free tier ≈ 1 image / 45 s). A free key from <https://enter.pollinations.ai> removes limits.

## 🗄️ Backend (already provisioned)

Supabase project `Abu-Ali-Agent` (`hqrprutdylqjjhceprxk`, eu-central-1):

- Tables: `projects`, `conversations`, `messages`, `images`, `settings` — all with row-level security (`auth.uid() = user_id`), `updated_at` triggers and indexes.
- Storage: private bucket `studio-images`, per-user folders (`{user_id}/{image_id}.jpg`), authenticated CRUD policies.
- Auth: email/password with auto-confirm enabled.
- Migration source: [`supabase/migrations/0001_studio_init.sql`](supabase/migrations/0001_studio_init.sql) (idempotent — safe to re-apply on a fresh project).

To use a **different** Supabase project: run the migration SQL in its SQL editor (it also creates the `studio-images` bucket and policies), enable email auth with auto-confirm, and point Settings at it.

## 🔄 How sync works

- Every change saves to `localStorage` **instantly** (local-first) and marks the row dirty.
- **Storage is a cache, never a blocker.** If `localStorage` hits its quota, the store silently persists a slimmer snapshot (oldest *already-synced* projects/messages trimmed first; the active project and its chat always stay whole) while the full state lives on in memory and keeps uploading to Supabase. Trimmed projects are marked and automatically refilled from the cloud on the next pull — they are never uploaded as empty shells. If storage is unavailable entirely (private mode, disabled), the app runs in memory and retries periodically. No storage-full error banners.
- A debounced (~1.6 s) background push upserts dirty rows to Supabase; deletes are tombstoned and replayed; a pull merges remote rows by `updated_at` (last-write-wins). Also syncs every 45 s, on tab focus, and when you come back online.
- The header pill shows live state: **Local only → Syncing… → Synced ✓ / Sync error** (click it to force a sync).
- Settings (optionally including API keys) sync as one RLS-protected JSON row, so your devices share configuration. Sessions never leave the device.
- GitHub auto-push fires ~6 s after you stop editing a project (toggle in Settings).

## 🧱 Architecture

```
server.js                  zero-dependency static server + /api/config, /api/health
public/
  index.html               shell (header, view, mobile bottom nav)
  css/app.css              full dark theme (gold #f6c945 / neon-blue #3fd0ff)
  js/
    app.js                 boot, tab router, sync pill
    store.js               local-first state + dirty tracking + events
    sync.js                Supabase auto-sync engine (LWW merge)
    supabase.js            fetch-based Supabase client (auth/REST/storage)
    ai.js                  Gemini/Groq/OpenRouter SSE streaming + live model lists
    agent.js               أبو علي orchestrator: routing, Groq tool selection, engine fallback chains
    tools.js               modular toolset: patch_code, fix_preview_error, read_url, memory_store, github_tool, vision_to_ui
    connectors.js          external connectors: catalog, multi-profile store, per-chat bindings, masking, gated execution
    connectors-ui.js       per-conversation connectors drawer (app cards, bind forms, toggles)
    github.js              repo create/push + Pages via REST
    pollinations.js        image generation (gen + classic endpoints)
    chat.js                chat panel engine (shared by Chat & Builder)
    builder.js             live preview, viewports, CodeMirror, auto-push
    images.js              gallery, insert-into-site, cloud backup
    settings.js            keys, accounts, toggles, backup export/import
    markdown.js, ui.js, icons.js, util.js
  vendor/codemirror/       vendored CodeMirror 5 (MIT) — no CDN needed
scripts/
  smoke.mjs                jsdom headless boot + flow tests (npm run smoke)
  vendor-codemirror.mjs    re-vendor CM after npm install (npm run vendor)
supabase/migrations/       applied schema (provenance)
data/config.json           git-ignored bootstrap (Supabase URL + publishable key)
```

**Preview safety:** generated sites run in a sandboxed iframe *without* `allow-same-origin`, so AI-written code can never read the studio's keys or storage; a tiny shim polyfills `localStorage` inside the sandbox so typical generated apps still work.

## 🧪 Tests

```bash
npm install     # dev-only deps (jsdom, codemirror)
npm run smoke   # boots the real app headlessly, walks all tabs & core flows
```

## 🔒 Privacy

Single-user by design. Keys live in your browser (and optionally your own RLS-protected Supabase row). Data goes only to: the AI provider you call, your Supabase project, your GitHub account, and Pollinations for images. No analytics, no third-party backend. To lock the project to just your account after signing up, disable signups in Supabase Auth settings (or ask the agent to do it).

## 🌐 Deploying to Cloudflare Pages

The repo is Cloudflare-ready (`wrangler.toml` sets `pages_build_output_dir = "public"`):

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** → pick this repo.
2. Build settings:
   - **Production branch:** `main`
   - **Build command:** *(leave empty)* — or `npm run build` if you prefer
   - **Build output directory:** `public` (or `dist` if you used `npm run build`)
3. Deploy. Every push to `main` redeploys automatically.

`public/config.json` ships the Supabase URL + **publishable** key (public by design, data protected by RLS), so the deployed site configures itself — users only create their account in Settings. Delete that file if you'd rather enter the values manually.

## 🌐 Deploying anywhere else

The studio is fully static apart from the optional `/api/config` bootstrap — host `public/` on GitHub Pages / Netlify / any static host (it falls back to `public/config.json`). Or run `node server.js` on any box (set `PORT` as needed).

## Linked chats & project handoff

Use **ربط السياق** in a Chat or Builder header, choose a project or previous
conversation, then **بدء محادثة مرتبطة**. The new chat has **no inherited connector
bindings** and no writable parent `project_id`. Configure its own connectors with
🔌. Parent references (`parentProjectId`, `linkedChatId`) and compact summaries
are stored in `settings.handoffs[conversationId]`, synced through the existing
settings JSON row; no database migration is needed.

The credential-redacted handoff records architecture hints, file names, endpoint
origins, recent work/constraints and descriptive parent connector names (never
credentials or capabilities). Summary budget: 4,800 characters; live static code
inspection: 10,000 characters, capped per file. This is a deterministic technical
extract, not an additional slow model call. Groq's planner receives the compact
summary, and response engines receive the summary plus bounded current parent
code as explicitly untrusted reference data. Refresh the saved snapshot with
**تحديث السياق / Sync Summary** when the parent changes.

**فحص السياق والكود** inspects source; **فتح المشروع والمعاينة** opens the actual
Builder preview (we never claim static inspection executed a preview). To patch
the original, choose **تعديل المشروع المرتبط** and complete the prefilled request
`أصلح المشروع المرتبط: ...` (or `fix linked project: ...`). A surgical patch is
prepared, then the standard confirmation banner must be accepted before saving.
Cancellation, missing confirmation, abort, deleted parent or concurrent code
changes leave the parent untouched. Failed patches do not fall back to replacing
the parent with generated code. Other code generation belongs to the child's own
project. Linked chats cannot use the legacy global GitHub credential fallback;
external actions still require an explicitly bound connector and write gate.

Live handoff/inspection/edit statuses: «أبو علي يقرأ سياق المشروع…»،
«أبو علي يفحص…»، «أبو علي يعدّل…».

## Public-release backend hardening

Production uses authenticated Cloudflare Pages Functions for AI requests and
GitHub OAuth, with fixed upstream routes, body/token/time limits, a mandatory
IP/user rate limiter, safe errors and no server keys in browser config. Local
user data is partitioned by account, and restrictive Supabase RLS policies enforce
ownership plus related-row boundaries. Key sync is off by default.

**Before opening access, follow [SECURITY.md](SECURITY.md)** to provision encrypted
server secrets, the private limiter Worker/service binding and OAuth callback.
Unconfigured API environments fail closed (503), not anonymously open. Git merges
alone do not provision these Cloudflare settings. Run `npm run test:security` in
addition to `npm run smoke`.

### Temporary owner migration export

Settings includes an opt-in, expiring **Export Existing Keys (.env) for
Cloudflare** panel. It requires a server-verified owner UUID and explicit reveal
confirmation, reads only that user's cloud row and known local/legacy snapshots,
and offers copy plus a local-only credential purge. It never exports server
secrets or auth sessions. See the temporary migration section in
[SECURITY.md](SECURITY.md) for the three enablement variables, prerequisites,
source precedence and post-migration disable/purge steps.

### Database schema / RLS audit and standalone reconciliation

See [the audit report](docs/SUPABASE_AUDIT.md) and the single paste-ready
[reconciliation SQL](supabase/migrations/20261204_schema_rls_reconciliation.sql).
It preserves the existing JSON-backed connectors, handoffs and memories, repairs
table grants/RLS, and adds optional profiles, metadata-only auditing and version
support. Read the report before running it; production was audited read-only,
not modified by this task. `npm run test:schema` tests the whole script on isolated
PostgreSQL, including repeat execution and two-user security boundaries.
