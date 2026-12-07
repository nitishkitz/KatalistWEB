-- 8 Dec 2026, B10.1: sender relays and Doorman candidates.
--
-- (a) Sender relays (Coey spec §9.3, spec review P4 #19). When the person holding a sent Thing
--     promises a date, hands the ball back to the sender, or parks it behind a blocker, the sender
--     gets one calm Coey notification. At most one relay of each kind per Thing per hour. The
--     notification kind is 'coey_relay' (notifications.kind is plain text, so no constraint or
--     enum change is needed); the web panel and the mobile list already show kinds they do not
--     know as plain rows, and mobile treats every 'coey_' kind as a Coey row.
--     The 'snoozed' branch is kept as written in the plan, but no code path writes a
--     thing_transitions row with state 'snoozed' (a personal snooze only sets snooze_until and
--     logs no transition), so it does not fire today. A relay for a personal snooze needs a
--     product decision because the snooze is private.
-- (b) Doorman candidates (DOOR-005, tests/unit/backend/auth-identity-catalogue01.test.mjs). A
--     time-sensitive Thing assigned to someone whose active context is the other one becomes a
--     doorman_state row, which both clients already read as a breakthrough.
--
-- Both are trigger functions that only add a notification or a candidate row. Each swallows its own
-- errors, so a failure here can never stop the promise, the blocker or the Thing from being saved.
-- Trigger functions get no grant. Safe to run more than once.

CREATE OR REPLACE FUNCTION katalist_priv.relay_to_sender()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
DECLARE
  s public.thing_schedules; v_title text; v_first text; v_kind text; v_body text; v_prev_holder uuid;
  v_new text := NEW.to_state->>'state'; v_old text := NEW.from_state->>'state';
BEGIN
  IF NEW.actor_kind <> 'user' OR NEW.actor_profile_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.thing_schedules WHERE thing_id = NEW.thing_id;
  IF NOT FOUND OR s.sender_profile_id IS NULL OR s.sender_profile_id = NEW.actor_profile_id THEN RETURN NULL; END IF;
  -- The actor must have been the holder before the move. After "back with the sender" the schedule
  -- already names the sender as holder, so the previous holder comes from the transition itself.
  v_prev_holder := COALESCE(NULLIF(NEW.from_state->>'holder', '')::uuid, s.holder_profile_id);
  IF v_prev_holder IS DISTINCT FROM NEW.actor_profile_id THEN RETURN NULL; END IF;
  SELECT title INTO v_title FROM public.things WHERE id = NEW.thing_id;
  SELECT split_part(COALESCE(display_name, ''), ' ', 1) INTO v_first FROM public.profiles WHERE id = NEW.actor_profile_id;
  v_first := COALESCE(NULLIF(v_first, ''), 'They');
  v_title := left(COALESCE(v_title, 'this'), 120);
  IF v_new = 'promised' AND v_old IS DISTINCT FROM 'promised' THEN
    v_kind := 'coey_relay_promise'; v_body := format('%s promised a date for “%s”.', v_first, v_title);
  ELSIF v_new = 'with_sender' AND v_old IS DISTINCT FROM 'with_sender' THEN
    v_kind := 'coey_relay_back'; v_body := format('“%s” is back with you. %s needs something from you.', v_title, v_first);
  ELSIF v_new = 'blocked' AND v_old IS DISTINCT FROM 'blocked' THEN
    v_kind := 'coey_relay_blocked'; v_body := format('“%s” is waiting on something.', v_title);
  ELSIF v_new = 'snoozed' AND v_old IS DISTINCT FROM 'snoozed' THEN
    v_kind := 'coey_relay_time'; v_body := format('%s needs a bit more time on “%s”.', v_first, v_title);
  ELSE RETURN NULL; END IF;
  -- At most one relay of each kind per Thing per hour.
  IF EXISTS (SELECT 1 FROM public.notifications n WHERE n.profile_id = s.sender_profile_id AND n.thing_id = NEW.thing_id
             AND n.payload->>'relay' = v_kind AND n.created_at > now() - interval '1 hour') THEN RETURN NULL; END IF;
  INSERT INTO public.notifications (profile_id, kind, title, body, thing_id, payload)
  VALUES (s.sender_profile_id, 'coey_relay', 'Coey', v_body, NEW.thing_id, jsonb_build_object('relay', v_kind));
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- A relay is a courtesy; it must never undo the promise or blocker that caused it.
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION katalist_priv.relay_to_sender() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_thing_transitions_relay ON public.thing_transitions;
CREATE TRIGGER trg_thing_transitions_relay AFTER INSERT ON public.thing_transitions
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.relay_to_sender();

CREATE OR REPLACE FUNCTION katalist_priv.doorman_candidate()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
DECLARE v_assignee uuid; v_active public.context_kind;
BEGIN
  IF NEW.current_assignee_actor_id IS NULL OR NEW.current_assignee_actor_id = NEW.owner_actor_id THEN RETURN NULL; END IF;
  -- Only an open, urgent Thing that is due within half an hour (or already due) breaks through.
  IF NEW.owner_importance::text <> 'now' OR NEW.due_at IS NULL OR NEW.due_at > now() + interval '30 minutes'
     OR NEW.sorted_at IS NOT NULL OR NEW.cancelled_at IS NOT NULL THEN RETURN NULL; END IF;
  v_assignee := katalist_priv.profile_of_actor(NEW.current_assignee_actor_id);
  IF v_assignee IS NULL THEN RETURN NULL; END IF;
  SELECT COALESCE(p.active_context, 'work'::public.context_kind) INTO v_active FROM public.profiles p WHERE p.id = v_assignee;
  IF NOT FOUND OR v_active IS NOT DISTINCT FROM NEW.context THEN RETURN NULL; END IF;
  -- A dismissed or snoozed breakthrough for the same Thing is kept as it is (DO NOTHING).
  INSERT INTO public.doorman_state (profile_id, thing_id, breakthrough_reason)
  VALUES (v_assignee, NEW.id, 'time_sensitive')
  ON CONFLICT (profile_id, thing_id) DO NOTHING;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  -- Bookkeeping only; it must never stop a Thing from being created or reassigned.
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION katalist_priv.doorman_candidate() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_things_doorman_candidate ON public.things;
CREATE TRIGGER trg_things_doorman_candidate AFTER INSERT OR UPDATE OF current_assignee_actor_id ON public.things
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.doorman_candidate();

NOTIFY pgrst, 'reload schema';
