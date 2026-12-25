# Button and interaction audit — 2026-12-03

## Baseline and outcome

Audited application revision `0a0527d078708781fa5d2b789eb747313eb07420` (merged PR #67). No application/runtime code changed during this audit. The worktree changes are a new button-focused browser test, updates to four obsolete browser fixtures, and this report.

**Result:** no reproducible application-button defect was found in the exercised paths. This is a bounded test result, not a guarantee that every remote service/account configuration will succeed.

## Checks executed

- `npm run typecheck`: PASS.
- `npm run build`: PASS.
- `npm run smoke`: PASS.
- All **35** registered `test:*` suites: PASS, including OAuth UI, connector operations/targets, scoped workspaces, background lifecycle, clarification, images/media, project drawer/snapshot, Workspace Rules, rate limiting and security-boundary tests.
- All **20 existing browser suites** executed. Sixteen passed on the first full run. Four used obsolete UI assumptions; those fixtures were updated and all four passed on rerun. There were no browser-suite timeouts after these updates.
- New `node scripts/button-audit-browser.mjs`: PASS at **360/390/430 × Dark/Light**, with assertions for no uncaught page errors, no connector write calls and no horizontal overflow.

## Button-focused coverage

| Area | Exercised behaviour |
|---|---|
| Composer | Nested SVG click toggles slash menu, keyboard ArrowDown/Escape, command drafting, attachment file chooser, connector icon, context dialog, model Advanced disclosure, send, copy and stop response. |
| Connections | All six catalog cards, one selector/switch per service, target search/loading/empty/error/retry, saved selection versus enablement, reload/history restoration, New Chat isolation and late-scope rejection. Covered by the existing composer-connectors and target suites. |
| Header/history | Menu open/close, search, open history, New Chat, account/settings, project menu and project drawer controls. |
| Workspace Rules | Presets, custom input, save, clear/save, close and scope checks. |
| Project | Preview/code/changes tabs, close, disabled export when no project, safe code/diff views, download and explicit repository-status reads. |
| Settings | Dark/Light changes and pressed states, backup download with secret-free settings, import chooser, cancelling local erase, return to Chat. Existing suites additionally exercise login validation, sign-out/account isolation and local-secret consent/cancellation. |
| Tasks/publish/CI | Clarification options/custom/Skip, task cancellation/results/actions, workflow dismiss/reopen, read-first review, confirmation decline and confirmed actions using mocked endpoints only. |
| Images | Existing image/media browser suites cover open/save/copy/regenerate/prompt expansion, nested SVG clicks, gallery actions, decode and CSP failure feedback. |

The new button test explicitly checks six mobile/theme scenarios. Other browser suites include additional desktop (1440px), image and workspace credential-mode cases; no claim is made that every legacy scenario runs in both themes.

## Obsolete fixture corrections

These were test expectations for intentionally retired UI, not application defects:

- `cleanup-navigation-browser.mjs`: now checks six unified connector cards and three scoped active targets instead of the previous three status cards/extra-services drawer.
- `context-browser.mjs`: now checks selected target metadata, local toggle state and the independent-confirmation notice rather than the removed live-status element. Server/gateway authorization enforcement remains covered by the unchanged security and connector suites.
- `fresh-start-browser.mjs`: now requires `projectId === null` on clean launch, while asserting that the saved project still exists. Retired Builder/Image Studio navigation redirects to Chat/project preview rather than requiring removed sidebar mode buttons.
- `media-cues-browser.mjs`: now exercises a nested SVG click on the account/settings entry, rather than the removed Image Studio sidebar entry. All prior image/media assertions remain.

## Deployment and safety limits

GitHub's Cloudflare Pages check for the exact audited main SHA reports **completed / success**, deployment `4805232a-9fdd-4ad7-9563-6ef41e7bf40e`:
https://dash.cloudflare.com/?to=/65f3c9602e9dfee7e3b7c8165e6aa36a/pages/view/abu-ali-agent/4805232a-9fdd-4ad7-9563-6ef41e7bf40e

Browser checks ran against the local production build with controlled provider/connector HTTP fixtures, not against the user's live credentials or production account. No real repository write, CI dispatch, publish, deployment or external deletion was performed. No manual `studio-check.yml` run, secret operation, database migration, commit, PR merge or new deployment was needed for this verification-only request. The live hosting check is deployment evidence, not an end-to-end test of every production integration.
