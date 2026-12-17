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
