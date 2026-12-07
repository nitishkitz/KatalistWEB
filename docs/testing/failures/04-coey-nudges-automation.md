# Failing tests: 04 Coey, nudges and automation

Run on 7 Dec 2026, branch `test/full-coverage-20261207`. Each test asserts the intended behaviour in
`../catalogue/04-coey-nudges-automation.md`. Each row below is a product gap, not a test bug. Test bugs
found while writing were fixed in the test. Line numbers refer to the current working trees. B-xx refers
to the "Suspected bugs" list in the catalogue.

Commands used:

- Web unit and backend SQL: `TZ=Asia/Kolkata node --experimental-strip-types --experimental-test-module-mocks --experimental-loader ./scripts/alias-loader.mjs --test <file>`.
- Web e2e: `KATALIST_E2E_PORT=4185 KATALIST_E2E_SERVER_TIMEOUT_MS=300000 VITE_KATALIST_DEMO_MODE=true VITE_SUPABASE_URL=http://127.0.0.1:9 VITE_SUPABASE_PUBLISHABLE_KEY=e2e-fixture-key VITE_SUPABASE_PROJECT_ID=e2e-fixture npx playwright test tests/e2e/preview/coey-nudges-catalogue04.spec.ts --project=preview-desktop`.
- Mobile: `flutter test <file>` from `katalist_mobile/`.

Results:

- Web unit and backend SQL: 24 files, 276 tests, 226 pass, 50 fail (second pass, 7 Dec 2026).
- Web e2e: 4 tests, 3 pass, 1 fails (the spec now clears the tour and Morning Brief with `xc-helpers.ts` and guards every test against hosted Supabase requests).
- Mobile widget: 6 files, 55 tests, 32 pass, 23 fail. `flutter analyze integration_test/coey_nudges_test.dart` reports no issues (not run on a device).

No spec needed the real backend. Every Playwright run used the fixture Supabase variables above.

## Failing tests: web unit

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| ACT-020 | tests/unit/assistant-actions-catalogue04.test.mjs : "ACT-020: a comment confirmed again on another server instance is not inserted twice" | A second module instance (another server) inserts the same comment again. | server/lib/assistant-actions.ts:417-439 (in-memory idempotency), :489 (no `already_applied` rule for comments) (B-16) |
| ACT-028 | tests/unit/assistant-actions-catalogue04.test.mjs : "ACT-028: promise_date on an uncaught Thing catches then promises; if the promise fails the Thing is not left caught" | `catch_thing` is committed and not undone when `coey_promise` fails. | server/lib/assistant-actions.ts:476-483 (B-15) |
| ACT-031 | tests/unit/assistant-actions-catalogue04.test.mjs : "ACT-031: a viewer with no actor row is refused before any comment is written" | A confirm token is issued and the comment insert runs with `author_actor_id` null. | server/lib/assistant-actions.ts:278-282, :489 (`evaluation.myActorId!`) (B-16) |
| COEY-059 | tests/unit/assistant-answer-catalogue04.test.mjs : "COEY-059: Coey answer groups never use the word 'Overdue' (D18)" | `buildAnswerGroups` returns a group titled "Overdue". | server/lib/assistant.ts:665, :668; also server/lib/assistant-fast-answer.ts:140 and server/lib/coey/agent/tools.ts:640 |
| PRIV-006 | tests/unit/assistant-answer-catalogue04.test.mjs : "PRIV-006: asking who is overloaded never reports another person's workload" | The data-only answer cites a `workload` source with per-person counts. | server/lib/assistant.ts:472, :809, :932-936 |
| THOUGHT-007 | tests/unit/assistant-routes-catalogue04.test.mjs : "THOUGHT-007: invalid JSON gets 400 and an oversized body gets 413 from prepare-thought and reference-images, without raw error text" | Both routes return 502, and prepare-thought returns the raw error message. | src/routes/api/coey/prepare-thought.ts:40-45; src/routes/api/coey/reference-images.ts:27-35 (B-13) |
| THOUGHT-015 | tests/unit/assistant-routes-catalogue04.test.mjs : "THOUGHT-015: the 91st interpret in a minute answers 429 'Slow down a moment and try again.' with a retry-after header" | The 429 has no `retry-after` header. | src/routes/api/coey/interpret.ts:16-18 (B-13) |
| THOUGHT-022 | tests/unit/assistant-routes-catalogue04.test.mjs : "THOUGHT-022: saving a state over 64,000 characters or a negative revision answers 400, not 502" | `invalid_conversation` is returned as 502. | src/routes/api/coey/conversation.ts:61-70 (B-13) |
| VOICE-016 | tests/unit/assistant-voice-limit-catalogue04.test.mjs : "VOICE-016: a user who already made 20 typed asks this minute is refused a spoken turn" | The spoken turn runs; the shared `query:<user>` limit is not checked. | server/lib/assistant-voice-bridge.ts:248-262 (`runTurnFor`) (B-11) |
| VOICE-016 | tests/unit/assistant-voice-limit-catalogue04.test.mjs : "VOICE-016: more than 20 spoken turns in a minute are limited like typed Ask" | All spoken turns run; none is limited. | server/lib/assistant-voice-bridge.ts:248-262 (B-11) |
| JOB-008 | tests/unit/jobs-catalogue04.test.mjs : "JOB-008: a run_daily_maintenance error returns 500 without exposing the database message" | The 500 body contains the database error message. | src/routes/api/jobs/daily-maintenance.ts:28 |
| JOB-024 | tests/unit/jobs-catalogue04.test.mjs : "JOB-024: daily-maintenance and escalate-nudges compare the cron secret in constant time, like coey-followups" | Both routes compare the secret with `===`. | src/routes/api/jobs/daily-maintenance.ts:20-21; src/routes/api/jobs/escalate-nudges.ts:16-17 (B-42) |
| JOB-010 | tests/unit/jobs-catalogue04.test.mjs : "JOB-010: notifications that were not delivered (no tokens, delivery off, failed send) stay unpushed for a retry" | `pushed_at` is set on every swept row, including rows that were never delivered. | src/routes/api/jobs/escalate-nudges.ts:55-72 (B-03) |
| JOB-013 | tests/unit/jobs-catalogue04.test.mjs : "JOB-013: sweep pushes open real web routes: auto_nudge_stale opens /nudges and the others open the Court at /" | Non-nudge pushes carry `url: "/court"`, which is not a web route. | src/routes/api/jobs/escalate-nudges.ts:59 (B-04) |
| BRIEF-004 | tests/unit/jobs-catalogue04.test.mjs : "BRIEF-004: the single daily-maintenance run falls outside the default 21:00–08:00 quiet window for users in America/New_York and Asia/Kolkata" | 03:15 UTC is 22:15 in America/New_York, inside the default quiet window, so that user never gets a brief. | vercel.json (03:15 UTC cron); supabase/migrations/20260916160000_nudge_escalation.sql:270-271 (B-06) |
| STRM-011 | tests/unit/magic-box-catalogue04.test.mjs : "STRM-011: a long agent turn that keeps sending events is not cut off by the timeout (idle, not absolute)" | A turn that keeps streaming is aborted by the absolute 30 s timeout. | src/features/court/assistant/use-coey-turn.ts:24, :95, :161 (B-07) |
| QUIET-010 | tests/unit/morning-brief-presence-catalogue04.test.mjs : "QUIET-010: while a Quiet user's presence is still loading at 07:00, the brief does not auto-open" | The brief is claimed and opened before presence has loaded. | src/features/me/use-coey-presence.ts:31; src/features/catchup/use-morning-brief.ts:403 (B-21) |
| FEED-010 | tests/unit/notification-model-catalogue04.test.mjs : "FEED-010: chat notifications at 23:00 and 00:00 IST on consecutive local days form two day groups" | Both rows share one group, because grouping uses the UTC date. | src/features/notifications/notification-model.ts:34 (B-29) |
| FEED-010 | tests/unit/notification-model-catalogue04.test.mjs : "FEED-010: chat notifications at 01:30 and 07:30 IST on the same local day form one group" | The rows split into two groups across the UTC date boundary. | src/features/notifications/notification-model.ts:34 (B-29) |
| FEED-012 | tests/unit/notification-model-catalogue04.test.mjs : "FEED-012: a coey_nudge on an active Thing the viewer holds needs attention" | `coey_nudge` is not treated as needing attention. | src/features/notifications/notification-model.ts:53 (B-30) |
| NUDGE-043 | tests/unit/nudge-route-catalogue04.test.mjs : "NUDGE-043: /api/assistant/nudge is rate limited per user like the other assistant routes" | No 429 is ever returned. | src/routes/api/assistant/nudge.ts:12-86 (no `checkRateLimit`) (B-08) |
| NUDGE-021 | tests/unit/nudge-route-catalogue04.test.mjs : "NUDGE-021: 'How nudges work' does not promise the retired automatic-nudge rules (D19)" | The dialog copy still promises automatic nudges every 24 hours, a quiet-hours pause and reactivation. | src/routes/nudges.tsx:515-527 (B-09) |
| NUDGE-040 | tests/unit/push-routes-catalogue04.test.mjs : "NUDGE-040: an owner who calls /api/nudges/notify with no nudge just recorded sends no push" | The push is sent without a matching `nudges` row. | src/routes/api/nudges/notify.ts:38-76 (B-02) |
| NUDGE-041 | tests/unit/push-routes-catalogue04.test.mjs : "NUDGE-041: a nudge push opens a real web route for the Court (/), not /court" | The push payload carries `url: "/court"`. | src/routes/api/nudges/notify.ts:74 (B-04) |
| COEY-038 | tests/unit/coey-ui-catalogue04.test.mjs : "COEY-038: tapping a scope chip re-asks with scopeChoice; the place stays pinned for follow-ups until the context changes" | After a Work to Home switch, the re-ask still sends the pinned `listId`. | src/features/court/MagicBoxAssistant.tsx:248-258 (the ask effect runs first) and :428-430 (the pin is cleared in a later effect) |
| ACT-032 | tests/unit/coey-ui-catalogue04.test.mjs : "ACT-032: a preview error shows its message, or 'That action could not be prepared.' when there is none" | A preview error with no message reads "That action could not be completed." | src/features/court/AssistantActionCard.tsx:36 (`readJson` falls back to the confirm text), used by the preview at :97 |
| ACT-035 | tests/unit/coey-ui-catalogue04.test.mjs : "ACT-035: a confirm that applied something invalidates the court, thing and notifications queries" | `notifications` is not invalidated after a confirm. | src/features/court/AssistantActionCard.tsx:122-126 (the key list has no "notifications") |
| PRIV-004 | tests/unit/coey-misc-catalogue04.test.mjs : "PRIV-004: an agent draft that compares people or reports response times is never shown" | A draft saying "Ravi usually responds slower than Avani." is shown. The rule exists only in the prompt. | server/lib/coey/agent/agent.ts:238-255 (`problems()` has no comparison or response-time gate); prompt rule at :80 |
| INBOX-002 | tests/unit/coey-inbox-catalogue04-ui.test.mjs : "INBOX-002: the row hides at once when a person is picked, before the server answers" | The web row stays on screen until `coey_resolve_holder` returns and the Court refetches. | src/features/court/coey/CoeyInbox.tsx:35-46 (no optimistic hide) |
| NUDGE-037 | tests/unit/nudges-misc-catalogue04.test.mjs : "NUDGE-037 (web): a notify call that cannot reach the network is swallowed: the nudge resolves and no unhandled rejection escapes" | A network failure of `/api/nudges/notify` escapes as an unhandled rejection ("Failed to fetch"). | src/features/things/rpc.ts:340-350 (`void authedFetch(...)` has no `.catch`; the try/catch only covers synchronous errors) |
| QUIET-011 | tests/unit/nudges-misc-catalogue04.test.mjs : "QUIET-011 (web): with no profile time zone, the Morning Brief day uses the same fallback zone as Coey calendars, whatever the browser zone" | The brief falls back to the browser zone (America/New_York in the test); Coey calendars fall back to Asia/Kolkata. | src/features/catchup/morning-brief-schedule.ts:20-25 against src/domain/coey/calendar.ts:31 (B-18) |
| QUIET-007 | tests/unit/coey-followups-quiet-catalogue04.test.mjs : "QUIET-007 (web): the coey-followups tick holds a due follow-up for a holder inside their quiet hours, even inside working time" | The quiet holder's batch is sent to `coey_apply_followups`; the tick never reads `notification_prefs`. | src/routes/api/jobs/coey-followups.ts:52-75; src/domain/coey/followup.ts:73-92 (working windows only) (B-09) |
| FEED-018 | tests/unit/notifications-ui-catalogue04.test.mjs : "FEED-018: a contact request notification offers a way to open Team, not only Mark read" | The row offers only "Mark read". | src/features/notifications/NotificationPanel.tsx:140-150 (no action for `contact_request` kinds) |
| HUB-013 | tests/unit/hub-workspace-catalogue04.test.mjs : "HUB-013: a new message from someone else that arrives while the conversation is open and visible is marked read (B-36)" | The new message leaves the open conversation unread. | src/features/hub/components/ConversationWorkspace.tsx:67-75 (B-36) |
| HUB-024 | tests/unit/hub-workspace-catalogue04.test.mjs : "HUB-024: a failed file search shows an error, not 'No matching files.', and leaves no unhandled rejection (B-38)" | The search failure escapes as an unhandled rejection and the panel reads "No matching files." | src/features/hub/components/ConversationWorkspace.tsx:148-154 (B-38) |
| HUB-027 | tests/unit/hub-files-catalogue04.test.mjs : "HUB-027: deleting a folder hides its children from the folder and from search (B-39)" | A file inside the deleted folder is still found by search. | src/features/hub/use-hub-files.ts:203-214, :88-101 (B-39) |
| HUB-028 | tests/unit/hub-files-catalogue04.test.mjs : "HUB-028: a failed files read shows an error, not 'This folder is empty' (B-40)" | A load failure reads "This folder is empty" and no alert is shown. | src/features/hub/use-hub-files.ts:216-225 (B-40) |
| HUB-021 | tests/unit/hub-ui-catalogue04.test.mjs : "HUB-021: the New group and rail pickers offer only connected people, never the viewer or a stranger (B-37)" | New group and the rail offer a person who is not connected and the viewer. | src/features/hub/components/HubSidebar.tsx:162-165; src/features/hub/components/NewGroupDialog.tsx:33-37 (B-37) |
| HUB-034 | tests/unit/hub-ui-catalogue04.test.mjs : "HUB-034: the /auth route keeps the invite token so the invite link can be redeemed (B-41)" | `/auth` drops `invite` from the search, so nothing can redeem the link. | src/routes/auth.tsx:32-34 (B-41) |

## Failing tests: backend SQL (PGlite harness)

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| QUIET-003 | tests/unit/backend/coey-automation-catalogue04.test.mjs : "QUIET-003: an invalid profile time zone does not make in_quiet_hours raise" | `in_quiet_hours` raises "time zone ... not recognized". | supabase/migrations/20260916160000_nudge_escalation.sql:133-134 (B-17) |
| QUIET-003 | tests/unit/backend/coey-automation-catalogue04.test.mjs : "QUIET-003: one profile with an invalid time zone does not fail run_daily_maintenance for everyone" | The whole `run_daily_maintenance` call fails, so no user gets a brief. | supabase/migrations/20260916160000_nudge_escalation.sql:133-134, :262-279 (B-17) |
| QUIET-005 | tests/unit/backend/coey-automation-catalogue04.test.mjs : "QUIET-005: quiet hours outside 0–23 are rejected" | `notification_prefs` accepts out-of-range hours. | supabase/migrations/20260916160000_nudge_escalation.sql:63-67 (no CHECK) (B-17) |
| BRIEF-007 | tests/unit/backend/coey-automation-catalogue04.test.mjs : "BRIEF-007: run_daily_maintenance takes a lock or relies on a per-day unique key, so two concurrent runs cannot double-insert" | The function definition has no advisory lock, and no per-day unique index exists. | supabase/migrations/20260916160000_nudge_escalation.sql:262-279 (B-20) |
| FEED-032 | tests/unit/backend/coey-hub-catalogue04.test.mjs : "FEED-032: a system message (for example 'started a call') creates no chat notification" | A system message creates one `list_message` notification. | supabase/migrations/20261006150000_mention_notifications.sql:146-189 (no `kind` filter) (B-33) |
| FEED-032 | tests/unit/backend/coey-hub-catalogue04.test.mjs : "FEED-032: a DM notification is not titled with the recipient's own name" | The title reads "New message in Bala Hub", the recipient's own name. | supabase/migrations/20261006150000_mention_notifications.sql:146-189 (title from `lists.name`) (B-33) |
| NUDGE-008 | tests/unit/backend/nudge-catalogue04.test.mjs : "NUDGE-008: two nudge_thing calls racing for one Thing serialise on a row lock" | The `nudge_thing` definition has no `FOR UPDATE` or advisory lock. | supabase/migrations/20260820133000_create_thing_waiting_owner_nudge.sql:128-139 (B-19) |
| NUDGE-009 | tests/unit/backend/nudge-catalogue04.test.mjs : "NUDGE-009: a holder who disconnected from the owner cannot be nudged (D10)" | The nudge is recorded and notified. | supabase/migrations/20260820133000_create_thing_waiting_owner_nudge.sql:90-145 (no connection check) (B-05) |
| NUDGE-009 | tests/unit/backend/nudge-catalogue04.test.mjs : "NUDGE-009: a holder who blocked the owner cannot be nudged (D10)" | The nudge is recorded and notified. | supabase/migrations/20260820133000_create_thing_waiting_owner_nudge.sql:90-145 (no block check) (B-05) |
| QUIET-007 | tests/unit/backend/escalation-catalogue04.test.mjs : "QUIET-007: a follow-up due inside the holder's quiet hours (but inside working time) is held, not delivered" | `coey_apply_followups` delivers the follow-up while `in_quiet_hours` is true for the holder. | supabase/migrations/20261013190000_coey_rereview_fixes.sql:120-200 (no quiet-hours check) (B-09) |
| HUB-021 | tests/unit/backend/hub-ui-catalogue04-sql.test.mjs : "HUB-021: choosing only yourself (or nobody valid) does not create a one-person group (B-37)" | `create_group` returns a group with no other member. | supabase/migrations/20260930110000_team_hub_mode_split.sql:121-165 (B-37) |

## Failing tests: web e2e

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| NUDGE-021 | tests/e2e/preview/coey-nudges-catalogue04.spec.ts : "NUDGE-021: How nudges work does not promise the retired automatic-nudge rules (D19)" | The dialog shows the 24-hour, quiet-hours and reactivation copy. | src/routes/nudges.tsx:515-527 (B-09) |

## Failing tests: mobile widget

| ID | Test file : test name | What fails | Likely cause file:line |
|---|---|---|---|
| COEY-050 | katalist_mobile/test/features/coey/coey_catalogue04_test.dart : "COEY-050: a partial facts read tells the user some data was outside the result limit" | No notice is shown when the facts read was partial. | katalist_mobile/lib/features/coey/widgets/coey_turn_view.dart:132-160 |
| STRM-025 | katalist_mobile/test/features/coey/coey_catalogue04_test.dart : "STRM-025: auto-scroll stops once the user scrolls up more than 48 px" | The view keeps scrolling to the bottom after the user scrolls up. | katalist_mobile/lib/features/coey/coey_screen.dart:168-171 |
| RES-012 | katalist_mobile/test/features/coey/coey_catalogue04_test.dart : "RES-012: a date-only due is not \"past its date\" during its own day" | A date-only due reads as past from noon on the due day. | katalist_mobile/lib/features/coey/widgets/coey_results.dart:261-262; katalist_mobile/lib/features/coey/data/coey_answer.dart:90-118 (B-22) |
| THOUGHT-025 | katalist_mobile/test/features/coey/coey_catalogue04_test.dart : THOUGHT-025 | `/coey/d/<unknown id>` opens a blank discussion that reuses the id. | katalist_mobile/lib/features/coey/coey_screen.dart:126-145 (B-25) |
| THOUGHT-028 | katalist_mobile/test/features/coey/coey_catalogue04_test.dart : THOUGHT-028 | A failed turn with streamed text is saved and reopened as a normal answer. | katalist_mobile/lib/features/coey/data/coey_conversation.dart:371-381 (B-26) |
| NUDGE-034 | katalist_mobile/test/features/coey/coey_catalogue04_test.dart : NUDGE-034 | The planner preselects more than 20 Things, which the server rejects. | katalist_mobile/lib/features/coey/widgets/coey_nudge_planner.dart:63-68 (B-14) |
| NUDGE-024 | katalist_mobile/test/features/court/nudges_catalogue04_test.dart : NUDGE-024 (two tests) | The cooldown is hard-coded at 120 minutes and nudges are not filtered by sender. | katalist_mobile/lib/features/court/data/nudges_data.dart:44, :59-70 (B-23) |
| NUDGE-019 | katalist_mobile/test/features/court/nudges_catalogue04_test.dart : NUDGE-019 | Rows do not leave cooldown on screen until something else rebuilds. | katalist_mobile/lib/features/court/data/nudges_data.dart:166-171 (B-23) |
| FEED-004 | katalist_mobile/test/features/notifications/notifications_catalogue04_test.dart : FEED-004 (two tests) | Unread indicators count only the latest 40 rows. | katalist_mobile/lib/features/notifications/screens/notifications_screen.dart:133; katalist_mobile/lib/features/court/data/court_data.dart:136-138 (B-27) |
| FEED-008 | katalist_mobile/test/features/notifications/notifications_catalogue04_test.dart : "FEED-008: a failure part-way offers Retry, which marks the rest" | Marking a group read sends one RPC per row, and a failure part-way leaves the group partly read. | katalist_mobile/lib/features/notifications/screens/notifications_screen.dart:49-61 (B-28) |
| FEED-010 | katalist_mobile/test/features/notifications/notifications_catalogue04_test.dart : FEED-010 | Day groups use the UTC date. The result depends on the machine time zone; it fails in IST. | katalist_mobile/lib/features/notifications/model/notification_model.dart:42-43 (B-29) |
| FEED-012 | katalist_mobile/test/features/notifications/notifications_catalogue04_test.dart : FEED-012 (two tests) | `coey_nudge` is not treated as needing attention or actionable. | katalist_mobile/lib/features/notifications/model/notification_model.dart:138, :305-311 (B-30) |
| FEED-027 | katalist_mobile/test/features/notifications/notifications_catalogue04_test.dart : FEED-027 | A DM or group arrival toast routes to `/lists/<id>` instead of `/team/c/<id>`. | katalist_mobile/lib/features/notifications/push/notification_arrivals.dart:115-117 (B-32) |
| FEED-034 | katalist_mobile/test/features/notifications/notifications_catalogue04_test.dart : FEED-034 | Rows lose `payload` after Mark read, so comment previews vanish. | katalist_mobile/lib/data/state/resources.dart:258-270 (B-34) |
| BRIEF-027 | katalist_mobile/test/features/notifications/brief_catalogue04_test.dart : "BRIEF-027: a ghost breakthrough may surface a Thing from the other context" | The context filter also drops ghost breakthroughs from the other context. | katalist_mobile/lib/features/notifications/data/brief_data.dart:44-47 |
| BRIEF-038 | katalist_mobile/test/features/notifications/brief_catalogue04_test.dart : BRIEF-038 | Moment cards use the device time zone, not the profile zone. | katalist_mobile/lib/features/notifications/screens/brief_moment_screen.dart:466, :495 (B-24) |
| BRIEF-033 | katalist_mobile/test/features/notifications/brief_catalogue04_test.dart : "BRIEF-033: after 07:00 local the app claims today’s Morning Brief once (auto-open)" | The brief receipt is never claimed; `claimBrief` has no caller. | katalist_mobile/lib/features/notifications/data/notification_writes.dart (`claimBrief`) |
| QUIET-011 | katalist_mobile/test/features/notifications/brief_catalogue04_test.dart : "QUIET-011: with no profile time zone, quiet hours and the brief day use the same fallback zone" | The quiet-hours fallback zone (UTC) differs from the brief fallback zone (Asia/Kolkata). | katalist_mobile/lib/features/moments/state/moment_data.dart:90 against katalist_mobile/lib/domain/coey/calendar.dart:160 (B-18) |
| HUB-027 | katalist_mobile/test/features/team/team_catalogue04_test.dart : "HUB-027: files left behind by a deleted folder are not listed" | Children of a deleted folder are still listed. | katalist_mobile/lib/features/team/data/team_hub_repository.dart:296-303, :394-400 |
| HUB-047 | katalist_mobile/test/features/team/team_catalogue04_test.dart : "HUB-047: the Files panel refreshes when membership changes (list_members), as on the web" | The Files panel does not listen to `list_members`. | katalist_mobile/lib/features/team/data/team_providers.dart:262 |

Rows marked "two tests" have two tests with that ID in the Dart file; each title starts with the catalogue ID.

Mobile paths are relative to `/Users/nagasainathreddy/Documents/ChatGPT/`.

## Existing tests that contradict a decision

These tests were not edited.

| ID | Test file : test name | Contradiction |
|---|---|---|
| VOICE-001 | tests/e2e/preview/coey-voice.spec.ts : tests 2 to 5 (lines 101, 128, 145, 161) | Test contradicts decision D15. The tests click "Talk to Coey", which is not rendered because voice is off (B-10, B-12). |
| NUDGE-021 | tests/unit/nudges-history-window.test.mjs : lines 46 and 49 | Test contradicts decision D19. It asserts "At most one automatic nudge per Thing every 24 hours" and "Coey's automatic nudges pause". |
| NUDGE-021 | katalist_mobile/test/features/court/court_pages_test.dart : "the hero asks for a tap, groups follow" | Test contradicts decision D19. It asserts the retired automatic-nudge copy. |
| NUDGE-021 | katalist_mobile/test/features/court/court_pages_test.dart : "the Coey line opens How nudges work" | Test contradicts decision D19. It asserts the retired "How nudges work" rules. |

## Cases that cannot be tested without a production change

| ID | Why not testable | Change needed |
|---|---|---|
| BRIEF-004 (SQL level) | `run_daily_maintenance` reads `now()` directly, so the run time cannot be pinned inside PGlite. The web-unit test checks the cron time against the quiet window instead. | Add a `p_now timestamptz default now()` parameter to `run_daily_maintenance`. |
| QUIET-002 (exact 20:59 and 21:00 boundary) | `in_quiet_hours` uses `now()`. The tests seed time zones so that the current instant falls on each side, but they cannot pin the exact minute. | Add a `p_now` parameter to `in_quiet_hours` and `can_send`. |
| NUDGE-008, BRIEF-007, JOB-022 (true concurrency) | The PGlite harness has one connection, so two transactions cannot race. The tests inspect the function definition for a lock or a unique key instead. | Run these cases against a disposable Postgres with two connections, or add a lock that can be checked by definition. |
| QUIET-007 (web planner) | `planFollowUps` and `HolderCalendar` carry no quiet-hours window, so the pure planner cannot be asked to hold a follow-up. The route-level test covers the web layer instead. | Add quiet hours to `HolderCalendar` (or pass them to `planFollowUps`). |
| ESC-020 (true concurrency) | Two `coey_apply_followups` calls for one holder cannot overlap in the single-connection PGlite harness. The sequential replay and the lock definition are tested instead. | Run against a disposable Postgres with two connections. |
| VOICE-025, NUDGE-041 (device tap), NUDGE-042, FEED-036, JOB-025 | They need a real microphone, a real device, real FCM or a real deployment. | None. See `../manual/04-coey-nudges-automation.md`. |
