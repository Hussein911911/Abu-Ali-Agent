# Arena-calm chat surface

The conversation used to repeat the same status in up to six places at once:
the top task strip, a task card inside the message, the background-jobs drawer,
the publish card, error/warn bars above the composer, and toasts. Internal
wording (`مسودة جاهزة`, `قراءة فقط`, `مهمة مؤقتة بهذا التبويب`,
`مهام التبويب · 0 نشطة · 2 جديدة`) also leaked into the reading surface.

The redesign follows the Arena AI chat pattern: **one story per surface**.

| Surface | Arena-calm behaviour |
|---|---|
| Assistant messages | Plain text, no bubble/avatar/name repetition; user messages keep one bubble. Meta row is quiet (time + copy). |
| Working activity | One collapsed line inside the message (`جارٍ تجهيز النتيجة (2 خطوات)`); steps expand on demand. Arabic-only labels. |
| Clarifying questions | Exactly one card in the stream. Header row carries `سؤال 1 / 3`, a progress bar, and a quiet `تخطي`. Options are full-width rows with a one-line hint each; `جواب مخصص` expands an inline field. No note under the options. |
| Background tasks | Status appears once, inside its own message card, with one human sentence (`هاي مسودة للمراجعة — ما انطبّق أو اننشر شي بعد`). The jobs drawer is a single quiet summary line. |
| Publish workflow | Short stages (`فحص الربط ← تجهيز التغييرات ← تأكيدك قبل التنفيذ ← متابعة النشر`), a status pill in the header, plain button names, and a quiet `إيقاف`. |
| Task strip (top) | Hidden while a card in the stream is the active surface. It only surfaces for the publish workflow / waiting / failed states as one truncated line; the full stage detail stays in the collapsed body. Dismissing the publish card expands it once so `فتح بطاقة النشر` stays reachable. |
| Composer | Text row on top; one quiet tool row below (`+`, quick commands, connectors, attach, model, send). Send is a neutral circle — no green fill, no gold active box on the connector button. |
| Suggestions (empty state) | Full-width calm rows: label + one muted note. Tap fills the composer. |

## Honesty is preserved, wording is human

Shortening labels never upgrades a claim:

- A completed background job is still a draft, never applied or deployed
  (`جاهزة للمراجعة — ما انطبّق أو اننشر شي بعد`).
- Retry remains a *draft* (`تجهيز إعادة المحاولة` restores the composer text;
  nothing resends automatically).
- The collapsed task-strip body and the publish-card info text keep the full
  stage/state wording (`قُبل الطلب فقط` ≠ passed, merged ≠ deployed) exactly as
  before; only the always-visible summary line got shorter.

## Tests

`npm run test:arena-chat` (`scripts/arena-chat.mjs`) covers the card
structure, the one-line strip summary, hidden-while-clarifying behaviour,
publish-card labels, activity labelling, and the background task cards.
Existing suites (`clarification`, `closed-loop`, `task-state`,
`chat-continuity`, browser tests) were updated to the new plain labels.
