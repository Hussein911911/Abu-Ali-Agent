# Step4 — settings secrets and conversation boundaries

## Settings contract

- `settings-boundary.js` owns the secret-free projection and safe incoming merge. `app-safe-v2` is the only settings row written by sync. Legacy `app` is a read-only fallback; its contents are not overwritten or deleted.
- `syncKeys` is retired in the UI and cannot authorize outgoing secrets. Existing local keys and connector credentials are preserved on load, ordinary save, incoming sync and ordinary backup import. This is not a purge or owner migration.
- New/changed/removed legacy credentials need explicit per-save local-storage consent. Existing unchanged values do not prompt. UI saves check session/workspace validity after asynchronous confirmation. Explicit owner deletion remains possible.
- Server-managed Cloudflare/OAuth secrets cannot be newly placed in settings, even through the legacy consent option. Server-side token submission remains the separate encrypted connector flow. Supabase secret keys/service-role JWTs are rejected from settings.
- Safe projection removes credential fields, nested environment secret names, private URL material and known secret values embedded in ordinary strings. Cloudflare metadata stays usable without tokens. This projection is not permission to include secrets in arbitrary user-authored chat/project content.

## Conversation contract

- Central conversation creation/opening establishes a dedicated `workspace_id === conversation.id`; used workspaces cannot be silently reused. New Chat has no inherited credentials, rules, project or routing choice.
- Legacy thread opening migrates its scope and copies project content without repo/connector authority, retaining the original project. Builder and artifact continuation use the same conversation boundary.
- Owner-filtered scoped row access remains mandatory. Confirmed linked parent edits use the explicit handoff path with owner, parent scope, current scope and unchanged-snapshot checks; this does not grant child connector authority.
- Task/background scope observers initialize before registering new work so same-owner refresh does not erase it.

## Validation (local checkout)

- TypeScript and production build pass.
- Smoke plus all 31 `test:*` scripts pass (the complete run initially identified a media fixture using a prior chat; the fixture now starts a fresh scope and its 40 checks pass). Sensitive values in tests are synthetic fixtures only.
- New security-boundaries suite: 12 checks covering local key preservation, explicit consent, server-managed rejection, safe push/pull/import, untouched legacy cloud row, dedicated scopes and foreign owner rejection.
- Nine browser suites pass: navigation cleanup, chat workspaces, legacy boundary, project drawer, closed loop, GitHub CI, background, clarification, and workspace compatibility. Mobile widths 360/390/430 have zero overflow; workspace compatibility additionally covers desktop and all three Cloudflare credential modes (12 combinations).
- Browser CI/deployment actions are intercepted fixtures, not real dispatches. `studio-check.yml` has NOT been manually dispatched; its first live run remains reserved for the user's `/ci`.
- No backend/schema/secret changes. HMAC-SHA256 approvals, atomic Supabase single-use jti ledger and bounded-local/configured-binding limiter remain unchanged. Cloudflare production deployment must be verified separately against the merged commit; local tests alone are not deployment proof.
