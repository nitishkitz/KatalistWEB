-- QR sign-in for the web (user decision, 8 Dec 2026): the web sign-in page shows a
-- QR code, and the Katalist phone app, already signed in, scans it and approves.
--
-- Flow:
--   1. The web server route creates a request (qr_login_create) with the SHA-256 of
--      a browser-only secret. The QR carries only the request id.
--   2. The phone shows where the request came from (qr_login_peek) and, after the
--      person taps Sign in, approves it with its own session (qr_login_approve).
--   3. The browser polls with its secret (qr_login_claim). A matching, approved,
--      unexpired request is claimed exactly once and yields the approver's id; the
--      server route then issues a one-time sign-in link for that account.
--
-- Requests live 2 minutes. Ids alone cannot claim a sign-in: the secret never
-- leaves the browser, and its hash is compared in constant time by digest equality.

CREATE TABLE IF NOT EXISTS katalist_priv.qr_logins (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  secret_hash text NOT NULL,
  browser_label text NOT NULL DEFAULT 'a web browser',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '2 minutes',
  approved_by uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  approved_at timestamptz,
  claimed_at timestamptz
);
CREATE INDEX IF NOT EXISTS qr_logins_expires ON katalist_priv.qr_logins (expires_at);
REVOKE ALL ON katalist_priv.qr_logins FROM PUBLIC, anon, authenticated;
GRANT ALL ON katalist_priv.qr_logins TO service_role;

-- Server route only. Also clears requests that expired over an hour ago.
CREATE OR REPLACE FUNCTION public.qr_login_create(p_secret_hash text, p_browser_label text)
RETURNS TABLE (id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
BEGIN
  IF p_secret_hash IS NULL OR p_secret_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid request';
  END IF;
  DELETE FROM katalist_priv.qr_logins q WHERE q.expires_at < now() - interval '1 hour';
  RETURN QUERY
  INSERT INTO katalist_priv.qr_logins (secret_hash, browser_label)
  VALUES (p_secret_hash, left(COALESCE(NULLIF(btrim(p_browser_label), ''), 'a web browser'), 80))
  RETURNING qr_logins.id, qr_logins.expires_at;
END;
$$;

-- The phone reads where the request came from before asking the person to confirm.
CREATE OR REPLACE FUNCTION public.qr_login_peek(p_id uuid)
RETURNS TABLE (browser_label text, created_at timestamptz, expires_at timestamptz, status text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
  SELECT q.browser_label, q.created_at, q.expires_at,
         CASE
           WHEN q.claimed_at IS NOT NULL OR q.approved_at IS NOT NULL THEN 'used'
           WHEN q.expires_at <= now() THEN 'expired'
           ELSE 'waiting'
         END
    FROM katalist_priv.qr_logins q
   WHERE q.id = p_id AND auth.uid() IS NOT NULL;
$$;

-- The signed-in phone approves; only once, only before it expires.
CREATE OR REPLACE FUNCTION public.qr_login_approve(p_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE v_me uuid := auth.uid();
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'not authenticated' USING ERRCODE = '28000'; END IF;
  UPDATE katalist_priv.qr_logins q
     SET approved_by = v_me, approved_at = now()
   WHERE q.id = p_id AND q.approved_at IS NULL AND q.claimed_at IS NULL AND q.expires_at > now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'This code has expired. Refresh the page on the computer and scan again.'
      USING HINT = 'qr_expired';
  END IF;
  RETURN true;
END;
$$;

-- Server route only: the browser's poll. Returns the approver once; 'waiting',
-- 'expired' or 'unknown' otherwise. A wrong secret looks like an unknown request.
CREATE OR REPLACE FUNCTION public.qr_login_claim(p_id uuid, p_secret_hash text)
RETURNS TABLE (status text, profile_id uuid)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE q katalist_priv.qr_logins;
BEGIN
  SELECT * INTO q FROM katalist_priv.qr_logins r
   WHERE r.id = p_id AND r.secret_hash = p_secret_hash
   FOR UPDATE;
  IF NOT FOUND OR q.claimed_at IS NOT NULL THEN
    RETURN QUERY SELECT 'unknown'::text, NULL::uuid; RETURN;
  END IF;
  IF q.approved_at IS NULL THEN
    RETURN QUERY SELECT (CASE WHEN q.expires_at <= now() THEN 'expired' ELSE 'waiting' END)::text, NULL::uuid;
    RETURN;
  END IF;
  -- Approved: claim it now, even if the 2 minutes ran out while the browser was polling.
  UPDATE katalist_priv.qr_logins r SET claimed_at = now() WHERE r.id = q.id;
  RETURN QUERY SELECT 'approved'::text, q.approved_by;
END;
$$;

REVOKE ALL ON FUNCTION public.qr_login_create(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qr_login_claim(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.qr_login_peek(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.qr_login_approve(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.qr_login_create(text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.qr_login_claim(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.qr_login_peek(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.qr_login_approve(uuid) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
