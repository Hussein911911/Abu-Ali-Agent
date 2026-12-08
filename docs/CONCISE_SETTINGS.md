# Concise Settings

The visible Settings surface has five compact groups:

1. AI & Builder: existing default provider/model selectors and preview auto-fix.
2. Account & Sync: status, login/signup when signed out, sign-out/sync when signed in, auto-sync. No hero/welcome card. Existing credential autofill and inline validation remain.
3. Connectors: native Supabase/GitHub status cards, existing Switch/Disconnect, repository auto-push/private toggles. Manual project/token fields remain in closed advanced details. Duplicate GitHub connect CTA is hidden; status cards provide it.
4. Image Studio & Backup: model/size/enhancement and existing export/import/confirmed local clear. Endpoint and optional image key are kept in a collapsed advanced section.
5. About: a one-line product description.

Legacy masked provider key/test controls and custom-model editor are hidden (hidden + inert), not removed from compatibility handlers. They are absent from the visible/focusable UI. Existing saved overrides and custom model selections are not cleared or changed. Verbose setup paragraphs and hero elements are removed from the rendered DOM. Key-sync stays in advanced options; existing owner-only migration helper retains its authorization gate. No gateway, OAuth, authentication, routing or data deletion behavior was changed.

Mobile styling stacks selectors at <=600px, bounds input widths, wraps action buttons, isolates account email direction and uses 16px input text. Physical-device screenshot verification is not part of DOM testing; verify 360–430px and desktop visually after deployment.

Validation: build/typecheck; OAuth49; UI24; security88; providers62; workerd17; connection cards6; migration30; schema43; full smoke including hidden/inert developer controls, compact grouping, advanced options, concise About, signed-in account actions and existing authentication/backup regressions.
