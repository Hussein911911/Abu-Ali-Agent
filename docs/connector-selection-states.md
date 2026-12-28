# Connector state and account-first selection

## Visual contract
- Each catalog card retains one 44px switch and one 44px target button.
- Enabled switch uses semantic success green with a contrasting thumb in dark/light themes. Off stays neutral.
- Target button uses green only when this conversation has an explicit saved target (`data-selected=true`). No target stays gray. Turning the connector off retains the target and its green indicator; it does not delete credentials or cloud resources.
- State text distinguishes enabled, saved-but-off and missing-target states. Color is not the only indicator.

## Flow
- The target sheet exposes account setup/reconnection prominently, outside advanced settings.
- GitHub: explicitly choose repository owner (account/organization), then one of its authorized repositories. Owners are derived from loaded repository pages; load more remains available.
- Supabase: explicitly choose organization/team, then its project. No first organization is silently selected.
- An owner/team filter is not an identity switch. Changing the signed-in provider identity uses the existing secure provider authorization window and the provider's own login/consent UI. Whether that UI offers account switching depends on provider sessions and configuration; no simulated account picker or silent browser logout is introduced.
- Cloudflare: the server-credential flow exposes account selection/management, followed by Pages/Worker targets. Even a single discovered account requires explicit confirmation. A server-fixed account still cannot be overridden; limited token scopes can prevent discovery. Personal token setup remains opt-in and secure; no fake Cloudflare OAuth is claimed.
- Local n8n/webhook/REST profiles keep their existing supported setup; no nonexistent hosted OAuth/account discovery is invented.
- Turning on an unconfigured connector opens target setup and remembers the user's enable intent. It becomes enabled only after explicit target save succeeds. Target-only selection preserves off state through the OAuth bridge and Cloudflare setup.
- Account changes clear resource choices, require new explicit selection and preserve independent external-write/deploy confirmation. Cloudflare dialog now also closes on conversation changes.

## Validation
- Build/typecheck, smoke and all 36 existing test suites passed (Cloudflare suite rerun after a scoped-variable fix).
- Expanded connector-target suite: 22 checks. OAuth UI: 32 checks. Cloudflare UI: 31 checks. Semantic design contrast suite: 50 pairs.
- New browser suite checks actual computed neutral/green colors, switch activation, account-filtered GitHub/Supabase selection, explicit target-before-enable, no execution/deployment calls, page errors or horizontal overflow: 360/390/430/1440px × dark/light.
- Existing six-case mobile/theme button audit passed.
- Provider APIs and OAuth popup results are mocked in automated tests. Live provider consent, production secrets and deployment were not verified or changed. No Supabase data was read or modified for this work.
- No runtime dependencies added. Ephemeral browser-test tools are installed without package/lock changes. npm reports six existing high-severity dependency advisories; no forced dependency upgrades were applied.

## Follow-up: distinct activation and selection entry points

Supersedes the shared target-sheet entry for hosted GitHub/Supabase:
- Turning on a hosted connector opens the authorization launcher with Open window, including previously authorized accounts. It does not mark the switch active before explicit target confirmation succeeds. Turning it off remains immediate and non-destructive.
- The target icon opens the resource selector directly, with account/organization and repository/project controls. Selection-only retains the previous activation state. Cloudflare receives the same explicit launcher/selector phase using its supported server/personal-token flow, not invented OAuth.
- Cards show the selected repository or project display name under the controls. Empty selection is exactly `ماكو`.
- Redesigned hosted selector includes a three-step indicator, live selected-target summary, semantic ink/gold tokens, compact controls, scoped-write reminder, accessible focus and internally scrollable mobile layout.
- Launcher and selector now use the app's existing Ishtar Gate / Abu Ali mark rather than a lightning bolt. The SVG is a static copy of the existing in-app mark, not a new logo identity. Browser coverage checks that the actual image loads.
- Local-only mode keeps its supported local target flow. Hosted selector retains an explicit advanced-local setup entry and existing credential-consent/service_role validation. No secrets are moved or deleted.
- Resource arrays clear when a new selector opens, avoiding stale account resources on failed reload. No green “connected” claim is inferred merely from opening a selector.
- Verification: connector-target suite 21 checks; OAuth UI 35 checks; all 36 suites plus smoke, build/typecheck. Browser: eight updated route/theme/viewport cases and six existing mobile button-audit cases. Provider APIs and OAuth completion remain mocked; no live consent or deployment claim.
