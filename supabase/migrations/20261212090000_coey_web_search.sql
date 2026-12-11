-- Coey web search: a short-lived results cache and a per-user budget.
-- Service-role only. Stores a SHA-256 hash of the normalised query, never the query text,
-- and a one-way hash of the user id. Results are public search snippets (title, link, site).
-- Add-only and safe to re-run. The server falls back to in-memory limits when this is absent.

CREATE SCHEMA IF NOT EXISTS katalist_priv;

CREATE TABLE IF NOT EXISTS katalist_priv.coey_web_search_cache (
  query_hash text PRIMARY KEY CHECK (query_hash ~ '^[0-9a-f]{64}$'),
  results jsonb NOT NULL CHECK (jsonb_typeof(results) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS coey_web_search_cache_created_idx
  ON katalist_priv.coey_web_search_cache (created_at);

ALTER TABLE katalist_priv.coey_web_search_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE katalist_priv.coey_web_search_cache FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE katalist_priv.coey_web_search_cache TO service_role;

-- Budget table (already present where the Magic Box migration ran).
CREATE TABLE IF NOT EXISTS katalist_priv.magic_box_ai_rate_limits (
  bucket_hash text NOT NULL,
  window_kind text NOT NULL CHECK (window_kind IN ('minute', 'day')),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  hit_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_hash, window_kind)
);
ALTER TABLE katalist_priv.magic_box_ai_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE katalist_priv.magic_box_ai_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE katalist_priv.magic_box_ai_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.coey_web_search_cache_get(p_query_hash text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, katalist_priv
AS $$
  SELECT results
    FROM katalist_priv.coey_web_search_cache
   WHERE query_hash = p_query_hash
     AND created_at > now() - interval '6 hours';
$$;

CREATE OR REPLACE FUNCTION public.coey_web_search_cache_put(p_query_hash text, p_results jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, katalist_priv
AS $$
BEGIN
  IF p_query_hash !~ '^[0-9a-f]{64}$' OR jsonb_typeof(p_results) <> 'array'
     OR jsonb_array_length(p_results) > 6 OR length(p_results::text) > 20000 THEN
    RETURN;
  END IF;
  INSERT INTO katalist_priv.coey_web_search_cache (query_hash, results, created_at)
  VALUES (p_query_hash, p_results, now())
  ON CONFLICT (query_hash) DO UPDATE SET results = EXCLUDED.results, created_at = EXCLUDED.created_at;
  DELETE FROM katalist_priv.coey_web_search_cache WHERE created_at < now() - interval '6 hours';
END;
$$;

-- 10 searches a minute and 100 a day per person (separate from the Magic Box budgets).
CREATE OR REPLACE FUNCTION public.consume_coey_web_search_budget(p_user_id text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, katalist_priv, extensions
AS $$
DECLARE
  v_hash text;
  v_now timestamptz := now();
  v_minute katalist_priv.magic_box_ai_rate_limits;
  v_day katalist_priv.magic_box_ai_rate_limits;
BEGIN
  IF p_user_id IS NULL OR length(p_user_id) < 8 THEN
    RETURN false;
  END IF;

  v_hash := encode(extensions.digest(convert_to('web_search:' || p_user_id, 'UTF8'), 'sha256'), 'hex');

  INSERT INTO katalist_priv.magic_box_ai_rate_limits (bucket_hash, window_kind, window_started_at, hit_count)
  VALUES (v_hash, 'minute', v_now, 0), (v_hash, 'day', v_now, 0)
  ON CONFLICT (bucket_hash, window_kind) DO NOTHING;

  SELECT * INTO v_minute FROM katalist_priv.magic_box_ai_rate_limits
   WHERE bucket_hash = v_hash AND window_kind = 'minute' FOR UPDATE;
  SELECT * INTO v_day FROM katalist_priv.magic_box_ai_rate_limits
   WHERE bucket_hash = v_hash AND window_kind = 'day' FOR UPDATE;

  IF v_now - v_minute.window_started_at >= interval '1 minute' THEN
    UPDATE katalist_priv.magic_box_ai_rate_limits SET window_started_at = v_now, hit_count = 0
     WHERE bucket_hash = v_hash AND window_kind = 'minute';
    v_minute.hit_count := 0;
  END IF;
  IF v_now - v_day.window_started_at >= interval '1 day' THEN
    UPDATE katalist_priv.magic_box_ai_rate_limits SET window_started_at = v_now, hit_count = 0
     WHERE bucket_hash = v_hash AND window_kind = 'day';
    v_day.hit_count := 0;
  END IF;

  IF v_minute.hit_count >= 10 OR v_day.hit_count >= 100 THEN
    RETURN false;
  END IF;

  UPDATE katalist_priv.magic_box_ai_rate_limits SET hit_count = hit_count + 1
   WHERE bucket_hash = v_hash AND window_kind IN ('minute', 'day');
  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.coey_web_search_cache_get(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.coey_web_search_cache_put(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.consume_coey_web_search_budget(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.coey_web_search_cache_get(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.coey_web_search_cache_put(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.consume_coey_web_search_budget(text) TO service_role;
