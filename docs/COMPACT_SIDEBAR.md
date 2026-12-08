# Compact workspace sidebar

- Single header with amber lightning emblem/title and right-aligned collapse control.
- One primary New Chat row; no duplicate conversation-history navigation card.
- Low-profile Chat, Builder and Image Studio routes with active state.
- Local, account-scoped conversation search (no network search), grouped by local-calendar Today / Yesterday / Older using last updated time. Titles are text-rendered and truncated. Rename (200-character limit) and confirmed Delete use the existing store helpers and cloud-sync deletion tracking.
- New Chat uses the existing empty conversation selection behavior; it does not clone bindings, credentials or history. Selecting a chat uses its existing ID and the existing Chat route.
- Anchored account footer routes to Settings. Connectors opens the existing scoped drawer. If no conversation is selected it explicitly creates a new empty workspace first. Terms/Privacy utilities display clearly labelled workspace guidance; no nonexistent legal-policy URLs or fabricated published agreement are introduced.
- Session changes close the drawer; store changes refresh history. Escape/backdrop/collapse close the drawer and restore focus. Focus trap includes the search input and utility controls.
- Width capped at min(304px, viewport minus 28px); bounded flex scroll area, ellipsis on chat titles/email, and footer separated from history. Mobile search input uses 16px text to avoid iOS zoom.

Verification: build/typecheck, React sidebar/OAuth UI 24 checks, OAuth49, security88, providers62, workerd17, migration30, schema43, connector cards6 and full smoke passed. No auth, provider routing or OAuth server endpoint changes. DOM tests do not certify pixel layout on physical devices; live 360–430px and desktop visual review remains recommended after deployment.
