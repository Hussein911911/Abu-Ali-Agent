# Quick slash commands / الأوامر السريعة

Type `/` at the beginning of the composer or tap the compact `/ الأوامر السريعة`
button. Four scrollable one-tap choices filter by prefix. Selection prepares an
editable slash draft; it does not send or perform network calls. Escape/outside tap
closes; ArrowDown enters choices, arrows move between buttons, Enter selects.
Only exact `/status`, `/plan`, `/review`, `/db` plus optional focus text are parsed.
Unknown/embedded slashes remain normal chat input with existing confirmations.

- `/status`: bounded read-only Cloudflare deployments + GitHub recent commits and
  open PRs for active chat profiles (workspace defaults subject to chat opt-outs).
- `/plan`: explicit reasoning kind in Auto, preferring available NIM DeepSeek R1;
  manual provider stays manual. Planning only, before any edits.
- `/review`: inspect the selected **visible** preview artifact, otherwise the
  conversation project/current selected project or latest assistant response.
  Report bugs/security/mobile360/390/430 findings; never claim runtime tests ran.
- `/db`: existing Supabase `tables` metadata action only; no SQL writes or row reads.

Implementation lives in quick-commands.js; it uses a fixed read-action list and
existing runConnectorAction. It never infers actions from the focus text, model
output or remote data. At most eight reads and bounded quoted context are used;
failed/missing links get explicit unavailable/setup guidance, not fabricated state.
Existing connector secret redaction is applied; no server credentials are read or
copied. Supabase inspection still depends on the selected project's public API/RLS
visibility, so it is not a privileged database audit.

The chat send path bypasses normal Auto tool selection for recognized commands,
forces analysis/chat handling (no automatic artifact application), and guards stale
workspace/session work. Review can use a coding model without entering edit mode.
Quick command focus is explicitly analysis only, never external-write authority.
Workspace Rules injection still occurs centrally for every provider/vision call.
Preview selection uses getRow for active workspace validation and linked profiles
use activeProfiles, preserving chat opt-outs and cross-workspace isolation.

No auth/server/schema/deploy/HMAC-SHA256/atomic single-use jti changes. All actual
write/deploy requests elsewhere retain prepare→confirm→execute. Choosing a slash
command does not mint an approval or authorize any future action.

Validation: test:quick-commands has 18 checks covering menu/parser/drafts, fixed
read-only requests, missing bindings, opt-out/workspace isolation, bounded artifact
review, and actual chat `/plan` selecting R1 and `/review` leaving project files and
external writes untouched. Existing full regression suites retained. Mobile Chromium
cases verify menu layout and chip drafts at360/390/430, rule injection into inference,
existing Groq→Gemini failover plus actual `/plan` submission without project changes.
Provider/connector HTTP is mocked; no live customer-token or external-write claim.
