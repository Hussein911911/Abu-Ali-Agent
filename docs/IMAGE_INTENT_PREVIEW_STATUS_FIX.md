# Explicit image intent and mobile preview/status fixes

## Routing defect

Builder mode previously forced `code` before image intent was checked. The Chat dispatcher also restricted its image override to Auto or Chat mode. Explicit Arabic/English image creation now wins before workspace mode and provider selection. Examples: `اصنع صوره لبوابة عشتار`, `أنشئ صورة`, `سوي لي صورة`, `create an image`, `generate a picture`. Website requests which merely mention an image still route to code. Other Builder prompts retain code behavior.

Existing Builder conversations call the image generator without modifying project HTML or emitting a fake build-start status. The empty Builder creation form forwards explicit image prompts to a fresh Chat instead of first creating a starter HTML project. Attached reference images can be analyzed and their textual description included in the image prompt; this is description-guided generation, not pixel-level image editing.

The existing authenticated `/api/images/generate` path, validated image bytes, Open/Download actions, and concise failure messages are unchanged. A valid server `POLLINATIONS_API_KEY` (or personal image credential) is still required; no new credential was provisioned and no live provider success is claimed.

## Preview and status

- Preview/Code, status, reload and close share one non-wrapping direction-stable header. Mobile viewport-size controls stay tucked away as before.
- Empty or syntactically incomplete HTML documents show a navy explanatory placeholder with a Code action, not a blank white iframe. Once complete content exists, the existing sandboxed iframe is restored. Complete script-/style-driven documents and HTML fragments remain allowed; this is a conservative source-readiness check, not a guarantee that arbitrary scripts render useful content.
- The existing truncation notice/Continue/dismiss controls now live inside the existing action status bar above the composer. The detailed reason remains available as the status label/title; the visible row is short. No second mid-chat truncation block is displayed. RTL text and LTR action groups have explicit directions.

## Validation

TypeScript, production build, media36, smoke, OAuth49, UI28, security88, providers62, workerd19, migration30, schema43 and connector-cards6 pass. New regressions cover image intent in Builder, website-with-image routing, real backend image payload and actions from manual Builder mode, timeout without HTML mutation, single truncation/status containment, incomplete-preview placeholder, and restoration after Continue. Provider/network/canvas tests are mocked. CSS is bounded for 360–430px; physical-device screenshot/overflow verification was not performed. No auth/OAuth callback, schema, limiter or provider key handling changes.
