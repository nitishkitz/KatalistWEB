# Pending Supabase migrations

**Last updated:** 7 December 2026, from the code review follow-up.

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
