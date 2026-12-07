-- B4: Coey trust. Quiet hours respected everywhere, safe time zones, calendar-aware morning briefs,
-- a push-only follow-up budget and private schedules.
-- Tests: QUIET-003 (x2), QUIET-005, QUIET-007, BRIEF-004, BRIEF-007, JOB-014, ESC-* (follow-up grep checks).
-- Coey review: P1 #4, P2 #7 #9 #10, P4 #22.
-- Safe to run more than once.

-- ============================================================================
-- (a) katalist_priv.in_quiet_hours: an invalid or missing time zone no longer raises.
--     It uses katalist_priv.local_tz (Asia/Kolkata fallback), the same zone every other Coey
--     rule uses. Signature, return type and grants are unchanged.
-- ============================================================================
CREATE OR REPLACE FUNCTION katalist_priv.in_quiet_hours(p_profile uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_start smallint;
  v_end   smallint;
  v_hr    int;
BEGIN
  SELECT np.quiet_start, np.quiet_end INTO v_start, v_end
    FROM public.notification_prefs np WHERE np.profile_id = p_profile;
  IF NOT FOUND OR v_start IS NULL OR v_end IS NULL OR v_start = v_end THEN RETURN false; END IF;
  v_hr := EXTRACT(hour FROM now() AT TIME ZONE katalist_priv.local_tz(p_profile))::int;
  IF v_start < v_end THEN RETURN v_hr >= v_start AND v_hr < v_end; END IF;
  RETURN v_hr >= v_start OR v_hr < v_end;
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.in_quiet_hours(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION katalist_priv.in_quiet_hours(uuid) TO service_role;

-- ============================================================================
-- (b) Quiet-hour range (QUIET-005). NOT VALID: existing rows are not rechecked, every new or
--     changed row is.
-- ============================================================================
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'notification_prefs_quiet_range') THEN
    ALTER TABLE public.notification_prefs ADD CONSTRAINT notification_prefs_quiet_range
      CHECK (quiet_start BETWEEN 0 AND 23 AND quiet_end BETWEEN 0 AND 23) NOT VALID;
  END IF;
END $$;

-- ============================================================================
-- (c) Daily maintenance (BRIEF-007) and calendar-aware morning briefs.
-- ============================================================================

-- True when the profile's calendar blocks the given local day: a holiday, a festival or leave.
-- No calendar row means no block. A malformed leave entry blocks nothing and cannot fail a run.
CREATE OR REPLACE FUNCTION katalist_priv.day_is_blocked(p_profile uuid, p_day date)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  c public.profile_calendars;
BEGIN
  SELECT * INTO c FROM public.profile_calendars WHERE profile_id = p_profile;
  IF NOT FOUND THEN RETURN false; END IF;
  IF p_day = ANY (COALESCE(c.holidays, '{}')) OR p_day = ANY (COALESCE(c.festivals, '{}')) THEN RETURN true; END IF;
  RETURN EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(c.leave, '[]')) l
                  WHERE p_day BETWEEN (l->>'start')::date AND (l->>'end')::date);
EXCEPTION WHEN others THEN
  RETURN false;
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.day_is_blocked(uuid, date) FROM PUBLIC, anon, authenticated;

-- The body of run_daily_maintenance, now restricted to p_only when given. Weekends are not skipped
-- here; only a holiday, festival or leave day is.
CREATE OR REPLACE FUNCTION katalist_priv.daily_maintenance_core(p_only uuid[] DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  r RECORD;
  v_emitted integer := 0;
BEGIN
  -- Morning brief: one per profile with active things in their court.
  FOR r IN
    SELECT a.profile_id AS profile_id, count(*) AS active_count
    FROM public.things th
    JOIN public.actors a ON a.id = th.current_assignee_actor_id
    WHERE th.cancelled_at IS NULL AND th.sorted_at IS NULL
      AND a.profile_id IS NOT NULL
      AND (p_only IS NULL OR a.profile_id = ANY (p_only))
    GROUP BY a.profile_id
  LOOP
    IF katalist_priv.day_is_blocked(r.profile_id, (now() AT TIME ZONE katalist_priv.local_tz(r.profile_id))::date) THEN
      CONTINUE;
    END IF;
    IF katalist_priv.can_send(r.profile_id, 'morning_brief', NULL)
       AND NOT katalist_priv.in_quiet_hours(r.profile_id) THEN
      INSERT INTO public.notifications (profile_id, kind, title, body, payload)
      VALUES (r.profile_id, 'morning_brief', 'Morning!',
              format('%s thing%s in your court today.', r.active_count, CASE WHEN r.active_count = 1 THEN '' ELSE 's' END),
              '{}'::jsonb);
      INSERT INTO public.notification_log (profile_id, type, channel) VALUES (r.profile_id, 'morning_brief', 'in_app');
      v_emitted := v_emitted + 1;
    END IF;
  END LOOP;

  -- Spring cleaning: one weekly prompt per owner with items untouched 30+ days.
  FOR r IN
    SELECT a.profile_id AS profile_id, count(*) AS stale_count
    FROM public.things th
    JOIN public.actors a ON a.id = th.owner_actor_id
    WHERE th.cancelled_at IS NULL AND th.sorted_at IS NULL
      AND th.updated_at < now() - interval '30 days'
      AND a.profile_id IS NOT NULL
      AND (p_only IS NULL OR a.profile_id = ANY (p_only))
    GROUP BY a.profile_id
  LOOP
    IF katalist_priv.day_is_blocked(r.profile_id, (now() AT TIME ZONE katalist_priv.local_tz(r.profile_id))::date) THEN
      CONTINUE;
    END IF;
    IF katalist_priv.can_send(r.profile_id, 'spring_clean', NULL)
       AND NOT katalist_priv.in_quiet_hours(r.profile_id) THEN
      INSERT INTO public.notifications (profile_id, kind, title, body, payload)
      VALUES (r.profile_id, 'spring_clean', 'A quick tidy-up?',
              format('%s item%s gathering dust. Shred or revive them?', r.stale_count, CASE WHEN r.stale_count = 1 THEN '' ELSE 's' END),
              '{}'::jsonb);
      INSERT INTO public.notification_log (profile_id, type, channel) VALUES (r.profile_id, 'spring_clean', 'in_app');
      v_emitted := v_emitted + 1;
    END IF;
  END LOOP;

  RETURN v_emitted;
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.daily_maintenance_core(uuid[]) FROM PUBLIC, anon, authenticated;

-- Same signature and grants as before. The advisory lock makes two concurrent runs, or a run and
-- the hourly morning-brief job, queue behind one another instead of double-inserting.
CREATE OR REPLACE FUNCTION public.run_daily_maintenance()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('katalist-daily-maintenance', 0));
  RETURN katalist_priv.daily_maintenance_core(NULL);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.run_daily_maintenance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_daily_maintenance() TO service_role;

-- Hourly: sends the briefs of the people whose local time is inside the first hour of their
-- working day, on a working day that is not a holiday, festival or leave day. No calendar row
-- means the defaults (Monday to Saturday, 09:00).
CREATE OR REPLACE FUNCTION public.run_morning_briefs()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_profiles uuid[];
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('katalist-daily-maintenance', 0));
  SELECT COALESCE(array_agg(q.id), '{}') INTO v_profiles
  FROM (
    SELECT p.id,
           (now() AT TIME ZONE katalist_priv.local_tz(p.id)) AS lt,
           COALESCE(c.work_days, '{1,2,3,4,5,6}'::smallint[]) AS work_days,
           COALESCE(c.work_start, 540) AS work_start,
           COALESCE(c.off_saturdays, '{}'::smallint[]) AS off_saturdays
    FROM public.profiles p
    LEFT JOIN public.profile_calendars c ON c.profile_id = p.id
  ) q
  WHERE extract(dow FROM q.lt)::int = ANY (q.work_days)
    AND NOT (extract(dow FROM q.lt)::int = 6
             AND ceil(extract(day FROM q.lt) / 7.0)::int = ANY (q.off_saturdays))
    AND (extract(hour FROM q.lt)::int * 60 + extract(minute FROM q.lt)::int) >= q.work_start
    AND (extract(hour FROM q.lt)::int * 60 + extract(minute FROM q.lt)::int) < q.work_start + 60
    AND NOT katalist_priv.day_is_blocked(q.id, q.lt::date);
  IF array_length(v_profiles, 1) IS NULL THEN RETURN 0; END IF;
  RETURN katalist_priv.daily_maintenance_core(v_profiles);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.run_morning_briefs() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_morning_briefs() TO service_role;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'katalist-morning-briefs';
    PERFORM cron.schedule('katalist-morning-briefs', '7 * * * *', 'SELECT public.run_morning_briefs()');
  END IF;
END $$;

-- ============================================================================
-- (d) public.coey_apply_followups. Copied from 20261013190000_coey_rereview_fixes.sql with two edits:
--     1. Quiet hours: the whole batch is held while the holder is in quiet hours (QUIET-007).
--     2. The daily budget counts pushes only (P4 #22). Step 1 is in-app and never consumes it
--        or waits for it; a step 2 or later item beyond the budget is skipped with reason 'budget'
--        and the result says 'deferred'.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.coey_apply_followups(p_holder uuid, p_local_date date, p_items jsonb, p_budget integer DEFAULT 3)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_item     jsonb;
  v          public.thing_schedules;
  v_step     integer;
  v_kind     text;
  v_calrev   integer;
  v_ok       uuid[] := '{}';
  v_push     uuid[] := '{}';
  v_senders  uuid[] := '{}';
  v_used     integer;
  v_title    text;
  v_first    text;
  v_notif    uuid;
  v_skipped  jsonb := '[]';
  v_deferred boolean := false;
BEGIN
  IF auth.role() <> 'service_role' THEN RAISE EXCEPTION 'server only'; END IF;
  IF jsonb_typeof(p_items) <> 'array' OR jsonb_array_length(p_items) > 50 THEN RAISE EXCEPTION 'invalid batch'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('coey-followup:' || p_holder::text, 0));
  -- Lock the calendar row too, so a calendar edit cannot interleave with this delivery.
  SELECT revision INTO v_calrev FROM public.profile_calendars WHERE profile_id = p_holder FOR SHARE;
  v_calrev := COALESCE(v_calrev, 0);

  IF katalist_priv.in_quiet_hours(p_holder) THEN
    RETURN jsonb_build_object('delivered', 0, 'deferred', true, 'reason', 'quiet');
  END IF;

  SELECT count(*) INTO v_used FROM katalist_priv.coey_followup_log
   WHERE holder_profile_id = p_holder AND local_date = p_local_date AND channel = 'push';

  FOR v_item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
    v_step := (v_item->>'step')::integer;
    v_kind := COALESCE(v_item->>'kind', 'cadence');
    SELECT * INTO v FROM public.thing_schedules WHERE thing_id = (v_item->>'thing_id')::uuid FOR UPDATE;
    IF NOT FOUND
       OR v_item->>'revision' IS NULL OR v.revision <> (v_item->>'revision')::integer
       OR v_item->>'calendar_revision' IS NULL OR v_calrev <> (v_item->>'calendar_revision')::integer
       OR NOT katalist_priv.in_holder_window(p_holder, v.mode::text, now())
       OR v.holder_profile_id IS DISTINCT FROM p_holder
       OR v.holder_profile_id = v.sender_profile_id
       OR v.private_wait OR v.inbox_reason IS NOT NULL
       OR v.state NOT IN ('open', 'caught', 'promised')
       OR v.nudge_count_cycle <> v_step - 1
       OR (v_kind = 'cadence' AND v.promise_at IS NOT NULL)
       OR (v_kind IN ('promise_soon', 'promise_due') AND v.promise_at IS NULL)
       OR (v_kind = 'promise_due' AND v.promise_at > now())
       OR (v.snooze_until IS NOT NULL AND v.snooze_until > now())
       OR NOT katalist_priv.are_connected(v.sender_profile_id, v.holder_profile_id) THEN
      v_skipped := v_skipped || jsonb_build_object('thing_id', v_item->>'thing_id', 'reason', 'stale_or_not_eligible');
      CONTINUE;
    END IF;
    IF v_step >= 2 AND v_used >= p_budget THEN
      v_skipped := v_skipped || jsonb_build_object('thing_id', v_item->>'thing_id', 'reason', 'budget');
      v_deferred := true;
      CONTINUE;
    END IF;
    UPDATE public.thing_schedules SET nudge_count_cycle = v_step, last_nudge_at = now(), updated_at = now() WHERE thing_id = v.thing_id;
    PERFORM katalist_priv.log_transition(v.thing_id, 'scheduler', NULL, NULL,
      jsonb_build_object('nudge_step', v_step, 'channel', CASE WHEN v_step = 1 THEN 'in_app' ELSE 'push' END),
      'CADENCE', jsonb_build_object('step', v_step, 'kind', v_kind, 'calendar_revision', v_calrev));
    v_ok := v_ok || v.thing_id;
    IF v_step >= 2 THEN
      v_push := v_push || v.thing_id;
      v_used := v_used + 1;
      IF NOT v.sender_profile_id = ANY (v_senders) THEN v_senders := v_senders || v.sender_profile_id; END IF;
    END IF;
  END LOOP;

  IF array_length(v_ok, 1) IS NULL THEN
    RETURN jsonb_build_object('delivered', 0, 'skipped', v_skipped) || CASE WHEN v_deferred THEN jsonb_build_object('deferred', true) ELSE '{}'::jsonb END;
  END IF;

  IF array_length(v_push, 1) IS NOT NULL THEN
    SELECT title INTO v_first FROM public.things WHERE id = v_push[1];
    v_title := CASE
      WHEN array_length(v_push, 1) = 1 THEN 'A Thing is waiting in your court'
      ELSE format('%s Things from %s %s', array_length(v_push, 1), array_length(v_senders, 1), CASE WHEN array_length(v_senders, 1) = 1 THEN 'person' ELSE 'people' END)
    END;
    INSERT INTO public.notifications (profile_id, kind, title, body, thing_id, payload)
    VALUES (p_holder, 'coey_nudge', v_title,
            CASE WHEN array_length(v_push, 1) = 1 THEN format('“%s” is in your court whenever you are ready.', left(v_first, 120))
                 ELSE format('“%s” and %s more are in your court.', left(v_first, 120), array_length(v_push, 1) - 1) END,
            CASE WHEN array_length(v_push, 1) = 1 THEN v_push[1] END,
            jsonb_build_object('thing_ids', to_jsonb(v_push), 'source', 'coey_followup'))
    RETURNING id INTO v_notif;
  END IF;
  INSERT INTO katalist_priv.coey_followup_log (holder_profile_id, local_date, thing_ids, channel, notification_id)
  VALUES (p_holder, p_local_date, v_ok, CASE WHEN v_notif IS NULL THEN 'in_app' ELSE 'push' END, v_notif);
  RETURN jsonb_build_object('delivered', array_length(v_ok, 1), 'pushed', COALESCE(array_length(v_push, 1), 0), 'notification_id', v_notif, 'skipped', v_skipped)
         || CASE WHEN v_deferred THEN jsonb_build_object('deferred', true) ELSE '{}'::jsonb END;
END;
$$;
REVOKE ALL ON FUNCTION public.coey_apply_followups(uuid, date, jsonb, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coey_apply_followups(uuid, date, jsonb, integer) TO service_role;

-- ============================================================================
-- (e) Schedule privacy (P1 #4). The sender sees every schedule they sent. The holder sees theirs
--     unless it is a private wait. Nobody else sees it, even with access to the Thing.
-- ============================================================================
DROP POLICY IF EXISTS "schedules follow thing visibility" ON public.thing_schedules;
DROP POLICY IF EXISTS "schedules for sender and holder" ON public.thing_schedules;
CREATE POLICY "schedules for sender and holder" ON public.thing_schedules FOR SELECT TO authenticated
  USING (katalist_priv.can_view_thing(thing_id)
         AND (sender_profile_id = auth.uid() OR (holder_profile_id = auth.uid() AND NOT private_wait)));

NOTIFY pgrst, 'reload schema';
