# Workspace visual clarity refinement

Presentation-only CSS layer `src/workspace-polish.css` loads after the existing shell styles. The 52px single header, existing sidebar, mobile Preview/Code overlay and desktop split layout are preserved.

- Assistant text uses an open, borderless reading surface. User text has one subtle navy bubble. Metadata/copy controls remain compact and visible. Tables/code/images stay bounded to the message width, with logical list/blockquote spacing for RTL/LTR.
- File cards expose `ready`, `writing`, or `incomplete` data state and named groups. Filename and existing Preview/Code/Copy handlers are unchanged. Completed cards say Ready rather than claiming a file was persisted solely from markdown parsing.
- A project-scoped build action card listens to the existing build-status event, shows complete/incomplete/stopped/error state and delegates inspection to the existing workspace-panel event. It ignores other project events and destroyed/session-cleared views. No write operations are introduced.
- Composer retains current mode/model/attachment/connectors/send-stop handlers with quieter controls, a navy surface and amber primary control. Prompt/send have accessible labels and the send label changes to Stop during streaming. Model title preserves full selected-model details even when visible text is truncated.
- Existing auth, OAuth callbacks, encrypted sessions, database/repository operations and multi-model routing are untouched.

Validation: explicit TypeScript check, production build, full smoke (new file state/action-card scoping/inspect/accessibility assertions), UI28, OAuth49, security88, providers62, workerd17, migration30, schema43 and connector-cards6 passed. Responsive rules bound 360–430px control/card widths; pixel overflow and device appearance remain subject to real browser/device visual verification, not established by jsdom tests. Existing developer-tool dependency advisories are not modified by this UI change.
