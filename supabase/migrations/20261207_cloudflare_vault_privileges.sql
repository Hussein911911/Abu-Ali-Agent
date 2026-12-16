BEGIN;
-- Supabase default privileges may include TRUNCATE/TRIGGER/REFERENCES.
-- Remove them explicitly: TRUNCATE bypasses row-level security.
REVOKE ALL ON public.studio_cloudflare_connections FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.studio_cloudflare_connections TO authenticated;
COMMIT;
