# Ishtar Gate New Chat state

Chat's empty canvas now uses a self-contained geometric Ishtar Gate SVG in navy and amber. It has an accessible image label, no external resources, no animation and no duplicate SVG IDs. Existing lightning marks elsewhere in the application are unchanged.

A short Arabic welcome and English subtitle sit below the emblem. Existing quick prompt text and send behavior remain: rows use explicit data-prompt values so decorative icons never become part of the submitted prompt. The four rows sit below the centered welcome and above the unchanged unified composer. Short viewports reduce emblem/spacing; content remains scrollable rather than clipping controls.

Fixed an empty-selection bug: an explicit null conversation ID now means New Chat instead of falling back to the newest conversation. Existing selected history still opens normally, and legacy undefined selection retains fallback behavior. Newly created chat selection is persisted via the existing view callback so title/history and rendered chat agree. New Chat itself does not create rows, inherit bindings or modify old messages. Authentication, native OAuth and provider routing are unchanged.

Validation: TypeScript, production build, smoke (existing-history/New Chat/legacy action/vector/accessibility/dock/return-to-history assertions), UI28, OAuth49, security88, providers62, workerd17, migration30, schema43 and connector-cards6 passed. Mobile CSS bounds mark, prompt text and container widths at 360–430px; physical-device screenshot/overflow verification remains recommended and is not established by DOM tests.
