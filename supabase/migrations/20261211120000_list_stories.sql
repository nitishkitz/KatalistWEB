-- 11 Dec 2026: List Stories (Figma section 22). A story is a short update posted into one List
-- for its members and gone after 24 h: a photo with an optional caption, or text on a colour
-- background, with an optional poll (2 to 4 options, one vote each).
--
-- Decisions (11 Dec): comments are shared with the whole List; when a story ends its photo,
-- text and poll result are kept in the List chat as one message from the poster
-- (meta.type = 'story_result'). Owners and collaborators post; view-only members watch, vote
-- and comment. Only the poster (and the List owner) sees who watched.
--
-- Photos live in the existing private `list-chat` bucket under '<list>/<author>/story-<id>.<ext>',
-- so the bucket's policies (viewers read, writers upload under their own id) apply unchanged
-- and the chat message that keeps the result can point at the same object.
--
-- Writes go through the functions below; clients only read. Stories end lazily: every feed
-- read (and finalize_list_stories) posts the result of any ended story in Lists the caller can
-- see, once (finalized_at), so no cron is needed.
--
-- Every statement is re-runnable.

CREATE TABLE IF NOT EXISTS public.list_stories (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id            uuid NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  author_profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind               text NOT NULL CHECK (kind IN ('photo', 'text')),
  body               text NOT NULL DEFAULT '' CHECK (length(body) <= 500),
  background         text NOT NULL DEFAULT 'violet' CHECK (background IN ('violet', 'coral', 'blue', 'green', 'amber', 'ink')),
  photo_path         text,
  photo_mime         text,
  photo_size         int,
  poll_question      text CHECK (poll_question IS NULL OR length(btrim(poll_question)) BETWEEN 1 AND 120),
  poll_options       text[] NOT NULL DEFAULT '{}',
  created_at         timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  deleted_at         timestamptz,
  finalized_at       timestamptz,
  result_message_id  uuid REFERENCES public.list_messages(id) ON DELETE SET NULL,
  CONSTRAINT list_stories_photo_shape CHECK ((kind = 'photo') = (photo_path IS NOT NULL)),
  CONSTRAINT list_stories_text_needs_body CHECK (kind = 'photo' OR length(btrim(body)) > 0),
  CONSTRAINT list_stories_poll_shape CHECK (
    (poll_question IS NULL AND cardinality(poll_options) = 0)
    OR (poll_question IS NOT NULL AND cardinality(poll_options) BETWEEN 2 AND 4))
);
CREATE INDEX IF NOT EXISTS idx_list_stories_live ON public.list_stories (list_id, expires_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_list_stories_unfinalized ON public.list_stories (expires_at) WHERE finalized_at IS NULL AND deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS public.list_story_views (
  story_id    uuid NOT NULL REFERENCES public.list_stories(id) ON DELETE CASCADE,
  profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  viewed_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, profile_id)
);

CREATE TABLE IF NOT EXISTS public.list_story_votes (
  story_id      uuid NOT NULL REFERENCES public.list_stories(id) ON DELETE CASCADE,
  list_id       uuid NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  profile_id    uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  option_index  int  NOT NULL CHECK (option_index BETWEEN 0 AND 3),
  voted_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, profile_id)
);

CREATE TABLE IF NOT EXISTS public.list_story_comments (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  story_id           uuid NOT NULL REFERENCES public.list_stories(id) ON DELETE CASCADE,
  list_id            uuid NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  author_profile_id  uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body               text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 1000),
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_list_story_comments_story ON public.list_story_comments (story_id, created_at);

ALTER TABLE public.list_stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.list_story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.list_story_votes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.list_story_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "stories visible to list viewers" ON public.list_stories;
CREATE POLICY "stories visible to list viewers" ON public.list_stories
  FOR SELECT TO authenticated USING (deleted_at IS NULL AND katalist_priv.can_view_list(list_id));

-- Your own views; the poster sees every view of their story.
DROP POLICY IF EXISTS "story views: own or poster" ON public.list_story_views;
CREATE POLICY "story views: own or poster" ON public.list_story_views
  FOR SELECT TO authenticated USING (
    profile_id = auth.uid()
    OR EXISTS (SELECT 1 FROM public.list_stories s WHERE s.id = story_id AND s.author_profile_id = auth.uid()));

DROP POLICY IF EXISTS "story votes visible to list viewers" ON public.list_story_votes;
CREATE POLICY "story votes visible to list viewers" ON public.list_story_votes
  FOR SELECT TO authenticated USING (katalist_priv.can_view_list(list_id));

DROP POLICY IF EXISTS "story comments visible to list viewers" ON public.list_story_comments;
CREATE POLICY "story comments visible to list viewers" ON public.list_story_comments
  FOR SELECT TO authenticated USING (katalist_priv.can_view_list(list_id));

REVOKE INSERT, UPDATE, DELETE ON public.list_stories, public.list_story_views, public.list_story_votes,
  public.list_story_comments FROM anon, authenticated;
GRANT SELECT ON public.list_stories, public.list_story_views, public.list_story_votes,
  public.list_story_comments TO authenticated;

-- A live story the caller can see, or an error.
CREATE OR REPLACE FUNCTION katalist_priv.live_story(p_story_id uuid)
RETURNS public.list_stories
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_story public.list_stories;
BEGIN
  SELECT * INTO v_story FROM public.list_stories WHERE id = p_story_id AND deleted_at IS NULL;
  IF NOT FOUND OR NOT katalist_priv.can_view_list(v_story.list_id) THEN
    RAISE EXCEPTION 'That story isn''t available.' USING ERRCODE = 'P0002';
  END IF;
  IF v_story.expires_at <= now() THEN
    RAISE EXCEPTION 'That story has ended.' USING ERRCODE = 'P0002';
  END IF;
  RETURN v_story;
END;
$$;
REVOKE ALL ON FUNCTION katalist_priv.live_story(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION katalist_priv.live_story(uuid) TO authenticated, service_role;

-- Posts a story. Returns its id.
CREATE OR REPLACE FUNCTION public.create_list_story(
  p_list_id uuid,
  p_kind text,
  p_body text DEFAULT '',
  p_background text DEFAULT 'violet',
  p_photo_path text DEFAULT NULL,
  p_photo_mime text DEFAULT NULL,
  p_photo_size int DEFAULT NULL,
  p_poll_question text DEFAULT NULL,
  p_poll_options text[] DEFAULT '{}'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me       uuid := auth.uid();
  v_body     text := btrim(COALESCE(p_body, ''));
  v_question text := NULLIF(btrim(COALESCE(p_poll_question, '')), '');
  v_options  text[];
  v_kind     public.lists.kind%TYPE;
  v_id       uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  SELECT l.kind INTO v_kind FROM public.lists l WHERE l.id = p_list_id AND l.archived_at IS NULL;
  IF NOT FOUND OR v_kind IN ('dm', 'group') THEN
    RAISE EXCEPTION 'That List isn''t available.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT katalist_priv.can_write_list(p_list_id) THEN
    RAISE EXCEPTION 'View only members can watch stories but not post them.' USING ERRCODE = '42501';
  END IF;
  IF (SELECT count(*) FROM public.list_stories s
       WHERE s.list_id = p_list_id AND s.author_profile_id = v_me AND s.created_at > now() - interval '24 hours') >= 10 THEN
    RAISE EXCEPTION 'You can post up to 10 stories a day in one List.' USING ERRCODE = '54000';
  END IF;
  IF p_kind = 'photo' THEN
    IF p_photo_path IS NULL
       OR katalist_priv.storage_list_of(p_photo_path) IS DISTINCT FROM p_list_id
       OR split_part(p_photo_path, '/', 2) <> v_me::text
       OR NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'list-chat' AND o.name = p_photo_path) THEN
      RAISE EXCEPTION 'The photo did not upload. Try again.' USING ERRCODE = '22023';
    END IF;
  ELSIF p_kind = 'text' THEN
    IF v_body = '' THEN
      RAISE EXCEPTION 'Write something for the story.' USING ERRCODE = '22023';
    END IF;
  ELSE
    RAISE EXCEPTION 'unknown story kind' USING ERRCODE = '22023';
  END IF;
  SELECT COALESCE(array_agg(left(btrim(x), 60) ORDER BY n), '{}')
    INTO v_options
    FROM unnest(COALESCE(p_poll_options, '{}')) WITH ORDINALITY AS u(x, n)
   WHERE length(btrim(x)) > 0;
  IF v_question IS NULL THEN
    v_options := '{}';
  ELSIF cardinality(v_options) NOT BETWEEN 2 AND 4 THEN
    RAISE EXCEPTION 'A poll needs 2 to 4 options.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.list_stories (list_id, author_profile_id, kind, body, background, photo_path, photo_mime,
                                   photo_size, poll_question, poll_options)
  VALUES (p_list_id, v_me, p_kind, left(v_body, 500), COALESCE(p_background, 'violet'),
          CASE WHEN p_kind = 'photo' THEN p_photo_path END,
          CASE WHEN p_kind = 'photo' THEN p_photo_mime END,
          CASE WHEN p_kind = 'photo' THEN p_photo_size END,
          left(v_question, 120), v_options)
  RETURNING id INTO v_id;
  -- The poster has seen their own story.
  INSERT INTO public.list_story_views (story_id, profile_id) VALUES (v_id, v_me) ON CONFLICT DO NOTHING;
  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.create_list_story(uuid, text, text, text, text, text, int, text, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_list_story(uuid, text, text, text, text, text, int, text, text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_list_story_seen(p_story_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_story public.list_stories;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  v_story := katalist_priv.live_story(p_story_id);
  INSERT INTO public.list_story_views (story_id, profile_id) VALUES (v_story.id, auth.uid())
  ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.mark_list_story_seen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_list_story_seen(uuid) TO authenticated;

-- Votes, or changes the vote, while the story is live. Any List viewer may vote.
CREATE OR REPLACE FUNCTION public.vote_list_story(p_story_id uuid, p_option int)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_story public.list_stories;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  v_story := katalist_priv.live_story(p_story_id);
  IF v_story.poll_question IS NULL OR p_option IS NULL OR p_option < 0 OR p_option >= cardinality(v_story.poll_options) THEN
    RAISE EXCEPTION 'That option isn''t in the poll.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.list_story_votes (story_id, list_id, profile_id, option_index)
  VALUES (v_story.id, v_story.list_id, auth.uid(), p_option)
  ON CONFLICT (story_id, profile_id) DO UPDATE SET option_index = EXCLUDED.option_index, voted_at = now();
  INSERT INTO public.list_story_views (story_id, profile_id) VALUES (v_story.id, auth.uid()) ON CONFLICT DO NOTHING;
END;
$$;
REVOKE ALL ON FUNCTION public.vote_list_story(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.vote_list_story(uuid, int) TO authenticated;

-- Comments are shared with the whole List. Any List viewer may comment while the story is live.
CREATE OR REPLACE FUNCTION public.comment_list_story(p_story_id uuid, p_body text)
RETURNS public.list_story_comments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_story   public.list_stories;
  v_body    text := btrim(COALESCE(p_body, ''));
  v_comment public.list_story_comments;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  v_story := katalist_priv.live_story(p_story_id);
  IF v_body = '' THEN
    RAISE EXCEPTION 'Write a comment first.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.list_story_comments (story_id, list_id, author_profile_id, body)
  VALUES (v_story.id, v_story.list_id, auth.uid(), left(v_body, 1000))
  RETURNING * INTO v_comment;
  RETURN v_comment;
END;
$$;
REVOKE ALL ON FUNCTION public.comment_list_story(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.comment_list_story(uuid, text) TO authenticated;

-- The poster, or the List owner, removes a story. Nothing is kept in chat.
CREATE OR REPLACE FUNCTION public.delete_list_story(p_story_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_story public.list_stories;
BEGIN
  SELECT * INTO v_story FROM public.list_stories WHERE id = p_story_id AND deleted_at IS NULL;
  IF NOT FOUND OR NOT (v_story.author_profile_id = auth.uid() OR katalist_priv.is_list_owner(v_story.list_id)) THEN
    RAISE EXCEPTION 'That story isn''t available.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.list_stories SET deleted_at = now() WHERE id = p_story_id;
END;
$$;
REVOKE ALL ON FUNCTION public.delete_list_story(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_list_story(uuid) TO authenticated;

-- Who watched a story: the poster or the List owner only.
CREATE OR REPLACE FUNCTION public.list_story_viewers(p_story_id uuid)
RETURNS TABLE (profile_id uuid, viewed_at timestamptz)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_story public.list_stories;
BEGIN
  SELECT * INTO v_story FROM public.list_stories WHERE id = p_story_id AND deleted_at IS NULL;
  IF NOT FOUND OR NOT (v_story.author_profile_id = auth.uid() OR katalist_priv.is_list_owner(v_story.list_id)) THEN
    RAISE EXCEPTION 'Only the poster can see who watched.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT v.profile_id, v.viewed_at FROM public.list_story_views v
     WHERE v.story_id = p_story_id AND v.profile_id <> v_story.author_profile_id
     ORDER BY v.viewed_at DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.list_story_viewers(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_story_viewers(uuid) TO authenticated;

-- Keeps every ended story in its List chat, once: one message from the poster carrying the
-- photo (same object) and a body with the caption or text and, for a poll, the result.
-- Only Lists the caller can see are handled. Returns how many stories were kept.
CREATE OR REPLACE FUNCTION public.finalize_list_stories(p_list_ids uuid[])
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_story   public.list_stories;
  v_total   int;
  v_lines   text[];
  v_body    text;
  v_message uuid;
  v_done    int := 0;
  i         int;
  v_count   int;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN 0;
  END IF;
  FOR v_story IN
    SELECT s.* FROM public.list_stories s
     WHERE s.list_id = ANY (COALESCE(p_list_ids, '{}'))
       AND s.finalized_at IS NULL AND s.deleted_at IS NULL AND s.expires_at <= now()
       AND katalist_priv.can_view_list(s.list_id)
     ORDER BY s.expires_at
     LIMIT 50
     FOR UPDATE SKIP LOCKED
  LOOP
    v_lines := ARRAY[]::text[];
    IF v_story.poll_question IS NOT NULL THEN
      SELECT count(*) INTO v_total FROM public.list_story_votes WHERE story_id = v_story.id;
      v_lines := v_lines || ('Poll: ' || v_story.poll_question);
      FOR i IN 1 .. cardinality(v_story.poll_options) LOOP
        SELECT count(*) INTO v_count FROM public.list_story_votes WHERE story_id = v_story.id AND option_index = i - 1;
        v_lines := v_lines || ('- ' || v_story.poll_options[i] || ': ' || v_count ||
          CASE WHEN v_count = 1 THEN ' vote' ELSE ' votes' END ||
          CASE WHEN v_total > 0 THEN ' (' || round(100.0 * v_count / v_total) || '%)' ELSE '' END);
      END LOOP;
    END IF;
    v_body := left(btrim(concat_ws(E'\n\n', NULLIF(btrim(v_story.body), ''),
                                   NULLIF(array_to_string(v_lines, E'\n'), ''))), 4000);
    IF v_body = '' AND v_story.photo_path IS NULL THEN
      UPDATE public.list_stories SET finalized_at = now() WHERE id = v_story.id;
      CONTINUE;
    END IF;
    INSERT INTO public.list_messages (list_id, author_profile_id, body, kind, attachment, meta)
    VALUES (
      v_story.list_id, v_story.author_profile_id, v_body, 'message',
      CASE WHEN v_story.photo_path IS NOT NULL THEN jsonb_build_object(
        'key', v_story.photo_path, 'name', 'Story photo', 'mime', v_story.photo_mime, 'size', v_story.photo_size) END,
      jsonb_build_object('type', 'story_result', 'story_id', v_story.id, 'story_kind', v_story.kind)
    )
    RETURNING id INTO v_message;
    UPDATE public.list_stories SET finalized_at = now(), result_message_id = v_message WHERE id = v_story.id;
    v_done := v_done + 1;
  END LOOP;
  RETURN v_done;
END;
$$;
REVOKE ALL ON FUNCTION public.finalize_list_stories(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.finalize_list_stories(uuid[]) TO authenticated;

-- The Stories strip and viewer in one read: live stories in [p_list_ids] that the caller can
-- see, oldest first per List, each with whether the caller has seen it, the caller's vote, the
-- vote counts per option, who voted what, the comment count and, for the poster, the view count.
-- Ended stories are kept in chat first.
CREATE OR REPLACE FUNCTION public.list_stories_feed(p_list_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  PERFORM public.finalize_list_stories(p_list_ids);
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
      'id', s.id, 'list_id', s.list_id, 'author_profile_id', s.author_profile_id, 'kind', s.kind,
      'body', s.body, 'background', s.background, 'photo_path', s.photo_path, 'photo_mime', s.photo_mime,
      'poll_question', s.poll_question, 'poll_options', to_jsonb(s.poll_options),
      'created_at', s.created_at, 'expires_at', s.expires_at,
      'seen', EXISTS (SELECT 1 FROM public.list_story_views v WHERE v.story_id = s.id AND v.profile_id = v_me),
      'view_count', CASE WHEN s.author_profile_id = v_me
        THEN (SELECT count(*) FROM public.list_story_views v WHERE v.story_id = s.id AND v.profile_id <> v_me) END,
      'votes', COALESCE((SELECT jsonb_agg(jsonb_build_object('profile_id', vt.profile_id, 'option', vt.option_index)
                                          ORDER BY vt.voted_at)
                           FROM public.list_story_votes vt WHERE vt.story_id = s.id), '[]'::jsonb),
      'comment_count', (SELECT count(*) FROM public.list_story_comments c WHERE c.story_id = s.id)
    ) ORDER BY s.list_id, s.created_at)
      FROM public.list_stories s
     WHERE s.list_id = ANY (COALESCE(p_list_ids, '{}'))
       AND s.deleted_at IS NULL AND s.expires_at > now()
       AND katalist_priv.can_view_list(s.list_id)
  ), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.list_stories_feed(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_stories_feed(uuid[]) TO authenticated;

DO $$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY['list_stories', 'list_story_votes', 'list_story_comments'] LOOP
      IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND tablename = t) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
      END IF;
    END LOOP;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
