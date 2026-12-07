-- Server-side read state for Lists, groups and DMs (review 7 Dec 2026, B5).
-- Unread counts were kept per device (localStorage / app storage), so they
-- disagreed between the web and the phone. Clients keep their local value as a
-- fallback and use the later of the two.
CREATE TABLE IF NOT EXISTS public.list_read_state (
  profile_id   uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  list_id      uuid NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, list_id)
);
ALTER TABLE public.list_read_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.list_read_state FROM PUBLIC, anon;
GRANT SELECT ON public.list_read_state TO authenticated;
GRANT ALL ON public.list_read_state TO service_role;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'list_read_state' AND policyname = 'own list read state'
  ) THEN
    CREATE POLICY "own list read state" ON public.list_read_state
      FOR SELECT TO authenticated USING (profile_id = auth.uid());
  END IF;
END $$;

-- Marks a List read now for the caller. Only members (can_view_list) may; the
-- timestamp never moves backwards.
CREATE OR REPLACE FUNCTION public.mark_list_read(p_list_id uuid)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, katalist_priv
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_at timestamptz;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT katalist_priv.can_view_list(p_list_id) THEN
    RAISE EXCEPTION 'List not found' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO public.list_read_state AS r (profile_id, list_id, last_read_at)
  VALUES (v_me, p_list_id, now())
  ON CONFLICT (profile_id, list_id)
    DO UPDATE SET last_read_at = greatest(r.last_read_at, excluded.last_read_at)
  RETURNING last_read_at INTO v_at;
  RETURN v_at;
END;
$$;

-- The caller's read state for Lists they can still see.
CREATE OR REPLACE FUNCTION public.my_list_read_state()
RETURNS TABLE (list_id uuid, last_read_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, katalist_priv
AS $$
  SELECT r.list_id, r.last_read_at
  FROM public.list_read_state r
  WHERE r.profile_id = auth.uid()
    AND katalist_priv.can_view_list(r.list_id);
$$;

REVOKE ALL ON FUNCTION public.mark_list_read(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.my_list_read_state() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_list_read(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.my_list_read_state() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
