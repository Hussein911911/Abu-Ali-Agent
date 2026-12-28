# Reviewed project delivery

## Local project and preview

Chat code artifacts are saved in the linked project. Preview is a sandboxed HTML/JS view, not an npm server or full-stack runtime. Code and Changes expose the same bounded redacted snapshot. Folders group saved paths; they are not access to a remote filesystem. A saved file, successful render, GitHub PR, merge and production deployment are separate facts.

## GitHub

From the project workspace use **مراجعة GitHub ودمج**, or `/workflow`. A confirmed upload creates an `abu-ali/…` feature branch and PR, not a direct default-branch write. Review and merge require another explicit confirmation and an unchanged approved head SHA. Saying `ادمج` opens review; it does not bypass confirmation. Existing PR inspection is read-only, bounded and requires selecting the intended PR.

Neither creating a PR nor merging requires a Cloudflare Pages target anymore. **متابعة النشر — قراءة فقط** is optional after merge and still requires matching Pages configuration. A merge may trigger repository automation; Studio does not claim deployment success from a merge alone. `/ci` remains a distinct confirmed dispatch of an already installed allowlisted workflow; no workflow is silently installed or dispatched.

## Database setup

Use `/database`, the composer action, or **قاعدة البيانات** in the linked project workspace. Supabase OAuth must be selected and enabled for this conversation, the project must be active, and its OAuth grant must permit Management API database writes. A read-only or older grant may require reauthorization by the user; Studio never silently expands permissions.

1. Review or edit `supabase/schema.json`; the example is not your site's requirements.
2. Save locally. The app also saves generated `supabase/schema.sql` for review/versioning alongside project files. Neither file executes by being saved or pushed to GitHub.
3. Request creation. Server normalizes a bounded structured plan, shows the selected project, tables and generated SQL in the confirmation summary, and requires a separate user confirmation.
4. Execute uses the existing HMAC-bound confirmation and genuine atomic Studio Supabase single-use JTI ledger. The Studio JWT goes only to the Studio ledger. Only server-side selected-project OAuth goes to the pinned Supabase Management API. No service-role key is used.

Supported: up to five NEW `app_` tables, twelve custom columns each, fixed types, managed UUID id, owner UUID and timestamp. The server generates a transaction with lock/statement timeouts, enables and forces RLS, revokes anonymous access, and grants authenticated owner-only access. Existing-table name collisions fail the transaction; existing data, policies, auth configuration and tables are not edited.

Not supported: arbitrary SQL, existing-table migrations, foreign-key design between user tables, triggers, procedures, public/anonymous order endpoints, payment processing, or automatic frontend integration. Users must authenticate with the target application's Supabase project for owner-only rows; the Studio session is NOT a session for the generated website. A restaurant accepting anonymous orders needs a separately designed trusted API, validation, authoritative pricing, concurrency control and abuse prevention.

No automatic retry after an uncertain DDL response: inspect actual schema and permissions first. A fresh approval is not evidence that repeating a query is safe. Successful schema creation is not a successful end-to-end application test.

## Verification

Local automated tests cover actual PostgreSQL DDL/RLS behavior, transaction rollback on collisions, single-use ledger enforcement, selected project binding, disabled/missing OAuth, cancelled confirmation, uncertain failure, and scope isolation. Connector responses are mocked: these tests do not prove a particular account's grant or a live production site's functionality.
