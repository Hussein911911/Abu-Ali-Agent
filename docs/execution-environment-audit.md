# Execution environment audit and bounded repairs

## Scope and evidence
This is a source-code audit and mocked regression validation of this repository, not a live audit of the user's connected Waha repository or database. No production project contents, tokens, logs, deployment settings, database records or provider permissions were fetched or changed. The clipped historical response alone cannot establish why that response stopped.

## Actual product surface
| Capability | Current implementation | Boundary |
| --- | --- | --- |
| File drafting and editing | Browser project store, code artifacts, surgical patches | Not an isolated checked-out filesystem; no general recursive repository agent loop |
| Preview | Sandboxed iframe, HTML/JS/CSS | Not a Node/Python backend, dependency installer or exposed remote dev-server port |
| GitHub reads | Selected conversation binding, tree/files/commits/PR reads | Provider permissions, branch selection and successful tool results are authoritative |
| GitHub writes | Confirmed feature branch, file commit, PR and separately confirmed merge | Bounded payload: 30 files, 180k characters per file, 300k serialized operation; no `.github` or unsafe paths |
| Tests | `/ci` metadata and confirmed dispatch of existing `studio-check.yml` | External GitHub Actions, not Pages terminal; no arbitrary command execution or workflow installation |
| Database reads/writes | Exposed schema and REST row operations under public-key/RLS restrictions | No SQL administration, CREATE TABLE/migration executor, policy editor or owner credentials. App-user identity must not be assumed from Studio login |
| Deployment | Confirmed supported Cloudflare Pages operation | No autonomous deploy; worker listing is not a worker build/deploy environment |
| Background | Bounded draft/analysis jobs | No persistent VM, arbitrary processes or autonomous external writes |

An authorization switch is not proof that a provider read succeeded. A configured connector is not an administrator session. A UI restaurant demo with mock menu/cart/order state is not a persisted production ordering/payment service.

## Repairs in this branch
- Shared environment facts are part of chat and build system prompts, including the existing background draft paths. They prohibit invented command/test/deploy results and distinguish REST row operations from database administration.
- Exact Iraqi-Arabic self-capability questions (including `شنو صلاحيتتك`) get a bounded local factual answer in Auto chat when custom rules/attachments/commands do not require the existing model path. Only enabled current-chat profiles are described; disabled targets are not called connected. Manual GitHub profiles remain explicitly read-only. No arbitrary profile text, secrets, URLs or upstream responses are interpolated.
- Chat-first code generation now checks truncation just like Builder, rather than showing a successful-build toast for a cut-short artifact.
- Ordinary model prose receives a visible incomplete-response note on token-limit or other non-completion finish reasons. Partial text remains available. There is no silent continuation, retry or repeated connector operation.
- Connector capability descriptions explicitly exclude shell/SQL administration and describe separately confirmed merge support accurately.
- These repairs improve honesty and failure visibility. They do **not** provision a sandbox or make this product equivalent to Arena.

## Missing infrastructure for a real full-stack agent
A separately provisioned isolated execution service is required. Recommended first milestone is one session-scoped sandbox per owner/workspace with restricted egress, ephemeral credentials, CPU/memory/time quotas, non-root processes, cancellation/expiry and a protected filesystem. Required APIs: session create/status/stop, bounded file read/write/diff, command start/log/cancel, test result metadata and authenticated preview proxy. The Pages app would call a same-origin authenticated gateway; credentials must never be sent to generated apps or the browser preview.

A backend task loop then needs repository checkout and verified base SHA, bounded file inspection, reviewable patch application, test execution with real exit codes, durable task status, and explicitly confirmed PR creation. Untrusted repository files, dependency lifecycle scripts and generated code must execute only in the isolated sandbox, never in Pages Functions or a privileged shared worker. Preview and secret scopes must remain owner/workspace isolated. No automatic merge/deploy, no prompt-to-shell endpoint and no transfer of Studio credentials to model-selected commands.

Database schema changes require a separate reviewed migration mechanism with least-privilege, project-specific authorization, validation, rollback planning and genuine durable single-use confirmations. Do not solve missing CREATE TABLE support by asking for service_role or reusing project-admin credentials in the browser.

Provider selection, recurring cost limits, region, data retention and secrets policy require an explicit user decision before provisioning. No service was purchased, account created, runner started or workflow manually dispatched in this audit. E2B-style hosted sandboxes are one possible architecture, not an already connected integration or verified vendor recommendation.

## Validation
Build/typecheck and all package regression suites are run locally with mocked services. Capability and truncation integration coverage is part of `test:conversation-intent`. Browser tests use mocked inference and validate current-chat disclosure, zero side-effect capability answers, and visible truncation notes without auto-retry. Production consent, upstream permissions, actual latency, database access and deployment remain unverified.

Final results: build/typecheck, smoke and all 36 package test suites passed during this audit. After chat-first warning propagation was repaired, build, smoke, intent (47 checks), project-drawer and task-state suites were rerun successfully. The updated eight-case intent browser suite and existing six-case mobile/theme button audit both passed. No runtime dependency changes; npm reported six high-severity dependency advisories, not resolved by forced upgrades in this scope. Remaining work is substantial: there is still no sandbox integration, server-side task execution loop or schema migration service. No deployment or merge performed.
