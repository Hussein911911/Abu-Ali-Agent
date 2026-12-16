# Private write confirmation service

Deploy **before** enabling the Pages binding, using an authorized Cloudflare
account (never commit credentials):

```
npx wrangler deploy --config workers/connector-guard/wrangler.jsonc
```

Then add this service binding to the root `wrangler.toml`, or equivalently to
Pages production/preview service bindings, and redeploy Pages:

```toml
[[services]]
binding = "CONNECTOR_GUARD"
service = "abu-ali-connector-guard"
```

The root configuration intentionally does not reference a not-yet-provisioned
Worker: an absent target can block the entire Pages deployment. Until provisioned,
all new write operations return `503 CONNECTOR_GUARD_NOT_CONFIGURED`; existing
read/auth/image routes remain available. Do not enable workers.dev or public
routes: this service trusts the authenticated Pages caller's owner ID.

Records expire after five minutes, are scoped to owner/provider/OAuth session
and selection, and are consumed transactionally before writes. No retry after
consumption; a GitHub partial workflow returns its branch for manual review.
A maximum of 20 pending approvals per owner bounds storage use. Browser explicit
consent is followed by a server confirmation transition; no shared client secret.

Supabase writes use public keys only, so external-project RLS must explicitly
permit the intended anonymous operation. The Studio login JWT and management
OAuth token are never forwarded to the project's REST API. No policy is relaxed
by this connector. Update/delete require an exact equality filter, a row limit
1–25, and unique `id` values. Protected Studio/system tables and id/user_id
mutation are denied. Projects must be ACTIVE_HEALTHY at prepare/confirm/execute.

Verification: `npm run test:connector-operations` exercises the actual Durable
Object on local workerd, with mocked provider HTTP. Local runtime compatibility
is pinned to 2026-08-06 (installed binary maximum), while deployment config uses
2026-12-01. No live provider writes are performed by the tests.

After deployment, verify authenticated status reports `guardReady: true`, cancel
a prepared write (no external change), and use a disposable repository/table to
verify explicit confirmation, single-use execution, PR-only commits, and RLS.
Production deployment/live-write verification is a separate required step.
