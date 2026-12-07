-- 8 Dec 2026, B8: Coey product decisions D21, D23 and the promise rules (D19 checked, no change).
--
-- D21 (test ids: Coey spec review P4): a holder cannot lower a sender-Urgent Thing to Next or Later in
--   their private Court. The server refuses the lane move with HINT 'promise_instead', and both clients
--   ask "Promise a date instead?".
-- Promise rules (Coey spec review P4 #21): a Thing that is blocked or back with the sender cannot be
--   promised. HINT 'promise_blocked'.
-- D23: the Bridge entry point ("Assign outside Katalist") is retired. issue_bridge_grant is no longer
--   executable by signed-in users, and every active bridge grant is revoked. No bridge function is
--   dropped, so an old link answers with "This link has expired." (the bridge_* service-role functions
--   keep working). assign_outside_katalist was already revoked from authenticated in
--   20261013120000_explicit_connections.sql.
-- D19: run_nudge_escalation is already a no-op in 20261013140000_coey_followups.sql, so it is not
--   redefined here.
--
-- Each function below is the newest definition with only the listed edit. Safe to run more than once.

-- D21. Copied from 20261014120000_personal_court_placement.sql (the newest definition); the only edit is
-- the Urgent check before the placement is written.
CREATE OR REPLACE FUNCTION public.set_my_court_lane(p_thing_id uuid, p_lane public.pace)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE v_me uuid := auth.uid(); v_actor uuid := katalist_priv.current_actor_id(); v_thing public.things;
BEGIN
  IF v_me IS NULL OR v_actor IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN RAISE EXCEPTION 'Thing not found'; END IF;
  IF v_thing.current_assignee_actor_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'only the current assignee can organize their Court';
  END IF;
  -- Clearing one's own override never changes visibility or the shared Thing.
  IF p_lane IS NULL THEN
    DELETE FROM public.thing_court_placement WHERE profile_id = v_me AND thing_id = p_thing_id;
    RETURN;
  END IF;
  IF v_thing.work_status IN ('sorted', 'cancelled') OR v_thing.cancelled_at IS NOT NULL THEN
    RAISE EXCEPTION 'This Thing is no longer active';
  END IF;
  IF EXISTS (SELECT 1 FROM public.thing_schedules s WHERE s.thing_id = p_thing_id
    AND (s.holder_profile_id IS DISTINCT FROM v_me OR s.state IN ('blocked', 'with_sender', 'sorted') OR s.private_wait)) THEN
    RAISE EXCEPTION 'This Thing is not currently in your Court';
  END IF;
  -- D21: the holder cannot lower something the sender marked Urgent. They can promise a date instead.
  IF p_lane::text IN ('next', 'later') AND (
       EXISTS (SELECT 1 FROM public.thing_schedules s
               WHERE s.thing_id = p_thing_id AND s.pace = 'urgent' AND s.sender_profile_id IS DISTINCT FROM auth.uid())
    OR EXISTS (SELECT 1 FROM public.things t
               WHERE t.id = p_thing_id AND t.owner_importance::text = 'now'
                 AND t.owner_actor_id IS DISTINCT FROM katalist_priv.current_actor_id())) THEN
    RAISE EXCEPTION 'The sender marked this Urgent. Promise a date instead?' USING ERRCODE = 'P0001', HINT = 'promise_instead';
  END IF;
  INSERT INTO public.thing_court_placement(profile_id, thing_id, assignee_actor_id, lane)
    VALUES (v_me, p_thing_id, v_actor, p_lane)
    ON CONFLICT (profile_id, thing_id) DO UPDATE
      SET lane = EXCLUDED.lane, assignee_actor_id = EXCLUDED.assignee_actor_id;
  -- Intentionally no writes to things, thing_schedules, activity, promises or nudges.
END;
$$;
REVOKE ALL ON FUNCTION public.set_my_court_lane(uuid, public.pace) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_court_lane(uuid, public.pace) TO authenticated, service_role;

-- Promise rules. Copied from 20261013130000_coey_scheduling.sql (the newest definition); the only edit is
-- the blocked check after the holder check.
CREATE OR REPLACE FUNCTION public.coey_promise(p_thing_id uuid, p_promise_at timestamptz)
RETURNS public.thing_schedules LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE v public.thing_schedules; v_from jsonb;
BEGIN
  v := katalist_priv.lock_schedule(p_thing_id);
  IF v.holder_profile_id IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'only the person holding this Thing can promise a date'; END IF;
  IF v.state = 'sorted' THEN RAISE EXCEPTION 'this Thing is already sorted'; END IF;
  IF v.state IN ('blocked', 'with_sender') THEN
    RAISE EXCEPTION 'Clear what it is waiting on first, then promise a date.' USING HINT = 'promise_blocked';
  END IF;
  IF p_promise_at IS NOT NULL AND p_promise_at < now() - interval '1 minute' THEN RAISE EXCEPTION 'pick a time that has not passed'; END IF;
  v_from := katalist_priv.schedule_snapshot(v);
  UPDATE public.thing_schedules
     SET promise_at = p_promise_at, state = CASE WHEN p_promise_at IS NULL THEN 'caught' ELSE 'promised' END,
         last_activity_at = now(), nudge_count_cycle = 0, revision = revision + 1, updated_at = now()
   WHERE thing_id = p_thing_id RETURNING * INTO v;
  PERFORM katalist_priv.log_transition(p_thing_id, 'user', auth.uid(), v_from, katalist_priv.schedule_snapshot(v), 'M3', jsonb_build_object('promise_at', p_promise_at));
  RETURN v;
END;
$$;
REVOKE ALL ON FUNCTION public.coey_promise(uuid, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.coey_promise(uuid, timestamptz) TO authenticated, service_role;

-- D23. The Bridge entry point is retired.
REVOKE ALL ON FUNCTION public.issue_bridge_grant(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.issue_bridge_grant(uuid) TO service_role;
UPDATE public.bridge_grants
   SET revoked_at = now(), revoked_reason = 'retired_d23'
 WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now());

NOTIFY pgrst, 'reload schema';
