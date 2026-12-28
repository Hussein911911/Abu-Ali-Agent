# Conversation intent: courtesy, information and consequential tasks

## Behavior
- In signed-in Auto chat without custom workspace rules, exact greetings such as `هاباشا`, `ها باشا`, and `السلام عليكم` get a local courtesy reply synchronously. No inference, tool planning, background job or artificial typing delay is used. Arabic and English courtesy replies match the recognized greeting language.
- Only complete, allowlisted greeting turns qualify. Mixed greetings plus a task, files/images, commands, build mode, explicit manual selection and custom workspace rules stay on their existing paths. Public guest authentication still runs first.
- Short informational questions such as `شنو يعني API؟` and `شلون اسوي موقع؟` use quick chat rather than starting a build or image generation. Requests to inspect the user's backend/account, fix code, compare consequential options or perform an action remain tool/task-aware.
- Consequential app tasks mentioning payment, authentication, permissions or data storage ask a focused scope question before inference or execution, even in long ambiguous requests. Follow-ups depend on the chosen scope.
- Clarification questions show an advisory recommendation and tradeoffs, never a preselected answer. Choices, custom input, skip and summary remain draft-only. Existing explicit external-write confirmation is unchanged.
- Explicit conservative best-estimate / no-questions opt-outs and concrete diagnostic handling remain supported. Model prose instructions reinforce asking when important assumptions are missing rather than inventing requirements.

## Validation
- Build/typecheck, smoke and all 36 test suites passed (35 existing + new conversation-intent suite). Smoke's old greeting-engine expectation was updated to the new local courtesy contract. The existing bound-backend connector regression remains covered.
- New unit suite: 29 checks, including joined/diacritized greetings, mixed requests, knowledge vs implementation, long consequential tasks, local Auto replies, manual/rules preservation and guest authentication.
- New browser suite: 360/390/430/1440px × dark/light. Confirms zero inference for exact courtesy, one 768-token-budget request for a simple question, scoped complex questions and recommendations, draft-only continuation, no projects or external writes from choices, no page errors/overflow.
- Existing clarification (3 mobile viewports) and button audit (6 mobile/theme cases) browser suites passed. Stop/stream fixtures now use real questions, not locally answered greetings.
- AI and connector calls in browser tests are mocked. This does not guarantee live provider latency for non-local answers.

No runtime dependencies, keys, database records, provider credentials or deployment settings were changed.

## Quick-prompt draft behavior
The four welcome suggestions now populate and focus the composer, dispatch its normal input event, and resize it. Clicking a suggestion never calls send, creates a message/conversation, or requests inference. Users can edit the text and explicitly send it. Unit coverage checks all four prompts; browser coverage checks the same behavior across eight viewport/theme cases before exercising normal explicit sends. Pre-merge validation: build/typecheck, smoke and all 36 suites passed; intent suite now has 33 checks.
