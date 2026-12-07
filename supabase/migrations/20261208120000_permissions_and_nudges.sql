-- 8 Dec 2026, batch B3: null-safe permission checks, a working Reopen, directory and identity
-- privacy, blanked deleted comments, and the D25 manual-nudge rules.
--
-- Why this exists (test IDs from the 8 Dec test programme and the Coey spec review):
--   RPC-004      seven Thing RPCs let a caller with no actor row pass the permission guard,
--                because `NULL <> v_me` is NULL and an IF on NULL does not fire.
--   REOPEN rows  reopen_thing logged an activity event the enum did not have, and the validate
--                trigger refuses every change to a sorted or cancelled Thing.
--   RPC-044 / TEAM-029   list_team_directory returned connections' phone numbers to every user.
--   TEAM-029     resolve_profile_identities returned people on the other side of a block.
--   XC-EDIT-009  a soft-deleted comment kept its text readable by other viewers.
--   NUDGE-009, NUDGE-037 to NUDGE-041, Coey review P1 #1/#2, P4 #16/#17 and decision D25:
--                one manual nudge per Thing per holder-local day, a second tap queued for the
--                holder's next working start, a third tap refused, no 120-minute cooldown.
--
-- Everything is re-runnable. New enum value: 20261208115900_activity_event_reopened.sql.

-- ---------------------------------------------------------------------------
-- (a) Null-safe permission checks (RPC-004).
-- Copied from their latest definitions (20260818143455_* and 20260818161732_*). Only the
-- `v_me IS NULL` guard and the comparisons against v_me changed.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_personal_pace(
  p_thing_id uuid,
  p_personal_pace public.pace
)
RETURNS public.things
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me    uuid := katalist_priv.current_actor_id();
  v_thing public.things;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF v_thing.current_assignee_actor_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'only the current assignee sets Personal Pace';
  END IF;
  IF v_thing.acknowledgement <> 'caught' THEN
    RAISE EXCEPTION 'Catch the Thing before setting your pace';
  END IF;
  IF p_personal_pace IS NULL THEN
    RAISE EXCEPTION 'Personal Pace cannot be cleared once caught';
  END IF;

  UPDATE public.things SET assignee_personal_pace = p_personal_pace
   WHERE id = p_thing_id RETURNING * INTO v_thing;
  RETURN v_thing;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_work_status(p_thing_id uuid, p_work_status work_status)
RETURNS things
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me    uuid := katalist_priv.current_actor_id();
  v_thing public.things;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  IF p_work_status NOT IN ('not_started','under_progress') THEN
    RAISE EXCEPTION 'use sort_thing or cancel_thing for terminal outcomes';
  END IF;

  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF v_thing.current_assignee_actor_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'only the current assignee can change Work Status';
  END IF;
  IF v_thing.acknowledgement <> 'caught' THEN
    RAISE EXCEPTION 'Catch the Thing before changing Work Status';
  END IF;
  IF v_thing.work_status IN ('sorted','cancelled') THEN
    RAISE EXCEPTION 'a % Thing cannot change status', v_thing.work_status;
  END IF;
  PERFORM katalist_priv.assert_forward_status(v_thing.work_status, p_work_status);

  IF v_thing.work_status = p_work_status THEN
    RETURN v_thing; -- idempotent
  END IF;

  UPDATE public.things SET work_status = p_work_status
   WHERE id = p_thing_id RETURNING * INTO v_thing;

  PERFORM katalist_priv.log_activity(p_thing_id, v_me, 'work_status_changed',
    jsonb_build_object('work_status', p_work_status));
  RETURN v_thing;
END;
$$;

CREATE OR REPLACE FUNCTION public.sort_thing(p_thing_id uuid)
RETURNS public.things
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me    uuid := katalist_priv.current_actor_id();
  v_thing public.things;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF v_thing.current_assignee_actor_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'only the current assignee can mark this Sorted';
  END IF;
  IF v_thing.acknowledgement <> 'caught' THEN
    RAISE EXCEPTION 'Catch the Thing before marking it Sorted';
  END IF;
  IF v_thing.work_status IN ('sorted','cancelled') THEN
    RAISE EXCEPTION 'this Thing is already %', v_thing.work_status;
  END IF;

  UPDATE public.things SET work_status = 'sorted', sorted_at = now()
   WHERE id = p_thing_id RETURNING * INTO v_thing;

  UPDATE public.thing_assignments
     SET ended_at = now(), ended_reason = 'sorted'
   WHERE id = v_thing.current_assignment_id AND ended_at IS NULL;
  PERFORM katalist_priv.revoke_bridge_for_assignment(v_thing.current_assignment_id, 'sorted');

  PERFORM katalist_priv.log_activity(p_thing_id, v_me, 'sorted', '{}'::jsonb);
  RETURN v_thing;
END;
$$;

CREATE OR REPLACE FUNCTION public.cancel_thing(p_thing_id uuid, p_reason text DEFAULT NULL)
RETURNS public.things
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me    uuid := katalist_priv.current_actor_id();
  v_thing public.things;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF v_thing.owner_actor_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'only the Thing Owner can cancel this Thing';
  END IF;
  IF v_thing.work_status IN ('sorted','cancelled') THEN
    RAISE EXCEPTION 'this Thing is already %', v_thing.work_status;
  END IF;

  UPDATE public.things SET work_status = 'cancelled', cancelled_at = now()
   WHERE id = p_thing_id RETURNING * INTO v_thing;

  UPDATE public.thing_assignments
     SET ended_at = now(), ended_reason = 'cancelled'
   WHERE id = v_thing.current_assignment_id AND ended_at IS NULL;
  PERFORM katalist_priv.revoke_bridge_for_assignment(v_thing.current_assignment_id, 'cancelled');

  PERFORM katalist_priv.log_activity(p_thing_id, v_me, 'cancelled',
    jsonb_build_object('reason', NULLIF(btrim(COALESCE(p_reason,'')), '')));
  RETURN v_thing;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_owner_importance(
  p_thing_id uuid,
  p_owner_importance public.importance
)
RETURNS public.things
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me    uuid := katalist_priv.current_actor_id();
  v_thing public.things;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF v_thing.owner_actor_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'only the Thing Owner sets Owner Importance';
  END IF;
  IF v_thing.work_status IN ('sorted','cancelled') THEN
    RAISE EXCEPTION 'a % Thing cannot change importance', v_thing.work_status;
  END IF;
  IF p_owner_importance IS NULL THEN
    RAISE EXCEPTION 'Owner Importance is required';
  END IF;

  UPDATE public.things SET owner_importance = p_owner_importance
   WHERE id = p_thing_id RETURNING * INTO v_thing;

  PERFORM katalist_priv.log_activity(p_thing_id, v_me, 'importance_changed',
    jsonb_build_object('owner_importance', p_owner_importance));
  RETURN v_thing;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_due(
  p_thing_id uuid,
  p_due_at timestamptz,
  p_due_has_time boolean DEFAULT false
)
RETURNS public.things
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me    uuid := katalist_priv.current_actor_id();
  v_thing public.things;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF v_thing.owner_actor_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'only the Thing Owner can change Due';
  END IF;
  IF v_thing.work_status IN ('sorted','cancelled') THEN
    RAISE EXCEPTION 'a % Thing cannot change Due', v_thing.work_status;
  END IF;

  UPDATE public.things
     SET due_at = p_due_at,
         due_has_time = CASE WHEN p_due_at IS NULL THEN false ELSE COALESCE(p_due_has_time,false) END
   WHERE id = p_thing_id RETURNING * INTO v_thing;

  PERFORM katalist_priv.log_activity(p_thing_id, v_me, 'due_changed',
    jsonb_build_object('due_at', p_due_at));
  RETURN v_thing;
END;
$$;

REVOKE ALL ON FUNCTION public.set_personal_pace(uuid, public.pace) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_personal_pace(uuid, public.pace) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_work_status(uuid, public.work_status) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_work_status(uuid, public.work_status) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.sort_thing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sort_thing(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.cancel_thing(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancel_thing(uuid, text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_owner_importance(uuid, public.importance) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_owner_importance(uuid, public.importance) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.set_due(uuid, timestamptz, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_due(uuid, timestamptz, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- (b) Reopen.
-- validate_thing_transition freezes a sorted or cancelled Thing. reopen_thing sets a
-- transaction-local flag so that this one path may lift that freeze. The flag is honoured only
-- when the statement does not run as `authenticated` or `anon`, and those roles have no UPDATE
-- privilege on public.things, so a client cannot use it directly.
-- Copied from 20260818180122_*; the only change is the bypass at the top.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_thing_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $function$
DECLARE
  v_assignee_external boolean;
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('katalist.reopening', true) = 'on'
     AND current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  v_assignee_external := katalist_priv.actor_is_external(NEW.current_assignee_actor_id);

  IF TG_OP = 'INSERT' THEN
    IF NEW.work_status IN ('sorted','cancelled') THEN
      RAISE EXCEPTION 'a Thing cannot be created in a terminal state';
    END IF;
    IF v_assignee_external AND NEW.assignee_personal_pace IS NOT NULL THEN
      RAISE EXCEPTION 'Personal Pace is unavailable to an external (Bridge) assignee';
    END IF;
    IF NEW.acknowledgement = 'caught'
       AND NOT v_assignee_external
       AND NEW.assignee_personal_pace IS NULL THEN
      RAISE EXCEPTION 'a caught Thing held by a Katalist user must have a Personal Pace';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.work_status IN ('sorted','cancelled') THEN
    IF NEW.work_status IS DISTINCT FROM OLD.work_status
       OR NEW.acknowledgement IS DISTINCT FROM OLD.acknowledgement
       OR NEW.current_assignee_actor_id IS DISTINCT FROM OLD.current_assignee_actor_id
       OR NEW.assignee_personal_pace IS DISTINCT FROM OLD.assignee_personal_pace
       OR NEW.owner_importance IS DISTINCT FROM OLD.owner_importance
       OR NEW.due_at IS DISTINCT FROM OLD.due_at
       OR NEW.context IS DISTINCT FROM OLD.context
       OR NEW.list_id IS DISTINCT FROM OLD.list_id
       OR NEW.title IS DISTINCT FROM OLD.title THEN
      RAISE EXCEPTION 'this Thing is % and can no longer change', OLD.work_status;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.context IS DISTINCT FROM OLD.context THEN
    RAISE EXCEPTION 'a Thing''s context cannot change';
  END IF;
  IF NEW.list_id IS DISTINCT FROM OLD.list_id THEN
    RAISE EXCEPTION 'moving a Thing between Lists is not supported';
  END IF;

  -- Handoff: the person changes, the Thing's own progress does not.
  IF NEW.current_assignee_actor_id IS DISTINCT FROM OLD.current_assignee_actor_id THEN
    IF NEW.acknowledgement <> 'waiting_for_catch'
       OR NEW.assignee_personal_pace IS NOT NULL
       OR NEW.caught_at IS NOT NULL THEN
      RAISE EXCEPTION 'a new assignee must begin at Waiting for Catch with no Personal Pace';
    END IF;
    IF NEW.work_status NOT IN ('not_started','under_progress') THEN
      RAISE EXCEPTION 'only an active Thing can be handed off';
    END IF;
    IF NEW.work_status IS DISTINCT FROM OLD.work_status THEN
      RAISE EXCEPTION 'a handoff preserves the Thing''s Work Status';
    END IF;
  END IF;

  IF OLD.acknowledgement = 'caught'
     AND NEW.acknowledgement = 'waiting_for_catch'
     AND NEW.current_assignee_actor_id = OLD.current_assignee_actor_id THEN
    RAISE EXCEPTION 'acknowledgement cannot be undone';
  END IF;

  -- Progress may only ADVANCE while uncaught state persists: an already
  -- Under Progress Thing stays Under Progress across a handoff, but nobody
  -- can push it forward again until the new holder Catches it.
  IF NEW.work_status = 'under_progress'
     AND NEW.acknowledgement <> 'caught'
     AND OLD.work_status <> 'under_progress' THEN
    RAISE EXCEPTION 'work cannot progress before the Thing is caught';
  END IF;
  IF NEW.work_status = 'sorted' AND NEW.acknowledgement <> 'caught' THEN
    RAISE EXCEPTION 'a Thing must be caught before it can be Sorted';
  END IF;

  IF v_assignee_external AND NEW.assignee_personal_pace IS NOT NULL THEN
    RAISE EXCEPTION 'Personal Pace is unavailable to an external (Bridge) assignee';
  END IF;
  IF NEW.acknowledgement = 'caught'
     AND NOT v_assignee_external
     AND NEW.assignee_personal_pace IS NULL
     AND NEW.work_status <> 'cancelled' THEN
    RAISE EXCEPTION 'a caught Thing held by a Katalist user must have a Personal Pace';
  END IF;

  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.validate_thing_transition() FROM PUBLIC, anon, authenticated;

-- Only the sender (owner) reopens, and only a sorted or cancelled Thing. The ended assignment
-- cannot be reopened (trg_thing_assignments_immutable), so the last holder gets a NEW assignment
-- row. move_assignment returns early when the holder does not change, so the row is inserted
-- directly; the connection trigger on thing_assignments still applies.
-- trg_things_sync_schedule already moves the schedule back to open/caught and writes the
-- transition (rule M16) when a Thing leaves sorted or cancelled, so none of that is repeated here.
CREATE OR REPLACE FUNCTION public.reopen_thing(p_thing_id uuid)
RETURNS public.things
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me         uuid := katalist_priv.current_actor_id();
  v_thing      public.things;
  v_old_state  text;
  v_assignment uuid;
  v_first      text;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;

  SELECT * INTO v_thing FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF v_thing.owner_actor_id IS DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'only the Thing Owner can reopen this Thing' USING ERRCODE = '42501';
  END IF;
  IF v_thing.work_status NOT IN ('sorted', 'cancelled') THEN
    RAISE EXCEPTION 'This is still open.' USING HINT = 'still_open';
  END IF;

  v_old_state := v_thing.work_status::text;

  INSERT INTO public.thing_assignments (thing_id, assignee_actor_id, assigned_by_actor_id)
  VALUES (p_thing_id, v_thing.current_assignee_actor_id, v_me)
  RETURNING id INTO v_assignment;

  PERFORM set_config('katalist.reopening', 'on', true);
  UPDATE public.things
     SET work_status = 'not_started',
         cancelled_at = NULL,
         sorted_at = NULL,
         acknowledgement = 'waiting_for_catch',
         assignee_personal_pace = NULL,
         caught_at = NULL,
         current_assignment_id = v_assignment,
         updated_at = now()
   WHERE id = p_thing_id
   RETURNING * INTO v_thing;
  PERFORM set_config('katalist.reopening', 'off', true);

  PERFORM katalist_priv.log_activity(p_thing_id, v_me, 'reopened', jsonb_build_object('from', v_old_state));

  SELECT NULLIF(split_part(btrim(COALESCE(p.display_name, '')), ' ', 1), '') INTO v_first
    FROM public.actors a JOIN public.profiles p ON p.id = a.profile_id
   WHERE a.id = v_me;
  PERFORM katalist_priv.notify_actor(
    v_thing.current_assignee_actor_id, 'thing_reopened',
    COALESCE(v_first, 'Someone') || ' reopened “' || v_thing.title || '”.', NULL,
    v_thing.id, v_thing.list_id, v_me);

  RETURN v_thing;
END;
$$;
REVOKE ALL ON FUNCTION public.reopen_thing(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reopen_thing(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- (c) Directory and identity privacy (RPC-044, TEAM-029, decision T-2).
-- list_team_directory returned connections' phone numbers. No client calls it.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.list_team_directory() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_team_directory() TO service_role;

-- Copied from 20260825065954_*; the only change is the block filter.
CREATE OR REPLACE FUNCTION public.resolve_profile_identities(p_profile_ids uuid[])
RETURNS TABLE (id uuid, display_name text, avatar_url text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
  SELECT DISTINCT p.id, p.display_name, p.avatar_url
  FROM public.profiles p
  WHERE p.id = ANY (p_profile_ids)
    AND NOT katalist_priv.is_blocked_between(auth.uid(), p.id)
    AND (
      p.id = auth.uid()
      OR EXISTS (
        SELECT 1
        FROM public.actors a
        WHERE a.profile_id = p.id
          AND a.kind = 'user'
          AND (
            EXISTS (
              SELECT 1
              FROM public.things t
              WHERE (
                t.creator_actor_id = a.id
                OR t.owner_actor_id = a.id
                OR t.current_assignee_actor_id = a.id
              )
              AND katalist_priv.can_view_thing(t.id)
            )
            OR EXISTS (
              SELECT 1
              FROM public.lists l
              WHERE katalist_priv.can_view_list(l.id)
                AND (
                  l.owner_profile_id = p.id
                  OR EXISTS (
                    SELECT 1
                    FROM public.list_members lm
                    WHERE lm.list_id = l.id AND lm.profile_id = p.id
                  )
                )
            )
          )
      )
    );
$$;
REVOKE ALL ON FUNCTION public.resolve_profile_identities(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.resolve_profile_identities(uuid[]) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- (d) Deleted comments are blanked (XC-EDIT-009).
-- Comments are read straight from the table under RLS, so the text is blanked when the comment
-- is soft-deleted. The body check had to learn that a deleted comment may be empty.
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'thing_comments_body_refs_or_deleted') THEN
    ALTER TABLE public.thing_comments DROP CONSTRAINT IF EXISTS thing_comments_body_or_references;
    ALTER TABLE public.thing_comments ADD CONSTRAINT thing_comments_body_refs_or_deleted
      CHECK (length(btrim(body)) > 0 OR cardinality(thing_reference_ids) > 0 OR deleted_at IS NOT NULL);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION katalist_priv.blank_deleted_comment()
RETURNS trigger LANGUAGE plpgsql
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    NEW.body := '';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.blank_deleted_comment() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_thing_comments_blank_deleted ON public.thing_comments;
CREATE TRIGGER trg_thing_comments_blank_deleted BEFORE UPDATE OF body, deleted_at ON public.thing_comments
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.blank_deleted_comment();

-- ---------------------------------------------------------------------------
-- (e) Manual nudges (decision D25).
-- ---------------------------------------------------------------------------
-- A second tap on the same day, or a tap outside the holder's day, waits here until the holder's
-- next working start. reason / message carry what the caller sent so the delivered nudge matches.
CREATE TABLE IF NOT EXISTS public.nudge_queue (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thing_id uuid NOT NULL REFERENCES public.things(id) ON DELETE CASCADE,
  from_actor_id uuid NOT NULL,
  to_actor_id uuid NOT NULL,
  deliver_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  cancelled_at timestamptz,
  nudge_id uuid,
  reason public.nudge_reason NOT NULL DEFAULT 'quiet',
  message text
);
CREATE UNIQUE INDEX IF NOT EXISTS nudge_queue_one_pending
  ON public.nudge_queue (thing_id) WHERE delivered_at IS NULL AND cancelled_at IS NULL;
CREATE INDEX IF NOT EXISTS nudge_queue_due
  ON public.nudge_queue (deliver_at) WHERE delivered_at IS NULL AND cancelled_at IS NULL;
ALTER TABLE public.nudge_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.nudge_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.nudge_queue TO service_role;

-- The profile's time zone, or Asia/Kolkata when it is empty or invalid (T-5: no CHECK on the
-- column, so every function reads it through here).
CREATE OR REPLACE FUNCTION katalist_priv.local_tz(p_profile uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_tz    text;
  v_probe timestamp;
BEGIN
  SELECT p.timezone INTO v_tz FROM public.profiles p WHERE p.id = p_profile;
  IF v_tz IS NULL OR btrim(v_tz) = '' THEN RETURN 'Asia/Kolkata'; END IF;
  BEGIN
    v_probe := now() AT TIME ZONE v_tz;
  EXCEPTION WHEN invalid_parameter_value THEN
    RETURN 'Asia/Kolkata';
  END;
  RETURN v_tz;
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.local_tz(uuid) FROM PUBLIC, anon, authenticated;

-- The first working-day start strictly after p_from, in the profile's own time zone. The day
-- rules mirror katalist_priv.in_holder_window (work days, festivals, holidays, leave and
-- off-Saturdays). No calendar row means the defaults: Monday to Saturday, 09:00.
CREATE OR REPLACE FUNCTION katalist_priv.next_work_start(p_profile uuid, p_from timestamptz)
RETURNS timestamptz LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_tz    text := katalist_priv.local_tz(p_profile);
  c       public.profile_calendars;
  v_days  smallint[];
  v_start int;
  v_day   date;
  v_dow   int;
  v_at    timestamptz;
  d       int;
BEGIN
  SELECT * INTO c FROM public.profile_calendars WHERE profile_id = p_profile;
  v_days  := COALESCE(c.work_days, '{1,2,3,4,5,6}');
  v_start := COALESCE(c.work_start, 540);
  FOR d IN 0..13 LOOP
    v_day := (p_from AT TIME ZONE v_tz)::date + d;
    v_dow := extract(dow FROM v_day)::int;
    CONTINUE WHEN NOT v_dow = ANY (v_days);
    CONTINUE WHEN v_day = ANY (COALESCE(c.festivals, '{}')) OR v_day = ANY (COALESCE(c.holidays, '{}'));
    CONTINUE WHEN v_dow = 6 AND ceil(extract(day FROM v_day) / 7.0)::int = ANY (COALESCE(c.off_saturdays, '{}'));
    CONTINUE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(c.leave, '[]')) l
                           WHERE v_day BETWEEN (l->>'start')::date AND (l->>'end')::date);
    v_at := (v_day + make_interval(mins => v_start)) AT TIME ZONE v_tz;
    IF v_at > p_from THEN RETURN v_at; END IF;
  END LOOP;
  RETURN p_from + interval '1 day';
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.next_work_start(uuid, timestamptz) FROM PUBLIC, anon, authenticated;

-- The one place a nudge is recorded. The 'nudged' activity fans out the in-app notification
-- (public.notify_on_thing_activity). Used by nudge_thing_v2 and by deliver_queued_nudges.
CREATE OR REPLACE FUNCTION katalist_priv.record_nudge(
  p_thing_id uuid,
  p_from_actor uuid,
  p_to_actor uuid,
  p_reason public.nudge_reason DEFAULT 'quiet',
  p_message text DEFAULT NULL
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_nudge public.nudges;
BEGIN
  INSERT INTO public.nudges (thing_id, from_actor_id, to_actor_id, reason, message)
  VALUES (p_thing_id, p_from_actor, p_to_actor, COALESCE(p_reason, 'quiet'),
          NULLIF(btrim(COALESCE(p_message, '')), ''))
  RETURNING * INTO v_nudge;

  PERFORM katalist_priv.log_activity(p_thing_id, p_from_actor, 'nudged',
    jsonb_build_object('to_actor_id', p_to_actor, 'reason', v_nudge.reason));

  RETURN v_nudge.id;
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.record_nudge(uuid, uuid, uuid, public.nudge_reason, text) FROM PUBLIC, anon, authenticated;

-- D25: one manual nudge per Thing per holder-local day; the second tap is queued for the holder's
-- next working start; a third tap is refused. A first tap outside the holder's working window or
-- inside their quiet hours is queued too. No 120-minute cooldown.
-- Error text and order for the caller checks are those of the previous nudge_thing; the HINT
-- tells the client which friendly sentence to show.
CREATE OR REPLACE FUNCTION public.nudge_thing_v2(
  p_thing_id uuid,
  p_reason public.nudge_reason DEFAULT 'quiet',
  p_message text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me             uuid := katalist_priv.current_actor_id();
  t                public.things;
  v_holder         uuid;
  v_holder_profile uuid;
  v_me_profile     uuid;
  v_sched_state    text;
  v_tz             text;
  v_day_start      timestamptz;
  v_sent           integer;
  v_pending        integer;
  v_deliver        timestamptz;
  v_first          text;
  v_why            text;
  v_id             uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  SELECT * INTO t FROM public.things WHERE id = p_thing_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_thing(p_thing_id) THEN
    RAISE EXCEPTION 'Thing not found';
  END IF;
  IF t.work_status IN ('sorted', 'cancelled') THEN
    RAISE EXCEPTION 'a % Thing cannot be nudged', t.work_status USING HINT = 'thing_closed';
  END IF;

  IF v_me IS DISTINCT FROM t.owner_actor_id THEN
    RAISE EXCEPTION 'you don’t have permission to nudge';
  END IF;

  v_holder := t.current_assignee_actor_id;
  IF v_holder IS NULL THEN
    RAISE EXCEPTION 'There is no one to nudge on this.' USING HINT = 'nothing_to_nudge';
  END IF;
  IF v_holder IS NOT DISTINCT FROM v_me THEN
    RAISE EXCEPTION 'you cannot nudge yourself' USING HINT = 'nothing_to_nudge';
  END IF;

  v_holder_profile := katalist_priv.profile_of_actor(v_holder);
  v_me_profile := katalist_priv.profile_of_actor(v_me);
  IF katalist_priv.is_blocked_between(v_me_profile, v_holder_profile)
     OR NOT katalist_priv.are_connected(v_me_profile, v_holder_profile) THEN
    RAISE EXCEPTION 'You can nudge only people you are connected with.'
      USING HINT = 'not_connected', ERRCODE = '42501';
  END IF;

  SELECT s.state INTO v_sched_state FROM public.thing_schedules s WHERE s.thing_id = p_thing_id;
  IF v_sched_state IN ('blocked', 'with_sender', 'sorted') THEN
    RAISE EXCEPTION 'This is waiting on something, so a nudge would not help.' USING HINT = 'nudge_blocked';
  END IF;

  v_tz := katalist_priv.local_tz(v_holder_profile);
  v_day_start := date_trunc('day', now() AT TIME ZONE v_tz) AT TIME ZONE v_tz;

  SELECT count(*) INTO v_sent FROM public.nudges n
   WHERE n.thing_id = p_thing_id AND n.to_actor_id = v_holder AND n.created_at >= v_day_start;
  SELECT count(*) INTO v_pending FROM public.nudge_queue q
   WHERE q.thing_id = p_thing_id AND q.delivered_at IS NULL AND q.cancelled_at IS NULL;

  IF v_pending > 0 OR v_sent >= 2 THEN
    RAISE EXCEPTION 'Coey already has a tap lined up for tomorrow.' USING HINT = 'nudge_limit';
  END IF;

  SELECT NULLIF(split_part(btrim(COALESCE(p.display_name, '')), ' ', 1), '') INTO v_first
    FROM public.profiles p WHERE p.id = v_holder_profile;

  IF v_sent = 1 THEN
    v_why := 'second_tap';
    v_deliver := katalist_priv.next_work_start(v_holder_profile, v_day_start + interval '1 day' - interval '1 minute');
  ELSIF NOT katalist_priv.in_holder_window(v_holder_profile, t.context::text, now())
        OR katalist_priv.in_quiet_hours(v_holder_profile) THEN
    v_why := 'outside_hours';
    v_deliver := katalist_priv.next_work_start(v_holder_profile, now());
  END IF;

  IF v_why IS NOT NULL THEN
    INSERT INTO public.nudge_queue (thing_id, from_actor_id, to_actor_id, deliver_at, reason, message)
    VALUES (p_thing_id, v_me, v_holder, v_deliver, COALESCE(p_reason, 'quiet'), NULLIF(btrim(COALESCE(p_message, '')), ''));
    RETURN jsonb_build_object('status', 'queued', 'reason', v_why, 'deliver_at', v_deliver,
                              'holder_first_name', v_first);
  END IF;

  v_id := katalist_priv.record_nudge(p_thing_id, v_me, v_holder, p_reason, p_message);
  RETURN jsonb_build_object('status', 'sent', 'nudge_id', v_id, 'holder_first_name', v_first);
END;
$$;
REVOKE ALL ON FUNCTION public.nudge_thing_v2(uuid, public.nudge_reason, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nudge_thing_v2(uuid, public.nudge_reason, text) TO authenticated, service_role;

-- nudge_thing keeps its signature and RETURNS public.nudges, so existing callers still compile.
-- It returns the new row, or NULL when the nudge was queued. It takes the Thing lock itself (for
-- a caller who can see the Thing) before calling v2, which locks it again.
CREATE OR REPLACE FUNCTION public.nudge_thing(
  p_thing_id uuid,
  p_reason public.nudge_reason DEFAULT 'quiet',
  p_message text DEFAULT NULL
)
RETURNS public.nudges
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v     jsonb;
  v_row public.nudges;
BEGIN
  IF katalist_priv.current_actor_id() IS NOT NULL AND katalist_priv.can_view_thing(p_thing_id) THEN
    PERFORM 1 FROM public.things WHERE id = p_thing_id FOR UPDATE;
  END IF;
  v := public.nudge_thing_v2(p_thing_id, p_reason, p_message);
  IF v ->> 'nudge_id' IS NOT NULL THEN
    SELECT * INTO v_row FROM public.nudges WHERE id = (v ->> 'nudge_id')::uuid;
  END IF;
  RETURN v_row;
END;
$$;
REVOKE ALL ON FUNCTION public.nudge_thing(uuid, public.nudge_reason, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.nudge_thing(uuid, public.nudge_reason, text) TO authenticated, service_role;

-- Sends the queued taps whose time has come. A tap whose Thing closed, changed hands, lost its
-- connection or is now waiting on something is cancelled. A holder in quiet hours is retried on
-- the next run.
CREATE OR REPLACE FUNCTION public.deliver_queued_nudges()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  r              record;
  t              public.things;
  v_from_profile uuid;
  v_to_profile   uuid;
  v_state        text;
  v_id           uuid;
  v_thing_found  boolean;
  v_delivered    integer := 0;
BEGIN
  FOR r IN
    SELECT * FROM public.nudge_queue
     WHERE delivered_at IS NULL AND cancelled_at IS NULL AND deliver_at <= now()
     ORDER BY deliver_at
     LIMIT 200
       FOR UPDATE SKIP LOCKED
  LOOP
    SELECT * INTO t FROM public.things WHERE id = r.thing_id FOR UPDATE;
    v_thing_found := FOUND;
    v_from_profile := katalist_priv.profile_of_actor(r.from_actor_id);
    v_to_profile := katalist_priv.profile_of_actor(r.to_actor_id);
    v_state := NULL;
    SELECT s.state INTO v_state FROM public.thing_schedules s WHERE s.thing_id = r.thing_id;

    IF NOT v_thing_found
       OR t.work_status IN ('sorted', 'cancelled')
       OR t.current_assignee_actor_id IS DISTINCT FROM r.to_actor_id
       OR t.owner_actor_id IS DISTINCT FROM r.from_actor_id
       OR v_from_profile IS NULL OR v_to_profile IS NULL
       OR katalist_priv.is_blocked_between(v_from_profile, v_to_profile)
       OR NOT katalist_priv.are_connected(v_from_profile, v_to_profile)
       OR v_state IN ('blocked', 'with_sender', 'sorted') THEN
      UPDATE public.nudge_queue SET cancelled_at = now() WHERE id = r.id;
      CONTINUE;
    END IF;

    IF katalist_priv.in_quiet_hours(v_to_profile) THEN
      CONTINUE;
    END IF;

    v_id := katalist_priv.record_nudge(r.thing_id, r.from_actor_id, r.to_actor_id, r.reason, r.message);
    UPDATE public.nudge_queue SET delivered_at = now(), nudge_id = v_id WHERE id = r.id;
    v_delivered := v_delivered + 1;
  END LOOP;
  RETURN v_delivered;
END;
$$;
REVOKE ALL ON FUNCTION public.deliver_queued_nudges() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.deliver_queued_nudges() TO service_role;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'katalist-queued-nudges';
    PERFORM cron.schedule('katalist-queued-nudges', '*/5 * * * *', 'SELECT public.deliver_queued_nudges()');
  END IF;
END $$;

-- list_nudgeable_things: copied from 20260909121500_*. The 120-minute cooldown filter is
-- replaced by the D25 rules: connected and not blocked, not waiting on something, nothing queued,
-- and fewer than two nudges so far in the holder's local day.
-- nudge_cooldown_minutes is no longer read anywhere; its app_config row stays in place.
CREATE OR REPLACE FUNCTION public.list_nudgeable_things()
RETURNS TABLE(thing_id uuid, title text, to_actor_id uuid, reason nudge_reason, since timestamp with time zone)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $function$
  WITH me AS (SELECT katalist_priv.current_actor_id() AS actor_id),
  candidates AS (
    SELECT t.id,
           t.title,
           t.current_assignee_actor_id AS target,
           CASE
             WHEN t.acknowledgement = 'waiting_for_catch'
                  AND t.updated_at < now() - make_interval(hours => katalist_priv.config_int('nudge_waiting_hours', 4))
               THEN 'waiting_for_catch'
             WHEN (
                    SELECT count(*) FROM public.thing_activity ta
                     WHERE ta.thing_id = t.id AND ta.event = 'reassigned'
                  ) >= katalist_priv.config_int('nudge_repeated_handoff_count', 2)
               THEN 'repeated_handoff'
             WHEN t.due_at IS NOT NULL
                  AND t.due_at <= now() + make_interval(hours => katalist_priv.config_int('nudge_due_soon_hours', 3))
               THEN 'due_soon'
             WHEN t.updated_at < now() - make_interval(hours => katalist_priv.config_int('nudge_stale_hours', 48))
               THEN 'stale'
             WHEN t.updated_at < now() - make_interval(hours => katalist_priv.config_int('nudge_quiet_hours', 18))
               THEN 'quiet'
           END::public.nudge_reason AS reason,
           t.updated_at
      FROM public.things t, me
     WHERE t.work_status NOT IN ('sorted','cancelled')
       AND me.actor_id IS NOT NULL
       AND t.owner_actor_id = me.actor_id
       AND t.current_assignee_actor_id <> me.actor_id
       AND katalist_priv.can_view_thing(t.id)
  )
  SELECT c.id, c.title, c.target, c.reason, c.updated_at
    FROM candidates c, me
   WHERE c.reason IS NOT NULL
     AND c.target <> me.actor_id
     AND katalist_priv.are_connected(auth.uid(), katalist_priv.profile_of_actor(c.target))
     AND COALESCE((SELECT s.state IN ('blocked', 'with_sender', 'sorted')
                     FROM public.thing_schedules s WHERE s.thing_id = c.id), false) = false
     AND NOT EXISTS (
       SELECT 1 FROM public.nudge_queue q
        WHERE q.thing_id = c.id AND q.delivered_at IS NULL AND q.cancelled_at IS NULL
     )
     AND (
       SELECT count(*) FROM public.nudges n
        WHERE n.thing_id = c.id
          AND n.to_actor_id = c.target
          AND n.created_at >= date_trunc('day', now() AT TIME ZONE katalist_priv.local_tz(katalist_priv.profile_of_actor(c.target)))
                              AT TIME ZONE katalist_priv.local_tz(katalist_priv.profile_of_actor(c.target))
     ) < 2
   ORDER BY c.updated_at ASC;
$function$;
REVOKE ALL ON FUNCTION public.list_nudgeable_things() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_nudgeable_things() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
