-- Comment notifications carry the comment (mobile review finding 29, 7 Dec 2026).
--
-- `thing_comment` notifications kept the Thing title in `body` and an empty payload, so several
-- comments on one Thing looked identical in the inbox. The payload now also holds the comment id
-- and a 160-character preview (attachment marker removed). `body` is unchanged, so the web keeps
-- rendering exactly as before.
--
-- Schema-tolerant on purpose: some databases (UAT on 7 Dec) never received
-- 20261006150000_mention_notifications.sql, so `thing_comments.mention_ids` and
-- `katalist_priv.resolve_mention_profiles` may be missing. The mention exclusion runs only when
-- both exist, and every step sits inside the exception block, so a comment insert never fails
-- because of this trigger.

CREATE OR REPLACE FUNCTION public.notify_on_thing_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_thing     public.things;
  v_mentioned uuid[] := '{}';
  v_preview   text;
BEGIN
  SELECT * INTO v_thing FROM public.things WHERE id = NEW.thing_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- People mentioned in the comment get a `mention` instead (when mentions exist here).
  IF to_jsonb(NEW) ? 'mention_ids'
     AND to_regprocedure('katalist_priv.resolve_mention_profiles(uuid[])') IS NOT NULL THEN
    EXECUTE 'SELECT katalist_priv.resolve_mention_profiles($1)'
      INTO v_mentioned
      USING ARRAY(SELECT jsonb_array_elements_text(to_jsonb(NEW) -> 'mention_ids'))::uuid[];
    v_mentioned := COALESCE(v_mentioned, '{}');
  END IF;

  v_preview := NULLIF(left(btrim(regexp_replace(NEW.body, '<!--attachments:.*-->', '', 's')), 160), '');

  PERFORM katalist_priv.notify_actor(a.actor_id, 'thing_comment',
    'New comment on a Thing', v_thing.title, v_thing.id, v_thing.list_id, NEW.author_actor_id,
    jsonb_strip_nulls(jsonb_build_object('comment_id', NEW.id, 'preview', v_preview)))
  FROM (
    SELECT DISTINCT x.actor_id FROM (
      VALUES (v_thing.owner_actor_id), (v_thing.current_assignee_actor_id)
    ) AS x(actor_id)
    WHERE x.actor_id IS NOT NULL
  ) a
  WHERE NOT EXISTS (
    SELECT 1 FROM public.actors act
     WHERE act.id = a.actor_id AND act.profile_id = ANY (v_mentioned)
  );

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'comment notification skipped: %', SQLERRM;
  RETURN NEW;
END;
$$;
