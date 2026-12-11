# Pending Supabase migrations

**Last updated:** 8 December 2026, with the security and Coey batch added below.

This ledger tracks migrations that exist in the repository but have not been applied everywhere. The Supabase migration history (`supabase migration list`) is unreliable for this project because local and remote history diverged. Apply files one at a time and record each result here.

## Status

All ten files are now on UAT (`Katalist_uat`, `jrdsmmiggezrhiakncwc`). #4 to #6 were applied earlier; the other seven were applied on 7 December one at a time with `supabase db query --linked --file`, then checked with a read-only catalog query and an anonymous API call (permission denied, not "function not found"). Production still needs its own approval.

| # | File | Purpose | UAT status | Production |
|---|---|---|---|---|
| 1 | `20261016120000_coey_conversation_drafts.sql` | Durable Coey discussions. Its code is still off behind `KATALIST_COEY_CONVERSATION_ENABLED` and `KATALIST_COEY_RETENTION_READY`. | Applied (7 Dec) | Not applied |
| 2 | `20261021120000_catchup_personal_dues.sql` | Catch Up lists my own due or overdue Things. | Applied (7 Dec), then replaced by #9 | Not applied |
| 3 | `20261205120000_profile_tour_state.sql` | Product tour state. The web falls back to localStorage. | Applied (7 Dec) | Not applied |
| 4 | `20261206120000_profile_cover_upload.sql` | Profile cover photos. | Applied manually (6 Dec) | Not applied |
| 5 | `20261207100000_comment_notification_preview.sql` | Comment notification `comment_id` and preview in `payload`. | Applied manually (7 Dec) | Not applied |
| 6 | `20261207110000_chat_replies_reactions.sql` | Chat replies (`reply_to_message_id`) and `list_message_reactions`. | Applied manually (7 Dec) | Not applied |
| 7 | `20261207120000_catch_and_start.sql` | Atomic Catch and start, with the owner's importance as the default pace. | Applied (7 Dec) | Not applied |
| 8 | `20261207120100_device_tokens_delete_own.sql` | Lets sign-out remove the device's push token. | Applied (7 Dec) | Not applied |
| 9 | `20261207120200_catchup_date_only_dues.sql` | A date-only due is not overdue during its own day. Replaces `list_catchup_moments`, so it requires #2. | Applied (7 Dec) | Not applied |
| 10 | `20261207120300_list_read_state.sql` | Server-side List and chat read state. | Applied (7 Dec) | Not applied |

## Apply order

Apply in the numbered order above. Two dependencies matter:
- **#9 after #2:** #9 redefines the function that #2 creates. Applying #9 alone also works, because it contains the complete function.
- **#1 and #2 sort earlier than the December files:** their timestamps are older, but they were written later. They do not depend on the December files, so applying them in table order is safe.

## Client tolerance

Both apps keep working before these migrations are applied:

| Migration | Behaviour before it is applied |
|---|---|
| `catch_and_start` | Web, the server Coey agent and mobile fall back to `catch_thing` then `set_work_status` when the function is missing (PGRST202 or 42883). |
| `list_read_state` | Clients keep their device-local read state. |
| `device_tokens` delete policy | The sign-out delete removes nothing (today's behaviour) and never blocks sign-out. |
| Date-only dues | Until #9 is applied, Catch Up keeps calling a date-only due "overdue" all day. |

## How to apply (when approved)

The steps below run against UAT only. Production needs a separate approval.

```sh
# Check what exists first (read-only)
supabase db query --linked "select proname from pg_proc where proname in ('catch_and_start','mark_list_read','my_list_read_state')"

# Apply one file
supabase db query --linked --file supabase/migrations/20261207120000_catch_and_start.sql
```

Afterwards, run the database tests locally. They replay every migration into PGlite:

```sh
node --experimental-strip-types --experimental-test-module-mocks --experimental-loader ./scripts/alias-loader.mjs --test tests/unit/review-2d-sql.test.mjs
```

## 8 Dec 2026 security and Coey batch

All nine files were applied to UAT (`jrdsmmiggezrhiakncwc`) on 8 Dec 2026, in order, with no error, and the read-only checks passed. None is applied to production. They were written and replayed only in the local PGlite harness. Apply each file with `supabase db query --linked --file <path>`, one at a time, in the order below, after approval, and **never** with `supabase db push` (the local and remote history diverged, so `db push` fails). Run the "Check after" query for a file before moving to the next one, and record the result in the table at the top of this runbook. Production needs its own approval.

The nine files in the table below are the 8 Dec files, listed in filename order. `20261208190000_final_acl_sweep.sql` is always last. Six older files were made re-runnable on 8 Dec (section B6.11 of the plan and decision T-17). They change no behaviour; they only let a database that already has them take them again without an error. They are listed after the main table.

| # | File | What it changes | UAT status | Production | Check after (read-only) |
|---|---|---|---|---|---|
| 1 | `20261208100000_storage_access.sql` | Bucket size and type limits. Storage policies that tie List files to List membership. Path checks on chat attachments and Hub files. Chat posting limited to writers. `post_list_system_event`. Cover checks on `set_list_cover` and `create_list`. | Applied 8 Dec 2026 (checks passed) | Not applied | `SELECT count(*) FROM storage.buckets WHERE file_size_limit IS NOT NULL` is at least 8 and includes `avatars`, `profile-covers`, `list-covers`, `design-covers`, `list-chat`, `hub-files`, `thing-attachments` and `bucket-note-files`. `SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'kt %'` lists the new policies. |
| 2 | `20261208110000_identity_membership.sql` | Profile identity guard (phone and email only through sign-in). Sign-up no longer lets a number from user metadata displace another profile. `add_list_member` needs a connection. A List's kind cannot change. | Applied 8 Dec 2026 (checks passed) | Not applied | `SELECT tgname FROM pg_trigger WHERE tgname = 'trg_profiles_identity_guard'` returns one row. |
| 3 | `20261208115900_activity_event_reopened.sql` | Adds the `reopened` activity event. Must be applied on its own, before file 4. | Applied 8 Dec 2026 (checks passed) | Not applied | `SELECT enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'activity_event' AND enumlabel = 'reopened'` returns one row. |
| 4 | `20261208120000_permissions_and_nudges.sql` | Null-safe permission checks in seven RPCs. A working Reopen. Directory and identity privacy. Deleted comment text is blanked. `nudge_thing_v2`, `nudge_queue` and the delivery job (one manual nudge per Thing per day, a second queued). | Applied 8 Dec 2026 (checks passed) | Not applied | `SELECT jobname FROM cron.job` includes `katalist-queued-nudges` (only where pg_cron is installed). `SELECT to_regclass('public.nudge_queue')` is not null. |
| 5 | `20261208130000_coey_trust.sql` | Quiet hours use the holder's time zone with a safe fallback. Morning briefs run hourly in each person's morning. Follow-up budget counts pushes only. Schedules visible only to sender and holder. | Applied 8 Dec 2026 (checks passed) | Not applied | `SELECT jobname FROM cron.job` includes `katalist-morning-briefs`. `SELECT policyname FROM pg_policies WHERE tablename = 'thing_schedules'` includes `schedules for sender and holder`. |
| 6 | `20261208130100_daily_backstop_guard.sql` | The daily 14:00 UTC run does nothing while the `katalist-morning-briefs` job is active, so it no longer sends evening briefs. Apply after file 5. | Applied 8 Dec 2026 (checks passed) | Not applied | Run only on a database where pg_cron is installed: `SELECT public.run_daily_maintenance()` as the service role returns 0 while `katalist-morning-briefs` is scheduled. |
| 7 | `20261208140000_coey_decisions.sql` | A holder cannot lower a sender-Urgent Thing to Next or Later (`promise_instead`). `coey_promise` refuses a blocked or with-sender Thing. The Bridge RPCs are closed to signed-in users and active bridge grants are revoked. | Applied 8 Dec 2026 (checks passed) | Not applied | `SELECT has_function_privilege('authenticated', 'public.issue_bridge_grant(uuid)', 'EXECUTE')` returns false. |
| 8 | `20261208150000_sender_relays_and_doorman.sql` | Sender relay notifications and Doorman candidates. | Applied 8 Dec 2026 (checks passed) | Not applied | Confirm in the catalog that the file’s new functions and triggers exist (`pg_proc`, `pg_trigger`). |
| 9 | `20261208190000_final_acl_sweep.sql` | Always last. Revokes PUBLIC and anon execute on every function and re-grants the intended roles. | Applied 8 Dec 2026 (checks passed) | Not applied | List the functions that `anon` can still execute (`SELECT routine_schema, routine_name FROM information_schema.routine_privileges WHERE grantee = 'anon' AND routine_schema IN ('public', 'katalist_priv')`). Only functions that are meant to be public may appear; compare with the exception list in the file. |
| 10 | `20261212090000_coey_web_search.sql` | Coey web search: a 6-hour results cache (query hash only, never the query text) and a per-person budget of 10 searches a minute and 100 a day. Service role only; it revokes PUBLIC, anon and authenticated itself, so it may run after file 9. The server works without it (in-memory limits). | Applied 12 Dec 2026 (checks passed) | Not applied | `SELECT has_function_privilege('authenticated', 'public.consume_coey_web_search_budget(text)', 'EXECUTE')` returns false, and `SELECT to_regclass('katalist_priv.coey_web_search_cache')` is not null. |

### Older files made re-runnable on 8 Dec (B6.11 and T-17)

These six files predate the batch. Apply one only if the database does not have it yet. Each is applied on its own with `supabase db query --linked --file <path>`, after approval, and never with `supabase db push`. Applying one again on a database that already has it is safe and changes nothing.

| File | What the 8 Dec edit changes | UAT check (read-only) |
|---|---|---|
| `20261013120000_explicit_connections.sql` | The `DROP TABLE` of the old connections table sits in a `DO` block, so a second run does not fail. | `SELECT to_regclass('katalist_priv.team_connections')` is not null. |
| `20261014120000_personal_court_placement.sql` | Checks `pg_publication_tables` before `ALTER PUBLICATION`, so a second run does not fail. | `SELECT to_regclass('public.thing_court_placement')` is not null. |
| `20261014140000_thing_description.sql` | `ADD COLUMN IF NOT EXISTS` and `CREATE OR REPLACE FUNCTION` for the description columns and `set_thing_description`. | `SELECT column_name FROM information_schema.columns WHERE table_name = 'things' AND column_name = 'description_document'` returns one row. |
| `20261014160000_thing_reference_numbers.sql` | `IF NOT EXISTS` on the sequence, column, constraints and trigger function; the trigger is dropped before it is created. | `SELECT count(*) FROM pg_constraint WHERE conname IN ('things_reference_number_unique', 'things_reference_number_positive')` returns 2. |
| `20261016120000_coey_conversation_drafts.sql` | Policies are dropped before they are created and the index uses `IF NOT EXISTS`. | `SELECT policyname FROM pg_policies WHERE tablename = 'coey_conversations'` lists four policies. |
| `20261206120000_profile_cover_upload.sql` | The `BEGIN` and `COMMIT` lines are gone, so the file runs through `db query --linked --file`. | `SELECT id FROM storage.buckets WHERE id = 'profile-covers'` returns one row. |

Rollback is by a new forward migration, not by editing an applied file. If any step fails, stop and report the error text instead of retrying with a changed file.
