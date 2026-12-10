-- Finding 02 (10 Dec 2026): skip Catch for self-tossed Things.
-- 1. create_thing: when the assignee is the creator, the Thing starts caught,
--    under progress, with a Personal Pace (required for caught Things).
--    coey_create_things calls create_thing, so Coey tosses follow too.
-- 2. Backfill: active self-held Things still waiting for catch become caught.

CREATE OR REPLACE FUNCTION public.create_thing(p_title text, p_assignee_actor_id uuid DEFAULT NULL::uuid, p_notes text DEFAULT NULL::text, p_context context_kind DEFAULT NULL::context_kind, p_owner_importance importance DEFAULT NULL::importance, p_personal_pace pace DEFAULT NULL::pace, p_due_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_due_has_time boolean DEFAULT false, p_list_id uuid DEFAULT NULL::uuid)
 RETURNS things
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $function$
DECLARE
  v_me         uuid := katalist_priv.current_actor_id();
  v_assignee   uuid;
  v_context    public.context_kind;
  v_self       boolean;
  v_thing      public.things;
  v_assignment uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_title IS NULL OR length(btrim(p_title)) = 0 THEN
    RAISE EXCEPTION 'a Thing needs a title';
  END IF;

  IF NOT katalist_priv.can_create_thing_in_list(p_list_id) THEN
    RAISE EXCEPTION 'you cannot create a Thing in that List';
  END IF;

  v_assignee := COALESCE(p_assignee_actor_id, v_me);
  IF NOT EXISTS (SELECT 1 FROM public.actors a WHERE a.id = v_assignee) THEN
    RAISE EXCEPTION 'unknown assignee';
  END IF;

  -- A Thing you toss to yourself starts caught and in progress (finding 02,
  -- 10 Dec 2026): there is nobody else to Catch it. Pace follows catch_thing.

  v_context := COALESCE(katalist_priv.list_context(p_list_id), p_context, katalist_priv.active_context());
  v_self := (v_assignee = v_me);

  INSERT INTO public.things (
    title, notes, creator_actor_id, owner_actor_id, current_assignee_actor_id,
    list_id, context, owner_importance, assignee_personal_pace,
    acknowledgement, work_status, caught_at, due_at, due_has_time
  ) VALUES (
    btrim(p_title), NULLIF(btrim(COALESCE(p_notes,'')), ''), v_me, v_me, v_assignee,
    p_list_id, v_context, COALESCE(p_owner_importance, 'next'),
    CASE WHEN v_self THEN COALESCE(
      p_personal_pace,
      COALESCE(p_owner_importance, 'next')::text::public.pace,
      'next'::public.pace) END,
    CASE WHEN v_self THEN 'caught' ELSE 'waiting_for_catch' END::public.acknowledgement_state,
    CASE WHEN v_self THEN 'under_progress' ELSE 'not_started' END::public.work_status,
    CASE WHEN v_self THEN now() END,
    p_due_at, COALESCE(p_due_has_time, false)
  )
  RETURNING * INTO v_thing;

  INSERT INTO public.thing_assignments (
    thing_id, assignee_actor_id, assigned_by_actor_id, acknowledgement, caught_at
  ) VALUES (
    v_thing.id, v_assignee, v_me,
    CASE WHEN v_self THEN 'caught' ELSE 'waiting_for_catch' END::public.acknowledgement_state,
    CASE WHEN v_self THEN now() END
  )
  RETURNING id INTO v_assignment;

  UPDATE public.things SET current_assignment_id = v_assignment
  WHERE id = v_thing.id
  RETURNING * INTO v_thing;

  PERFORM katalist_priv.log_activity(v_thing.id, v_me, 'created',
    jsonb_build_object('context', v_context, 'owner_importance', v_thing.owner_importance));
  PERFORM katalist_priv.log_activity(v_thing.id, v_me, 'assigned',
    jsonb_build_object('assignee_actor_id', v_assignee, 'self', v_self));

  RETURN v_thing;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_thing(text, uuid, text, public.context_kind, public.importance, public.pace, timestamptz, boolean, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_thing(text, uuid, text, public.context_kind, public.importance, public.pace, timestamptz, boolean, uuid) TO authenticated, service_role;

UPDATE public.thing_assignments ta
   SET acknowledgement = 'caught', caught_at = COALESCE(ta.caught_at, now())
  FROM public.things t
 WHERE ta.id = t.current_assignment_id
   AND t.owner_actor_id = t.current_assignee_actor_id
   AND t.acknowledgement = 'waiting_for_catch'
   AND t.work_status IN ('not_started','under_progress')
   AND NOT katalist_priv.actor_is_external(t.current_assignee_actor_id);

UPDATE public.things t
   SET acknowledgement        = 'caught',
       caught_at              = COALESCE(t.caught_at, now()),
       work_status            = 'under_progress',
       assignee_personal_pace = COALESCE(t.assignee_personal_pace,
                                         t.owner_importance::text::public.pace,
                                         'next'::public.pace)
 WHERE t.owner_actor_id = t.current_assignee_actor_id
   AND t.acknowledgement = 'waiting_for_catch'
   AND t.work_status IN ('not_started','under_progress')
   AND NOT katalist_priv.actor_is_external(t.current_assignee_actor_id);
