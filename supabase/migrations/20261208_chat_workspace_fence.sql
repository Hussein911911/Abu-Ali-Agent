BEGIN;
-- Workspaces are owner-scoped metadata in settings; a UUID is not authorization.
-- Keep all existing owner RLS fences and add a restrictive context relationship.
-- No row rewrite, data deletion, secret migration, or new elevated role.
DROP POLICY IF EXISTS conversation_project_workspace_fence ON public.conversations;
CREATE POLICY conversation_project_workspace_fence ON public.conversations
 AS RESTRICTIVE FOR ALL TO authenticated
 USING ((SELECT auth.uid()) = user_id)
 WITH CHECK (
   (SELECT auth.uid()) = user_id
   AND (project_id IS NULL OR EXISTS (
     SELECT 1 FROM public.projects p
     WHERE p.id = conversations.project_id
       AND p.user_id = (SELECT auth.uid())
       AND p.workspace_id = conversations.workspace_id
   ))
 );
COMMIT;
