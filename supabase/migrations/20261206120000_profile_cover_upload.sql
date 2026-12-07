-- Profile cover upload (mobile review 6 Dec 2026, finding #9).
-- A photo the person uploads, shown instead of the preset cover theme when set.
-- Storage follows the avatars bucket: public read, and each person writes only
-- inside their own folder (<auth.uid()>/...). 2 MB limit, images only.
-- Applied to UAT with `supabase db query --linked --file` (the migration ledger
-- on UAT is unreliable; see project notes), so no schema_migrations row exists.

-- No BEGIN or COMMIT here: a migration must not open or commit its own transaction (BUILD-009).

-- 1. The cover photo URL (public, cache-busted). Editable by the owner through
--    the existing "profiles update own" RLS policy.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS cover_url text;

-- 2. The bucket.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('profile-covers', 'profile-covers', true, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = true,
      file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- 3. Object policies.
DROP POLICY IF EXISTS "profile covers public read" ON storage.objects;
CREATE POLICY "profile covers public read"
  ON storage.objects FOR SELECT TO public
  USING (bucket_id = 'profile-covers');

DROP POLICY IF EXISTS "profile covers own insert" ON storage.objects;
CREATE POLICY "profile covers own insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'profile-covers' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "profile covers own update" ON storage.objects;
CREATE POLICY "profile covers own update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'profile-covers' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'profile-covers' AND (storage.foldername(name))[1] = auth.uid()::text);

DROP POLICY IF EXISTS "profile covers own delete" ON storage.objects;
CREATE POLICY "profile covers own delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'profile-covers' AND (storage.foldername(name))[1] = auth.uid()::text);

NOTIFY pgrst, 'reload schema';
