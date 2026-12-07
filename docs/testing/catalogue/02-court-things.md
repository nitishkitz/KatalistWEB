# 02 · Court and Things — test-case catalogue

Written 7 Dec 2026 from the code on branch `test/full-coverage-20261207` (web) and the current `katalist_mobile` working tree. Every row describes behaviour the code actually has. Where a document, or the agreed product rule, says something different, the row is written for the documented behaviour and the disagreement is noted in the row and under "Suspected bugs".

## Scope

Features covered:

1. Court screen: load, lanes, empty, error and session states, search, filters, sort, permalink, With Others, focus view, realtime (COURT).
2. Court card stack and gestures: swipe, wheel, keyboard, reduced motion, haptics (DECK).
3. Lane moves: drag between lanes, private Court placement, pace and importance, drag to Bucket (LANE).
4. Catch → Sort action model: Catch, Mark Sorted, derived status, the transition trigger (CATCH).
5. Timed Snooze and unsnooze (SNOOZE).
6. Undo (UNDO).
7. Capture: web Magic Box and mobile Toss (TOSS).
8. Thing detail: open, not found, view only, read state, navigation, deep links (THING).
9. Thing description and Improve (DESC).
10. Thing detail actions: cancel, reopen, shred, nudge, Buckets, assign outside, More sheet (ACT).
11. Assignment and reassignment (ASSIGN).
12. Due dates and the mobile When sheet (DUE).
13. Comments and the mobile thread (CMT).
14. Mentions (MENT).
15. Thing attachments and the server attachment routes (FILE).
16. Activity timeline and history (ACTV).
17. Link previews, `/api/link-preview` (LINK).
18. Thing references (REF).
19. Session drafts (DRAFT).
20. Catch Up, Morning Brief and mobile moments (CUP).
21. Solved (Sorted) Things (SOLVED).
22. Cross-cutting RLS and RPC grants for Things (SQL).

ID prefix note: `CATCH-` is used for the Catch → Sort action model, and `CUP-` for Catch Up / moments, so that the two "catch" ideas do not share a prefix.

Source files read (web, `KatalistWeb_dev/`):
`src/routes/index.tsx`, `src/features/court/{use-court,fetch-court,court-view-model,court-stack-model,use-stack-gesture,court-lane-drop,CourtLaneStack,CourtDesktop,CourtBucketsSidePanel,ThingStackCard,CourtFocusView,CourtCompactLane,ThingNavigator,MagicBox}.ts|tsx`, `src/features/court/coey/CoeyInbox.tsx`, `src/features/things/{rpc,run-thing-action,personal-snooze,use-thing,use-thing-comments,fetch-thing-history,ThingDetailContent,attachments}.ts|tsx`, `src/features/things/components/{ThingStatusControls,ThingDiscussion,ActivityTimeline,LinkPreviewCards,ThingAttachments,ThingViewOnlyBanner}.tsx`, `src/features/things/description/*` (names only, plus `ThingDescription.tsx` grep), `src/domain/{capabilities,thing}.ts`, `src/features/catchup/{use-catchup,catchup-logic,CatchUpStack,CatchUpOverlay,CatchUpBanner,CatchUpStackCard}.ts|tsx`, `src/features/drafts/session-drafts.ts`, `src/features/mentions/mention-trigger.ts`, `src/features/thing-references/rpc.ts`, `src/features/realtime/event-invalidation-map.ts`, `src/routes/api/things/{reopen,complete-attachment,sign-attachments,improve-description,notify-mention}.ts`, `src/routes/api/link-preview.ts`, `server/handlers/things/{reopen,complete-attachment,sign-attachments}.post.ts`, `server/lib/website-preview.ts`.
Migrations: `20260818143455_*` (create/catch/sort/cancel/set_due/set_work_status/reassign and `validate_thing_transition`), `20260818180122_*` (trigger v2), `20260903161000_reopen_thing.sql`, `20260916120000_thing_snooze.sql`, `20260918120000_catchup.sql`, `20260922140000_catchup_excludes_active_snooze.sql`, `20261021120000_catchup_personal_dues.sql`, `20261207120200_catchup_date_only_dues.sql`, `20261207120000_catch_and_start.sql`, `20261014140000_thing_description.sql`, `20261009160000_thing_references.sql`, `20261009170000_thing_references_messages_comments.sql`, `20261006150000_mention_notifications.sql`, `20261014120000_personal_court_placement.sql` (grep).

Source files read (mobile, `katalist_mobile/`):
`lib/features/court/**` (`court_screen.dart`, `court_lane_screen.dart`, `court_search_screen.dart`, `with_others_screen.dart`, `nudges_screen.dart`, `court_arrivals.dart`, `court_format.dart`, `data/*`, `widgets/*`), `lib/design/components/kt_card_deck.dart`, `lib/design/kt_motion.dart`, `lib/features/toss/**`, `lib/features/thing/**`, `lib/features/moments/**`, `lib/domain/capabilities.dart`, `lib/data/offline/outbox.dart`, `lib/data/state/resources.dart`, `lib/data/realtime/realtime_manager.dart`, `lib/data/repositories/{court_repository,thing_repository}.dart`, `lib/core/api_client.dart`, `lib/app/router.dart`, `lib/features/you/data/you_repository.dart`. The mobile read was done partly by a delegated read-only review; line numbers from it were spot-checked for the Shred and `?thing=` findings, and items it labelled "inferred" are labelled the same way here.
Docs: `katalist_mobile/docs/API_MAP.md`, `katalist_mobile/docs/BUILD_PLAN.md`, `katalist_mobile/docs/MOTION_AND_BEHAVIOR_SPEC.md`. `BRD-unified-project-workspace.md` covers the project workspace only and has no Court requirements.

Product rules checked against code:

- **Catch → Sort, one button.** Confirmed on the Court surfaces of both apps (Court variant of web `ThingDetailContent`, web stack card, mobile card and Thing footer). Not confirmed for the web "default" variant of `ThingDetailContent`, which still contains a Work Status selector and a catch-only "Caught It" button (see CATCH-009, bug B-02).
- **Catch = in progress via `rpcCatchAndStart`.** Confirmed (`catch_and_start`, falling back to `catch_thing` + `set_work_status` only when the function is missing).
- **Swipe-left = timed Snooze (1 h / 6 h / next day 09:00) via `thing_snooze` + `snooze_thing`.** Confirmed on both.
- **Swipe right.** Web: Sort only; on a waiting card it shows "Catch this task before sorting." Mobile: Catch on a waiting card, Sort on a caught card. This is a parity difference (DECK-003, DECK-004).
- **Drag to Bucket.** Web only (Court Buckets side panel). Mobile has no drag; Buckets are set from the Thing.
- **"Catch = the owner's importance".** Confirmed as the default lane on Catch: `catch_and_start(p_personal_pace NULL)` uses the owner's importance. Who may Catch is the current assignee only (web `capabilities.ts`, mobile `capabilities.dart:202`, SQL `catch_thing`).

Conventions (same as `01-auth-identity.md`):

- Layer values: `web-unit` (Node test runner, `tests/unit`, including PGlite SQL tests through `tests/support/supabase-replay.mjs`), `web-e2e` (Playwright `tests/e2e/*`), `mob-widget` (Flutter widget or pure-Dart unit test under `test/`), `mob-integration` (Flutter `integration_test/`, which does not exist yet), `backend-sql` (SQL/RLS test against PGlite replay or a disposable database), `manual-device`.
- Existing coverage names the test file. Web paths are relative to `KatalistWeb_dev/`; mobile paths start with `katalist_mobile/`. `PARTIAL:` means a test touches the behaviour but does not assert the whole row, or covers one platform only. `GAP` means no test found.
- Priority: P1 critical path, P2 important, P3 edge.

## 1. Court screen (web `src/routes/index.tsx`, `CourtDesktop`; mobile `court_screen.dart` and sub-pages)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| COURT-001 | Given Things assigned to me in the active context, when Court loads, then active Things split into Now/Next/Later by `laneOf` (private Court placement, then personal pace, then owner importance, default Next) and sorted or cancelled Things are excluded. | both | web-unit, mob-widget | P1 | tests/unit/katalist-state.test.mjs; tests/unit/court-view-model.test.mjs; katalist_mobile/test/domain/court_parity_test.dart; katalist_mobile/test/data/court_view_test.dart |
| COURT-002 | Given a Thing waiting for Catch with owner importance Later, when Court loads, then it sits in Later, not forced into Now. | both | web-unit, mob-widget | P1 | tests/unit/katalist-state.test.mjs; katalist_mobile/test/domain/court_parity_test.dart |
| COURT-003 | Given Things I own that someone else holds, when Court loads, then they appear only in With Others, grouped Waiting for Catch / Moving / Needs Attention (overdue, or Coey `promise_missed`/`stale`), never in my lanes. | both | web-unit, mob-widget | P1 | tests/unit/katalist-state.test.mjs; tests/unit/katalist-freeze.test.mjs; tests/unit/court-with-others-views.test.mjs; katalist_mobile/test/features/court/court_pages_test.dart |
| COURT-004 | Given a Thing I can see only through List membership (neither owner nor assignee), when Court loads, then it is in neither my lanes nor With Others. | both | web-unit, mob-widget | P2 | tests/unit/katalist-state.test.mjs; katalist_mobile/test/features/court/court_catalogue_more_test.dart |
| COURT-005 | Given Things in Work and Home, when the active context is Work, then only `context = work` Things appear (`fetchCourt` filters `context` and `cancelled_at IS NULL`), and switching to Home swaps them. | both | web-e2e, mob-widget | P1 | tests/e2e/live/beginner-ab.spec.ts (check 20); PARTIAL: katalist_mobile/test/features/court/court_pages_test.dart (switch sheet only) |
| COURT-006 | Given a Coey-scheduled Thing, when Court loads, then its lane comes from the schedule; a `blocked` schedule goes to the inbox, a `privateWait` goes to the sender's With Others, a `sorted` schedule is hidden, and a former holder no longer sees it. | both | web-unit, mob-widget | P2 | tests/unit/personal-court-lane.test.mjs; katalist_mobile/test/domain/court_parity_test.dart |
| COURT-007 | Given the first live load is pending, when Court renders, then mobile web shows `CourtSkeleton` and desktop shows "Loading your Court…" in a polite live region. | web | web-unit | P2 | tests/unit/court-route-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| COURT-008 | Given the first load is pending, when the mobile Court opens, then a skeleton shows and no empty state flashes. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-009 | Given no Things in any personal lane, when desktop Court settles, then "Your Court is clear. Toss something below to get started." shows; on mobile web Work shows "Your Court is clear. Toss something when you're ready." and Home shows "A little breathing room…". | web | web-unit | P1 | tests/unit/court-desktop-empty-states.test.mjs; tests/unit/court-route-catalogue.test.mjs |
| COURT-010 | Given the selected lane is empty, when the mobile Court shows it, then "Nothing is <Lane>." with "Pull from <lane>" (opens the lane page) and "Toss a thought" (opens `/toss`) appears. | mobile | mob-widget | P1 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-011 | Given exactly one Thing, nothing sorted, created by me, when the mobile Court opens, then the first-day line ("Toss another", "Find people") replaces the rail and the meta reads "Work · Just added". | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart; katalist_mobile/test/features/court/court_logic_test.dart |
| COURT-012 | Given Court has Things but search/filters hide all of them, when desktop Court renders, then "No Things match your current search/filters (N in Court overall)." shows and Clear filters resets both filters and the search text. | web | web-unit | P2 | tests/unit/court-desktop-empty-states.test.mjs |
| COURT-013 | Given the first load fails, when desktop Court renders, then "The Court could not be loaded." with "Details: …" and Retry (calls `refetch`) shows; a 15 s deadline shows "The server took longer than 15 seconds to answer." | web | web-unit | P1 | tests/unit/fetch-court-read-deadline.test.mjs; tests/unit/fetch-court-error-propagation.test.mjs; tests/unit/court-desktop-catalogue.test.mjs |
| COURT-014 | Given the first load fails on mobile web (below lg), when Court renders, then "The Court could not be loaded." shows instead of the false "Your Court is clear". | web | web-unit | P2 | tests/unit/court-route-catalogue.test.mjs |
| COURT-015 | Given a cold load error on mobile, when Court renders, then a full error with Retry appears and Retry calls `refresh()`. | mobile | mob-widget | P1 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-016 | Given Court has data and a background refetch fails, when it settles, then the data stays and a refresh notice with Retry shows (web `CourtRefreshNotice`, mobile inline banner). | both | web-unit, mob-widget | P1 | katalist_mobile/test/data/state_test.dart; tests/unit/use-court-catalogue.test.mjs; tests/unit/court-desktop-catalogue.test.mjs; katalist_mobile/test/features/court/court_catalogue_test.dart |
| COURT-017 | Given the session is confirmed unauthenticated, when desktop Court fails, then "Your session has ended." with a Sign in link to `/auth` shows and no Retry is offered. | web | web-unit | P1 | tests/unit/t15-access-loss-consumer-matrix.test.mjs |
| COURT-018 | Given an `/api` call returns 401 or the token refresh fails on mobile, when Court is open, then `SessionExpiredException` is raised and the router sends the person to `/sign-in?from=<safe in-app path>`. | mobile | mob-widget | P1 | katalist_mobile/test/app/router_test.dart; katalist_mobile/test/features/court/court_catalogue_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| COURT-019 | Given the actor lookup fails while the Things query succeeds, when `fetchCourt` runs, then it rejects instead of returning two empty partitions; a profile with no actor row resolves with `myActorId: null`. | web | web-unit | P2 | tests/unit/fetch-court-error-propagation.test.mjs |
| COURT-020 | `fetchCourt` runs the actor lookup and the Things query concurrently and never calls `auth.getUser()`; an external abort is not reported as a timeout. | web | web-unit | P3 | tests/unit/use-court-concurrency.test.mjs; tests/unit/fetch-court-read-deadline.test.mjs |
| COURT-021 | Given loaded Things report `attachmentsUnavailable`, when Court is idle, then it refetches after 2.5 s at most twice per identity and context. | web | web-unit | P3 | tests/unit/use-court-catalogue.test.mjs |
| COURT-022 | Given a Thing with unread comments, when Court renders, then the card shows "N new comment(s)"; reading it after the fetch zeroes the badge; a comment that arrives later stays unread. | both | web-unit, mob-widget | P2 | tests/unit/use-court-unread-preservation.test.mjs; katalist_mobile/test/features/court/court_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| COURT-023 | Given text in "Search Court", when it is applied, then Things match on `KT-<number>`, title, owner, assignee and List name, case-insensitively; "Clear search" empties it. | web | web-unit | P2 | tests/unit/court-view-model.test.mjs; tests/unit/court-snooze-time-catalogue.test.mjs; tests/unit/court-desktop-catalogue.test.mjs |
| COURT-024 | Given `/court/search` on mobile, when opened, then the field autofocuses, filtering is client-side, quick chips (All / Due / In progress / Unread comments) and person chips filter, "N OF M IN COURT" updates, no match shows the no-match sentence with "Clear filters", and Cancel goes back. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_pages_test.dart; katalist_mobile/test/domain/court_unit_test.dart |
| COURT-025 | Quick filters (All, Due, Waiting, In progress, Unread comments) compose with detailed filters (due any/overdue/today/this week/no due; acknowledgement; work status; person as owner, assignee or creator). | both | web-unit, mob-widget | P2 | tests/unit/court-view-model.test.mjs; katalist_mobile/test/domain/court_unit_test.dart |
| COURT-026 | Given a date-only due today, when the Overdue filter is applied, then it is not overdue until the day ends; a timed due in the past is overdue. | both | web-unit, mob-widget | P2 | katalist_mobile/test/domain/due_test.dart; tests/unit/court-snooze-time-catalogue.test.mjs; katalist_mobile/test/features/court/court_catalogue_more_test.dart |
| COURT-027 | Sort by due, recently updated, owner importance or pace is stable and puts missing values last. | both | web-unit, mob-widget | P2 | tests/unit/court-view-model.test.mjs; katalist_mobile/test/domain/court_unit_test.dart |
| COURT-028 | Given mobile filters and sort were changed, when the app restarts, then they are restored from the device key `court.view_prefs.v1`. | mobile | mob-widget | P3 | katalist_mobile/test/features/court/court_logic_test.dart |
| COURT-029 | Given person avatars in the desktop filter row, when "Filter by <name>" is pressed, then Court narrows to that person and "Clear person filter" restores it. | web | web-unit | P3 | tests/unit/court-snooze-time-catalogue.test.mjs; tests/unit/court-desktop-catalogue.test.mjs |
| COURT-030 | Given `/?thing=<id>` for a Thing I can see, when Court opens, then that exact Thing opens (desktop modal, mobile web inline detail) and the param is cleared. | web | web-e2e | P1 | tests/e2e/preview/thing-references.spec.ts |
| COURT-031 | Given `/?thing=<id>` for a deleted or inaccessible Thing, when Court opens, then the toast "That Thing was deleted or you no longer have access." shows and the URL is replaced with `/`. | web | web-unit | P2 | tests/unit/court-route-catalogue.test.mjs |
| COURT-032 | Given `/?thing=` with a malformed id, when the route validates search, then the param is dropped and nothing is fetched. | web | web-unit | P3 | tests/unit/thing-reference.test.mjs; tests/unit/court-route-catalogue.test.mjs |
| COURT-033 | Given `/?thing=<id>` and the Thing read fails with a network error, when Court opens, then a retryable load error is shown, not "deleted or no access" (documented intent; code shows the deleted message, see B-07). | web | web-unit | P2 | tests/unit/court-route-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| COURT-034 | Given a just-tossed Thing, when "Show in Court" is used, then the lane reveals that card in one transition; if filters hide it, a toast offers "Clear filters & show"; a With Others target opens there; a deleted target toasts "That Thing was deleted or is no longer accessible." | web | web-unit | P2 | tests/unit/court-toss-reveal-flow.test.mjs; tests/unit/court-reveal-thing.test.mjs |
| COURT-035 | Given a lane action is pending, when a reveal is requested, then "Please wait for the current action to finish, then try again." shows. | web | web-unit | P3 | tests/unit/court-toss-reveal-flow.test.mjs |
| COURT-036 | Given desktop Court, when a card is opened, then focus mode shows the navigator, inline detail and two compact lanes; "Back to Court stacks" and Escape close it; only the topmost overlay consumes Escape. | web | web-unit | P2 | tests/unit/court-dual-mode-workspace.test.mjs; tests/unit/court-stack-components.test.mjs; tests/unit/court-transition-model.test.mjs |
| COURT-037 | The With Others sidebar resizes by pointer and keyboard within limits; Escape and cancel restore the pre-drag width. | web | web-unit | P3 | tests/unit/court-sidebar-resize.test.mjs |
| COURT-038 | With Others offers Status and Pace views, View all, and a Nudge button whose keyboard events do not open the parent Thing. | web | web-unit | P2 | tests/unit/court-with-others-views.test.mjs |
| COURT-039 | Given mobile With others, when it is empty then "All clear here. You're up to date with your team." shows; rows show "Nudged" inside the cooldown, otherwise "Nudge" / "Nudge again" enabled only when `canNudge` and the server allow list both pass. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_pages_test.dart; katalist_mobile/test/features/court/court_logic_test.dart |
| COURT-040 | Given mobile Nudges, when opened, then the hero is the first "Needs a Tap" row else the first "Stale"; empty shows "You're all caught up…"; the "Recently Nudged" chip opens `/court/nudges/search`; pull to refresh reloads both sources. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_pages_test.dart |
| COURT-041 | Given `/court/lane/<value>`, when opened, then the lane page shows that lane with "Order: <sort>" and summary; an unknown value falls back to Now. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_pages_test.dart; katalist_mobile/test/features/court/court_catalogue_test.dart |
| COURT-042 | The mobile header shows the context label, search (opens `/court/search`) and bell with unread dot (opens `/notifications`); a failed context switch plays the error haptic and says "Could not switch to Home/Work". | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart; katalist_mobile/test/features/court/court_pages_test.dart |
| COURT-043 | Given a Thing assigned to me in the last 10 minutes by someone else, the mobile Court shows "<name> sent you a Thing" with Open; my own toss shows "N Thing(s) saved · Added to <lane>" with Show, which focuses that card. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-044 | Given a fresh assignment arrives on web, when Court is open, then one toast appears with Open (opens the authorised Thing, marks the notification read); refetch does not duplicate it; historical assignments do not toast. | web | web-unit | P2 | tests/unit/assigned-thing-alerts.test.mjs |
| COURT-045 | The mobile rail orders breakthrough, Morning Brief, Nudges, With others, Inbox; long-press explains each chip; counts come from Catch Up moments and "Needs a Tap" rows. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-046 | Given a Doorman breakthrough on mobile, when shown, then it appears once per Thing per screen state; "Switch context" switches; "Later" calls `snooze_breakthrough` for 1 h; either failure plays only the error haptic. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-047 | Given another person changes a Thing in my Court (assigns, sorts, comments), when the Realtime event arrives, then Court refreshes without reload (web invalidates `court`; mobile `katalist-movement` channel). | both | web-unit, mob-widget | P1 | tests/unit/event-invalidation-map.test.mjs; tests/unit/realtime-invalidation-provider.test.mjs; katalist_mobile/test/data/state_test.dart |
| COURT-048 | Given two live sessions A and B, when A assigns a Thing to B, then B's Court shows it in the owner's importance lane within the Realtime window, on web and on the phone. | both | web-e2e, mob-integration | P1 | PARTIAL: tests/e2e/live/beginner-ab.spec.ts; katalist_mobile/integration_test/court_catalogue_flows_test.dart; docs/testing/manual/02-court-things.md (manual checklist written, not yet run; integration test analysed only, not run on a device) |
| COURT-049 | Given mobile has queued or failed writes, when Court renders, then the offline banner shows the queued count, and a "Not sent" banner offers Retry and Discard over failed `court.*` writes. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-050 | Given the browser is offline after Court loaded, when a refetch fails, then cached Things stay with the refresh notice and nothing is shown as empty. | web | web-unit | P2 | tests/unit/use-court-catalogue.test.mjs |
| COURT-051 | Given the signed-in desktop and mobile-web Court, when an automated accessibility scan runs, then it reports no violations (lanes labelled by `court-<lane>-title`, live region present). | web | web-e2e | P2 | tests/e2e/preview/court-things-catalogue02.spec.ts — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| COURT-052 | Given mobile text scale 2.0, when Court renders, then nothing overflows and the hint row exposes "Snooze <title>", "Card N of M. View all in <lane>" and "Catch\|Sort <title>" semantics. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-053 | The mobile hint-row controls (SNOOZE, N OF M, CATCH/SORT) meet the 48 dp minimum tap target. | mobile | mob-widget | P3 | katalist_mobile/test/features/court/court_catalogue_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| COURT-054 | Given the person signs out and a different person signs in on the same browser, when Court loads, then no Things, drafts or in-flight claims from the previous identity appear. | web | web-unit | P1 | tests/unit/run-thing-action.test.mjs; tests/unit/session-drafts.test.mjs; tests/unit/identity-boundary.test.mjs |
| COURT-055 | Mobile card avatar: my own Thing opens `/you`; otherwise the person sheet offers Message or "Share this Thing in chat" (`get_or_create_dm` + list chat); with no profile id it says "Messages are not available for this person yet."; "…" offers Open Thing / Open <List> / Snooze / Copy link ("This link is not available yet." with no web origin). | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-056 | The mobile Magic bar opens `/toss` showing the saved draft; long press or the Coey head opens `/coey`. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart |
| COURT-057 | Tablet Court exposes only working quick filters and no inactive voice control; the top navigation does not overlap the logo. | web | web-e2e | P3 | tests/e2e/preview/court-golden-path.spec.ts |
| COURT-058 | Given a snooze ends while the mobile Court is open, when the wake timer fires, then Court re-reads and the Thing returns. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_catalogue_more_test.dart |

## 2. Court card stack and gestures (web `CourtLaneStack`, `use-stack-gesture`; mobile `KtCardDeck`)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| DECK-001 | Each web lane renders one active card over a capped decorative deck; lower cards open their Thing dialog without being promoted. | web | web-unit | P2 | tests/unit/court-stack-components.test.mjs |
| DECK-002 | Given a caught card I hold, when I drag right at least 54 px and release, then it is removed at once, `sort_thing` runs, "Nicely sorted." shows and the live region announces "<title> sorted in <Lane>." | web | web-unit | P1 | tests/unit/court-stack-model.test.mjs; tests/unit/court-stack-components.test.mjs; tests/unit/court-lane-stack-catalogue.test.mjs; tests/e2e/preview/court-things-catalogue02.spec.ts |
| DECK-003 | Given a card waiting for my Catch, when I drag right past 54 px on web, then the card resists (×0.18), the toast "Catch this task before sorting." shows and no RPC runs. Parity note: mobile catches on this gesture. | web | web-unit | P2 | tests/unit/court-stack-model.test.mjs; tests/unit/court-lane-stack-catalogue.test.mjs |
| DECK-004 | Given a card waiting for my Catch on mobile, when I swipe right past 35 % of the card width, then "Release to catch" shows in the lane colour and `catch_and_start` runs; the card stays; a rejection springs it back with the error haptic. | mobile | mob-widget | P1 | katalist_mobile/test/features/court/court_screen_test.dart; katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| DECK-005 | Given a caught card on mobile, when I swipe right past 35 %, then "Release to sort" shows and a deferred Sort with a 10 s Undo starts; the card leaves the deck. | mobile | mob-widget | P1 | katalist_mobile/test/features/court/court_screen_test.dart; katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| DECK-006 | Given any active card, when I swipe left past the threshold, then the Snooze choice opens (web "Snooze for…" overlay with 1 hour / 6 hours / Next day / Cancel; mobile Snooze sheet). | both | web-unit, mob-widget | P1 | tests/unit/court-stack-components.test.mjs; katalist_mobile/test/features/court/court_screen_test.dart; katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| DECK-007 | Given a horizontal drag under the threshold (web 54 px, mobile 35 %), when released, then the card springs back and nothing is sent. | both | web-unit, mob-widget | P2 | tests/unit/court-stack-model.test.mjs; katalist_mobile/test/design/components_test.dart; katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| DECK-008 | The gesture axis locks to the first dominant axis (web hook 8 px; mobile 8 px); a vertical drag steps exactly one card (web ≥ 36 px; mobile 64 px or a 700 px/s fling after 20 px) and never acts. | both | web-unit, mob-widget | P2 | tests/unit/court-stack-model.test.mjs; katalist_mobile/test/design/components_test.dart; katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| DECK-009 | Wheel or trackpad input inside the lane steps cards through the GSAP Observer with a cooldown; outside the lane the page scrolls normally; rapid navigation does not queue stale animations. | web | web-unit | P2 | tests/unit/t08-motion-gesture-contracts.test.mjs |
| DECK-010 | ArrowDown/ArrowUp on the focused lane steps cards; stepping wraps only in stacks with more than one card. | web | web-unit | P2 | tests/unit/court-stack-model.test.mjs |
| DECK-011 | Given a drag that locked an axis, when the pointer is released over the card, then the click that follows does not open the Thing. | web | web-unit | P3 | tests/unit/court-lane-stack-catalogue.test.mjs |
| DECK-012 | Given an action is pending, a card is animating, or the Snooze menu is open, when a new gesture starts, then it is ignored (web `interactionDisabled`; mobile in-flight guard). | both | web-unit, mob-widget | P2 | PARTIAL: tests/unit/t08-motion-gesture-contracts.test.mjs; tests/unit/court-lane-stack-catalogue.test.mjs (missing: mob-widget; mobile untestable without a FakeCourtActions delay seam) |
| DECK-013 | Given an optimistic removal (Sort/Snooze) fails, when the error returns, then the card comes back, an error toast shows, and selection and focus return to it only if nothing was navigated since. | web | web-unit | P1 | tests/unit/court-stack-model.test.mjs; tests/unit/query-updates-rollback.test.mjs |
| DECK-014 | Given reduced motion (OS or Me toggle), when cards change, then the change is immediate; flipping the preference mid-animation snaps to the end state. | both | web-unit, mob-widget | P2 | tests/unit/t08-motion-gesture-contracts.test.mjs; tests/unit/court-transition-model.test.mjs; katalist_mobile/test/app/reduce_motion_scope_test.dart |
| DECK-015 | Mobile haptics: selection click when crossing the threshold, medium impact on commit, heavy impact on error. | mobile | manual-device | P2 | PARTIAL: katalist_mobile/test/features/court/court_deck_swipe_test.dart; docs/testing/manual/02-court-things.md (missing: manual-device; manual checklist written, not yet run) |
| DECK-016 | On a real phone (Pixel 8 Pro), the deck tracks the finger 1:1, springs back in about 260 ms and holds 60/120 fps during swipes and card steps. | mobile | manual-device | P2 | PARTIAL: docs/testing/manual/02-court-things.md (missing: manual-device; manual checklist written, not yet run) |
| DECK-017 | With TalkBack, the deck exposes "Next card" / "Previous card" actions and peek cards are hidden from semantics. | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| DECK-018 | On the mobile lane page, row swipe right runs the row action and swipe left opens Snooze; the row never dismisses itself; the threshold haptic fires at the crossing (code fires it after release in `confirmDismiss`). | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_deck_swipe_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| DECK-019 | The web stack card offers button equivalents of every gesture: Catch (when `canCatch`), Mark Sorted (when `canSort`), and Snooze (labelled "Snooze"). | web | web-unit | P1 | tests/unit/court-stack-components.test.mjs |
| DECK-020 | Given a left swipe on mobile, when the Snooze sheet is dismissed, then the card returns without a commit haptic (code plays the commit haptic and throws the card before the sheet opens, see B-17). | mobile | manual-device | P3 | PARTIAL: katalist_mobile/test/features/court/court_deck_swipe_test.dart; docs/testing/manual/02-court-things.md (missing: manual-device; manual checklist written, not yet run) — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| DECK-021 | Only the primary pointer or the left mouse button starts a web gesture; pointer cancel resets the offset. | web | web-unit | P3 | tests/unit/court-lane-stack-catalogue.test.mjs |
| DECK-022 | The web Snooze overlay behaves as a dialog: focus moves into it, Tab stays inside, Escape closes it, and focus returns to the card. | web | web-unit | P2 | tests/unit/court-lane-stack-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |

## 3. Lane moves, pace and drag to Bucket

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| LANE-001 | Given a Thing I hold, when I drag it from Now to Later on desktop, then `set_my_court_lane` stores a private placement, the toast `Moved "<title>" to Later` shows, and no shared field changes. | web | web-unit | P1 | tests/unit/court-lane-drop.test.mjs; tests/unit/personal-court-lane-ui.test.mjs |
| LANE-002 | Given a waiting Thing, when it is dropped on another lane, then it is organised there without being caught. | web | web-unit | P2 | tests/unit/court-lane-drop.test.mjs; tests/unit/run-thing-action.test.mjs |
| LANE-003 | Given a Thing someone else holds, when it is dropped on a lane, then "Only the assignee can move this Thing between lanes." shows and no RPC runs. | web | web-unit | P1 | tests/unit/court-lane-drop.test.mjs |
| LANE-004 | Dropping a card on the lane it came from does nothing. | web | web-unit | P3 | tests/unit/court-lane-stack-catalogue.test.mjs |
| LANE-005 | Given a Coey-scheduled Thing I hold, when it is dropped on a lane, then the Coey lane move (dialog or personal lane) runs instead of `set_my_court_lane`. | web | web-unit | P2 | tests/unit/personal-court-lane.test.mjs |
| LANE-006 | Given the move succeeds but the refresh fails, then "Moved. The board will refresh when Katalist reconnects." shows and the move is not reported as failed. | web | web-unit | P3 | tests/unit/court-lane-stack-catalogue.test.mjs |
| LANE-007 | Given `set_my_court_lane` fails, then the optimistic placement is rolled back and the server message is shown. | web | web-unit | P2 | tests/unit/run-thing-action.test.mjs |
| LANE-008 | `set_my_court_lane` persists Now/Next/Later per holder only, never changes shared Thing or schedule fields, is deleted on reassignment, and cannot resurrect closed or blocked schedules. | backend | backend-sql | P1 | tests/unit/personal-court-lane-sql.test.mjs |
| LANE-009 | Given a private placement, when "Follow assigned pace" (or "Follow Coey placement") is pressed in Thing detail, then `set_my_court_lane(null)` runs; a view-only reader cannot edit placement. | web | web-unit | P2 | tests/unit/personal-court-lane-ui.test.mjs |
| LANE-010 | Given a database without the placement migration, when Court loads, then shared lanes still work; permission and network errors are not hidden. | web | web-unit | P3 | tests/unit/personal-court-lane-rollout.test.mjs |
| LANE-011 | Given a card drag starts on desktop, then the Buckets side panel opens (hiding With Others); dropping on a Bucket calls `add_to_bucket` and shows success, or "already in 📁 <Bucket>" for an existing link, or the server error. | web | web-unit | P1 | tests/unit/court-desktop-catalogue.test.mjs; tests/unit/court-buckets-panel-catalogue.test.mjs |
| LANE-012 | Creating a Bucket in the side panel shows `Created bucket "<name>"`; the panel closes on drag end, drop, or "Close Buckets panel". | web | web-unit | P3 | tests/unit/court-desktop-catalogue.test.mjs; tests/unit/court-buckets-panel-catalogue.test.mjs |
| LANE-013 | Mobile has no drag between lanes or to a Bucket on Court (documented as drag-to-bucket); Buckets are set from Thing → "Where this lives". | mobile | mob-widget | P3 | katalist_mobile/test/features/court/court_catalogue_more_test.dart |
| LANE-014 | Pace controls in detail: the caught assignee sets personal pace (`set_personal_pace`, web retries once after a network error); the owner sets importance (`set_owner_importance`, or `coey_set_pace` on a Coey Thing); a self-assigned Thing shows one control. | both | web-unit, mob-widget | P2 | tests/unit/set-personal-pace-retry.test.mjs; katalist_mobile/test/features/thing/thing_screen_test.dart |
| LANE-015 | `set_personal_pace` refuses anyone but the current assignee, refuses before Catch, refuses clearing; `set_owner_importance` refuses non-owners and terminal Things and requires a value. | backend | backend-sql | P1 | tests/unit/backend/court-catch-sort.test.mjs |

## 4. Catch → Sort action model

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| CATCH-001 | Given a Thing waiting for my Catch, when I press Catch, then `catch_and_start(p_thing_id, NULL)` makes it caught and under progress in one call, the personal lane follows the owner's importance, and "Caught." (Court) / "Caught — now in progress." (detail) shows. | both | web-unit, mob-widget | P1 | tests/unit/catch-and-start-rpc.test.mjs; katalist_mobile/test/data/repositories_test.dart |
| CATCH-002 | Same flow against live data, two accounts: B catches A's Thing and it reads In Progress for both. | both | web-e2e, mob-integration | P1 | PARTIAL: tests/e2e/live/beginner-ab.spec.ts; katalist_mobile/integration_test/court_catalogue_flows_test.dart; docs/testing/manual/02-court-things.md (manual checklist written, not yet run; integration test analysed only, not run on a device) |
| CATCH-003 | Given a database without `catch_and_start` (`PGRST202`/`42883`), then the client falls back to `catch_thing` then `set_work_status('under_progress')`; any other refusal is reported and not retried. | both | web-unit, mob-widget | P2 | tests/unit/catch-and-start-rpc.test.mjs; katalist_mobile/test/data/repositories_test.dart |
| CATCH-004 | `catch_and_start` is atomic: if `set_work_status` raises, the Thing stays waiting for Catch. | backend | backend-sql | P1 | tests/unit/backend/court-catch-sort.test.mjs |
| CATCH-005 | `catch_thing` refuses a non-assignee ("only the current assignee can Catch this Thing"), a sorted or cancelled Thing, and a Thing the caller cannot see ("Thing not found"). | backend | backend-sql | P1 | tests/unit/review-2d-sql.test.mjs; tests/unit/backend/court-catch-sort.test.mjs |
| CATCH-006 | Catching an already-caught Thing is a no-op; mobile replay counts a moot Catch as already applied. | both | backend-sql, mob-widget | P2 | katalist_mobile/test/data/repositories_test.dart; tests/unit/backend/court-catch-sort.test.mjs |
| CATCH-007 | Given I own a Thing someone else holds, then no Catch control is offered anywhere and the capability is false. | both | web-unit, mob-widget | P1 | tests/unit/thing-capabilities.test.mjs; tests/unit/katalist-permissions.test.mjs; katalist_mobile/test/features/court/court_logic_test.dart |
| CATCH-008 | Given a caught Thing I hold, when I press Mark Sorted, then `sort_thing` runs, "Nicely sorted." shows, the Thing leaves the active lanes for both owner and assignee and appears in Sorted Things. | both | web-unit, web-e2e, mob-widget | P1 | tests/unit/katalist-rpc-routing.test.mjs; tests/unit/run-thing-action.test.mjs; tests/e2e/live/beginner-ab.spec.ts (check 17); katalist_mobile/test/features/thing/thing_screen_test.dart |
| CATCH-009 | No surface offers a Change status / Start / Actions menu; status is derived. Doc-vs-code: the web "default" variant of `ThingDetailContent` still renders a Work Status selector (`set_work_status`) and a "Caught It" button that calls `catch_thing` without starting (no current caller uses that variant, see B-02). | both | web-unit, mob-widget | P1 | tests/unit/court-stack-components.test.mjs; tests/unit/katalist-rpc-routing.test.mjs; tests/unit/thing-detail-actions-catalogue.test.mjs; katalist_mobile/test/features/court/court_catalogue_test.dart; katalist_mobile/test/features/thing/thing_catalogue_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| CATCH-010 | `sort_thing` refuses a non-assignee, a Thing not caught ("Catch the Thing before marking it Sorted"), and a terminal Thing ("this Thing is already …"). | backend | backend-sql | P1 | tests/unit/backend/court-catch-sort.test.mjs |
| CATCH-011 | `set_work_status` refuses terminal targets ("use sort_thing or cancel_thing for terminal outcomes"), non-assignees and uncaught Things. | backend | backend-sql | P2 | tests/unit/katalist-rpc-routing.test.mjs; tests/unit/backend/court-catch-sort.test.mjs |
| CATCH-012 | `validate_thing_transition`: terminal states are absorbing; acknowledgement cannot go back for the same assignee; under progress and sorted require caught; a caught Katalist holder must have a pace; context and List cannot change; a handoff preserves Work Status and resets acknowledgement. | backend | backend-sql | P1 | tests/unit/backend/court-transition-trigger.test.mjs |
| CATCH-013 | Given Catch fails offline or on the server, then web rolls back the optimistic patch with an error toast; mobile queues it on a network error (receipt shown, replayed in order) and shows "Not sent" with a 10 s Retry and the error haptic on a rejection. | both | web-unit, mob-widget | P1 | tests/unit/run-thing-action.test.mjs; katalist_mobile/test/data/offline_test.dart; katalist_mobile/test/features/court/court_screen_test.dart |
| CATCH-014 | Given the owner reassigns while the old assignee presses Catch, then the Catch fails with "only the current assignee can Catch this Thing" and both Courts settle to the new holder. | both | web-e2e, mob-integration | P2 | PARTIAL: katalist_mobile/integration_test/court_catalogue_flows_test.dart; docs/testing/manual/02-court-things.md (missing: web-e2e; manual checklist written, not yet run; integration test analysed only, not run on a device) |
| CATCH-015 | Two surfaces acting on one Thing at once (two clicks, Court plus detail, Court plus Catch Up): only the first performs; the others get `already-in-flight`; different Things do not block each other. | web | web-unit | P2 | tests/unit/run-thing-action.test.mjs |
| CATCH-016 | Given Catch from Thing detail, then the optimistic lane equals the owner's importance (as the Court stack does), not a hard-coded Next (code patches `personalPace: "next"`, see B-04). | web | web-unit | P2 | tests/unit/thing-detail-actions-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| CATCH-017 | Court detail shows Catch when `canCatch` and Mark Sorted when `canSort`; they are never shown together. | both | web-unit, mob-widget | P1 | tests/unit/thing-capabilities.test.mjs; katalist_mobile/test/features/thing/thing_screen_test.dart |
| CATCH-018 | Mobile Thing footer by role: Catch → Snooze + Catch; Sort → Snooze + Mark Sorted (leaves the page, no Undo); cancelled owner → Reopen; owner of a held Thing → "Nudge <first>"; view only → lock line plus composer. | mobile | mob-widget | P1 | katalist_mobile/test/features/thing/thing_screen_test.dart |
| CATCH-019 | Given the session expired, when Catch or Sort is pressed, then web shows the "not authenticated" error and keeps the Thing unchanged; mobile redirects to sign-in and keeps queued writes for the same account. | both | web-unit, mob-widget | P2 | katalist_mobile/test/data/offline_test.dart; tests/unit/thing-detail-actions-catalogue.test.mjs; tests/unit/thing-actions-rpc-catalogue.test.mjs |
| CATCH-020 | An external (Bridge) assignee can be caught without a personal pace; a Katalist holder cannot. | backend | backend-sql | P3 | tests/unit/katalist-foundation.test.mjs; tests/unit/backend/court-transition-trigger.test.mjs |

## 5. Timed Snooze and unsnooze

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| SNOOZE-001 | Given an active card, when I choose 1 hour, then `snooze_thing(id, now+1h)` writes my `thing_snooze` row, the card leaves my Court and "Snoozed for 1 hour." shows (mobile: receipt with Undo). | both | web-unit, mob-widget | P1 | tests/unit/court-stack-components.test.mjs; katalist_mobile/test/features/court/court_screen_test.dart; tests/unit/court-lane-stack-catalogue.test.mjs; tests/e2e/preview/court-things-catalogue02.spec.ts; katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| SNOOZE-002 | `snoozeUntilFor`: 6 h adds six hours; "Next day" is 09:00 local on the next calendar day, including at month end and across a DST change. | both | web-unit, mob-widget | P2 | katalist_mobile/test/features/court/court_logic_test.dart; tests/unit/court-snooze-time-catalogue.test.mjs; katalist_mobile/test/features/court/court_deck_swipe_test.dart; katalist_mobile/test/features/court/court_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| SNOOZE-003 | `snooze_thing` requires a session, a visible Thing ("Thing not found") and a future time ("snooze must be in the future"); a repeat upserts one row and clears `woke_at`; it never changes `things`. | backend | backend-sql | P1 | tests/unit/backend/court-snooze.test.mjs |
| SNOOZE-004 | `thing_snooze` RLS: a user reads only their own rows; `authenticated` has SELECT only, so direct insert, update or delete is refused. | backend | backend-sql | P1 | tests/unit/backend/court-snooze.test.mjs |
| SNOOZE-005 | `unsnooze_thing` deletes only the caller's row and leaves no Catch Up "snooze ended" moment. | backend | backend-sql | P2 | tests/unit/backend/court-snooze.test.mjs |
| SNOOZE-006 | Snooze is private: after A snoozes, the owner or assignee B still sees the Thing in their Court. | both | backend-sql, web-e2e | P1 | PARTIAL: tests/unit/backend/court-snooze.test.mjs (missing: web-e2e) |
| SNOOZE-007 | Given the snooze time passes while Court is open, then the Thing returns without a manual reload (mobile wake timer; web has no timer, see B-03). | both | web-unit, mob-widget | P1 | tests/unit/use-court-catalogue.test.mjs; katalist_mobile/test/features/court/court_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| SNOOZE-008 | Web Thing detail: the Snooze dropdown offers 1 hour / 6 hours / Next day; a snoozed Thing shows "Until <MMM d, h:mm a>" and "Wake now", which calls `unsnooze_thing` and says "Thing is back in your Court." | web | web-unit | P2 | tests/unit/thing-detail-actions-catalogue.test.mjs |
| SNOOZE-009 | Mobile Thing detail Snooze: the receipt reads "Snoozed until HH:MM", the page closes, Undo runs unsnooze. | mobile | mob-widget | P2 | katalist_mobile/test/features/thing/thing_screen_test.dart |
| SNOOZE-010 | The mobile Snooze sheet labels tiles "Snooze <label>, until HH:MM", stacks them vertically at large text and shows "Undo for 10 seconds". | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart; katalist_mobile/test/features/court/court_catalogue_more_test.dart |
| SNOOZE-011 | Given `snooze_thing` fails, then web brings the card back with an error toast; mobile shows "Not sent" with Retry. | both | web-unit, mob-widget | P2 | tests/unit/court-stack-model.test.mjs; tests/unit/court-lane-stack-catalogue.test.mjs; katalist_mobile/test/features/court/court_deck_swipe_test.dart |
| SNOOZE-012 | Given the phone is offline, when I snooze, then the write is queued and the card stays hidden; it replays on reconnect. | mobile | mob-widget | P2 | katalist_mobile/test/data/offline_test.dart; katalist_mobile/test/features/court/court_catalogue_more_test.dart |
| SNOOZE-013 | Given the snooze list read fails on web, then previously snoozed Things stay hidden (code falls back to "nothing snoozed", see B-03). | web | web-unit | P2 | tests/unit/use-court-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| SNOOZE-014 | Given a snooze set on the phone, when the web Court is open, then the Thing disappears there too (web does not route `thing_snooze` Realtime events, see B-03). | both | web-e2e, mob-integration | P3 | PARTIAL: katalist_mobile/integration_test/court_catalogue_flows_test.dart; docs/testing/manual/02-court-things.md (missing: web-e2e; manual checklist written, not yet run; integration test analysed only, not run on a device) |
| SNOOZE-015 | A Thing under an active snooze is excluded from the nudge, ghost and follow-up Catch Up branches. | backend | backend-sql | P2 | tests/unit/backend/court-snooze.test.mjs |
| SNOOZE-016 | Court stacks never call Doorman `snooze_breakthrough`. | web | web-unit | P3 | tests/unit/court-stack-components.test.mjs |
| SNOOZE-017 | `snooze_thing` should refuse a sorted or cancelled Thing and an unbounded time (it accepts any future time today, see B-16). | backend | backend-sql | P3 | tests/unit/backend/court-snooze.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |

## 6. Undo

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| UNDO-001 | Given a mobile Court Sort, then the write is held for 10 s (Figma decision D1 said 4 s); Undo writes nothing and puts the card back in front; after 10 s the Sort is written. | mobile | mob-widget | P1 | katalist_mobile/test/features/court/court_screen_test.dart |
| UNDO-002 | Given a deferred Sort, when the app goes to the background, pauses or detaches, then the Sort is written at once. | mobile | mob-widget | P1 | katalist_mobile/test/features/court/court_screen_test.dart |
| UNDO-003 | Given a deferred Sort the server rejects after the window, then "Not sent" with Retry appears (inferred silent failure, see B-15). | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_catalogue_test.dart |
| UNDO-004 | Snooze Undo runs `unsnooze_thing` and, per spec §3, refocuses the card (code does not refocus). | mobile | mob-widget | P2 | katalist_mobile/test/features/court/court_screen_test.dart; katalist_mobile/test/features/court/court_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| UNDO-005 | Cancel Undo runs reopen and the Thing returns active for owner and assignee (server reopen fails today, see B-01). | mobile | mob-widget, backend-sql | P1 | katalist_mobile/test/features/thing/thing_screen_test.dart; tests/unit/backend/court-cancel-reopen.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| UNDO-006 | Shred Undo runs `restore_for_me`. | mobile | mob-widget | P3 | katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| UNDO-007 | Given a web Court Sort, then a 10 s Undo matching mobile is offered (web currently shows only "Nicely sorted."). | web | web-unit | P2 | tests/unit/court-lane-stack-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| UNDO-008 | Coey Inbox delete cancels the capture with an Undo action calling `rpcReopenThing`; failure says "Couldn’t bring it back." | web | web-unit | P2 | tests/unit/coey-inbox-undo-catalogue.test.mjs |

## 7. Capture (web Magic Box; mobile Toss `/toss`)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| TOSS-001 | Given a task sentence, when I press Enter (web) or Toss (mobile), then `coey_create_things` creates the Thing with an idempotency key, the receipt names it ("“<title>” tossed" with Open on web; "<title> saved" on mobile) and it appears in Court. | both | web-unit, web-e2e, mob-widget | P1 | tests/unit/magic-box-coey-flow.test.mjs; tests/unit/magic-box-capture-ux.test.mjs; tests/e2e/preview/court-golden-path.spec.ts; katalist_mobile/test/features/toss/magic_box_sheet_test.dart; katalist_mobile/test/features/toss/toss_controller_test.dart |
| TOSS-002 | A self-assigned Thing is created exactly once on a live backend. | both | web-e2e, mob-integration | P1 | PARTIAL: tests/e2e/live/beginner-ab.spec.ts; katalist_mobile/integration_test/toss_catalogue_flows_test.dart; docs/testing/manual/02-court-things.md (manual checklist written, not yet run; integration test analysed only, not run on a device) |
| TOSS-003 | A retry after a transient failure reuses the same idempotency key and creates exactly one Thing; a replayed commit is reported as replayed. | both | web-unit, mob-widget | P1 | tests/unit/magic-box-coey-flow.test.mjs; tests/unit/coey-commit-replay.test.mjs; katalist_mobile/test/features/toss/toss_controller_test.dart |
| TOSS-004 | Empty input with no file or reference cannot be tossed (web Toss disabled; mobile no-op); a file-only toss creates "Attachment: <name>". | both | web-unit, mob-widget | P1 | tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_test.dart |
| TOSS-005 | Shift+Enter inserts a newline and never submits; Enter during IME composition is ignored. | web | web-unit | P2 | tests/unit/magic-box-draft-and-destination.test.mjs |
| TOSS-006 | Mobile input stops at 1,200 characters; on web an over-long text gives "That’s longer than Coey can read at once." | both | web-unit, mob-widget | P2 | katalist_mobile/test/features/toss/toss_controller_test.dart; tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-007 | A question typed in the box opens Ask/Coey (`/coey?q=` on mobile) and creates nothing. | both | web-unit, mob-widget | P1 | tests/unit/magic-box-coey-flow.test.mjs; katalist_mobile/test/features/toss/magic_box_sheet_test.dart |
| TOSS-008 | Two people with the same first name: Coey asks with both names and nothing is created until one is chosen. | both | web-unit, mob-widget | P2 | tests/unit/magic-box-coey-flow.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-009 | "Call Ravi about GST" stays my own Thing in Next and Ravi receives nothing. | both | web-unit, mob-widget | P2 | tests/unit/magic-box-coey-flow.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-010 | "tomorrow" alone asks what should happen; "Toss anyway" still works; an obvious misspelling is fixed in the title while the typed text is kept. | both | web-unit, mob-widget | P2 | PARTIAL: tests/unit/magic-box-coey-flow.test.mjs (missing: mob-widget; mobile needs an action_time interpretation fixture) |
| TOSS-011 | Given an assignee whose connection is not accepted, when tossing, then error 42501 shows "That person needs to accept your connection request first. Your draft is kept." | both | web-unit, mob-widget | P2 | tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-012 | The Connect fix sends `send_contact_request` and says "Request sent to <first>…"; dismissing a check calls `record_check_dismissal`. | both | web-unit, mob-widget | P3 | tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-013 | Given the commit is refused, then "Couldn’t save that. Your draft is kept — try again." shows and the draft and key stay for a safe retry. | both | web-unit, mob-widget | P1 | katalist_mobile/test/features/toss/magic_box_sheet_test.dart; tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_test.dart |
| TOSS-014 | Given the phone is offline, when tossing, then "<title> saved" and "Coey will toss it when you are back online." show; files and the Bucket link are skipped with warnings. | mobile | mob-widget | P1 | katalist_mobile/test/features/toss/magic_box_sheet_test.dart |
| TOSS-015 | Given the browser is offline, when tossing, then the error toast shows and the draft is kept. | web | web-unit | P2 | tests/unit/magic-box-catalogue.test.mjs |
| TOSS-016 | Interpretation failures (timeout, network, rate limited, outdated 409, too long or unavailable 400, invalid output) map to "Coey couldn’t read this right now." with one automatic retry on mobile. | both | web-unit, mob-widget | P2 | katalist_mobile/test/features/toss/toss_controller_test.dart; PARTIAL: tests/unit/magic-box-coey-flow.test.mjs |
| TOSS-017 | Files: web refuses a file over 50 MB ("<name> is larger than 50 MB."), shows a failed chip with Retry and Remove, and never types the name into the box; mobile allows 5 files of 20 MB each and checks size before reading bytes. Parity note: the caps differ. | both | web-unit, mob-widget | P2 | tests/unit/magic-box-file-attach-states.test.mjs; tests/unit/process-file-for-upload-size-cap.test.mjs; katalist_mobile/test/features/toss/toss_controller_test.dart |
| TOSS-018 | Given the Thing is created but a file upload fails, then "Saved, but “<name>” could not be uploaded. Open the Thing to attach again." shows; a replayed commit uploads only files the Thing does not have yet. | both | web-unit, mob-widget | P2 | tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-019 | Given a Bucket destination, when the Toss commits, then `add_to_bucket` links each new Thing; on failure "Saved, but it could not be added to the bucket." shows with Retry. | both | web-unit, mob-widget | P2 | tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-020 | The draft belongs to its destination (List, Bucket or context): switching destination does not move text or files; a Toss that completes after a switch does not clear the new destination; text edited while pending survives. | both | web-unit, mob-widget | P2 | tests/unit/magic-box-destination-race.test.mjs; tests/unit/magic-box-draft-and-destination.test.mjs; katalist_mobile/test/features/toss/magic_box_sheet_test.dart; katalist_mobile/test/features/toss/toss_sheet_catalogue_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| TOSS-021 | Pasted Thing references: a Toss with only a reference needs instruction text; at most 10 references ("A draft can hold up to 10 Things."); a reference save failure after create says "The Thing was created, but its references could not be saved." | web | web-unit, web-e2e | P2 | tests/e2e/preview/thing-references.spec.ts; tests/unit/thing-reference.test.mjs |
| TOSS-022 | Calculation input shows a result; "Save as note" creates a Later note; "Copy result" copies or reports failure; task text and dates are never calculations. | both | web-unit, mob-widget | P3 | tests/unit/magic-box-calculations.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart |
| TOSS-023 | Escape moves focus out without clearing the text; outside click or Cmd+K dismissal keeps it; activation dims the page. | web | web-unit | P2 | tests/unit/magic-box-capture-ux.test.mjs; tests/unit/magic-box-interaction-blocker.test.mjs |
| TOSS-024 | While a Toss is pending, repeat submission is disabled (web) and the field is read-only (mobile). | both | web-e2e, mob-widget | P2 | tests/e2e/preview/court-golden-path.spec.ts; katalist_mobile/test/features/toss/magic_box_sheet_test.dart |
| TOSS-025 | The toss receipt collapses after 8 s, pauses on hover or focus, groups multiple Things, and offers Show in Court and Open. | web | web-unit | P3 | tests/unit/toss-feedback-lifecycle.test.mjs; tests/unit/toss-receipt.test.mjs; tests/unit/toss-feedback-model.test.mjs |
| TOSS-026 | An identity switch while a Toss is in flight emits no commit notice to the new identity. | both | web-unit, mob-widget | P2 | tests/unit/magic-box-destination-race.test.mjs; katalist_mobile/test/features/toss/magic_box_sheet_test.dart (mobile untestable without an identity seam) |
| TOSS-027 | Mobile "Ask a person" sends a DM through `get_or_create_dm` and says "Sent to <first>" with Open chat. | mobile | mob-widget | P3 | PARTIAL: katalist_mobile/test/features/toss/magic_box_sheet_test.dart |
| TOSS-028 | `/toss?listId=` and `/toss?bucketId=` open the box scoped; from a bar it opens as a floating panel, otherwise as a sheet; `/toss/how` backs out to "Magic Box". | mobile | mob-widget | P2 | katalist_mobile/test/app/router_test.dart; katalist_mobile/test/features/toss/when_and_how_test.dart |
| TOSS-029 | Given connections fail to load, then mobile retries once on Toss and otherwise shows "Couldn't load your connections…" with Retry; web says "Couldn’t load your connections. Try again in a moment." | both | web-unit, mob-widget | P2 | katalist_mobile/test/features/toss/magic_box_sheet_test.dart; tests/unit/magic-box-catalogue.test.mjs |
| TOSS-030 | Accessibility: the box is labelled "Magic Box"; person, List and Bucket suggestions are listboxes; at 200 % text the mobile sheet stays usable. | both | web-unit, mob-widget | P2 | katalist_mobile/test/features/toss/magic_box_sheet_test.dart; tests/unit/magic-box-catalogue.test.mjs |
| TOSS-031 | Given one Toss creates several Things with files, then each file is uploaded only to the Thing it belongs to (both apps upload every file to every Thing, see B-18). | both | web-unit, mob-widget | P3 | tests/unit/magic-box-catalogue.test.mjs; katalist_mobile/test/features/toss/toss_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| TOSS-032 | `create_thing` refuses an empty title, a List the caller cannot create in, an unknown assignee and a terminal start; a self-assigned Thing starts caught with a pace. | backend | backend-sql | P2 | tests/unit/backend/court-create-assign-due.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |

## 8. Thing detail

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| THING-001 | Given a Court card, when opened, then detail shows title, KT number, owner/assignee, status, pace, due, Buckets, description, comments and files (web Court modal or focus inline; mobile `/thing/:id`). | both | web-unit, mob-widget | P1 | tests/unit/court-dual-mode-workspace.test.mjs; tests/unit/inline-thing-detail-workspace.test.mjs; katalist_mobile/test/features/thing/thing_screen_test.dart |
| THING-002 | Given a deleted or inaccessible Thing, then mobile shows "That Thing was deleted or you no longer have access." with Back to Court (`/court`); the web notification panel shows "This Thing is no longer available or couldn't be loaded." with Try again. | both | web-unit, mob-widget | P1 | katalist_mobile/test/features/thing/thing_screen_test.dart; tests/unit/notification-thing-detail-catalogue.test.mjs |
| THING-003 | Given a network error on mobile detail, then Retry reloads; offline shows a banner with the pending comment count. | mobile | mob-widget | P2 | katalist_mobile/test/features/thing/thing_screen_test.dart |
| THING-004 | While detail loads on web, "Loading Thing…" (notification panel) or the overview loading state shows. | web | web-unit | P3 | tests/unit/notification-thing-detail-catalogue.test.mjs |
| THING-005 | A view-only reader sees "View only mode · You can view details and post comments." and no workflow controls, but can comment. Parity note: web derives view only from the List role; mobile treats anyone who is neither owner nor assignee as view only. | both | web-unit, mob-widget | P1 | tests/unit/court-stack-components.test.mjs; tests/unit/personal-court-lane-ui.test.mjs; tests/unit/katalist-permissions.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| THING-006 | Opening detail marks comments read: web only on the Comments tab, anchored to the latest comment; mobile on open. | both | web-unit, mob-widget | P2 | tests/unit/thing-detail-mark-read-boundary.test.mjs; katalist_mobile/test/features/thing/thing_screen_test.dart |
| THING-007 | Read state is scoped per identity on one device, syncs across tabs, and server marks only raise local ones. | both | web-unit, mob-widget | P2 | tests/unit/thing-read-state-scoping.test.mjs; tests/unit/thing-read-state-cross-tab.test.mjs; tests/unit/thing-read-state-preview-guard.test.mjs; katalist_mobile/test/data/offline_test.dart |
| THING-008 | The mobile KT chip copies "KT-<n>" on tap and the link on long press. | mobile | mob-widget | P3 | katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| THING-009 | Each Thing gets a unique, immutable reference number kept through lane changes. | backend | backend-sql | P2 | tests/unit/thing-reference-number.test.mjs |
| THING-010 | Full-screen web detail makes covered content inert and modal; closing restores focus. | web | web-unit | P2 | tests/unit/quality-things.test.mjs |
| THING-011 | Given another person changes the open Thing (comment, status, due), then detail updates live. | both | web-unit, mob-widget | P2 | tests/unit/event-invalidation-map.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| THING-012 | A cold deep link to `/thing/:id` opens the Thing and Back returns to Court; a signed-out deep link waits at sign-in and then opens. | mobile | mob-widget | P1 | katalist_mobile/test/app/router_test.dart |
| THING-013 | Tapping a push whose URL is `/?thing=<id>` opens that Thing on web; on the phone it opens `/thing/:id`. | both | manual-device | P2 | PARTIAL: docs/testing/manual/02-court-things.md (missing: manual-device; manual checklist written, not yet run) |
| THING-014 | At mobile text scale 2.0 detail stays usable; titles over 60 characters step down a size. | mobile | mob-widget | P3 | katalist_mobile/test/features/thing/thing_screen_test.dart |
| THING-015 | An identity switch while detail is open does not carry comment drafts, files or unsaved due edits into the new identity or another Thing. | web | web-unit | P2 | tests/unit/thing-detail-comment-file-unmount.test.mjs; tests/unit/thing-detail-comment-draft.test.mjs |
| THING-016 | Overview rows carry exact counts and one preview; a failed comments read shows the count as unavailable, not 0. | web | web-unit | P3 | tests/unit/thing-overview-mapping.test.mjs; tests/unit/map-thing-rows-comment-count-policy.test.mjs |
| THING-017 | An old assignment notification cannot act on a completed, cancelled or unavailable Thing. | web | web-unit | P3 | tests/unit/notification-model.test.mjs |

## 9. Description

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| DESC-001 | The owner adds and edits a formatted description (bold, italic, links, lists); save calls `set_thing_description` with the expected revision and logs `description_updated`. | both | web-unit, web-e2e, mob-widget | P1 | tests/e2e/preview/thing-description.spec.ts; tests/unit/thing-description-sql.test.mjs; tests/unit/thing-description-ui.test.mjs; katalist_mobile/test/features/thing/thing_detail_repository_test.dart |
| DESC-002 | A non-owner sees no edit control, and an empty description is hidden from non-editors. | both | web-e2e, mob-widget | P1 | tests/e2e/preview/thing-description.spec.ts; tests/unit/thing-description-ui.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| DESC-003 | A stale revision is refused ("Description changed in another session…"); mobile shows "This changed while you were working…". | both | backend-sql, mob-widget | P1 | tests/unit/thing-description-sql.test.mjs; katalist_mobile/test/features/thing/thing_detail_repository_test.dart; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| DESC-004 | Unsafe documents are refused: unknown node types, more than 3 marks, unsafe link schemes, href over 2,048, depth over 20, over 50,000 bytes, root not `doc`. | backend | backend-sql | P1 | tests/unit/thing-description-sql.test.mjs; tests/unit/thing-description.test.mjs |
| DESC-005 | Rendering drops executable attributes and unsafe links; legacy notes stay literal with newlines. | web | web-unit | P2 | tests/unit/thing-description.test.mjs |
| DESC-006 | An unsaved edit survives closing and restores; mobile asks before discarding. | both | web-e2e, mob-widget | P2 | tests/e2e/preview/thing-description.spec.ts; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| DESC-007 | A network failure on save shows an inline error and keeps the draft. | both | web-unit, mob-widget | P2 | tests/unit/thing-description-ui.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| DESC-008 | Improve with Coey: `/api/things/improve-description` checks ownership before the provider, enforces a quota and deadline, returns 413 over 64 KB, 400 for bad JSON, 502 when unavailable, 401 without a session. | both | web-unit | P2 | tests/unit/description-improve-route.test.mjs; tests/unit/description-improve-server.test.mjs; tests/unit/description-improve-document.test.mjs; tests/unit/description-improve-ui.test.mjs |
| DESC-009 | An ownership or revision change while the editor is open disables it. | web | web-unit | P2 | tests/unit/thing-description-ui.test.mjs |
| DESC-010 | The owner cannot edit the description of a sorted or cancelled Thing (mobile rule; web UI and SQL allow it, see B-11). | both | backend-sql, web-unit | P2 | tests/unit/thing-detail-actions-catalogue.test.mjs; tests/unit/backend/court-things-rls.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| DESC-011 | URLs in the description render as link cards; a preview failure leaves a clickable URL and saving still works. | web | web-e2e | P2 | tests/e2e/preview/thing-description.spec.ts |

## 10. Thing detail actions

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| ACT-001 | The owner cancels: web asks "Are you sure you want to cancel this thing?" (dismiss changes nothing; confirm calls `cancel_thing`, says "Cancelled." and closes after success); mobile cancels without asking and offers Undo. | both | web-e2e, web-unit, mob-widget | P1 | tests/e2e/preview/thing-detail-actions.spec.ts; tests/unit/thing-due-date.test.mjs; katalist_mobile/test/features/thing/thing_screen_test.dart |
| ACT-002 | A non-owner sees no Cancel. | both | web-e2e, mob-widget | P1 | tests/e2e/preview/thing-detail-actions.spec.ts; tests/unit/thing-due-date.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| ACT-003 | `cancel_thing` refuses non-owners and terminal Things, ends the current assignment, revokes any Bridge, and logs `cancelled`. | backend | backend-sql | P1 | tests/unit/backend/court-cancel-reopen.test.mjs |
| ACT-004 | The owner reopens a cancelled Thing: it returns not started and waiting for Catch for the same assignee (reopen fails today on the absorbing trigger, see B-01). | both | backend-sql, web-unit, mob-widget | P1 | tests/unit/thing-capabilities.test.mjs; tests/unit/thing-detail-actions-catalogue.test.mjs; tests/unit/backend/court-cancel-reopen.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| ACT-005 | `/api/things/reopen`: 401 without a session, 400 without `thingId`, 404 for an unseen Thing, 403 for a non-owner, 400 when not cancelled. | backend | web-unit | P1 | tests/unit/things-api-routes-catalogue.test.mjs |
| ACT-006 | When `/api/things/reopen` answers non-OK, the client falls back to `reopen_thing`; `reopen_thing` refuses non-owners and should refuse Things that are not cancelled. | both | web-unit, backend-sql | P2 | tests/unit/things-rpc-catalogue.test.mjs; tests/unit/backend/court-cancel-reopen.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| ACT-007 | "Shred for me" is offered for terminal Things or Things I neither own nor hold; it hides the Thing from my surfaces only, and Restore returns it (mobile cannot reach it on terminal Things, see B-13). | both | web-unit, mob-widget | P2 | tests/unit/katalist-foundation.test.mjs; tests/unit/katalist-freeze.test.mjs; tests/unit/thing-detail-actions-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| ACT-008 | `shred_for_me` and `restore_for_me` change only the caller's `profile_object_state`. | backend | backend-sql | P2 | tests/unit/katalist-foundation.test.mjs; tests/unit/backend/court-cancel-reopen.test.mjs |
| ACT-009 | Nudge (owner, not the holder, active Thing) calls `nudge_thing` and best-effort `/api/nudges/notify`, says "Nudged <name> about “<title>”." and respects the cooldown. | both | web-unit, mob-widget | P2 | tests/unit/katalist-multipersona.test.mjs; katalist_mobile/test/features/thing/thing_screen_test.dart; tests/unit/thing-detail-actions-catalogue.test.mjs; tests/unit/thing-actions-rpc-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| ACT-010 | Buckets from detail toggle `add_to_bucket` / `remove_from_bucket` and say "Added to Bucket." / "Removed from Bucket."; mobile uses "Where this lives". | both | web-unit, mob-widget | P2 | tests/unit/thing-detail-actions-catalogue.test.mjs; tests/unit/thing-actions-rpc-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| ACT-011 | Assign outside Katalist (owner, active): a display name plus email or phone is required; the Bridge link is issued and can be copied ("Bridge link copied."). | web | web-unit | P2 | tests/unit/katalist-foundation.test.mjs; tests/unit/thing-detail-actions-catalogue.test.mjs; tests/unit/thing-actions-rpc-catalogue.test.mjs |
| ACT-012 | The mobile More sheet offers Coey holder rows, Why is this here?, Buckets, Reassign, Copy link, Add to Magic Box and Shred for me, according to role. | mobile | mob-widget | P2 | katalist_mobile/test/features/thing/thing_screen_test.dart |
| ACT-013 | "Add to Magic Box" stages the Thing as a reference in the box (web works; mobile `/toss?thing=` is dropped by the router, see B-14). | both | web-e2e, mob-widget | P2 | tests/e2e/preview/thing-references.spec.ts; katalist_mobile/test/features/thing/thing_screen_test.dart; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart (mobile untestable without a Magic Box thingRef seam) |
| ACT-014 | Only one write runs at a time from detail; controls are disabled while busy; mobile receipts and Retry still work after the page closes. | both | web-unit, mob-widget | P2 | tests/unit/thing-detail-actions-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| ACT-015 | Mobile Coey holder actions call `coey_promise`, `coey_flag_blocker` / `coey_unblock`, `coey_serve_back` and `coey_wrong_person`, rolling back on failure. | mobile | mob-widget | P3 | katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| ACT-016 | The Court variant's More panel holds only Cancel; Sort, Cancel and Shred live in the shared detail content. | web | web-unit | P3 | tests/unit/court-stack-components.test.mjs |

## 11. Assignment and reassignment

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| ASSIGN-001 | The owner reassigns to an assignable person: `reassign_thing` runs; the new holder starts waiting for Catch with no pace; web says "Waiting for Catch."; mobile says "Tossed to <first>." and closes the page if I gave my own Thing away. | both | web-unit, mob-widget | P1 | tests/unit/katalist-regression.test.mjs; tests/unit/katalist-multipersona.test.mjs; katalist_mobile/test/features/thing/thing_sheets_test.dart; katalist_mobile/test/features/thing/thing_screen_test.dart |
| ASSIGN-002 | A caught holder can hand on; an uncaught holder is refused ("catch the Thing before handing it on"); anyone else is refused. | both | web-unit, backend-sql | P1 | tests/unit/thing-capabilities.test.mjs; tests/unit/backend/court-create-assign-due.test.mjs |
| ASSIGN-003 | The reassign list comes from `list_assignable_people`, excludes the current holder, and is searchable on mobile. | both | web-unit, mob-widget | P2 | tests/unit/assignable-people-gating.test.mjs; tests/unit/assignee-and-call-identity.test.mjs; katalist_mobile/test/features/thing/thing_sheets_test.dart |
| ASSIGN-004 | `reassign_thing` refuses an unknown assignee, the current holder ("this person already holds the Thing") and terminal Things; it deletes the old private placement. | backend | backend-sql | P1 | tests/unit/personal-court-lane-sql.test.mjs; tests/unit/backend/court-create-assign-due.test.mjs |
| ASSIGN-005 | The new holder gets an in-app notification and a Court arrival (web toast with Open; mobile Coey toast). | both | web-unit, mob-widget | P2 | tests/unit/assigned-thing-alerts.test.mjs; katalist_mobile/test/features/court/court_screen_test.dart |
| ASSIGN-006 | A profile id resolves to the actor id (actors, `list_assignable_people`, directory); a resolved actor id wins. | web | web-unit | P2 | tests/unit/assignee-and-call-identity.test.mjs |
| ASSIGN-007 | A failed reassign rolls back the optimistic assignee. | both | web-unit, mob-widget | P2 | tests/unit/query-updates-rollback.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| ASSIGN-008 | Two people reassign the same Thing at once; the second gets the server outcome and both detail views settle to the final holder. | both | web-e2e | P3 | PARTIAL: docs/testing/manual/02-court-things.md (missing: web-e2e; manual checklist written, not yet run; needs a real backend with two live sessions) |
| ASSIGN-009 | The web Reassign button is disabled when `canReassign` is false. | web | web-unit | P3 | tests/unit/thing-detail-actions-catalogue.test.mjs |
| ASSIGN-010 | Mobile has no Assign UI for `assign_thing` (`canAssign` unused); confirm with the plan whether first assignment from detail is required. | mobile | mob-widget | P3 | katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |

## 12. Due dates and the When sheet

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| DUE-001 | The owner adds a due date (date only or with time) and `set_due` runs; web says "Due date added."; labels read Today[, time] / Tomorrow / Yesterday / "MMM d". | both | web-e2e, web-unit, mob-widget | P1 | tests/e2e/preview/thing-detail-actions.spec.ts; tests/unit/thing-due-date.test.mjs; tests/unit/court-view-model.test.mjs; katalist_mobile/test/features/thing/thing_sheets_test.dart |
| DUE-002 | The owner updates ("Due date updated.") or removes ("Due date removed.") the due; Remove shows only for a saved date; clearing forces the time flag false. | both | web-e2e, web-unit | P1 | tests/e2e/preview/thing-detail-actions.spec.ts; tests/unit/thing-due-date.test.mjs |
| DUE-003 | A non-owner sees "View due date" with "Only <owner>, the owner, can change this date."; a terminal Thing says "Due dates cannot be changed on a sorted or cancelled Thing."; view only says "You have view-only access to this Thing." | both | web-e2e, web-unit, mob-widget | P1 | tests/e2e/preview/thing-detail-actions.spec.ts; tests/unit/thing-due-date.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| DUE-004 | An invalid date shows "Choose a valid date and time." and sends nothing; an unchanged value keeps Save disabled. | web | web-unit | P2 | tests/unit/thing-due-date.test.mjs |
| DUE-005 | `set_due` refuses non-owners ("only the Thing Owner can change Due") and terminal Things. | backend | backend-sql | P1 | tests/unit/backend/court-create-assign-due.test.mjs |
| DUE-006 | A date-only due is "today" until the day ends in the profile time zone, then overdue; a timed due is overdue once the moment passes. | both | web-unit, mob-widget, backend-sql | P2 | katalist_mobile/test/domain/due_test.dart; tests/unit/review-2d-sql.test.mjs; tests/unit/court-due-labels-catalogue.test.mjs; tests/unit/backend/court-create-assign-due.test.mjs (profile time zone untestable without a time-zone parameter) |
| DUE-007 | Mobile When sheet: Today / Tomorrow / Next week; past days disabled and hidden from screen readers; invalid hour or minute ignored; time-zone label; "Use what I typed"; Apply saves an exact time; Close is labelled. | mobile | mob-widget | P2 | katalist_mobile/test/features/toss/when_and_how_test.dart |
| DUE-008 | Day labels stay correct across a DST change (mobile `courtDueShort` and `snoozeSubtitle` use ±24 h, see B-19). | both | web-unit, mob-widget | P3 | katalist_mobile/test/domain/due_test.dart; tests/unit/court-due-labels-catalogue.test.mjs; katalist_mobile/test/features/court/court_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| DUE-009 | An unsaved due edit for Thing A does not appear on Thing B. | web | web-unit | P2 | tests/unit/thing-detail-comment-file-unmount.test.mjs |
| DUE-010 | "tomorrow at 6 PM" stays 18:00 before and after save on a live backend. | both | web-e2e, mob-integration | P2 | PARTIAL: tests/e2e/live/beginner-ab.spec.ts; katalist_mobile/integration_test/toss_catalogue_flows_test.dart; docs/testing/manual/02-court-things.md (manual checklist written, not yet run; integration test analysed only, not run on a device) |
| DUE-011 | A failed `set_due` rolls back the optimistic date. | both | web-unit, mob-widget | P2 | tests/unit/query-updates-rollback.test.mjs; tests/unit/thing-detail-actions-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |

## 13. Comments and thread

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| CMT-001 | Any signed-in viewer posts a comment; it appears in order; web says "Comment sent."; the composer clears only on success. | both | web-unit, web-e2e, mob-widget | P1 | tests/e2e/live/beginner-ab.spec.ts (checks 13-14); tests/unit/thing-detail-comment-draft-failure.test.mjs; katalist_mobile/test/features/thing/thing_thread_test.dart |
| CMT-002 | An empty comment with no file or reference cannot be sent. | both | web-unit, mob-widget | P2 | PARTIAL: tests/unit/thing-discussion-catalogue.test.mjs (missing: mob-widget) |
| CMT-003 | A failed send restores the draft (also after unmount, never into another Thing); mobile shows pending and failed rows with Retry and Discard and keeps focus. | both | web-unit, mob-widget | P1 | tests/unit/thing-detail-comment-draft-failure.test.mjs; katalist_mobile/test/features/thing/thing_thread_test.dart |
| CMT-004 | A retry after a lost response does not duplicate the comment (mobile `client_token` with 23505 as applied; web has no token, see B-05). | both | web-unit, mob-widget, backend-sql | P1 | katalist_mobile/test/data/repositories_test.dart; tests/unit/things-rpc-catalogue.test.mjs; tests/unit/backend/court-comments-mentions.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| CMT-005 | A comment draft for Thing A is not shown on Thing B and comes back on A. | web | web-unit | P2 | tests/unit/thing-detail-comment-draft.test.mjs |
| CMT-006 | Empty thread: web "No comments yet."; mobile "No comments yet. Say something to everyone on this Thing." | both | web-unit, mob-widget | P3 | katalist_mobile/test/features/thing/thing_thread_test.dart; tests/unit/thing-discussion-catalogue.test.mjs |
| CMT-007 | A comments read failure shows "Couldn't load comments." (web) or the inline Retry banner (mobile). | both | web-unit, mob-widget | P2 | tests/unit/thing-discussion-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| CMT-008 | Comments page by keyset, newest first, without duplicates when many share a timestamp; deleted comments are excluded. | both | web-unit, mob-widget | P2 | tests/unit/history-pages.test.mjs; katalist_mobile/test/features/thing/thing_thread_test.dart; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| CMT-009 | The mobile NEW divider sits at the previous read time and ignores my own comments. | mobile | mob-widget | P3 | katalist_mobile/test/features/thing/thing_thread_test.dart; katalist_mobile/test/features/thing/thing_landed_comments_test.dart |
| CMT-010 | A comment with a file whose preview has no storage key is refused ("Reattach this file before sending…"); a file that finishes processing after unmount still lands in its Thing; an account switch drops it. | web | web-unit | P2 | tests/unit/thing-detail-comment-file-unmount.test.mjs |
| CMT-011 | A comment by another person appears live in the open thread and raises the Court unread badge. | both | web-unit, mob-widget | P2 | tests/unit/event-invalidation-map.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| CMT-012 | With no session, posting says "Sign in to comment."; an unresolved actor says "Couldn’t resolve your actor." | web | web-unit | P3 | tests/unit/things-rpc-catalogue.test.mjs |
| CMT-013 | Composer controls are labelled ("Attach file", "Mention someone" / "Mention <name>", "Send comment"). | both | web-unit, mob-widget | P3 | tests/unit/thing-discussion-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| CMT-014 | A non-empty comment draft registers the interaction blocker, which clears when emptied. | web | web-unit | P3 | tests/unit/thing-detail-comment-draft.test.mjs |
| CMT-015 | `thing_comments` RLS: only viewers of the Thing can insert, as their own actor; outsiders cannot read comments. | backend | backend-sql | P1 | tests/unit/katalist-freeze.test.mjs; tests/unit/backend/court-comments-mentions.test.mjs |

## 14. Mentions

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| MENT-001 | Typing "@" at the start or after a space opens the menu; "@" inside an email does not. | both | web-unit, mob-widget | P1 | tests/unit/mention-trigger.test.mjs; tests/unit/thing-discussion-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| MENT-002 | Matches rank name prefix, then word prefix, then substring; web shows up to 6, mobile up to 4. | both | web-unit, mob-widget | P2 | tests/unit/mention-trigger.test.mjs; tests/unit/thing-discussion-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| MENT-003 | Candidates: web uses owner, holder, creator and List members; mobile uses owner, holder and creator; never yourself. | both | web-unit, mob-widget | P1 | tests/unit/thing-detail-mentions-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| MENT-004 | Choosing a person inserts the label and sends `mention_ids`; editing the label text away drops that id. | both | web-unit, web-e2e, mob-widget | P1 | tests/e2e/live/beginner-ab.spec.ts; tests/unit/thing-detail-mentions-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_test.dart |
| MENT-005 | The comment trigger creates one `mention` notification per connected recipient (owner, holder, creator, List owner or member), skips the author and unconnected people, never duplicates, and never blocks the comment. | backend | backend-sql | P1 | tests/unit/backend/court-comments-mentions.test.mjs |
| MENT-006 | `/api/things/notify-mention`: 401 without or with a bad bearer; 400 for a bad `commentId`; 404 for a missing comment; 403 when the caller did not write it; each notification is pushed once (`pushed_at` claim); no tokens returns `sent: 0`. | backend | web-unit | P2 | tests/unit/notify-mention-route-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| MENT-007 | Two different people with the same name can both be mentioned (web merges by name only; mobile handles collide on first name, see B-06). | both | web-unit, mob-widget | P2 | tests/unit/thing-discussion-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| MENT-008 | A real push "<name> mentioned you" arrives on a phone and opens the Thing. | both | manual-device | P2 | PARTIAL: docs/testing/manual/02-court-things.md (missing: manual-device; manual checklist written, not yet run) |
| MENT-009 | The web mention menu works by keyboard (arrows, Enter or Tab to choose, Escape to close) and is announced. | web | web-unit | P3 | tests/unit/thing-discussion-catalogue.test.mjs |

## 15. Attachments

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| FILE-001 | Adding a file runs staging upload, `reserve_thing_attachment`, `/api/things/complete-attachment`, then shows it ready ("Attached <name>" / "File added."); mobile shows "Add file" only when the viewer can comment and the Thing is active, up to 5 at once. | both | web-unit, mob-widget | P1 | tests/unit/thing-detail-upload-feedback.test.mjs; katalist_mobile/test/features/thing/thing_thread_test.dart |
| FILE-002 | Size limits: web 50 MB; mobile 20 MB and empty files refused. | both | web-unit, mob-widget | P2 | tests/unit/process-file-for-upload-size-cap.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart |
| FILE-003 | `complete-attachment`: 400 for missing fields or key mismatch; 403 when the caller did not upload it; an already ready attachment returns ok; a move failure returns 500. | backend | web-unit | P1 | tests/unit/things-api-routes-catalogue.test.mjs |
| FILE-004 | After the move succeeded but `complete_thing_attachment` failed, a retry still completes (today the second move fails, see B-08). | backend | web-unit | P2 | tests/unit/things-api-routes-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| FILE-005 | `sign-attachments` signs only `things/` paths that the caller's RLS shows as ready, at most 100, for 1 h; an outsider gets `{urls: {}}`. | backend | web-unit | P1 | tests/unit/thing-attachment-batch-signing.test.mjs |
| FILE-006 | A hung auth step ends the upload without starting later stages; a failed upload keeps its real cause and calls `abandon_pending_attachment`. | both | web-unit, mob-widget | P2 | tests/unit/thing-upload-timeout.test.mjs; tests/unit/assignee-and-call-identity.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| FILE-007 | Private signed URLs are never sent to third-party viewers; a denied PDF has no retry; an expired URL is re-signed once. | web | web-unit | P2 | tests/unit/pdf-viewer-private-file-policy.test.mjs; tests/unit/pdf-canvas-races.test.mjs |
| FILE-008 | A PDF on a Court card is a lightweight tile; detail renders it. | web | web-unit | P3 | tests/unit/thing-stack-card-pdf-overview.test.mjs |
| FILE-009 | Picking from camera or gallery and sharing a file works on a real phone. | mobile | manual-device | P3 | PARTIAL: docs/testing/manual/02-court-things.md (missing: manual-device; manual checklist written, not yet run) |
| FILE-010 | With no files, "No files attached yet" shows. | web | web-unit | P3 | tests/unit/thing-discussion-catalogue.test.mjs |

## 16. Activity timeline and history

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| ACTV-001 | Activity reads newest first, grouped by day, with Created last on a tie; unknown events still read cleanly; "load older" pages. | both | web-unit, mob-widget | P1 | tests/unit/activity-timeline.test.mjs; katalist_mobile/test/features/thing/thing_thread_test.dart |
| ACTV-002 | Empty activity says "Movement will appear here."; a failed read says "Couldn't load activity. Retry by reopening this Thing." | web | web-unit | P3 | tests/unit/thing-discussion-catalogue.test.mjs |
| ACTV-003 | History paging reaches 1,001 rows sharing one timestamp exactly once; untrusted cursors cannot inject filters. | web | web-unit | P2 | tests/unit/history-pages.test.mjs |
| ACTV-004 | Each RPC logs its event (created, caught, sorted, cancelled, reopened, reassigned, description_updated) and `thing_activity` is append-only. | backend | backend-sql | P2 | tests/unit/backend/court-things-rls.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| ACTV-005 | `/thing/:id/history` and `/thing/:id/activity` back out to the Thing; actor faces come from `resolve_actor_identities`. | mobile | mob-widget | P3 | katalist_mobile/test/features/thing/thing_thread_test.dart |
| ACTV-006 | Outsiders cannot read `thing_activity`. | backend | backend-sql | P2 | tests/unit/katalist-freeze.test.mjs; tests/unit/backend/court-things-rls.test.mjs |
| ACTV-007 | The compact Coey status summary uses the latest activity. | web | web-unit | P3 | tests/unit/coey-status-summary.test.mjs |

## 17. Link previews (`/api/link-preview`)

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| LINK-001 | A public http(s) URL returns sanitized, bounded title, description and image with `cache-control: private, max-age=3600`. | backend | web-unit | P1 | tests/unit/link-preview.test.mjs |
| LINK-002 | Private, loopback, link-local and metadata addresses are refused, including through DNS answers and up to 3 redirects. | backend | web-unit | P1 | tests/unit/link-preview.test.mjs |
| LINK-003 | Non-http(s) schemes and non-standard ports are refused; errors return `{preview: null}` with 400. | backend | web-unit | P2 | tests/unit/link-preview.test.mjs |
| LINK-004 | Without a session the route returns 401. | backend | web-unit | P2 | tests/unit/link-preview-route-catalogue.test.mjs |
| LINK-005 | More than 60 requests per minute per user return 429 "Try again shortly." | backend | web-unit | P2 | tests/unit/link-preview-route-catalogue.test.mjs |
| LINK-006 | Bodies over 512 KB are cut; a timeout or non-2xx gives no preview with `no-store`. | backend | web-unit | P3 | tests/unit/link-preview.test.mjs; tests/unit/link-preview-route-catalogue.test.mjs |
| LINK-007 | Dangerous image schemes are dropped and internal image targets fall back to a favicon. | backend | web-unit | P2 | tests/unit/link-preview.test.mjs |

## 18. Thing references

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| REF-001 | Copy a Thing from a Court card and paste it into Magic Box: it shows as a compact card. | web | web-e2e | P1 | tests/e2e/preview/thing-references.spec.ts |
| REF-002 | A pasted Thing in a comment or List chat is sent and renders as a reference card. | web | web-e2e | P2 | tests/e2e/preview/thing-references.spec.ts |
| REF-003 | Clipboard text is a reference only when every line is a supported permalink; foreign origins, unsafe schemes and extra paths are refused. | web | web-unit | P2 | tests/unit/thing-reference.test.mjs |
| REF-004 | Drafts dedupe references, keep order and cap at 10; staged references stay with their entity and identity. | web | web-unit | P2 | tests/unit/thing-reference.test.mjs |
| REF-005 | `add_thing_references` needs the caller to see the Thing and every source ("Referenced Thing not found"), drops self references and duplicates, and refuses more than 10. | backend | backend-sql | P1 | tests/unit/backend/court-references.test.mjs |
| REF-006 | Repeated calls cannot take a Thing past 10 references (today the cap is per call, see B-09). | backend | backend-sql | P3 | tests/unit/backend/court-references.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| REF-007 | `get_thing_references` returns ids only and only when the caller can see the Thing; a source the reader cannot see renders as unavailable. | backend | backend-sql | P1 | tests/unit/backend/court-references.test.mjs |
| REF-008 | The references section shows loading and a retryable error. | web | web-unit | P2 | tests/unit/quality-things.test.mjs |
| REF-009 | List rows offer the Thing menu, editable fields keep the browser menu, and cards fit a narrow phone composer. | web | web-e2e | P3 | tests/e2e/preview/thing-references.spec.ts |
| REF-010 | Comment and message reference triggers refuse too many, duplicate or invisible references. | backend | backend-sql | P2 | tests/unit/backend/court-references.test.mjs |

## 19. Session drafts

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| DRAFT-001 | A draft is kept per (composer kind, entity) and survives unmount and remount in the session; it is lost on a hard reload (in-memory store). | web | web-unit | P1 | tests/unit/session-drafts.test.mjs; tests/unit/magic-box-draft-and-destination.test.mjs |
| DRAFT-002 | Identity retirement clears every draft; a write captured under a stale epoch is dropped. | web | web-unit | P1 | tests/unit/session-drafts.test.mjs |
| DRAFT-003 | The revision counter starts at 0, rises on set and on a real clear, not on an idempotent clear; attachments survive a failed-send retry. | web | web-unit | P2 | tests/unit/session-drafts.test.mjs |
| DRAFT-004 | Mobile Magic Box drafts are per context, in memory, reset per account, saved on close and cleared after Toss or Ask; files are not kept. | mobile | mob-widget | P1 | katalist_mobile/test/features/toss/magic_box_sheet_test.dart |
| DRAFT-005 | A non-empty draft or a file still processing registers the interaction blocker. | web | web-unit | P2 | tests/unit/magic-box-interaction-blocker.test.mjs; tests/unit/thing-detail-comment-draft.test.mjs |
| DRAFT-006 | Old raw stack drafts recover as reference cards; unsupported metadata versions are dropped. | web | web-unit | P3 | tests/unit/thing-reference.test.mjs |
| DRAFT-007 | After an app kill (mobile) or reload (web) the draft is gone, as documented. | both | web-e2e, mob-integration | P3 | PARTIAL: katalist_mobile/integration_test/toss_catalogue_flows_test.dart (missing: web-e2e; integration test analysed only, not run on a device) |

## 20. Catch Up, Morning Brief and moments

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| CUP-001 | `list_catchup_moments` returns nudges to me (7 days, active Thing), naturally ended snoozes (3 days, not woke), active Doorman ghosts, follow-ups (`due_soon` / `repeated_handoff` on Things others hold) and personal dues, one row per Thing by priority then newest. | backend | backend-sql | P1 | tests/unit/review-2d-sql.test.mjs; tests/unit/backend/court-catchup.test.mjs |
| CUP-002 | `list_catchup_moments` and `surface_catchup_moment` raise "not authenticated" without a session and `anon` cannot execute them. | backend | backend-sql | P1 | tests/unit/backend/court-catchup.test.mjs |
| CUP-003 | `surface_catchup_moment` stores a receipt once, stamps `woke_at` for a snooze key, ignores an empty key; receipts are readable only by their owner. | backend | backend-sql | P1 | tests/unit/backend/court-catchup.test.mjs |
| CUP-004 | A date-only due is `due_soon` during its day and `overdue` after it; a timed due is overdue once past. | backend | backend-sql | P2 | tests/unit/review-2d-sql.test.mjs |
| CUP-005 | Client priority is nudge > snooze ended > ghost > follow-up; one Thing appears once; a surfaced nudge does not return but a later nudge does. | web | web-unit | P1 | tests/unit/catchup-logic.test.mjs |
| CUP-006 | Moments are limited to the active context, except a ghost which may come from the other context. | web | web-unit | P1 | tests/unit/catchup-context.test.mjs; tests/unit/catchup-context-preview.test.mjs |
| CUP-007 | Actions per kind follow capabilities only (catch, set pace, move now, snooze, nudge, dismiss ghost, open) and never invent permissions. | web | web-unit | P1 | tests/unit/catchup-logic.test.mjs |
| CUP-008 | A successful action shows its toast, records the receipt and advances; a failure shows the error and neither advances nor records; a receipt failure says "Action saved. Review acknowledgement could not be saved." and Retry calls only `surface_catchup_moment`. | web | web-unit | P1 | tests/unit/catchup-stack.test.mjs |
| CUP-009 | A new moment mid-review is appended without moving the selection; a moment that disappears is marked unavailable. | web | web-unit | P2 | tests/unit/catchup-stack.test.mjs |
| CUP-010 | Previous is disabled on the first moment; Next on the last says Finish and closes; the queue jumps directly to a moment; viewing a Thing inside the review does not acknowledge it. | web | web-unit | P2 | tests/unit/catchup-stack.test.mjs |
| CUP-011 | Empty Catch Up says "No Catch Up moments — dues stay on Court." / "… Due and overdue work stays on your Court." Doc-vs-code: personal dues are now moments, so the copy is out of date (see B-10). | web | web-unit | P3 | tests/unit/court-mobile-morning-brief.test.mjs; tests/unit/catchup-catalogue.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| CUP-012 | An actor or Things lookup error shows as an error, not empty; the banner stays reachable; a 403 is a confirmed access loss. | web | web-unit | P2 | tests/unit/use-catchup-error-propagation.test.mjs; tests/unit/catchup-context.test.mjs; tests/unit/court-mobile-morning-brief.test.mjs |
| CUP-013 | Morning Brief auto-open: off by default; claims once per profile, context and day; `claimed:false` does not open; an active call or a context switch during the claim suppresses it; reopen does not touch the receipt; dismiss records it. | web | web-unit, backend-sql | P1 | tests/unit/use-morning-brief.test.mjs; tests/unit/morning-brief-receipts-sql.test.mjs; tests/unit/use-morning-brief-timers.test.mjs; tests/unit/morning-brief-schedule.test.mjs |
| CUP-014 | The Morning Brief dialog has no horizontal overflow at any width; Escape dismisses and records; a demo persona makes no real RPC call. | web | web-e2e | P2 | tests/e2e/preview/morning-brief.spec.ts |
| CUP-015 | Digest category tiles filter the queue; empty tiles are disabled and announce their count. | web | web-unit | P3 | tests/unit/catchup-catalogue.test.mjs |
| CUP-016 | `decideMoment`: Quiet and Light presence rules, mute after dismissals, quiet hours (overnight wrap) except required or Move moments, session cap and surprise budget. | mobile | mob-widget | P1 | katalist_mobile/test/features/moments/engine_test.dart; katalist_mobile/test/features/moments/quiet_hours_test.dart |
| CUP-017 | A new moments session starts after 30 minutes away; quiet hours come from `notification_prefs` where off is start = end. | mobile | mob-widget | P2 | katalist_mobile/test/features/moments/controller_test.dart; katalist_mobile/test/features/moments/quiet_hours_test.dart |
| CUP-018 | Moment buttons route to the Thing, the lane or `/team/people`; the Nudge-2 primary runs Catch. | mobile | mob-widget | P2 | katalist_mobile/test/features/moments/moment_widgets_test.dart |
| CUP-019 | After a real Sort or Toss in the app, the Sorted, three-in-a-row, first-Thing and toss-to-someone moments can fire (production never calls `sorted()` / `tossed()`, see B-12). | mobile | mob-widget, mob-integration | P2 | PARTIAL: katalist_mobile/integration_test/court_catalogue_flows_test.dart (missing: mob-widget; integration test analysed only, not run on a device) — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| CUP-020 | System states map errors to session ended, offline, no access, not found or failed. | mobile | mob-widget | P2 | katalist_mobile/test/features/moments/states_test.dart |
| CUP-021 | Acting on the same moment from two devices: the second sees it unavailable and receipts stay single. | both | web-e2e, mob-integration | P3 | GAP (untestable without a shared receipts fake) |
| CUP-022 | A nudge I received stops surfacing once the Thing is reassigned away from me (the nudge branch has no visibility check; the client filters). | backend | backend-sql | P3 | tests/unit/backend/court-catchup.test.mjs — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |

## 21. Solved (Sorted) Things

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| SOLVED-001 | Sorted Things lists Things I hold that are sorted (not cancelled), any context, newest first, 30 per page. | both | web-unit, mob-widget | P1 | tests/unit/profile-solved-things.test.mjs; katalist_mobile/test/features/you/you_screen_test.dart |
| SOLVED-002 | On web the Sorted card opens the list, a row opens detail, and closing restores focus to the row. | web | web-e2e | P2 | tests/e2e/preview/profile-solved-things.spec.ts |
| SOLVED-003 | A profile with no actor gets zero rows without a query; an actor or query error rejects. | web | web-unit | P2 | tests/unit/profile-solved-things.test.mjs |
| SOLVED-004 | Sorted Things leave Court for both owner and holder. | both | web-unit, mob-widget | P1 | tests/unit/katalist-state.test.mjs; katalist_mobile/test/data/court_view_test.dart |
| SOLVED-005 | A sorted Thing offers no due, cancel, pace or status controls; Shred is still offered. | both | web-unit, mob-widget | P2 | tests/unit/thing-due-date.test.mjs; tests/unit/thing-detail-actions-catalogue.test.mjs; katalist_mobile/test/features/thing/thing_catalogue_more_test.dart — some tests FAIL on product behaviour, see docs/testing/failures/02-court-things.md |
| SOLVED-006 | Mobile rows read "Assigned by <name> · Work · Sorted <date>" or "Self-assigned · …" and page on scroll. | mobile | mob-widget | P3 | katalist_mobile/test/features/you/you_screen_test.dart |

## 22. Cross-cutting RLS and RPC grants

| ID | Case | Platform | Layer | Priority | Existing coverage |
|---|---|---|---|---|---|
| SQL-001 | `things` SELECT through `can_view_thing`: owner, holder and List members see it; creator-only and outsiders get no row. | backend | backend-sql | P1 | tests/unit/thing-overview-stats-sql.test.mjs; tests/unit/katalist-foundation.test.mjs; tests/unit/backend/court-things-rls.test.mjs |
| SQL-002 | `authenticated` cannot insert, update or delete `things` directly; every change goes through an RPC. | backend | backend-sql | P1 | tests/unit/backend/court-things-rls.test.mjs |
| SQL-003 | `anon` cannot execute any Thing, snooze, Catch Up or reference RPC. | backend | backend-sql | P1 | tests/e2e/staging/t06-rpc-readonly.spec.ts; tests/unit/backend/court-things-rls.test.mjs |
| SQL-004 | Every SECURITY DEFINER function in this area sets a fixed `search_path`. | backend | backend-sql | P2 | tests/unit/backend/court-things-rls.test.mjs |
| SQL-005 | The Realtime publication includes every table the apps watch for this area. | backend | backend-sql | P2 | tests/unit/realtime-publication-sql.test.mjs |
| SQL-006 | On staging, the overview RPCs are deployed, executable by the staging user, and counts match the caller's rows. | backend | web-e2e | P2 | tests/e2e/staging/t06-rpc-readonly.spec.ts |
| SQL-007 | `catch_and_start` (SECURITY INVOKER) refuses an outsider and changes nothing. | backend | backend-sql | P1 | tests/unit/review-2d-sql.test.mjs |

## Suspected bugs

Nothing below has been fixed. Each item is an interpretation from reading the code; please confirm before acting on it. Items marked "inferred" come from the delegated mobile read and were not traced end to end.

- **B-01 (P1). Reopen appears to always fail.** `validate_thing_transition` makes terminal states absorbing (`supabase/migrations/20260818180122_2b843573-d4d4-4f70-a6d2-a4ddd89cb1da.sql:27-39`). Both reopen paths change `work_status` and `acknowledgement` on a cancelled row: `reopen_thing` (`supabase/migrations/20260903161000_reopen_thing.sql:19-24`) and the service-role update in `server/handlers/things/reopen.post.ts:50-60` (BEFORE triggers still fire for service role). This breaks web Reopen, the Coey Inbox Undo (`src/features/court/coey/CoeyInbox.tsx:55`), and mobile Cancel Undo and Reopen. `tests/unit/coey-recurrence-sql.test.mjs:59` swallows the `reopen_thing` error with `.catch(() => undefined)`. `reopen_thing` also does not check that the Thing is cancelled.
- **B-02 (P2). The web detail default variant contradicts Catch → Sort.** `src/features/things/components/ThingStatusControls.tsx:455-495` renders a Work Status selector that calls `set_work_status` (`src/features/things/ThingDetailContent.tsx:752-757`), and the More panel's "Caught It" calls `rpcCatchThing` without starting (`ThingDetailContent.tsx:966-990`). Every current caller passes `variant="court"`, so this looks latent, but `tests/unit/katalist-rpc-routing.test.mjs` still asserts the selector.
- **B-03 (P2). Web snoozes do not wake, and fail open.** `src/features/things/personal-snooze.ts:53-59` hides any id in the map without re-checking the time, and the query (`:72-82`) has no refetch at `snoozed_until`; a Thing stays hidden until an unrelated refetch. If the `thing_snooze` read fails, `EMPTY_PERSONAL_SNOOZE` is returned and every snoozed Thing reappears. `thing_snooze` is not in the web Realtime table list (`src/features/realtime/event-invalidation-map.ts:12-26`), so a phone snooze is not reflected live.
- **B-04 (P3). Optimistic Catch on web detail shows the wrong lane.** `ThingDetailContent.tsx:685` (and `:975`) patches `personalPace: "next"`, while `catch_and_start` uses the owner's importance. The Court stack deliberately does not patch pace (`src/features/court/CourtLaneStack.tsx:662`). A Now or Later Thing jumps to Next until the refetch.
- **B-05 (P2). Web comments are not idempotent.** `src/features/things/rpc.ts:796-808` inserts into `thing_comments` without a client token, unlike mobile (`client_token`, 23505 treated as applied). A retry after a lost response creates a duplicate.
- **B-06 (P3). People with the same name cannot both be mentioned.** `src/features/mentions/mention-trigger.ts:42-53` keys the merge by lower-cased name only; the doc comment says "by id, then by name". Mobile inserts first-name handles, which also collide.
- **B-07 (P3). A permalink network error is reported as "deleted".** `src/routes/index.tsx:200-206` treats `thing == null && !isLoading` as gone, and `useThing` (`src/features/things/use-thing.ts:33`) returns `thing: null` on error, so a transient failure shows "That Thing was deleted or you no longer have access." and drops the link.
- **B-08 (P3). `complete-attachment` cannot be retried after a partial success.** `server/handlers/things/complete-attachment.post.ts:55-67` moves the file, then calls `complete_thing_attachment`; if the RPC fails, the row stays `pending` and a retry fails on the move because the staging object is gone.
- **B-09 (P3). The 10-reference cap is per call, not per Thing.** `supabase/migrations/20261009160000_thing_references.sql:49-60` checks the count of the new array only, and positions restart at 0 on each call, so repeated calls exceed 10 and produce duplicate positions.
- **B-10 (P3). Catch Up empty copy is out of date.** `src/features/catchup/CatchUpOverlay.tsx:181` and `src/features/catchup/CatchUpBanner.tsx:73` say dues stay on Court, but `20261021120000_catchup_personal_dues.sql` and `20261207120200_catchup_date_only_dues.sql` add personal dues as Catch Up moments.
- **B-11 (P3). Description edits on terminal Things differ by platform.** Web enables editing for the owner regardless of status (`ThingDetailContent.tsx:1085`) and `set_thing_description` has no terminal check (`supabase/migrations/20261014140000_thing_description.sql:53-62`); mobile allows it only on active Things.
- **B-12 (P2, mobile). Celebration moments never fire.** `MomentController.sorted()` and `tossed()` (`lib/features/moments/state/moment_controller.dart:209, 231`) have no production callers.
- **B-13 (P2, mobile). "Shred for me" cannot be reached on Thing detail.** The More button shows only for a non-view-only viewer of an active Thing (`lib/features/thing/thing_screen.dart:201`, view only = neither owner nor holder at `:237-240`), but `canShred` is true only for terminal Things or for viewers who are neither owner nor holder (`lib/domain/capabilities.dart:215`). The row at `lib/features/thing/sheets/thing_sheets.dart:138` can never show.
- **B-14 (P2, mobile). "Add to Magic Box" drops the Thing.** `thing_screen.dart:817` pushes `/toss?thing=<id>`, but the router passes only `listId` and `bucketId` (`lib/app/router.dart:121-122, 133-134`).
- **B-15 (P2, mobile, inferred). A deferred Sort that the server rejects can fail silently.** The commit closure captures the removed card's context (`lib/features/court/court_screen.dart:378`, `widgets/court_flows.dart:60`); after 10 s `runCourtWrite` sees it unmounted (`widgets/court_write.dart:21-24`) and a rejection is not stored by the outbox (`lib/data/offline/outbox.dart:171-173`). Lane rows follow the same pattern (`court_lane_screen.dart:185, 213`).
- **B-16 (P3). `snooze_thing` accepts any future time and terminal Things.** `supabase/migrations/20260918120000_catchup.sql:25-52` checks only visibility and `> now()`.
- **B-17 (P3, mobile). A cancelled left swipe still feels committed.** `lib/design/components/kt_card_deck.dart:297-299` plays the commit haptic and throws the card before the Snooze sheet opens.
- **B-18 (P3). Multi-Thing Toss uploads every file to every Thing.** Web `src/features/court/MagicBox.tsx:716-723` loops all uploadable files for each created id; mobile does the same (`lib/features/toss/state/toss_controller.dart:894-901`). This may be intended; please confirm.
- **B-19 (P3, mobile). Day labels can be wrong around DST.** `lib/features/court/court_format.dart:124-125` uses `now ± 24 h` in `courtDueShort` and `snoozeSubtitle`.
- **B-20 (P3, mobile). Hint-row targets are about 16 px tall.** `court_screen.dart:452-453` wraps them in `SizedBox(height: 16)`, below the 48 dp minimum.
- **B-21 (P3, mobile). The Nudges history read is not filtered to the viewer.** `lib/features/court/data/nudges_data.dart:66-74` filters by `created_at` only; correctness depends on `nudges` RLS.
- **B-22 (P3). The web Snooze overlay is not an accessible dialog.** `src/features/court/CourtLaneStack.tsx:1114-1150` has no dialog role, Escape handler or focus management.
- **B-23 (P3). The lane-drop refusal message can be wrong.** `CourtLaneStack.tsx:876-879` says "Only the assignee can move this Thing between lanes." also for terminal Things and blocked Coey schedules held by me.
- **B-24 (P3). Mention push can be lost.** `src/routes/api/things/notify-mention.ts:60-90` stamps `pushed_at` before sending; if `sendPush` fails, the push is never retried.
- **B-25 (P3). Web 1 hour and 6 hours snoozes use wall-clock hours.** `src/features/things/personal-snooze.ts:21-24` calls `setHours(getHours() + n)`, so across a DST change "6 hours" lasts 5 h or 7 h (found by `tests/unit/court-snooze-time-catalogue.test.mjs`).
- **B-26 (P3). The desktop loading line is unreachable.** `src/routes/index.tsx:329-337` returns the skeleton for every viewport while loading, so the polite "Loading your Court…" line in `src/features/court/CourtDesktop.tsx:679-682` never renders.
- **B-27 (P3). A failed comments read also says "No comments yet."** `src/features/things/ThingDiscussion.tsx:377` and `:561` render the error and the empty state together.
- **B-28 (P2). Web "Shred for me" cannot be reached from the Court Thing detail.** The Court variant, which every live caller uses, never offers it (`src/features/things/ThingDetailContent.tsx:642-643, 1026, 1039`). This is the web version of B-13.
- **B-29 (P3). A failed nudge push escapes as an unhandled rejection.** `src/features/things/rpc.ts:340-350` does not catch the `authedFetch` promise for `/api/nudges/notify`.
- **B-30 (P2). The signed-in Court fails an automated accessibility scan.** In demo mode, axe reports critical `aria-allowed-attr`, serious `aria-prohibited-attr` and `color-contrast`, and moderate `page-has-heading-one` on both desktop and compact Court. Desktop also has serious `nested-interactive` and moderate `heading-order`. The compact Court also has empty table headers (`src/components/katalist/ThingRow.tsx:168`) (`tests/e2e/preview/court-things-catalogue02.spec.ts`).
- **B-31 (P1, part of B-01). `activity_event` has no value 'reopened'.** `supabase/migrations/20260903161000_reopen_thing.sql:27` logs it, but no migration adds it, so fixing the trigger alone will not make reopen work.
- **B-32 (P2). Catch Up nudge moments survive a reassignment.** The nudge branch of the latest Catch Up function (`supabase/migrations/20261207120200_catchup_date_only_dues.sql:41-44`) has no visibility or current-assignee check.
- **B-33 (P3, mobile). Magic Box drafts follow the person into another destination.** `lib/features/toss/magic_box_sheet.dart:183` keys drafts by mode only, so a Work draft opens in a List box.
- **B-34 (P2, mobile). Court cards show no unread comment count.** The deck in `lib/features/court/court_screen.dart` never renders `unreadCommentCount`; only `court_search_screen.dart:250` does.
- **B-35 (P3, mobile). Snooze Undo does not bring the card back to the front.** `lib/features/court/widgets/court_flows.dart:91` only unsnoozes; `court_screen.dart:71, 96` keep the next card held.
- **B-36 (P2, mobile). An expired session on Court offers "Try again", not "Sign in".** `lib/features/court/court_screen.dart:225`; the session-expired state in `lib/design/components/system_states.dart:359` is unused.
- **B-37 (P2, mobile). A failed reopen behind Cancel Undo is silent.** `lib/features/thing/thing_screen.dart:752` (same pattern at `:719` and `:823`).
- **B-38 (P3, mobile). A stalled upload staging step never ends.** `lib/features/thing/data/thing_detail_repository.dart:457` awaits `storage.upload` with no timeout.
- **B-39 (P3, mobile). Copy and feedback drift from the catalogue.**
  - The Nudge toast leaves out the Thing's title (`thing_screen.dart:669`).
  - Removing a Thing from a Bucket says "Buckets updated." (`thing_sheets.dart:268`).
  - Mention search matches only a first-name prefix (`thing_composer.dart:85`).
  - The lane-row threshold haptic fires after release (`court_lane_screen.dart:211`).

## Coverage summary

Counts are computed from the tables above. A row whose Layer lists two or three layers counts once for each layer, so the layer totals exceed the case count.

| Measure | Count |
|---|---|
| Test cases | 337 |
| Rows with no test (GAP) | 1 |
| Rows with partial coverage (PARTIAL, or covered on one platform only) | 22 |
| Rows fully covered (a test exists on every listed layer) | 314 |
| Rows where at least one test fails on product behaviour | 42 |
| Suspected bugs | 39 |

Cases per platform: both 119, web 107, mobile 59, backend 52. Cases per priority: P1 108, P2 169, P3 60.

Cases per layer (and how many of those rows are GAP):

| Layer | Cases | GAP rows |
|---|---|---|
| web-unit | 209 | 0 |
| mob-widget | 157 | 0 |
| backend-sql | 50 | 0 |
| web-e2e | 36 | 1 |
| mob-integration | 9 | 1 |
| manual-device | 6 | 0 |

Cases per feature:

| Feature (prefix) | Cases |
|---|---|
| Court screen (COURT) | 58 |
| Capture / Toss (TOSS) | 32 |
| Card stack and gestures (DECK) | 22 |
| Catch Up and moments (CUP) | 22 |
| Catch → Sort (CATCH) | 20 |
| Snooze (SNOOZE) | 17 |
| Thing detail (THING) | 17 |
| Thing detail actions (ACT) | 16 |
| Lane moves and Buckets (LANE) | 15 |
| Comments (CMT) | 15 |
| Description (DESC) | 11 |
| Due dates (DUE) | 11 |
| Assignment (ASSIGN) | 10 |
| Attachments (FILE) | 10 |
| Thing references (REF) | 10 |
| Mentions (MENT) | 9 |
| Undo (UNDO) | 8 |
| Activity (ACTV) | 7 |
| Link previews (LINK) | 7 |
| Drafts (DRAFT) | 7 |
| RLS and grants (SQL) | 7 |
| Solved Things (SOLVED) | 6 |

Main gaps, in my reading: there is no `mob-integration` suite at all; the SQL for Sort, Cancel, Reopen, Snooze, Catch Up receipts, references and the transition trigger has no direct `backend-sql` test; no mobile test drives a real horizontal swipe on the Court screen or lane rows; the web Buckets drag panel, the web Thing-detail Snooze/Wake controls and the `/api/things/{reopen,complete-attachment,notify-mention}` routes have no tests; and there is no signed-in accessibility scan of Court.

Update, 7 Dec 2026 (Phase 2). Every row except CUP-021 now has a test or, for the manual-device rows and ASSIGN-008, a manual checklist entry. Counts above are after Phase 2; before it there were 96 GAP rows, 82 partial and 159 full.

"Fully covered" means that a test naming the row's ID exists on each listed layer. It does not prove that every clause of the row is asserted.

- Some of the new tests fail on product behaviour. Those are kept as written and listed in `docs/testing/failures/02-court-things.md`, together with the cases that cannot be tested without a seam or a real backend.
- The manual-device and live two-account rows have a checklist in `docs/testing/manual/02-court-things.md`, which has not been run yet. They stay partial until someone runs it.
- The mobile integration tests were checked with `flutter analyze` only. They were never run on a device.
- Catalogue wording to review:
  - SNOOZE-004: `authenticated` has all table privileges under the Supabase default grants, and row-level security is what blocks writes.
  - TOSS-032: a self-assigned Thing starting "waiting for Catch" looks deliberate in `20260820133000_create_thing_waiting_owner_nudge.sql`.

