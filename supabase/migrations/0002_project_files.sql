-- Multi-file projects: additional named files (styles.css, script.js, …)
-- alongside the primary index.html. Applied 2026-12-03.
alter table public.projects add column if not exists files jsonb not null default '{}'::jsonb;
