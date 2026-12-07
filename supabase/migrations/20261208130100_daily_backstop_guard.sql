-- Checkpoint fix after B4 (8 Dec 2026): the daily Vercel backstop must not send briefs where the
-- hourly morning-brief job runs.
--
-- Why: /api/jobs/daily-maintenance (vercel.json, 14:00 UTC) calls run_daily_maintenance(), which
-- briefs every holder at once, whatever their working days. On a Sunday that is a "Morning!" brief
-- at 19:30 in India, and because can_send uses a 20-hour window it also blocks the next morning's
-- brief. Where pg_cron runs katalist-morning-briefs (20261208130000_coey_trust.sql), that job
-- already briefs each person at the start of their own working day, so the backstop does nothing.
-- Without pg_cron (the local test harness, or an environment where the hourly job was never
-- scheduled) the backstop keeps its full run (BRIEF-001 to BRIEF-007, JOB-007).
--
-- This is the second 8 Dec definition of run_daily_maintenance: an accepted exception to the
-- one-definition rule. Signature, return type and grants are unchanged. Safe to run more than once.

CREATE OR REPLACE FUNCTION public.run_daily_maintenance()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'katalist_priv'
AS $$
DECLARE
  v_hourly boolean := false;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('katalist-daily-maintenance', 0));
  -- Same test as the scheduling block in 20261208130000_coey_trust.sql: the hourly job exists only
  -- where the pg_cron extension is installed. Dynamic SQL keeps this function valid without the
  -- cron schema, and any lookup failure falls back to the full run.
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    BEGIN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM cron.job WHERE jobname = $1 AND active)'
         INTO v_hourly USING 'katalist-morning-briefs';
    EXCEPTION WHEN others THEN
      v_hourly := false;
    END;
  END IF;
  IF v_hourly THEN
    RETURN 0;
  END IF;
  RETURN katalist_priv.daily_maintenance_core(NULL);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.run_daily_maintenance() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_daily_maintenance() TO service_role;

NOTIFY pgrst, 'reload schema';
