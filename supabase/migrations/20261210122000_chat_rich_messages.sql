-- 10 Dec 2026 findings 05, 10, 12 and 17: rich chat and comment messages.
--
-- 1. Comment @mentions. UAT never received 20261006150000_mention_notifications, so
--    thing_comments.mention_ids is missing there and a comment that mentions someone fails.
--    This repeats that migration's mention pieces (column, index, resolver, comment mention
--    trigger, chat mention notice). It leaves out notify_on_thing_comment, which
--    20261207100000_comment_notification_preview replaced and already tolerates both shapes.
--    Every statement is idempotent, so environments that have 20261006150000 are unchanged.
-- 2. meta jsonb on list_messages and thing_comments: place references (#Bucket, #List),
--    the code language, and the checklist link. New message types stay kind = 'message', so
--    the insert policy, the kind check and older clients keep working; meta.type says what
--    the message is ('code', 'checklist'); audio clips are ordinary attachments.
-- 3. Chat checklists: list_checklists and list_checklist_items, read by List viewers and
--    written only through create_list_checklist and toggle_list_checklist_item.

-- 1 ---------------------------------------------------------------------------------------
ALTER TABLE public.thing_comments
  ADD COLUMN IF NOT EXISTS mention_ids uuid[] NOT NULL DEFAULT '{}';

CREATE INDEX IF NOT EXISTS idx_thing_comments_mentions
  ON public.thing_comments USING gin (mention_ids);

CREATE UNIQUE INDEX IF NOT EXISTS uq_notifications_mention_source
  ON public.notifications (profile_id, (payload ->> 'source_id'))
  WHERE kind = 'mention';

-- Resolve a mixed list of actor/profile ids to distinct profile ids.
CREATE OR REPLACE FUNCTION katalist_priv.resolve_mention_profiles(p_ids uuid[])
RETURNS uuid[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'pg_catalog','public'
AS $$
  SELECT COALESCE(array_agg(DISTINCT x.profile_id), '{}'::uuid[])
    FROM (
      SELECT a.profile_id FROM public.actors a
       WHERE a.id = ANY (COALESCE(p_ids, '{}'::uuid[])) AND a.profile_id IS NOT NULL
      UNION
      SELECT p.id FROM public.profiles p
       WHERE p.id = ANY (COALESCE(p_ids, '{}'::uuid[]))
    ) x;
$$;
REVOKE ALL ON FUNCTION katalist_priv.resolve_mention_profiles(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION katalist_priv.resolve_mention_profiles(uuid[]) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_on_thing_comment_mentions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_thing          public.things;
  v_author_profile uuid;
  v_author_name    text;
  v_recipient      uuid;
  v_body           text;
BEGIN
  IF COALESCE(array_length(NEW.mention_ids, 1), 0) = 0 THEN
    RETURN NEW;
  END IF;
  SELECT * INTO v_thing FROM public.things WHERE id = NEW.thing_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  SELECT a.profile_id INTO v_author_profile FROM public.actors a WHERE a.id = NEW.author_actor_id;
  SELECT COALESCE(NULLIF(btrim(p.display_name), ''), 'Someone') INTO v_author_name
    FROM public.profiles p WHERE p.id = v_author_profile;
  v_author_name := COALESCE(v_author_name, 'Someone');
  v_body := left(btrim(regexp_replace(NEW.body, '<!--attachments:.*-->', '', 's')), 160);

  FOREACH v_recipient IN ARRAY katalist_priv.resolve_mention_profiles(NEW.mention_ids) LOOP
    CONTINUE WHEN v_recipient IS NOT DISTINCT FROM v_author_profile;
    -- Only people connected to this Thing: its owner/assignee/creator, or its List's owner/members.
    CONTINUE WHEN NOT (
      EXISTS (
        SELECT 1 FROM public.actors a
         WHERE a.profile_id = v_recipient
           AND a.id IN (v_thing.owner_actor_id, v_thing.current_assignee_actor_id, v_thing.creator_actor_id)
      )
      OR (v_thing.list_id IS NOT NULL AND (
        EXISTS (SELECT 1 FROM public.lists l WHERE l.id = v_thing.list_id AND l.owner_profile_id = v_recipient)
        OR EXISTS (SELECT 1 FROM public.list_members m WHERE m.list_id = v_thing.list_id AND m.profile_id = v_recipient)
      ))
    );

    INSERT INTO public.notifications (profile_id, kind, title, body, thing_id, list_id, actor_id, payload)
    VALUES (
      v_recipient, 'mention', left(v_author_name || ' mentioned you', 160),
      NULLIF(v_body, ''), v_thing.id, v_thing.list_id, NEW.author_actor_id,
      jsonb_build_object(
        'source', 'thing_comment', 'source_id', NEW.id::text, 'comment_id', NEW.id,
        'path', '/?thing=' || v_thing.id::text
      )
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'comment mention notification skipped: %', SQLERRM;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_on_thing_comment_mentions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_on_thing_comment_mentions() TO service_role;

DROP TRIGGER IF EXISTS trg_thing_comments_mentions ON public.thing_comments;
CREATE TRIGGER trg_thing_comments_mentions
  AFTER INSERT ON public.thing_comments
  FOR EACH ROW EXECUTE FUNCTION public.notify_on_thing_comment_mentions();

-- List / Team chat: mentioned members get one `mention`; everyone else the generic notice.
CREATE OR REPLACE FUNCTION public.notify_on_list_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_list        public.lists;
  v_author_name text;
  v_recipient   uuid;
  v_path        text;
BEGIN
  SELECT * INTO v_list FROM public.lists WHERE id = NEW.list_id;
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;
  v_path := CASE WHEN v_list.kind IN ('dm', 'group') THEN '/team/' ELSE '/lists/' END || v_list.id::text;
  SELECT COALESCE(NULLIF(btrim(p.display_name), ''), 'Someone') INTO v_author_name
    FROM public.profiles p WHERE p.id = NEW.author_profile_id;
  v_author_name := COALESCE(v_author_name, 'Someone');

  FOR v_recipient IN
    SELECT DISTINCT m.profile_id FROM unnest(NEW.mentioned_profile_ids) AS m(profile_id)
     WHERE m.profile_id IS DISTINCT FROM NEW.author_profile_id
       AND (
         m.profile_id = v_list.owner_profile_id
         OR EXISTS (SELECT 1 FROM public.list_members lm WHERE lm.list_id = NEW.list_id AND lm.profile_id = m.profile_id)
       )
  LOOP
    INSERT INTO public.notifications (profile_id, kind, title, body, list_id, payload)
    VALUES (
      v_recipient, 'mention', left(v_author_name || ' mentioned you in ' || v_list.name, 160),
      NULLIF(left(NEW.body, 160), ''), v_list.id,
      jsonb_build_object('source', 'list_message', 'source_id', NEW.id::text, 'message_id', NEW.id, 'path', v_path)
    )
    ON CONFLICT DO NOTHING;
  END LOOP;

  PERFORM katalist_priv.notify_list_participants(
    NEW.list_id,
    ARRAY[NEW.author_profile_id] || NEW.mentioned_profile_ids,
    'list_message', 'New message in ' || v_list.name, left(NEW.body, 160), NEW.author_profile_id,
    '/lists/' || NEW.list_id::text, jsonb_build_object('message_id', NEW.id)
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'list message notification skipped: %', SQLERRM;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.notify_on_list_message() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_on_list_message() TO service_role;

-- 2 ---------------------------------------------------------------------------------------
ALTER TABLE public.list_messages
  ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE public.thing_comments
  ADD COLUMN IF NOT EXISTS meta jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 3 ---------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.list_checklists (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id     uuid NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  message_id  uuid REFERENCES public.list_messages(id) ON DELETE SET NULL,
  title       text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  created_by  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_list_checklists_list ON public.list_checklists (list_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.list_checklist_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checklist_id  uuid NOT NULL REFERENCES public.list_checklists(id) ON DELETE CASCADE,
  list_id       uuid NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  body          text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 500),
  position      int  NOT NULL,
  done_by       uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  done_at       timestamptz
);
CREATE INDEX IF NOT EXISTS idx_list_checklist_items_checklist ON public.list_checklist_items (checklist_id, position);

ALTER TABLE public.list_checklists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.list_checklist_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "checklists visible to list viewers" ON public.list_checklists;
CREATE POLICY "checklists visible to list viewers" ON public.list_checklists
  FOR SELECT TO authenticated USING (katalist_priv.can_view_list(list_id));
DROP POLICY IF EXISTS "checklist items visible to list viewers" ON public.list_checklist_items;
CREATE POLICY "checklist items visible to list viewers" ON public.list_checklist_items
  FOR SELECT TO authenticated USING (katalist_priv.can_view_list(list_id));

REVOKE INSERT, UPDATE, DELETE ON public.list_checklists, public.list_checklist_items FROM anon, authenticated;
GRANT SELECT ON public.list_checklists, public.list_checklist_items TO authenticated;

-- Posts a checklist into a List chat: one message (body is the title, meta links the
-- checklist) and its items in order. Returns the message id.
CREATE OR REPLACE FUNCTION public.create_list_checklist(p_list_id uuid, p_title text, p_items text[])
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me        uuid := auth.uid();
  v_title     text := btrim(COALESCE(p_title, ''));
  v_items     text[];
  v_checklist uuid;
  v_message   uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF NOT katalist_priv.can_write_list(p_list_id) THEN
    RAISE EXCEPTION 'you cannot post in this List';
  END IF;
  SELECT COALESCE(array_agg(btrim(x) ORDER BY n), '{}')
    INTO v_items
    FROM unnest(COALESCE(p_items, '{}')) WITH ORDINALITY AS u(x, n)
   WHERE length(btrim(x)) > 0;
  IF v_title = '' THEN
    RAISE EXCEPTION 'a checklist needs a title';
  END IF;
  IF cardinality(v_items) = 0 THEN
    RAISE EXCEPTION 'a checklist needs at least one item';
  END IF;
  IF cardinality(v_items) > 50 THEN
    RAISE EXCEPTION 'a checklist holds up to 50 items';
  END IF;

  INSERT INTO public.list_checklists (list_id, title, created_by)
  VALUES (p_list_id, left(v_title, 200), v_me)
  RETURNING id INTO v_checklist;

  INSERT INTO public.list_checklist_items (checklist_id, list_id, body, position)
  SELECT v_checklist, p_list_id, left(x, 500), n::int
    FROM unnest(v_items) WITH ORDINALITY AS u(x, n);

  INSERT INTO public.list_messages (list_id, author_profile_id, body, kind, meta)
  VALUES (p_list_id, v_me, left(v_title, 200), 'message',
          jsonb_build_object('type', 'checklist', 'checklist_id', v_checklist))
  RETURNING id INTO v_message;

  UPDATE public.list_checklists SET message_id = v_message WHERE id = v_checklist;
  RETURN v_message;
END;
$$;
REVOKE ALL ON FUNCTION public.create_list_checklist(uuid, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_list_checklist(uuid, text, text[]) TO authenticated;

-- Ticks or unticks one item. Anyone who may write in the List may tick.
CREATE OR REPLACE FUNCTION public.toggle_list_checklist_item(p_item_id uuid)
RETURNS public.list_checklist_items
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me   uuid := auth.uid();
  v_item public.list_checklist_items;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  SELECT * INTO v_item FROM public.list_checklist_items WHERE id = p_item_id FOR UPDATE;
  IF NOT FOUND OR NOT katalist_priv.can_view_list(v_item.list_id) THEN
    RAISE EXCEPTION 'checklist item not found';
  END IF;
  IF NOT katalist_priv.can_write_list(v_item.list_id) THEN
    RAISE EXCEPTION 'you cannot tick items in this List';
  END IF;
  UPDATE public.list_checklist_items
     SET done_at = CASE WHEN done_at IS NULL THEN now() END,
         done_by = CASE WHEN done_at IS NULL THEN v_me END
   WHERE id = p_item_id
  RETURNING * INTO v_item;
  RETURN v_item;
END;
$$;
REVOKE ALL ON FUNCTION public.toggle_list_checklist_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.toggle_list_checklist_item(uuid) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'list_checklist_items') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.list_checklist_items;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = 'list_checklists') THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.list_checklists;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
