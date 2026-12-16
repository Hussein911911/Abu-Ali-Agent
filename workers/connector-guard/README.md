# Retired external guard

The separate Worker and CONNECTOR_GUARD binding are no longer used. Do not deploy
this directory. Pages Functions sign/verify confirmations with SESSION_SECRET;
the existing Studio database atomically consumes spent JTIs.

Apply `supabase/migrations/20261205_connector_confirmation_replay.sql` once to
**the Studio authentication database configured by Pages SUPABASE_URL**, not a
user-selected external connector project. No service-role key, Worker, service
binding or additional Cloudflare secret is required. Existing Supabase public key
and the authenticated Studio JWT authorize the narrowly scoped RPC under RLS.

The RPC table is inaccessible to anon/authenticated clients. The security-definer
consume RPC fixes search_path, obtains the owner only from auth.uid(), inserts
using a unique (owner, jti) key, and never permits live tombstone deletion. Old
expired rows for that owner are cleaned on the next consumption. Inactive users'
expired rows remain until an administrator's maintenance job removes them; there
is deliberately no public cleanup endpoint. Ledger contains only owner/JTI/expiry,
not payloads or provider credentials.

Prepare and confirm are stateless HMAC-SHA256 stages. Confirm returns a new signed
confirmed-stage token with the SAME JTI and original expiry. Execute verifies it,
rechecks OAuth scope and project/repository status, then atomically claims the JTI
before any external write. The signed record binds owner, provider, action,
target, full payload hash, OAuth session and five-minute validity. A lost response
or partial failure must not trigger automatic retries: prepare a new operation
and explicitly confirm it again after reviewing the provider state.

Before migration or during Studio DB outage, reads remain available; write
execution fails closed with CONFIRMATION_STORE_UNAVAILABLE. Status and drawer
report replay-store readiness rather than a missing Worker binding.

A merge triggers the usual Pages deployment, but repository SQL files are NOT
applied to a live Supabase database by Pages. Verify the database identity before
applying the migration. The migration was subsequently applied and verified on production Studio project
`hqrprutdylqjjhceprxk`. New installations must still verify identity and apply it;
Pages deployment does not execute database migrations.
