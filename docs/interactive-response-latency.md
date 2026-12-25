# Task-aware response latency

## Changes
- Normalize Arabic diacritics/alef for quick-turn classification and recognize Iraqi greetings such as “ها باشا”, “شخبارك” and “شلونك حبيبي”. Only whole conversational turns match; mixed task requests retain specialist routing.
- Plain quick Auto chat bypasses mediation and uses a smaller chronological context budget: 8,000 characters, 2,000 per turn, up to eight recent turns plus bounded earlier excerpts. The input messages are not mutated; system/workspace rules remain intact.
- Quick inference keeps the established Groq-first preset and fallback order. It uses a 768-output-token budget and an 8-second first-answer watchdog / 20-second idle watchdog per attempt. Failed inference may fall back only before visible text; shared authentication/limiter failures stay terminal.
- Complex, explicit task kinds and manual model calls keep their existing 4,096-token and 90/60-second budgets. No fake instant replies, artificial typing delays, new inference provider or model selection override was introduced.
- The gateway now honors positive integer smaller output budgets while maintaining the 4,096 ceiling and single-candidate enforcement. Invalid values retain the default cap. Existing authentication, quota and secret protections remain unchanged.

## Validation
- Build/typecheck, smoke, and all 35 test suites passed.
- Mediator-routing: 51 checks, including Iraqi greetings, historical file bounding, mixed/complex requests, deterministic simulated stalled first token/fallback, and no fallback after a partial answer.
- Security: 94 checks, including validated smaller token budgets for OpenAI-compatible and Gemini routes.
- Guest-auth browser: eight mobile/desktop + dark/light cases passed; button-audit browser: six mobile/theme cases passed.

These are controlled mocked tests, not production latency measurements. Network, authentication services, provider capacity and fallback can still delay a reply. The watchdog is not an end-to-end guarantee of an instant answer.
