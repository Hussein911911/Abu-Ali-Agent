BEGIN;
-- Existing rows remain in the primary workspace. Workspace names and connector
-- bindings sync in the existing owner-scoped settings JSON (no new auth model).
ALTER TABLE public.projects ADD COLUMN IF NOT EXISTS workspace_id text NOT NULL DEFAULT 'primary';
ALTER TABLE public.conversations ADD COLUMN IF NOT EXISTS workspace_id text NOT NULL DEFAULT 'primary';
CREATE INDEX IF NOT EXISTS projects_user_workspace_idx ON public.projects(user_id,workspace_id);
CREATE INDEX IF NOT EXISTS conversations_user_workspace_idx ON public.conversations(user_id,workspace_id);
-- Only ciphertext is stored. SESSION_SECRET encryption/decryption happens in
-- Pages; raw provider credentials never enter settings, cookies or sync payloads.
CREATE TABLE IF NOT EXISTS public.studio_cloudflare_connections (
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 workspace_id text NOT NULL CHECK(workspace_id='primary' OR workspace_id ~ '^[a-f0-9-]{36}$'),
 encrypted_session text NOT NULL CHECK(length(encrypted_session)<16384),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,workspace_id)
);
ALTER TABLE public.studio_cloudflare_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_cloudflare_connections FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.studio_cloudflare_connections TO authenticated;
DROP POLICY IF EXISTS cloudflare_connection_owner ON public.studio_cloudflare_connections;
CREATE POLICY cloudflare_connection_owner ON public.studio_cloudflare_connections FOR ALL TO authenticated USING(user_id=auth.uid()) WITH CHECK(user_id=auth.uid());
COMMIT;
