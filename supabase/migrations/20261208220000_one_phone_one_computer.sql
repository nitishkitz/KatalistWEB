-- One phone and one computer per account (user decision, 8 Dec 2026).
--
-- Each account may be signed in on at most one phone and one computer at a time.
-- The newest sign-in of each kind wins: signing in on a new phone signs the older
-- phone out, and linking a new computer by QR code signs the older computer out.
--
-- Both clients call keep_one_phone_one_computer() after a sign-in and at launch.
-- Only sessions of the same kind that were created BEFORE the calling session are
-- removed, so an older session can never sign out a newer one, and repeated calls
-- are harmless. The older count-based enforce_device_limit() stays as it was
-- (GUARD-034, GUARD-035) for clients that have not been updated.
--
-- The kind comes from the session's user agent: the phone app (Dart, "Katalist")
-- and mobile browsers count as a phone; everything else counts as a computer.
-- Tests: DEV-LIMIT-001 to DEV-LIMIT-004 (tests/unit/backend/one-phone-one-computer.test.mjs).

CREATE OR REPLACE FUNCTION katalist_priv.session_kind(p_user_agent text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'pg_catalog'
AS $$
  SELECT CASE
    WHEN COALESCE(p_user_agent, '') ~* '(^Dart/|Katalist|Android|iPhone|iPad|iPod|Mobile)' THEN 'phone'
    ELSE 'computer'
  END
$$;

REVOKE ALL ON FUNCTION katalist_priv.session_kind(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION katalist_priv.session_kind(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.keep_one_phone_one_computer()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv', 'auth'
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_current uuid := NULLIF(auth.jwt() ->> 'session_id', '')::uuid;
  v_created timestamptz;
  v_kind    text;
  v_removed uuid[];
BEGIN
  IF v_user_id IS NULL OR v_current IS NULL THEN
    RETURN 0;
  END IF;

  SELECT s.created_at, katalist_priv.session_kind(s.user_agent)
    INTO v_created, v_kind
    FROM auth.sessions AS s
   WHERE s.id = v_current AND s.user_id = v_user_id;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  WITH doomed AS (
    DELETE FROM auth.sessions AS s
     WHERE s.user_id = v_user_id
       AND s.id <> v_current
       AND katalist_priv.session_kind(s.user_agent) = v_kind
       AND (COALESCE(s.created_at, '-infinity'::timestamptz), s.id)
           < (COALESCE(v_created, '-infinity'::timestamptz), v_current)
    RETURNING s.id
  )
  SELECT COALESCE(array_agg(id), '{}') INTO v_removed FROM doomed;

  DELETE FROM auth.refresh_tokens AS rt
   WHERE rt.session_id = ANY (v_removed)
     AND rt.user_id = v_user_id::text;

  RETURN COALESCE(array_length(v_removed, 1), 0);
END;
$$;

REVOKE ALL ON FUNCTION public.keep_one_phone_one_computer() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.keep_one_phone_one_computer() TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
