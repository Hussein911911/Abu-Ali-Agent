# Unified chat workspace

Chat is the only creation surface. Builder and Images navigation and the composer
mode selector have been removed; image generation, code routing, connector reads
and confirmation-gated writes remain available through the existing agent. Legacy
builder/images navigation resolves to Chat (Builder opens its artifact inspector
when already in Chat). Legacy modules remain as regression-tested implementation
components, not separate product modes. Existing build conversations remain in
workspace-scoped history and can be continued in the unified chat panel.

The top workspace identity and selector remain authoritative. Projects & Preview
opens an in-place inspector: select an existing project, Preview/Code, download
composed HTML, or Continue in chat. Continue opens its existing thread, including
legacy build threads, or creates a chat attached to the selected project. Selecting
or inspecting an artifact alone does not grant connector access or bind another
chat. Project lists/readbacks use workspaceRows/getRow; switching workspace closes
and clears the inspector. On mobile it is a collapsible full-width overlay; desktop
keeps the active chat visible alongside it. Artifact buttons use the same inspector
without navigating away from the active stream. HTML runs in an allow-scripts-only
iframe with no same-origin permission; app themes never modify generated content.

Settings lead with Dark/Light, Account & Sync, model defaults and connection cards.
Repository manual preferences, image defaults and backup remain under one closed
More preferences disclosure; advanced legacy key controls stay masked/opt-in as
before. Theme is a device preference under abu-ali-studio:appearance (only dark or
light), applied at boot to the root, native color scheme and browser theme-color.
It is not an auth/runtime setting and contains no identity or credentials. No
country/region selector was found in the current source; none is added.

No backend, database migration, provider routing, encryption, server env credential
handling, HMAC-SHA256 or atomic single-use jti changes. No live provider credential
inspection is required. Local/manual personal connector mechanisms are not removed
or replaced. Generated project themes intentionally remain independent of app theme.

Validation includes the full nonbrowser regression suite (legacy builder streaming
and image component coverage explicitly mounted as components), TypeScript/build,
updated navigation expectations, theme persistence and workspace mobile Chromium
checks: 360/390/430/1440 across three credential modes. Mobile coverage includes
connector success/failure/recovery, scoped selection, light Cloudflare dialog,
preview sandbox, project continuation, theme persistence on reload and overflow.
