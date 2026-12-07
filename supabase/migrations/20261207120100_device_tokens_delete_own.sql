-- Signing out removes this device's push token (review 7 Dec 2026, drift D3).
-- device_tokens had read/insert/update policies but no DELETE policy, so the
-- apps' sign-out delete silently removed nothing and pushes kept arriving.
GRANT DELETE ON public.device_tokens TO authenticated;
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'device_tokens' AND policyname = 'own device tokens delete'
  ) THEN
    CREATE POLICY "own device tokens delete" ON public.device_tokens
      FOR DELETE TO authenticated USING (profile_id = auth.uid());
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
