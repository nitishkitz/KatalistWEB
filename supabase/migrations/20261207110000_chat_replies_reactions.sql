-- Chat replies and quick reactions (mobile review 7 Dec 2026, finding 31).
--
-- 1. list_messages.reply_to_message_id: a message may quote an earlier message in the same List.
--    ON DELETE SET NULL keeps the reply when the original is hard-deleted; a soft-deleted original
--    (deleted_at) stays referenced and the client shows "Message deleted".
-- 2. list_message_reactions: one reaction per person per message (as in WhatsApp). list_id is
--    copied from the message by a trigger, so RLS and realtime filters can use it and clients cannot
--    spoof it.
--
-- Idempotent and safe to re-run. Uses katalist_priv.can_view_list(uuid), which exists on UAT and in
-- the migration history. The web UI ignores both columns and shows plain messages.

ALTER TABLE public.list_messages
  ADD COLUMN IF NOT EXISTS reply_to_message_id uuid NULL
  REFERENCES public.list_messages(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS list_messages_reply_to_idx
  ON public.list_messages (reply_to_message_id)
  WHERE reply_to_message_id IS NOT NULL;

-- A reply must quote a message from the same List.
CREATE OR REPLACE FUNCTION katalist_priv.check_list_message_reply()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  IF NEW.reply_to_message_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF NEW.reply_to_message_id = NEW.id THEN
    RAISE EXCEPTION 'a message cannot reply to itself' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.list_messages m
    WHERE m.id = NEW.reply_to_message_id AND m.list_id = NEW.list_id
  ) THEN
    RAISE EXCEPTION 'a reply must quote a message in the same List' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_list_messages_reply_same_list ON public.list_messages;
CREATE TRIGGER trg_list_messages_reply_same_list
  BEFORE INSERT OR UPDATE OF reply_to_message_id ON public.list_messages
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.check_list_message_reply();

CREATE TABLE IF NOT EXISTS public.list_message_reactions (
  message_id uuid NOT NULL REFERENCES public.list_messages(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  list_id uuid NOT NULL REFERENCES public.lists(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (char_length(emoji) BETWEEN 1 AND 16),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, profile_id)
);

CREATE INDEX IF NOT EXISTS list_message_reactions_list_idx
  ON public.list_message_reactions (list_id, message_id);

-- list_id always comes from the message, never from the client.
CREATE OR REPLACE FUNCTION katalist_priv.set_list_message_reaction_list()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_list uuid;
BEGIN
  SELECT m.list_id INTO v_list
  FROM public.list_messages m
  WHERE m.id = NEW.message_id AND m.deleted_at IS NULL;
  IF v_list IS NULL THEN
    RAISE EXCEPTION 'cannot react to a missing or deleted message' USING ERRCODE = '23503';
  END IF;
  NEW.list_id := v_list;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_list_message_reactions_list ON public.list_message_reactions;
CREATE TRIGGER trg_list_message_reactions_list
  BEFORE INSERT OR UPDATE ON public.list_message_reactions
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.set_list_message_reaction_list();

ALTER TABLE public.list_message_reactions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "reactions visible to list viewers" ON public.list_message_reactions;
CREATE POLICY "reactions visible to list viewers" ON public.list_message_reactions
  FOR SELECT TO authenticated
  USING (katalist_priv.can_view_list(list_id));

DROP POLICY IF EXISTS "reactions added by list viewers" ON public.list_message_reactions;
CREATE POLICY "reactions added by list viewers" ON public.list_message_reactions
  FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid() AND katalist_priv.can_view_list(list_id));

DROP POLICY IF EXISTS "reactions changed by their author" ON public.list_message_reactions;
CREATE POLICY "reactions changed by their author" ON public.list_message_reactions
  FOR UPDATE TO authenticated
  USING (profile_id = auth.uid())
  WITH CHECK (profile_id = auth.uid() AND katalist_priv.can_view_list(list_id));

DROP POLICY IF EXISTS "reactions removed by their author" ON public.list_message_reactions;
CREATE POLICY "reactions removed by their author" ON public.list_message_reactions
  FOR DELETE TO authenticated
  USING (profile_id = auth.uid());

REVOKE ALL ON public.list_message_reactions FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.list_message_reactions TO authenticated;

-- Realtime: the app subscribes only to published tables.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'list_message_reactions'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.list_message_reactions;
  END IF;
END
$$;
