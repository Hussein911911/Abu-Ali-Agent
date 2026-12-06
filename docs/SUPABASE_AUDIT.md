# Supabase schema & tenant-isolation audit

**Date:** 2026-12-03 · **Repository baseline:** `0c8470c`  
**Live catalog inspected:** `hqrprutdylqjjhceprxk` (read-only metadata and aggregate integrity counts).  
**Migration:** `supabase/migrations/20261204_schema_rls_reconciliation.sql` — **prepared, NOT applied to production**.

## Executive findings

| Severity | Finding | Reconciliation / limitation |
|---|---|---|
| **High — availability** | Effective live `authenticated` privileges lack **SELECT, INSERT, UPDATE, DELETE** on all five application tables. RLS policies alone do not grant table access. | Grant authenticated CRUD on application tables; audit log gets SELECT only. Live ACLs differ from assumptions in historical migrations. |
| **High — excessive privileges** | Live `anon` and `authenticated` have **TRUNCATE, REFERENCES, TRIGGER** (ACL also includes PG17 MAINTAIN). TRUNCATE is not filtered by RLS. | Revoke all table privileges from PUBLIC/anon/authenticated on known tables, then grant only required operations. Revoke TRUNCATE/REFERENCES/TRIGGER on additional tenant tables. This is an excessive-privilege finding, not proof of a public REST exploit or previous data loss. |
| **Pass** | All **5/5** current public base tables have `relrowsecurity=true`. Twenty owner CRUD policies and five restrictive boundary policies exist. | Retain ownership semantics; recreate policies idempotently and add a mandatory restrictive tenant fence. |
| **Medium — relational integrity** | Existing simple FKs do not themselves encode tenant ownership. Current restrictive policies block ordinary cross-user parent references, but privileged writers bypass RLS. | Add tenant-composite FKs and corresponding unique indexes. Existing simple FK delete behavior remains intact; project deletion nulls only `project_id`, not `user_id`. |
| **Medium — concurrency** | No version columns or database CAS path. `sync.js` explicitly uses last-write-wins; handoff edits compare only an in-memory code snapshot. | Add server-incremented `version bigint` and an invoker-rights project CAS RPC. **Existing frontend sync still uses last-write-wins until separately integrated with this RPC.** |
| **Medium — auditability** | No persistent audit log table or event recording. | Add owner-readable, client-immutable `audit_logs`, populated by a trigger with metadata only. Starts prospectively; does not fabricate history. |
| **Low — profile foundation** | No `public.profiles`; current application uses Supabase Auth `session.user.id/email`. No current query is broken by its absence. | Add optional self-owned profile table (`user_id` PK). No automatic Auth-user backfill/trigger or frontend profile feature is claimed. |
| **Low — migration history drift** | Live history records `studio_init=20261203090231`, `project_files=20261203102607`, `public_boundaries=20261206011826`, while repository prefixes are `0001`, `0002`, `20261203`. Names/schema align, version bookkeeping does not. | This paste-ready script does not rewrite migration history. Reconcile history deliberately before using `supabase db push`; SQL Editor execution does not register a CLI migration. |
| **Low — migration replay** | `20261203_public_boundaries.sql` uses unguarded `CREATE POLICY`, so rerunning that historical file fails. | The new standalone reconciliation uses DROP POLICY IF EXISTS + CREATE POLICY. Historical files remain unchanged. |
| **Low — indexes/function hardening** | Missing message owner/update index and child project-FK indexes. `set_updated_at()` has no pinned search path. | Add indexes and lock trigger function search paths/privileges. |

**No missing table/column/type was found for an existing application query.** Missing profiles/audit/version support are capability gaps, not existing query targets that must be renamed or guessed.

## What was actually inspected

- All three pre-existing `supabase/migrations/*.sql` files.
- Entire `functions/api/[[path]].js` (the only file under `functions/`). Its Supabase dependency is `/auth/v1/user`, **not** a public table or a service-role database query. AI/GitHub OAuth routes and the Cloudflare-native rate limiter need no extra Supabase tables.
- There is **no `src/` directory**. Actual frontend database code is in `public/js/supabase.js`, `sync.js`, `migration-export.js`, `store.js`, `connectors.js`, `handoff.js`, `tools.js`, plus their Chat/Builder/Settings callers.
- Live catalogs: tables, column types/defaults/nullability, PK/FK/check constraints, indexes, triggers, policies, effective grants, private storage bucket configuration. No saved settings, credentials, prompts or code were retrieved.

### Current database contract: complete persisted field inventory

Common `id` fields are UUID PKs with `gen_random_uuid()` defaults. Every `user_id` is a required UUID FK to `auth.users(id)` with ON DELETE CASCADE. `created_at` and `updated_at` are required `timestamptz` with `now()` defaults where present.

| Table | All current persisted columns (excluding proposed additions) | Query contract / keys |
|---|---|---|
| `projects` | `id uuid`, `user_id uuid`, `name text`, `html text`, `files jsonb`, `github_repo text?`, `github_pages_url text?`, `created_at`, `updated_at` | `sync.COLUMNS.projects`; PK `id`; `files` defaults to `{}`; name/html required. |
| `conversations` | `id uuid`, `user_id uuid`, `title text`, `mode text`, `project_id uuid?`, `provider text?`, `model text?`, `created_at`, `updated_at` | This is the **chats** table, not `chats`. PK `id`; project FK ON DELETE SET NULL; title/mode required. |
| `messages` | `id uuid`, `user_id uuid`, `conversation_id uuid`, `role text`, `content text`, `created_at`, `updated_at` | Required conversation FK ON DELETE CASCADE; role check `user/assistant/system`; content required. |
| `images` | `id uuid`, `user_id uuid`, `prompt text`, `url text?`, `storage_path text?`, `width integer?`, `height integer?`, `model text?`, `seed bigint?`, `project_id uuid?`, `created_at`, `updated_at` | Project FK ON DELETE SET NULL; prompt required; blob objects stored in private Storage, not a new public blobs table. |
| `settings` | `user_id uuid`, `key text`, `value jsonb?`, `updated_at` | Composite PK `(user_id,key)`, app row uses `key='app'`. Sync upserts on `(user_id,key)`. Migration export filters exactly own `user_id`/app row. |

`?` means nullable. `status`, `error`, `_pruned`, enhanced build flags, controllers, etc. are local-only and intentionally excluded by the sync upload column whitelist.

### Existing FKs and indexes

- Five `user_id → auth.users(id)` FKs, `conversations.project_id → projects.id`, `images.project_id → projects.id`, and `messages.conversation_id → conversations.id`; all live constraints validated.
- PK indexes on each table (settings composite), plus:
  - `projects_user_idx(user_id, updated_at DESC)`
  - `conversations_user_idx(user_id, updated_at DESC)`
  - `messages_conversation_idx(conversation_id, created_at)`
  - `images_user_idx(user_id, created_at DESC)`
- Five `trg_<table>_updated` triggers call `public.set_updated_at()`.
- Live aggregate integrity check: **0** cross-owner conversation/project, message/conversation and image/project links.

### JSON-backed features are already persisted — not missing tables

| Capability | Current authoritative location | Boundary / limitation |
|---|---|---|
| Multiple connector accounts/profiles | `settings.value.connectors.profiles[]` (`id,type,name,config,secrets,created_at,updated_at`) | Whole settings row belongs to one user. Optional key sync can store plaintext credentials; RLS is not encryption. |
| Independent per-chat bindings | `settings.value.connectors.bindings[conversationId] → profileId[]` | No inherited authorization; application enforces chat scope inside the owning account. |
| Linked project/chat handoff | `settings.value.handoffs[conversationId]` (`parentProjectId,linkedChatId,summary,refreshedAt`) | JSON IDs have no relational FKs. Linked-project reads resolve against the user's scoped local rows; RLS protects remote tables. |
| Persistent memory | `settings.value.memories[]` (`id,kind,text,project_id,created_at`) | Not a missing `memories` table. Per-project filtering happens in `tools.js`; row ownership is the user boundary. |

The migration intentionally **does not invent disconnected `chats`, `connector_profiles`, `connector_bindings`, `handoff_contexts` or `memories` tables**, or backfill/move existing JSON. Adding unused duplicate stores would not synchronize these features and could break source-of-truth assumptions. A normalized future model needs coordinated frontend changes and a separate, validated JSON backfill.

`connectors.js` can also query arbitrary **external** Supabase tables/buckets selected by the user. Their schemas and RLS belong to those external projects, not the Studio schema; this script must not create or mutate guessed external tables.

## Policy assessment

- Existing SELECT/DELETE predicates require `auth.uid()=user_id`; INSERT has the same WITH CHECK; UPDATE has both USING and WITH CHECK. NULL/anonymous identities do not match.
- Existing restrictive `public_boundary_*` policies additionally verify parent ownership on new conversation/message/image writes. They prevent another permissive policy from OR-bypassing the tenant boundary.
- New script grants only authenticated CRUD, plus mandatory restrictive ownership fences on **every** public base/partitioned table it encounters. New profiles follow the same owner convention. Audit clients have SELECT only and explicit restrictive INSERT/UPDATE/DELETE denials.
- Table owners, superusers and BYPASSRLS/service-role roles remain trusted and can bypass RLS. Do not expose service-role keys. FORCE RLS is not required for normal API roles and is intentionally not imposed on the security-definer audit writer.
- Current `studio-images` bucket is private, 20 MB, JPEG/PNG/WebP/GIF. Existing SELECT/INSERT/DELETE folder policies are scoped correctly. UPDATE has no explicit WITH CHECK, but PostgreSQL reuses its USING expression when omitted; that is **not an observed bypass**. The new script makes both expressions explicit and adds a restrictive bucket-specific fence against future permissive policies, without restricting other buckets.
- Secrets remain protected by owner-row RLS, not encrypted at rest by this script. The optional owner migration helper remains an explicitly authorized disclosure path. Audit entries never copy keys or settings JSON.

## What the standalone SQL changes

1. Transactional, additive CREATE TABLE/ADD COLUMN repair for all current persisted fields, plus `profiles` and `audit_logs`.
2. Required-column/type/PK checks; restores defaults and missing FKs/indexes. It does not cast existing incompatible columns, infer owners, rename or delete application data.
3. Positive server-managed `version bigint` on projects, conversations, messages, images, settings and profiles; existing update timestamps retained. Audit entries contain actor/owner/table/UUID/action/time and old/new versions only.
4. `public.studio_update_project_if_version(p_id uuid,p_expected_version bigint,p_html text,p_files jsonb)` returns the updated project or SQLSTATE `40001` for stale/inaccessible rows. It is SECURITY INVOKER and owner-scoped; other metadata is preserved. Call through `/rest/v1/rpc/studio_update_project_if_version` only when the frontend is deliberately updated to handle conflicts; **this audit does not change existing JS sync semantics**.
5. Repairs known table grants and idempotently recreates owner/boundary policies. Every existing public base/partitioned table receives enabled RLS and a restrictive owner fence. Unknown tables receive no new CRUD grants.
6. Private Storage policies and a final verification query that includes missing expected tables **and** any unexpected public base tables.

### Safe execution / limits

- Migration identifier `20261204` is the next unique, lexically ordered version after the repository’s existing short-date `20261203` file (not a rewrite of live history); it is not an execution date.
- Run the **whole file once**, not individual fragments, in Supabase SQL Editor as the project database owner. It also safely reruns. It expects Supabase's managed `auth` and `storage` schemas and PostgreSQL **15+**; it is standalone for the **public application schema**, not a vanilla-Postgres Supabase installer.
- Take a backup and choose a quiet window. Five-second lock timeout and two-minute statement timeout abort busy operations instead of waiting indefinitely. Index creation/NOT NULL checks can acquire locks; a timeout requires rollback/retry, not deletion of rows. If your SQL client leaves an aborted transaction open, run `ROLLBACK;` before retrying.
- A public table lacking a UUID `user_id`, incompatible column/PK/FK definition, duplicate key, or required existing NULL causes rollback/manual review. The script refuses to guess owners or silently deny access to an unrelated ownerless extension table. All five audited live tables satisfy the expected schema. Added user-owned tables are covered; new future tables still need explicit RLS migrations.
- Missing FKs and new CHECK constraints use **NOT VALID**: existing records remain untouched while new writes are constrained. The final `constraints_needing_validation` column intentionally flags them. Review existing rows and explicitly VALIDATE each constraint afterwards; do not mistake an RLS=true result for validated historical referential integrity.
- No existing JSON settings are rewritten, no old events are reconstructed, no Auth users are created, and no automatic profile UI/backfill is introduced. Audit triggers add storage/write overhead (including streamed-message saves); plan retention separately through a trusted admin path.
- Parent deletion and Auth-user deletion cascades are tested. Audit insertion skips deleted Auth users, avoiding a foreign-key failure during account deletion; their audit rows cascade away with the account.
- Final query must show `table_exists=true`, `rowsecurity=true`, and `all_tables_present_and_rls_enabled=true` on **every** row. This verifies table/RLS coverage, not all security properties, future tables, views, privileged roles, encryption or application-level concurrency.

## Verification performed

`npm run test:schema` runs real PostgreSQL in isolated PGlite, with minimal Supabase Auth/Storage schema stubs (no production credentials). It tests upgrade from historical migrations, complete replay, standalone public-schema bootstrap, data/JSON preservation, two-tenant CRUD and parent isolation, an accidentally permissive policy, excessive-grant repair, forbidden TRUNCATE, CAS conflicts, audit immutability/redaction, Storage folder moves, deletion cascades, unknown-table coverage and safe ownerless-table refusal.

Additional regression suites: `npm run smoke`, `npm run test:security`, `npm run test:migration`, and `npm run build`. **Production has only been read for audit; the new SQL has not been executed there.**
