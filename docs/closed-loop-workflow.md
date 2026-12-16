# Closed-loop execution in Chat

Open **+ → خط أنابيب التنفيذ المغلق**, or send `/workflow`. Code/deployment requests also surface the compact card. Existing GitHub/Pages connector writes in Chat attach their confirmed result to the same observer without repeating the write. Cards are ephemeral, scoped to the mounted chat and workspace; reloading does not resume or replay operations. No new infrastructure, database tables or dependencies are required.

## Project → PR → production

1. Bind GitHub OAuth and select the active workspace repository. Bind/select the matching Cloudflare Pages project. A current chat project must contain the proposed files. The pipeline publishes that existing artifact; it does not invent a code patch on its own.
2. **فحص وتجهيز PR** reads repository metadata/root tree and verifies Pages source repository and production branch server-side. It prepares a bounded feature-branch/file/PR operation and shows the existing confirmation banner with its signed summary. No GitHub writes happen before the user confirms.
3. Review the PR using its GitHub link. **مراجعة وتأكيد الدمج والنشر** reads the latest head SHA, prepares a separate merge approval, and requires a second explicit confirmation. The summary identifies repository, PR number, approved SHA and base branch and warns that merging can trigger automatic Pages production deployment.
4. After the confirmed merge, the observer polls read-only Pages endpoints. Only a production deployment matching the exact returned merge commit and production branch can mark the workflow ready. An unrelated latest successful deployment is never treated as success.

**نشر Pages الحالي فقط** uses the existing Pages trigger confirmation path for the bound target, without creating a branch or PR. Its read-only observer matches the exact returned deployment ID. This is a separate user choice, not an automatic post-merge deployment retry.

## Gates and isolation

All branch/file/PR/merge/deploy writes retain the existing prepare → confirm → execute protocol, HMAC-SHA256 signed claims and atomic Studio Supabase single-use JTI consumption **before** upstream writes. The browser cannot manufacture an approval. Merge is limited to open, non-draft, same-repository `abu-ali/*` feature PRs targeting the approved default branch. Owner/workspace/connector binding, current PR head and base are checked again at confirmation/execution. GitHub's merge API additionally checks the approved head SHA atomically; upstream branch protections remain authoritative. There is no retry of an uncertain write and no bypass of required GitHub checks.

The card checks session epoch and active chat connector bindings around asynchronous work. Workspace changes, opt-outs, target changes and cleanup stop observation; pending approvals are cancelled on cleanup/stop. Stopping cannot roll back an upstream write already submitted. Do not open competing workflows for the same PR; replay protection prevents approval reuse, not every possible external concurrent operation.

## Failures and recovery

Build/deploy failure or cancellation displays a short fixed summary, safe stage name when available, and a **جهّز طلب تشخيص وإصلاح** button. The button only fills the composer with scoped repository/PR/commit (or deployment ID) context. It does not send the prompt, read logs, patch files, merge, or retry deployment. Subsequent fixes need fresh approvals. Raw Cloudflare build logs are intentionally neither fetched nor displayed because they may contain credentials; detailed root-cause analysis requires safe evidence separately supplied through existing read paths.

Polling runs at ten-second intervals, up to thirty attempts (roughly five minutes). Timeout is explicitly not failure; a read-only resume button is offered. Read/API errors after a known write also offer read-only resume, never write retry. Only the newest ten Pages deployments are inspected; high deployment churn, disabled Git integration, missing source metadata, rate limits or unavailable providers can prevent correlation and require manual inspection. Existing `bounded-local` limiter and authoritative configured bindings remain unchanged.

No tokens, approval IDs, logs or workflow payloads are persisted by this feature. Credentials stay on existing server-side paths. All remote text is treated as data; card text is rendered with textContent, and the PR link is restricted to GitHub PR URLs.

## Verification

- `npm run typecheck`, `npm run build`, and all existing `smoke`/`test:*` suites.
- `npm run test:closed-loop`: deterministic card state, independent confirmations, cancellation, opt-outs, source mismatch, bounded polling, workspace changes, direct deploy, draft-only recovery.
- `npm run test:connector-operations`: real PostgreSQL replay ledger, prepared-token rejection, head/base/fork validation, SHA-pinned merge and replay rejection.
- `npm run test:workspaces-cloudflare`: exact-commit filtering and source/production-branch mismatch rejection alongside existing vault/JTI regressions.
- Optional Chromium: `node scripts/closed-loop-browser.mjs` after build, using installed playwright-core and @sparticuz/chromium. Exercises the actual Chat entry, both real confirmation banners, failed-build prompt drafting and zero horizontal overflow at 360/390/430px. Network APIs are mocked; no customer repository is modified by tests.
- `node scripts/workspaces-browser.mjs`: existing twelve viewport/credential regressions, including Rules, Quick Commands, Auto fallback and quota messaging.
