# Unified workspace chrome

The top-level header is 52px with navigation, active title/project dropdown and a Preview/Code workspace control. Previous builder project/tool rows, mobile tab row and chat subheader are hidden by the enhanced shell; original handlers remain the source of truth for export, rename, delete confirmation, project switching, push, publish/live site and external preview. Sidebar retains account, routes, history and connectors.

Mobile Preview/Code uses the existing sandbox/editor in an overlay panel beneath the header. Panel tabs synchronize both stage/mobile pane state; Close/Escape restores chat. Existing artifact actions, including tapping the file title, use the same preview/code handlers. Desktop retains a split chat/workspace with its tools inside the panel, not above the conversation.

Composer contains active conversation-bound repo/project badges, auto-expanding textarea, a plus menu for connectors/native OAuth/attachments/context handoff, Chat/Builder mode selector, existing model popover and existing send/stop. Repo fallback badges can use the active builder project's repository. No tokens are rendered. All confirmation gates remain in their original handlers. Plain text/code attachments up to 128KiB can be staged into the editable prompt; images retain the existing 6MiB vision attachment path. Files do not execute or upload until the user sends the prompt.

Layout removes stacked chrome and targets a majority-height conversation stream with a short draft. Exact visible message percentage depends on viewport height, safe areas, keyboard, prompt expansion, status/confirmation banners and whether a panel is open. No claim of 70% under every keyboard/expanded draft condition. CSS bounds titles, menus, composer columns and panel widths for 360–430px. Real-device screenshot/overflow review remains recommended; DOM tests cannot certify pixels.

Validation: build/typecheck, UI28 including header project actions, full smoke including panel open/tab sync/close and composer controls, OAuth49/security88/providers62/workerd17/migration30/schema43/connection-cards6. Auth, OAuth server routes, encryption and provider routing are unchanged.
