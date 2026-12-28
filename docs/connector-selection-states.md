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
