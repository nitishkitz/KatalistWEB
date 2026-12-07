-- 8 Dec 2026, B10.3: the final privilege sweep (SEC-002). This file must stay the last of the 8 Dec
-- files, so that it sees every function the earlier ones created.
--
-- Why: Supabase's default grants give PUBLIC and anon EXECUTE on every new function. Each 8 Dec file
-- revokes them on its own functions, but a function created later by a hand-written migration can miss
-- the revoke. This repeats the loop of 20261013230000_narrow_anon_execute.sql (anon and PUBLIC keep
-- nothing; signed-in users and the server keep exactly what they can do today) over everything that
-- exists now, including the functions added since October (clear_personal_court_placement,
-- check_list_message_reply, set_list_message_reaction_list, and the 8 Dec ones).
--
-- Then it restates, explicitly, what must not be lost:
--   * the user RPCs of this batch stay executable by signed-in users and the server;
--   * the storage-policy helpers stay executable by signed-in users (a policy runs as the caller, so
--     without the grant every file read fails);
--   * the job and server-only functions stay executable by the server only, never by signed-in users.
-- Every statement skips a function that does not exist yet (to_regprocedure), so the file is safe on a
-- database that lags behind. Safe to run more than once.

DO $$
DECLARE fn regprocedure;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname IN ('public', 'katalist_priv') AND p.prokind IN ('f', 'p')
       AND has_function_privilege('anon', p.oid, 'EXECUTE')
  LOOP
    -- Keep exactly what signed-in users and the server can do today, explicitly,
    -- so removing the PUBLIC grant cannot take it away from them.
    IF has_function_privilege('authenticated', fn, 'EXECUTE') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', fn); END IF;
    IF has_function_privilege('service_role', fn, 'EXECUTE') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn); END IF;
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', fn);
  END LOOP;
END $$;

-- Functions created later by migrations start without anon execute.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;
ALTER DEFAULT PRIVILEGES IN SCHEMA katalist_priv REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon;

-- User RPCs and storage-policy helpers of the 8 Dec batch: signed-in users and the server.
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.post_list_system_event(uuid, text)',
    'public.nudge_thing_v2(uuid, public.nudge_reason, text)',
    'public.nudge_thing(uuid, public.nudge_reason, text)',
    'public.list_nudgeable_things()',
    'public.set_my_court_lane(uuid, public.pace)',
    'public.coey_promise(uuid, timestamptz)',
    'public.reopen_thing(uuid)',
    'public.set_personal_pace(uuid, public.pace)',
    'public.set_work_status(uuid, public.work_status)',
    'public.sort_thing(uuid)',
    'public.cancel_thing(uuid, text)',
    'public.set_owner_importance(uuid, public.importance)',
    'public.set_due(uuid, timestamptz, boolean)',
    'public.set_list_cover(uuid, text)',
    'public.create_list(text, public.context_kind, text, text)',
    'katalist_priv.storage_list_of(text)',
    'katalist_priv.storage_segments(text)',
    'katalist_priv.can_write_list(uuid)',
    'katalist_priv.note_file_path_ok(text)',
    'katalist_priv.verified_identity_of(uuid)'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
    END IF;
  END LOOP;
END $$;

-- Jobs and server-only functions: the server only. Signed-in users never run them.
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.run_daily_maintenance()',
    'public.run_morning_briefs()',
    'public.deliver_queued_nudges()',
    'public.run_nudge_escalation()',
    'public.coey_apply_followups(uuid, date, jsonb, integer)',
    'public.list_team_directory()',
    'public.issue_bridge_grant(uuid)',
    'public.assign_outside_katalist(uuid, text, text, text)'
  ] LOOP
    IF to_regprocedure(f) IS NOT NULL THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
