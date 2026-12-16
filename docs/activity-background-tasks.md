# Chat activity and browser-tab background tasks

## Entry points

Write a text task and choose **إرسال بالخلفية**, or **+ → مهمة بالخلفية**. `/background <task>` and `/bg <task>` are explicit text aliases. Existing Quick Commands work inside a task, e.g. `/background /plan architecture`. Ordinary Send keeps its existing foreground behavior; no user request is silently converted to a queued external write. Images remain on the existing foreground path.

The composer remains available while a background task runs. The task tray shows a fixed kind (Code, Plan, Context or Analysis), short opaque job ID, Running/Queued/Done/Failed/Cancelled, and Cancel for running or queued work. A completed result updates its placeholder **in the originating conversation** with `أبو علي: تم — وهاي النتيجة`. Switching to another conversation within the same workspace does not redirect its result. A proposal never automatically overwrites a project another foreground task may be editing.

## Execution boundary: no Pages terminal

This is a lightweight **in-memory browser-tab queue**, not a persistent server queue, shell, container, or terminal sandbox. Cloudflare Pages Functions proxy authenticated provider/connector requests; they do not provide a persistent CLI workspace. Actual CLI/build/test execution must run in a separately configured GitHub Actions or external runner. This feature does not provision, trigger, or claim such a runner. Cloudflare deployment polling observes deployment state; it is not evidence that Studio ran tests in a shell.

One background job runs at a time, with up to three waiting. Foreground inference can run alongside it; all requests still share existing API/provider quotas. Cancelling is cooperative via AbortController; a provider may already have consumed quota. The queue does not start another background job until the current operation settles, even if its provider ignores cancellation. Existing provider request timeouts still apply. There is no automatic retry of a cancelled job, unknown write, or browser crash. Existing Auto fallback remains limited to eligible pre-token provider failures; gateway auth/quota failures stop it.

Active jobs and activity facts are not persisted. Closing/reloading the tab loses the queue. Browser suspension can pause progress. Owner/workspace changes invalidate jobs, hide their tray, and prevent late completions from posting into another scope. Returning does not resume work; incomplete placeholders explicitly warn not to assume completion. Same-owner access-token refresh is not a scope change and does not cancel a job. Completed/cancelled result messages use ordinary scoped conversation persistence; task IDs, controllers, callbacks, and provider payloads are not added to settings/database metadata. Terminal tray history is bounded to twelve jobs, activity cache to two hundred messages.

## Activity facts, not internal reasoning

Assistant messages contain a brief `راح أسوي...` intent line and collapsed native `<details>` rows. The UI accepts only a fixed catalog, not raw tool responses, URLs, error stacks, tokens, private chain-of-thought, or arbitrary provider status text. It distinguishes analyzing/generating proposals from completed reads/PR creation/deployment observation. `Drafted file +X −Y` uses actual proposed file text compared with the captured project baseline, with matching prefix/suffix lines excluded. It counts changed line blocks, not a real git diff or proof of a remote write. Expand a row for the boundary/meaning.

Closed-loop workflow callbacks add Opened PR only after successful PR creation, and Checking Cloudflare Pages during read-only monitoring. Polling failure is not labelled a successful deployment. No step claims tests passed without external evidence. Activities are ephemeral and disappear after reload; the original conversation text remains.

## Security and routing

- Auto jobs use existing task classification and provider routing (code, deep planning/reasoning, context), with its existing fallback rules. An explicitly selected manual provider remains fixed.
- Workspace Rules are injected by the existing central inference path. History and project context are bounded and captured from the origin thread/workspace. Queued jobs do not consume subsequent foreground messages as implicit instructions.
- Background operations only generate proposals or use the existing fixed read-only context catalog. They do not invoke the agent's write-capable tool planner. Repo exploration is limited to a currently bound GitHub profile. Quick Commands retain analysis-only semantics; linked summaries grant no authorization.
- Branch/file/PR creation, merge, and deployment remain in the existing explicit closed-loop connector flow, not in an unattended queue. They still require HMAC-SHA256 prepare/confirm/execute and atomic Studio Supabase single-use JTI consumption. That existing workflow is asynchronous and allows normal Chat questions while awaiting approval or observing deployment.
- Background inputs/results use known-key and credential-pattern redaction before ordinary message persistence. IPv4 and IPv6-like text is also masked. Redaction is intentionally conservative and can alter code literals/URLs: inspect proposed code before applying it. Activity/tray labels contain no prompt text or raw internal errors. No IP collection or new credential storage is introduced.
- Authentication, workspace isolation and `bounded-local` rate limiting are unchanged. No new service, secret, binding, schema, or production dependency is needed.

## Verification

- `npm run test:background-tasks`: bounded single-runner queue, cancel/no late result, owner/workspace invalidation, token refresh, Auto/manual routing, concurrent foreground answer, central Rules injection, safe activity catalog, computed draft counts, full-length/redacted results, and no connector writes.
- `node scripts/background-browser.mjs` (after build, optional playwright-core + @sparticuz/chromium installed): actual Chat with delayed provider responses, a simultaneous foreground answer, collapsible rows, queued/running cancellation, no writes, and zero horizontal overflow at 360/390/430px.
- `node scripts/closed-loop-browser.mjs`: existing separate confirmations and failure recovery at the same three mobile widths.
- `node scripts/workspaces-browser.mjs`: existing twelve viewport/credential scenarios including Rules, Quick Commands, Auto fallback and gateway quota behavior.
- `npm run typecheck`, `npm run build`, and all smoke/test regression suites. Tests mock inference/connectors; they never modify a customer repository or call live AI for validation.
