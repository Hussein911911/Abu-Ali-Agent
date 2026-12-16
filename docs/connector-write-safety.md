# Pages-native connector confirmations

Supersedes the original separate Durable Object Worker design. No guard Worker,
CONNECTOR_GUARD service binding, CLI deployment, or extra Cloudflare secret is
needed. The user approved using the existing Studio DB for atomic replay
protection: fully stateless single-use tokens are not possible.

Pages signs HMAC-SHA256 tokens with the existing SESSION_SECRET. Tokens carry
owner, provider/target/action/payload, SHA-256 payload hash, OAuth session binding,
random JTI, stage and five-minute issue/expiry times. Prepare/confirm do not store
payloads. Confirm signs the confirmed stage without extending expiry or changing
JTI. The browser sends that returned token to execute. Signature/claims/scope and
health are validated before the Studio RPC atomically consumes JTI, before any
external write. Parallel execution/replays fail closed; no automatic retries.

The Studio JWT is sent ONLY to the fixed deployment SUPABASE_URL RPC endpoint.
External Supabase REST operations still receive public keys only, subject to RLS.
GitHub writes remain feature-branch/PR-only, without default-branch updates or
automatic merge. Supabase update/delete still require exact equality filters,
row limits 1–25 and unique IDs. Secret/service-role keys remain rejected.

## One-time database prerequisite

Apply `supabase/migrations/20261205_connector_confirmation_replay.sql` to the
verified Studio auth DB. See `workers/connector-guard/README.md` for RPC/security
and maintenance details. The old Worker source/config are removed. Migration
preserves existing tables/policies and adds only the spent-JTI ledger and two
narrow RPC functions. Authenticated clients have no direct ledger privileges;
only the owner-bound consume RPC can insert. No service key is needed.

The replay migration was subsequently applied and verified on the production
Studio database `hqrprutdylqjjhceprxk`, matched to production `/api/config`.
Rollback-only production checks confirmed first-use acceptance and replay/expiry
rejection without retained test records. Without the migration, other deployments
still fail safely with an actionable database setup message. GitHub/Pages
deployment does not automatically execute SQL migrations.

## Validation

`npm run test:connector-operations` exercises HMAC integrity/expiry/owner/stage,
real PostgreSQL replay RPC and privileges, concurrent claims, provider workflows,
filters, target/row changes, public credentials, partial failures and no main
writes. `test:workerd` checks real Cloudflare runtime; OAuth, security, smoke and
UI/browser regressions protect existing auth/images/model routing and mobile
360/390/430 behavior. Tests mock provider HTTP: no live external writes, database
activation or physical-device certification is implied.
