-- Catch → In progress in ONE transaction (review 7 Dec 2026, B13 / drift D2).
-- Both apps used to call catch_thing and then set_work_status; if the second
-- call failed the Thing stayed caught but not started.
--
-- p_personal_pace NULL = the owner's importance (catch_thing's own rule).
-- That is the agreed default for web and mobile (drift D1).
--
-- SECURITY INVOKER: the two functions it calls are SECURITY DEFINER and do
-- their own authorisation with the caller's auth.uid().
CREATE OR REPLACE FUNCTION public.catch_and_start(
  p_thing_id uuid,
  p_personal_pace public.pace DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = pg_catalog, public
AS $$
BEGIN
  PERFORM public.catch_thing(p_thing_id, p_personal_pace);
  PERFORM public.set_work_status(p_thing_id, 'under_progress'::public.work_status);
END;
$$;

REVOKE ALL ON FUNCTION public.catch_and_start(uuid, public.pace) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.catch_and_start(uuid, public.pace) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
