-- Run once on the deployment's STUDIO database, not a selected external project.
BEGIN;
CREATE TABLE IF NOT EXISTS public.studio_spent_confirmations (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  jti uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (user_id, jti)
);
ALTER TABLE public.studio_spent_confirmations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_spent_confirmations FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.studio_confirmation_ready()
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$ SELECT auth.uid() IS NOT NULL $$;
REVOKE ALL ON FUNCTION public.studio_confirmation_ready() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_confirmation_ready() TO authenticated;

CREATE OR REPLACE FUNCTION public.studio_consume_confirmation(p_jti uuid, p_expires_at timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE owner_id uuid := auth.uid(); affected integer;
BEGIN
  IF owner_id IS NULL OR p_jti IS NULL OR p_expires_at IS NULL
     OR p_expires_at <= clock_timestamp()
     OR p_expires_at > clock_timestamp() + interval '5 minutes' THEN
    RETURN false;
  END IF;
  -- An expired signed token can never pass Pages verification again. Keep live
  -- tombstones immutable: clients have no table access or reset RPC.
  DELETE FROM public.studio_spent_confirmations
    WHERE user_id = owner_id AND expires_at < clock_timestamp();
  INSERT INTO public.studio_spent_confirmations(user_id,jti,expires_at)
    VALUES(owner_id,p_jti,p_expires_at) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS affected = ROW_COUNT;
  RETURN affected = 1;
END $$;
REVOKE ALL ON FUNCTION public.studio_consume_confirmation(uuid,timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.studio_consume_confirmation(uuid,timestamptz) TO authenticated;
COMMIT;
