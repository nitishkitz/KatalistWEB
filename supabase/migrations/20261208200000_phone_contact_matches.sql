-- Phone-contact discovery (user decision, 8 Dec 2026).
--
-- The phone app sends the numbers in its address book; this file matches them
-- against verified Katalist phone numbers. Only the matched profile ids are
-- kept, per person, so web and mobile show the same "From your contacts" list.
-- The numbers themselves are never stored.
--
-- Connecting is unchanged: a match only offers Connect. One person sends a
-- request and the other must Approve (send_contact_request /
-- respond_contact_request, 20261013120000_explicit_connections.sql).
--
-- Limits against number-guessing: at most 5,000 numbers per sync and 10 syncs
-- per person per day. Blocked pairs are never matched and never listed.

CREATE TABLE IF NOT EXISTS public.contact_matches (
  owner_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  matched_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_profile_id, profile_id)
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'contact_matches_not_self') THEN
    ALTER TABLE public.contact_matches ADD CONSTRAINT contact_matches_not_self CHECK (owner_profile_id <> profile_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.contact_syncs (
  owner_profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  synced_at timestamptz NOT NULL DEFAULT now(),
  contact_count integer NOT NULL DEFAULT 0,
  matched_count integer NOT NULL DEFAULT 0,
  day date NOT NULL DEFAULT current_date,
  day_syncs integer NOT NULL DEFAULT 0
);

ALTER TABLE public.contact_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.contact_syncs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contact_matches, public.contact_syncs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.contact_matches, public.contact_syncs TO authenticated;
GRANT ALL ON public.contact_matches, public.contact_syncs TO service_role;
DROP POLICY IF EXISTS "contact matches owner" ON public.contact_matches;
CREATE POLICY "contact matches owner" ON public.contact_matches
  FOR SELECT TO authenticated USING (owner_profile_id = auth.uid());
DROP POLICY IF EXISTS "contact syncs owner" ON public.contact_syncs;
CREATE POLICY "contact syncs owner" ON public.contact_syncs
  FOR SELECT TO authenticated USING (owner_profile_id = auth.uid());

-- Replaces the caller's matches with the people whose verified number is in
-- p_phones. Numbers are compared as digits; a 10-digit number also matches
-- +91 (the same rule as find_person_for_connect). Returns the match count.
CREATE OR REPLACE FUNCTION public.sync_phone_contacts(p_phones text[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_count integer;
  v_sync public.contact_syncs;
  v_total integer := COALESCE(cardinality(p_phones), 0);
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  IF v_total > 5000 THEN
    RAISE EXCEPTION 'Too many contacts at once.' USING HINT = 'contacts_too_many';
  END IF;

  -- One sync at a time per person; the daily count is read under the lock.
  PERFORM pg_advisory_xact_lock(hashtextextended('contact-sync:' || v_me::text, 0));
  SELECT * INTO v_sync FROM public.contact_syncs WHERE owner_profile_id = v_me;
  IF FOUND AND v_sync.day = current_date AND v_sync.day_syncs >= 10 THEN
    RAISE EXCEPTION 'Contacts were checked many times today. Try again tomorrow.' USING HINT = 'contacts_rate_limited';
  END IF;

  DELETE FROM public.contact_matches WHERE owner_profile_id = v_me;

  WITH typed AS (
    SELECT DISTINCT regexp_replace(n, '[^0-9]', '', 'g') AS d
      FROM unnest(COALESCE(p_phones, ARRAY[]::text[])) n
  ), digits AS (
    SELECT d FROM typed WHERE length(d) BETWEEN 8 AND 15
    UNION SELECT '91' || d FROM typed WHERE length(d) = 10
  ), hits AS (
    SELECT DISTINCT p.id
      FROM public.profiles p
      JOIN digits ON digits.d = regexp_replace(p.phone_e164, '[^0-9]', '', 'g')
     WHERE p.phone_e164 IS NOT NULL
       AND p.id <> v_me
       AND NOT katalist_priv.is_blocked_between(v_me, p.id)
  )
  INSERT INTO public.contact_matches (owner_profile_id, profile_id)
  SELECT v_me, id FROM hits
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;

  INSERT INTO public.contact_syncs AS s (owner_profile_id, synced_at, contact_count, matched_count, day, day_syncs)
  VALUES (v_me, now(), v_total, v_count, current_date, 1)
  ON CONFLICT (owner_profile_id) DO UPDATE
    SET synced_at = now(),
        contact_count = EXCLUDED.contact_count,
        matched_count = EXCLUDED.matched_count,
        day_syncs = CASE WHEN s.day = current_date THEN s.day_syncs + 1 ELSE 1 END,
        day = current_date;
  RETURN v_count;
END;
$$;

-- The caller's matches with the connect state, newest first. Web and mobile both
-- read this. Blocked pairs drop out even if they were matched before the block.
CREATE OR REPLACE FUNCTION public.list_contact_matches()
RETURNS TABLE (profile_id uuid, display_name text, avatar_url text, state text, request_id uuid, matched_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
  SELECT p.id,
         COALESCE(NULLIF(btrim(p.display_name), ''), 'Katalist member'),
         p.avatar_url,
         CASE
           WHEN katalist_priv.are_connected(auth.uid(), p.id) THEN 'connected'
           WHEN r.status = 'pending' AND r.requester_profile_id = auth.uid() THEN 'pending_out'
           WHEN r.status = 'pending' THEN 'pending_in'
           ELSE 'none'
         END,
         CASE WHEN r.status = 'pending' THEN r.id END,
         m.matched_at
    FROM public.contact_matches m
    JOIN public.profiles p ON p.id = m.profile_id
    LEFT JOIN public.contact_requests r
      ON least(r.requester_profile_id, r.addressee_profile_id) = least(auth.uid(), p.id)
     AND greatest(r.requester_profile_id, r.addressee_profile_id) = greatest(auth.uid(), p.id)
   WHERE m.owner_profile_id = auth.uid()
     AND NOT katalist_priv.is_blocked_between(auth.uid(), p.id)
   ORDER BY m.matched_at DESC, 2;
$$;

REVOKE ALL ON FUNCTION public.sync_phone_contacts(text[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_contact_matches() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_phone_contacts(text[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.list_contact_matches() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
