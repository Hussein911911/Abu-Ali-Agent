# Connector write safety validation

Implementation: scoped native OAuth writes, immutable five-minute Durable Object
approvals, explicit browser confirmation, consume-before-write, feature-branch/PR
GitHub workflow, public-key-only Supabase insert/update/delete, guarded targets and
bounded filtered updates/deletes. Legacy raw GitHub writes and manual-token
Supabase writes are blocked. Background GitHub auto-push is disabled.

## Executed locally

- `npm run build` (TypeScript and Vite)
- `npm run test:connector-operations`: 31 checks; actual workerd Durable Object
  integration plus mocked provider operations, expiry unit test, concurrent
  consume, replay, changed targets/rows, inactive project, public credentials,
  branch/PR/file workflow, partial failures, no default-branch writes.
- `npm run test:oauth`: 60 checks
- `npm run smoke`: passed, including native prepare/confirm/execute and cancel
- `npm run test:security`: 88 checks
- `npm run test:providers`: 62 checks
- `npm run test:media`: 40 checks
- `npm run test:context-cache`: 29 checks
- `npm run test:oauth-ui`: 28 checks
- `npm run test:connection-cards`: 6 checks
- `npm run test:fresh-start`: 5 scenarios
- `npm run test:media-cues`: 37 checks
- `npm run test:image-actions`: 12 checks
- `npm run test:image-rendering`: 12 checks
- `npm run test:migration`: 30 checks
- `npm run test:schema`: 43 local PostgreSQL checks
- `npm run test:workerd`: 19 checks
- `node scripts/context-browser.mjs`: Chromium 360/390/430/1440 px; drawer
  unlinked guidance, OAuth-bound repository and confirmed-write readiness,
  no document horizontal overflow, plus existing context/cache/reload scenarios.

All provider requests above are mocked. These results are not live provider
write tests, physical-device certification or proof of production deployment.

## Deployment gate

See `workers/connector-guard/README.md`. The private Worker must be provisioned
and bound as `CONNECTOR_GUARD` on Pages. No Cloudflare deployment credential is
available in this workspace. The root config deliberately does not reference a
nonexistent Worker, which could prevent Pages deployment entirely. Until bound,
server-side writes fail closed with 503; status/drawer explain the dependency.

No production database changes, project activation, RLS changes or external
repository test writes have been performed. External-project operations use
public keys and remain subject to anonymous-role RLS; the Studio JWT is not an
external-project authentication mechanism. Update/delete currently require a
unique `id`, one constrained equality filter, and an explicit limit 1–25.
