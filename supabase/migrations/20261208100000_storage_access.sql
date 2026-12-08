-- Storage and file access (batch B1, 8 Dec 2026).
--
-- Why: the 8 Dec test programme found that files from other Lists could be read and written
-- (STOR-001/002/004/005/006, MEM-016, RLS-140/142/143/145), that message and Files rows could
-- point at another List's objects (UPL-CHAT-018/019, UPL-HUB-009), that buckets had no server
-- limits (UPL-ALL-001/003/004, UPL-LCOV-003, UPL-NOTE-012/013, UPL-THING-002), that covers did not
-- have to exist or belong to the List (UPL-LCOV-009/010), that zero-byte note files were accepted
-- (UPL-NOTE-004), that view-only members could post and react (CHAT-029, RLS-103), and that
-- clients could write `kind = 'system'` rows themselves (CHAT-033, RLS-102).
--
-- Decisions: T-1 (bucket-note-files has no UPDATE policy), T-3 (system events go through
-- post_list_system_event). See docs/testing/DECISIONS-2026-12-08.md.
--
-- Every statement is re-runnable.

-- ============ (a) Buckets with server limits ============
-- avatars and profile-covers are public (their URLs are shown to everyone). design-covers was
-- created private in 20261009110000 and stays private.

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types) VALUES
  ('avatars',           'avatars',           true,   5242880, ARRAY['image/png','image/jpeg','image/webp','image/gif']),
  ('profile-covers',    'profile-covers',    true,   2097152, ARRAY['image/jpeg','image/png','image/webp']),
  ('list-covers',       'list-covers',       false,  5242880, ARRAY['image/png','image/jpeg','image/webp']),
  ('design-covers',     'design-covers',     false,  5242880, ARRAY['image/png','image/jpeg','image/webp']),
  ('list-chat',         'list-chat',         false, 52428800, NULL),
  ('hub-files',         'hub-files',         false, 52428800, NULL),
  ('thing-attachments', 'thing-attachments', false, 20971520, NULL),
  ('bucket-note-files', 'bucket-note-files', false, 209715200, NULL)
ON CONFLICT (id) DO UPDATE
  SET public = EXCLUDED.public,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ============ (b) Helpers ============

-- '<list uuid>/<segment>[/<segment>...]'. No '.' or '..' segment, no backslash, no control
-- character, no empty segment. A file name that merely contains two dots (for example
-- 'report..pdf') is allowed: only a whole segment of '.' or '..' can climb out of a folder.
CREATE OR REPLACE FUNCTION katalist_priv.storage_list_of(_name text)
RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
  SELECT CASE
    WHEN _name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(/[^/\\[:cntrl:]]+)+$'
         AND _name !~ '(^|/)\.{1,2}(/|$)'
    THEN substr(_name, 1, 36)::uuid
  END
$$;

CREATE OR REPLACE FUNCTION katalist_priv.storage_segments(_name text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog' AS $$
  SELECT COALESCE(array_length(string_to_array(_name, '/'), 1), 0)
$$;

-- Owner, or a collaborator member. View-only members can read but not write.
-- DM and group members are inserted with the 'collaborator' role (get_or_create_dm and
-- create_group, 20260930110000_team_hub_mode_split.sql), so no extension is needed for them.
CREATE OR REPLACE FUNCTION katalist_priv.can_write_list(_list_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
  SELECT _list_id IS NOT NULL AND (
    katalist_priv.is_list_owner(_list_id)
    OR katalist_priv.is_list_member(_list_id, ARRAY['collaborator']::public.list_role[]))
$$;

REVOKE ALL ON FUNCTION katalist_priv.storage_list_of(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION katalist_priv.storage_segments(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION katalist_priv.can_write_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION katalist_priv.storage_list_of(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION katalist_priv.storage_segments(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION katalist_priv.can_write_list(uuid) TO authenticated, service_role;

-- ============ (c) Drop the old policies for four buckets ============
-- The exact names vary, so they are dropped by definition. Policies created further down in this
-- file mention the same bucket names, so a second run drops and recreates them too.

DO $$ DECLARE p record; BEGIN
  FOR p IN SELECT policyname FROM pg_policies
           WHERE schemaname = 'storage' AND tablename = 'objects'
             AND (COALESCE(qual, '') || ' ' || COALESCE(with_check, '')) ~ '''(list-covers|list-chat|hub-files|bucket-note-files)'''
  LOOP EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', p.policyname); END LOOP;
END $$;

-- ============ (d) New storage policies ============

-- list-covers: '<list>/<file>'. Readable by List viewers; only the List owner writes.
DROP POLICY IF EXISTS "kt list covers read" ON storage.objects;
CREATE POLICY "kt list covers read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'list-covers' AND katalist_priv.can_view_list(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt list covers insert" ON storage.objects;
CREATE POLICY "kt list covers insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'list-covers' AND owner = auth.uid() AND katalist_priv.storage_segments(name) = 2
              AND katalist_priv.is_list_owner(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt list covers update" ON storage.objects;
CREATE POLICY "kt list covers update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'list-covers' AND katalist_priv.is_list_owner(katalist_priv.storage_list_of(name)))
  WITH CHECK (bucket_id = 'list-covers' AND katalist_priv.is_list_owner(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt list covers delete" ON storage.objects;
CREATE POLICY "kt list covers delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'list-covers' AND katalist_priv.is_list_owner(katalist_priv.storage_list_of(name)));

-- list-chat: '<list>/<author>/<file>'. Viewers read; writers upload only under their own id.
DROP POLICY IF EXISTS "kt list chat read" ON storage.objects;
CREATE POLICY "kt list chat read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'list-chat' AND katalist_priv.can_view_list(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt list chat insert" ON storage.objects;
CREATE POLICY "kt list chat insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'list-chat' AND owner = auth.uid() AND katalist_priv.storage_segments(name) = 3
              AND split_part(name, '/', 2) = auth.uid()::text
              AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt list chat update" ON storage.objects;
CREATE POLICY "kt list chat update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'list-chat' AND owner = auth.uid() AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)))
  WITH CHECK (bucket_id = 'list-chat' AND owner = auth.uid() AND split_part(name, '/', 2) = auth.uid()::text
              AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt list chat delete" ON storage.objects;
CREATE POLICY "kt list chat delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'list-chat' AND owner = auth.uid() AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)));

-- hub-files: '<list>/<file>'. Viewers read; writers write.
DROP POLICY IF EXISTS "kt hub files read" ON storage.objects;
CREATE POLICY "kt hub files read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'hub-files' AND katalist_priv.can_view_list(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt hub files insert" ON storage.objects;
CREATE POLICY "kt hub files insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'hub-files' AND owner = auth.uid() AND katalist_priv.storage_segments(name) = 2
              AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt hub files update" ON storage.objects;
-- Replace: only the uploader, while they can still write to the List (XC-STO-001).
-- Delete: any List writer, matching the hub_files table, so a deleted row leaves no orphaned blob (RLS-150).
CREATE POLICY "kt hub files update" ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'hub-files' AND owner = auth.uid() AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)))
  WITH CHECK (bucket_id = 'hub-files' AND owner = auth.uid() AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)));
DROP POLICY IF EXISTS "kt hub files delete" ON storage.objects;
CREATE POLICY "kt hub files delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'hub-files' AND katalist_priv.can_write_list(katalist_priv.storage_list_of(name)));

-- bucket-note-files: '<owner>/<note>/<file>'. There is no UPDATE policy (decision T-1, RLS-147).
-- A note that exists must belong to the caller; a note id that does not exist yet is allowed,
-- because the file is uploaded before its attachment row is written.
CREATE OR REPLACE FUNCTION katalist_priv.note_file_path_ok(_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
  SELECT auth.uid() IS NOT NULL
     AND katalist_priv.storage_segments(_name) = 3
     AND _name !~ '(^|/)\.{1,2}(/|$)'
     AND _name !~ '[\\[:cntrl:]]'
     AND split_part(_name, '/', 1) = auth.uid()::text
     AND split_part(_name, '/', 2) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND split_part(_name, '/', 3) <> ''
     AND NOT EXISTS (SELECT 1 FROM public.bucket_notes n
                     WHERE n.id = split_part(_name, '/', 2)::uuid AND n.author_profile_id <> auth.uid())
$$;
REVOKE ALL ON FUNCTION katalist_priv.note_file_path_ok(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION katalist_priv.note_file_path_ok(text) TO authenticated, service_role;

DROP POLICY IF EXISTS "kt note files read" ON storage.objects;
CREATE POLICY "kt note files read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'bucket-note-files' AND katalist_priv.note_file_path_ok(name));
DROP POLICY IF EXISTS "kt note files insert" ON storage.objects;
CREATE POLICY "kt note files insert" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'bucket-note-files' AND owner = auth.uid() AND katalist_priv.note_file_path_ok(name));
DROP POLICY IF EXISTS "kt note files delete" ON storage.objects;
CREATE POLICY "kt note files delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'bucket-note-files' AND katalist_priv.note_file_path_ok(name));

-- ============ (e) Note attachment rows ============
-- UPL-NOTE-004: no zero-byte files. UPL-NOTE-013: the row's path must sit under its own note
-- (<owner>/<note>/<file>), not just under the owner's folder. Both are NOT VALID so that rows
-- written before this change are left alone; every new or updated row is checked.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bucket_note_attachments_positive_size') THEN
    ALTER TABLE public.bucket_note_attachments ADD CONSTRAINT bucket_note_attachments_positive_size CHECK (byte_size > 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bucket_note_attachments_note_path') THEN
    ALTER TABLE public.bucket_note_attachments ADD CONSTRAINT bucket_note_attachments_note_path
      CHECK (storage_path ~ ('^' || owner_profile_id::text || '/' || note_id::text || '/[^/\\[:cntrl:]]+$')
             AND storage_path !~ '(^|/)\.{1,2}(/|$)') NOT VALID;
  END IF;
END $$;

-- ============ (f) Chat message attachment key and Hub row path ============

CREATE OR REPLACE FUNCTION katalist_priv.check_list_message_attachment()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
DECLARE v_key text := NEW.attachment ->> 'key';
BEGIN
  IF NEW.attachment IS NULL OR v_key IS NULL THEN RETURN NEW; END IF;
  IF v_key ~ '(^|/)\.{1,2}(/|$)'
     OR v_key !~ ('^' || NEW.list_id::text || '/' || NEW.author_profile_id::text || '/[^/\\[:cntrl:]]+$') THEN
    RAISE EXCEPTION 'This file does not belong to this conversation.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION katalist_priv.check_list_message_attachment() FROM PUBLIC, anon;
DROP TRIGGER IF EXISTS trg_list_messages_attachment_key ON public.list_messages;
CREATE TRIGGER trg_list_messages_attachment_key BEFORE INSERT OR UPDATE OF attachment ON public.list_messages
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.check_list_message_attachment();

CREATE OR REPLACE FUNCTION katalist_priv.check_hub_file_path()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
BEGIN
  -- Folders are left to the table check hub_files_folder_no_path (HUB-030).
  IF NEW.storage_path IS NULL OR NEW.is_folder THEN RETURN NEW; END IF;
  IF NEW.storage_path ~ '(^|/)\.{1,2}(/|$)'
     OR NEW.storage_path !~ ('^' || NEW.list_id::text || '/[^/\\[:cntrl:]]+$') THEN
    RAISE EXCEPTION 'This file does not belong to this List.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION katalist_priv.check_hub_file_path() FROM PUBLIC, anon;
DROP TRIGGER IF EXISTS trg_hub_files_path ON public.hub_files;
CREATE TRIGGER trg_hub_files_path BEFORE INSERT OR UPDATE OF storage_path, list_id ON public.hub_files
  FOR EACH ROW EXECUTE FUNCTION katalist_priv.check_hub_file_path();

-- ============ (g) Chat posting rules ============

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'list_messages_kind_allowed') THEN
    ALTER TABLE public.list_messages ADD CONSTRAINT list_messages_kind_allowed CHECK (kind IN ('message', 'system')) NOT VALID;
  END IF;
END $$;

-- Only owners and collaborators post, and only as ordinary messages. System lines go through
-- post_list_system_event below.
DROP POLICY IF EXISTS "list messages written by List viewers" ON public.list_messages;
DROP POLICY IF EXISTS "list messages written by List writers" ON public.list_messages;
CREATE POLICY "list messages written by List writers" ON public.list_messages FOR INSERT TO authenticated
  WITH CHECK (author_profile_id = auth.uid() AND kind = 'message' AND katalist_priv.can_write_list(list_id));

-- Authors may edit only the text. Pins go through pin_list_message (SECURITY DEFINER). On 8 Dec
-- no client updated any other column of list_messages. reply_to_message_id stays updatable
-- because trg_list_messages_reply_same_list checks every update of it (catalogue05-direct,
-- "an update is checked too"); the trigger keeps a reply inside its own List.
REVOKE UPDATE ON public.list_messages FROM authenticated;
GRANT UPDATE (body, reply_to_message_id) ON public.list_messages TO authenticated;

CREATE OR REPLACE FUNCTION public.post_list_system_event(p_list_id uuid, p_body text)
RETURNS public.list_messages LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv' AS $$
DECLARE v_row public.list_messages; v_body text := btrim(COALESCE(p_body, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'not authenticated'; END IF;
  IF NOT katalist_priv.can_view_list(p_list_id) THEN RAISE EXCEPTION 'List not found'; END IF;
  IF length(v_body) = 0 OR length(v_body) > 200 THEN RAISE EXCEPTION 'invalid event'; END IF;
  INSERT INTO public.list_messages (list_id, author_profile_id, body, kind)
  VALUES (p_list_id, auth.uid(), v_body, 'system') RETURNING * INTO v_row;
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION public.post_list_system_event(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_list_system_event(uuid, text) TO authenticated, service_role;

-- Reactions: view-only members can read but not react (CHAT-029, RLS-103).
DROP POLICY IF EXISTS "reactions added by list viewers" ON public.list_message_reactions;
DROP POLICY IF EXISTS "reactions added by list writers" ON public.list_message_reactions;
CREATE POLICY "reactions added by list writers" ON public.list_message_reactions
  FOR INSERT TO authenticated
  WITH CHECK (profile_id = auth.uid() AND katalist_priv.can_write_list(list_id));

-- ============ (h) A cover must exist and belong to the List (UPL-LCOV-009/010) ============
-- Copied from 20260916140000_set_list_cover.sql; only the checks after "not authenticated" are new.

CREATE OR REPLACE FUNCTION public.set_list_cover(p_list_id uuid, p_cover_storage_path text)
RETURNS public.lists
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $function$
DECLARE
  v_me   uuid := auth.uid();
  v_list public.lists;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;

  IF NOT katalist_priv.is_list_owner(p_list_id) THEN RAISE EXCEPTION 'List not found'; END IF;
  IF NULLIF(btrim(COALESCE(p_cover_storage_path, '')), '') IS NOT NULL THEN
    IF katalist_priv.storage_list_of(btrim(p_cover_storage_path)) IS DISTINCT FROM p_list_id THEN
      RAISE EXCEPTION 'List not found';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'list-covers' AND o.name = btrim(p_cover_storage_path)) THEN
      RAISE EXCEPTION 'The cover image was not uploaded.' USING ERRCODE = 'P0002', HINT = 'cover_missing';
    END IF;
  END IF;

  UPDATE public.lists
     SET cover_storage_path = NULLIF(btrim(COALESCE(p_cover_storage_path, '')), '')
   WHERE id = p_list_id
     AND owner_profile_id = v_me
  RETURNING * INTO v_list;

  IF v_list.id IS NULL THEN
    RAISE EXCEPTION 'List not found';
  END IF;

  RETURN v_list;
END;
$function$;

REVOKE ALL ON FUNCTION public.set_list_cover(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_list_cover(uuid, text) TO authenticated, service_role;

-- create_list: copied from 20260916130000_list_cover_and_description.sql. A cover path that is
-- given must point at an uploaded object. (lists_cover_private_path still refuses any path that
-- is not '<new list id>/<file>', so in practice covers are attached afterwards with set_list_cover.)
CREATE OR REPLACE FUNCTION public.create_list(
  p_name text,
  p_context public.context_kind DEFAULT NULL::public.context_kind,
  p_description text DEFAULT NULL,
  p_cover_storage_path text DEFAULT NULL
)
RETURNS public.lists
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $function$
DECLARE
  v_list public.lists;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'not authenticated';
  END IF;
  IF p_name IS NULL OR length(btrim(p_name)) = 0 THEN
    RAISE EXCEPTION 'a List needs a name';
  END IF;

  IF NULLIF(btrim(COALESCE(p_cover_storage_path, '')), '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'list-covers' AND o.name = btrim(p_cover_storage_path)) THEN
    RAISE EXCEPTION 'The cover image was not uploaded.' USING ERRCODE = 'P0002', HINT = 'cover_missing';
  END IF;

  INSERT INTO public.lists (name, owner_profile_id, context, description, cover_storage_path)
  VALUES (
    btrim(p_name),
    auth.uid(),
    COALESCE(p_context, katalist_priv.active_context()),
    NULLIF(btrim(COALESCE(p_description, '')), ''),
    NULLIF(btrim(COALESCE(p_cover_storage_path, '')), '')
  )
  RETURNING * INTO v_list;

  RETURN v_list;
END;
$function$;

REVOKE ALL ON FUNCTION public.create_list(text, public.context_kind, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_list(text, public.context_kind, text, text) TO authenticated, service_role;

-- ============ (i) A note cannot be moved into a Bucket the author does not own (NOTE-012) ============
-- The INSERT policy ("bucket_notes insert own", 20260918160000) requires the Bucket to belong to
-- the author; the UPDATE policy did not check the new bucket_id.

DROP POLICY IF EXISTS "bucket_notes update own" ON public.bucket_notes;
CREATE POLICY "bucket_notes update own" ON public.bucket_notes
  FOR UPDATE TO authenticated
  USING (author_profile_id = auth.uid())
  WITH CHECK (
    author_profile_id = auth.uid()
    AND EXISTS (SELECT 1 FROM public.buckets b WHERE b.id = bucket_id AND b.owner_profile_id = auth.uid())
  );

NOTIFY pgrst, 'reload schema';
