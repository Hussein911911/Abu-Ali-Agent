# GitHub Actions external checks in Chat

## Use

1. Link GitHub OAuth and select the repository for the active workspace/chat. Explicit chat connector opt-outs and linked-chat authorization rules remain enforced.
2. Choose **/ الأوامر السريعة → /ci**. The chip only drafts `/ci `; it does not send, inspect, or dispatch until Send is pressed. Sending `/ci` always performs read-only lookup, even if extra words ask it to run/deploy. No inference provider is needed for this direct inspection.
3. The inline CI card shows the five newest available runs of `.github/workflows/studio-check.yml`: state/conclusion, branch, commit, creation time and completed duration. Expand a run to read compact job/step metadata. Refresh explicitly to update; there is no unbounded polling. Duration is `—` when not known/completed. Unknown step names become `Step N`; only known public check labels are shown.
4. For a new run, inspect/edit the branch field (defaults to the linked profile's branch) and choose **طلب تشغيل studio-check.yml**. Review the existing signed confirmation summary: selected repository, allowlisted workflow, branch and observed head SHA. Cancel performs no dispatch. Explicit confirmation uses prepare → confirm → execute, HMAC-SHA256 and the existing atomic Studio Supabase single-use JTI ledger before the upstream POST.
5. GitHub's HTTP 204 only accepts a dispatch: it does **not** return a run ID, prove that a runner started, or establish success. The card says accepted, not passed. Refresh and compare branch/commit/time in the run list or follow the GitHub run link. Studio does not falsely associate a different recent run with the request.

CI cards are ephemeral to the mounted Chat panel, capped at three. Their static message remains in scoped conversation history; live metadata, approval tokens, logs and runner objects are not persisted by the card. The same detached card is reattached on ordinary message rerenders. Reload/reopen `/ci` to inspect fresh data.

## Workflow supplied in this repository

`.github/workflows/studio-check.yml` is manual `workflow_dispatch` **only**: no push/PR/pull_request_target auto-triggers and no inputs. Its job has a 15-minute timeout, workflow-level `contents: read`, immutable SHA-pinned checkout/setup-node actions and `persist-credentials: false`. It installs locked dependencies on Node 22 and runs TypeScript, build and a selected safe mocked unit/security regression set. No application secrets are wired into this workflow. It deliberately excludes optional Chromium tests from the minimal runner setup.

Studio can dispatch only this existing allowlisted filename, not arbitrary workflows, shell commands, URLs or input payloads. Another linked repository must first install/review an equivalent manual workflow through its own reviewed GitHub change process. Generic Studio file-push APIs still forbid `.github` writes; this feature does not bypass that policy or silently install a workflow for customer repositories.

GitHub Actions must be enabled and the OAuth connection must have Actions read/dispatch permission for the selected repository; organization/SSO policy, account billing, runner availability, Actions approval policy and minutes limits remain authoritative. Studio's existing GitHub OAuth repo scope is unchanged. A workflow absent/inaccessible gives a safe 404 diagnostic; permission failure is 403; unsupported workflow_dispatch/ref is 422. No request for a raw user token is introduced.

**Important execution consent:** dispatch executes the selected branch's workflow and dependency scripts on GitHub, may consume Actions minutes, and uses GitHub's repository policies. Review branch code and the workflow before confirming. Studio supplies no secrets/inputs, but a differently configured repository workflow could reference its own GitHub secrets or permissions; Studio cannot sanitize arbitrary remote workflow code. The included workflow has the minimal permissions described above.

## Validation and race boundary

Read and dispatch require the authenticated OAuth owner/workspace, selected repository and live chat binding. Ref names are bounded branch names, not arbitrary tags/paths. Workflow metadata must identify the active allowlisted path. The branch head is resolved at preparation, signed into the approval and checked again at confirmation/execution. Branch movement observed then rejects with `CI_BRANCH_CHANGED_RECONFIRM`. A changed selected repository/workspace or rotated OAuth binding invalidates the approval.

GitHub's workflow_dispatch API accepts a branch ref, **not an atomic expected-SHA condition**. Another actor can move that ref between final validation and GitHub accepting the request. Studio therefore labels the hash `requestedSha`, not a guaranteed executed commit. Always inspect the actual run's `head_sha`. There is no automatic retry after an uncertain/failed external write: the JTI is consumed first, even when upstream rejects the dispatch. A genuinely new attempt needs a fresh user confirmation.

## Privacy and execution boundaries

Server-to-server access uses the existing encrypted HttpOnly OAuth connection. GitHub access/refresh tokens never enter CI JSON, JavaScript state, localStorage or a database. Studio session authentication stays on existing paths. CI responses are explicit allowlists of IDs, enum states, safe branch/commit/time/duration values and fixed step labels; no raw workflow titles, actor objects, annotations, environment values, logs, artifacts or download URLs are fetched/exposed. Unknown/private-looking branch text is hidden. Exceptions return fixed safe codes and optional numeric upstream HTTP status, never provider response bodies or internal traces.

Cloudflare Pages Functions do not provide a persistent shell or CLI sandbox. These are actual external GitHub Actions runs, not claims that Pages executed npm commands. Existing Chat inference/Auto fallback, Rules, Quick Commands, background task queue and bounded-local gateway rate limits are unchanged. Background `/ci` uses the fixed read-only metadata path; it can never invoke dispatch. All branch/file/merge/deploy and new dispatch writes retain their independent confirmation gates.

## Verification

- `npm run test:github-ci`: metadata allowlist, hidden arbitrary step labels, selected-repo/owner/workspace checks, safe failures, manual-only workflow configuration, draft-first command and cancel/no-dispatch UI.
- `npm run test:connector-operations`: genuine PostgreSQL JTI ledger tests plus CI prepared-token rejection, binding/head changes, ledger outage, exactly-once dispatch/replay rejection, disabled workflows and consumed approvals after upstream 422.
- `node scripts/github-ci-browser.mjs` after build (optional Playwright/Chromium installed): actual unified Chat at 360/390/430px, draft-first command, run/job details, explicit cancel/confirm and zero overflow.
- Existing background/closed-loop browser suites and twelve workspace viewport/credential scenarios; full TypeScript/build/smoke/package regressions.

Local tests mock GitHub/provider traffic. Adding this manual-only workflow and testing the integration does not itself dispatch a live CI run; use the gated Chat action when you choose to run it.

## Website development path (restaurants, cafes and other small business sites)

The website path reuses the existing real Actions runner and genuine Studio confirmation ledger, not a Pages terminal or new paid sandbox.

### First-time setup on a customer repository
1. Bind and enable the correct GitHub OAuth repository in this conversation. Ensure Actions is enabled and authorization permits the required reads/dispatch.
2. Send `/ci` in chat. Expand **إعداد فحص موقع مطعم أو كوفيه**, then download the fixed same-origin website template.
3. Review it and add it to `.github/workflows/studio-check.yml` on that repository's default branch through the repository's reviewed GitHub PR process. Do not overwrite an existing workflow without checking its purpose. Generic Studio push still denies `.github` changes; downloading the file neither installs it nor executes anything.
4. Review branch code, dependencies and workflow permissions. Enter the branch or explicitly send `/ci --ref abu-ali/your-feature`. Only exact bounded `--ref` syntax can prefill the UI; unrelated instructions cannot dispatch anything.
5. Review the existing prepare/confirm summary and explicitly approve execution. GitHub acceptance means requested, not passed. Refresh and compare branch, commit and time with the intended changes. Results are not auto-associated with a new dispatch or unsaved local edits.

The new template is `public/templates/studio-check.yml`, separate from this Studio repository's own existing `.github/workflows/studio-check.yml`. The latter is not replaced. No template was installed on Waha or any external repository, and no live workflow was dispatched while developing/testing this change. The first live Studio workflow run remains reserved for the user's `/ci` confirmation.

### What website checks actually cover
The manual-only template uses SHA-pinned checkout/setup-node, read-only contents permissions, nonpersisted checkout credentials, no inputs or wired secrets, and a 15-minute job limit. Static sites need no packages. npm sites require a reviewed package-lock, run `npm ci`, optional `typecheck`/`build`, and optional non-watching `test:ci`. npm installation and scripts execute repository/dependency code, so review before consenting. Repository/organization policies and any other code remain authoritative; a read-only workflow is not a general-purpose hostile-code isolation guarantee.

Basic static-output validation requires a regular, bounded HTML entry at `dist/index.html`, `build/index.html` or `index.html` with doctype and opening/closing html tags. It rejects missing, cut-short, oversized or symlink entries. It is **not** a browser rendering, responsive layout, accessibility, security, payment, backend or deployment test. Server-rendered applications need a separately reviewed workflow. Optional absent test scripts do not imply a test suite exists. There are no artifact uploads, deployment steps, automatic push/PR triggers or automatic retries.

### PR → checks → diagnosis
The PR workflow offers **مسودة فحص فرع PR عبر /ci**. It drafts the exact returned feature branch when safe, otherwise plain `/ci`. It neither sends the message nor dispatches/merges/deploys. It does not remove the independent merge gate. Running checks before merging remains a user-reviewed step, not a newly claimed enforced branch-protection rule.

CI cards filter the latest bounded run list by the editable branch. Empty results are unknown, not proof that the branch has never run or passed. Each result warns that it applies to the displayed historical commit, not automatically to local files. Failed/timed-out/action-required runs offer **مسودة طلب تشخيص وإصلاح**: only a composer draft containing fixed repository/run/commit metadata. It asks for evidence before diagnosing. Raw logs are still not retrieved, and the agent cannot diagnose an arbitrary error from a failure state alone. The user can supply a redacted error excerpt if needed. Repair, another dispatch, PR merge and deployment all retain separate confirmations.

### Validation added
- `npm run test:website-check-template`: real execution of extracted static validator against valid root/dist/build fixtures and missing/truncated/oversized/symlink failures; manual-only, immutable action pins, least privilege and bounded jobs.
- Expanded `test:github-ci`: branch hint validation/filtering, downloadable fixed template, honest evidence labels and draft-only recovery alongside existing confirmation and scope tests.
- Expanded `test:closed-loop`: PR-to-CI draft preserves exact branch without dispatch or loss of merge controls.
- Mobile CI browser coverage downloads the actual static template, checks branch prefill/filtering and recovery draft, then exercises mocked cancel/confirmed dispatch. No live GitHub Actions call occurs in browser tests.

Validation result for this branch: build/typecheck, smoke and all 37 package suites passed (36 existing plus website template). Focused template (11), CI (24), closed-loop (14), and mobile CI/closed-loop browser suites passed; each browser suite covers 360/390/430px using mocked service calls. After the final ref-input lock and explicit missing-test notice, affected suites/build and both browser suites were rerun successfully. Neither this repository's manual workflow nor any customer workflow was dispatched. No secrets, production Supabase records, provider settings or external workflow files were changed. Implementation remains unmerged until separately requested.
