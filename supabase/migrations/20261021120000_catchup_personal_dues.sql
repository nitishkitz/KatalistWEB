-- Catch Up follow-up previously only listed Things the viewer owns that
-- someone else holds (list_nudgeable_things due_soon / repeated_handoff).
-- Personal work that is already due or due within the due-soon window sat
-- only on Court, so Morning Brief / Catch Up looked empty while NOW was full
-- of overdue Things.
--
-- Add a fifth candidate source: Things I currently hold that are due soon or
-- overdue. Same follow_up kind and due_soon/overdue reasons so the Morning
-- Digest "Due soon" tile and existing follow-up presentation apply. Active
-- personal snoozes still exclude the Thing (same rule as other branches).

CREATE OR REPLACE FUNCTION public.list_catchup_moments()
RETURNS TABLE (
  moment_key  text,
  kind        text,
  thing_id    uuid,
  occurred_at timestamptz,
  actor_id    uuid,
  reason      text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_profile uuid := auth.uid();
  v_actor   uuid := katalist_priv.current_actor_id();
  v_due_soon_hours int := katalist_priv.config_int('nudge_due_soon_hours', 3);
BEGIN
  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  RETURN QUERY
  WITH candidate AS (
    -- Nudges received by me in the last 7 days, on still-active Things.
    SELECT
      'nudge:' || n.id::text                            AS moment_key,
      'nudge'::text                                      AS kind,
      n.thing_id                                         AS thing_id,
      n.created_at                                       AS occurred_at,
      n.from_actor_id                                    AS actor_id,
      n.reason::text                                     AS reason,
      1                                                  AS priority
    FROM public.nudges n
    JOIN public.things t ON t.id = n.thing_id
    WHERE v_actor IS NOT NULL
      AND n.to_actor_id = v_actor
      AND n.created_at > now() - interval '7 days'
      AND t.cancelled_at IS NULL
      AND t.sorted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.thing_snooze s2
        WHERE s2.profile_id = v_profile AND s2.thing_id = n.thing_id AND s2.snoozed_until > now()
      )

    UNION ALL

    -- Personal snoozes that naturally expired and have not been consumed.
    SELECT
      'snooze:' || s.id::text || ':' || floor(extract(epoch FROM s.snoozed_until))::bigint::text,
      'snooze_ended'::text,
      s.thing_id,
      s.snoozed_until,
      NULL::uuid,
      'snooze_ended'::text,
      2
    FROM public.thing_snooze s
    JOIN public.things t ON t.id = s.thing_id
    WHERE s.profile_id = v_profile
      AND s.snoozed_until <= now()
      AND s.snoozed_until > now() - interval '3 days'
      AND s.woke_at IS NULL
      AND t.cancelled_at IS NULL
      AND t.sorted_at IS NULL

    UNION ALL

    -- Active Doorman breakthroughs (ghost cards) not dismissed or snoozed.
    SELECT
      'ghost:' || d.thing_id::text || ':'
        || floor(extract(epoch FROM COALESCE(d.last_presented_at, d.updated_at, d.created_at)))::bigint::text,
      'ghost'::text,
      d.thing_id,
      COALESCE(d.last_presented_at, d.updated_at, d.created_at),
      NULL::uuid,
      COALESCE(NULLIF(btrim(d.breakthrough_reason), ''), 'ghost'),
      3
    FROM public.doorman_state d
    JOIN public.things t ON t.id = d.thing_id
    WHERE d.profile_id = v_profile
      AND d.dismissed_at IS NULL
      AND (d.snoozed_until IS NULL OR d.snoozed_until <= now())
      AND t.cancelled_at IS NULL
      AND t.sorted_at IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM public.thing_snooze s2
        WHERE s2.profile_id = v_profile AND s2.thing_id = d.thing_id AND s2.snoozed_until > now()
      )

    UNION ALL

    -- Owner-facing follow-ups: Things I own that someone else holds.
    SELECT
      'followup:' || f.thing_id::text || ':' || f.reason::text,
      'follow_up'::text,
      f.thing_id,
      COALESCE(f.since, now()),
      f.to_actor_id,
      f.reason::text,
      4
    FROM public.list_nudgeable_things() f
    WHERE f.reason IN ('due_soon', 'repeated_handoff')
      AND NOT EXISTS (
        SELECT 1 FROM public.thing_snooze s2
        WHERE s2.profile_id = v_profile AND s2.thing_id = f.thing_id AND s2.snoozed_until > now()
      )

    UNION ALL

    -- Personal dues: Things I hold that are overdue or due within the window.
    SELECT
      'due:me:' || t.id::text || ':' || floor(extract(epoch FROM t.due_at))::bigint::text,
      'follow_up'::text,
      t.id,
      t.due_at,
      NULL::uuid,
      CASE WHEN t.due_at < now() THEN 'overdue' ELSE 'due_soon' END,
      4
    FROM public.things t
    WHERE v_actor IS NOT NULL
      AND t.current_assignee_actor_id = v_actor
      AND t.due_at IS NOT NULL
      AND t.due_at <= now() + make_interval(hours => v_due_soon_hours)
      AND t.cancelled_at IS NULL
      AND t.sorted_at IS NULL
      AND katalist_priv.can_view_thing(t.id)
      AND NOT EXISTS (
        SELECT 1 FROM public.thing_snooze s2
        WHERE s2.profile_id = v_profile AND s2.thing_id = t.id AND s2.snoozed_until > now()
      )
  ),
  unseen AS (
    SELECT c.*
    FROM candidate c
    WHERE NOT EXISTS (
      SELECT 1 FROM public.catchup_receipts r
      WHERE r.profile_id = v_profile AND r.moment_key = c.moment_key
    )
  ),
  ranked AS (
    SELECT DISTINCT ON (u.thing_id)
      u.moment_key, u.kind, u.thing_id, u.occurred_at, u.actor_id, u.reason, u.priority
    FROM unseen u
    ORDER BY u.thing_id, u.priority ASC, u.occurred_at DESC
  )
  SELECT r.moment_key, r.kind, r.thing_id, r.occurred_at, r.actor_id, r.reason
  FROM ranked r
  ORDER BY r.priority ASC, r.occurred_at DESC;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.list_catchup_moments() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_catchup_moments() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
