# Catalogue 02 — Court and Things: failing tests and untestable cases

Generated on 7 Dec 2026 from the Phase 2 test run for `docs/testing/catalogue/02-court-things.md`.

Every test below asserts the intended behaviour from its catalogue row. Each is kept exactly as written, with no skip, todo or weakening. The "likely cause" column is an interpretation from reading the code. Please confirm it before changing anything.

Paths are relative to `KatalistWeb_dev/` unless they start with `katalist_mobile/`. Mobile paths under `lib/` are relative to `katalist_mobile/`.

## 1. Tests that fail because of the product

### Web unit (`tests/unit/`)

| ID | test file : test name | what fails | likely cause file:line |
|---|---|---|---|
| DECK-022 | court-lane-stack-catalogue.test.mjs : "DECK-022: the Snooze overlay is a named dialog and focus moves into it" | The overlay has no `role="dialog"`, no accessible name, and focus stays on the card. | `src/features/court/CourtLaneStack.tsx:1114-1150` (B-22) |
| DECK-022 | court-lane-stack-catalogue.test.mjs : "DECK-022: Escape closes the Snooze overlay and focus returns to the card" | Escape leaves "Snooze for…" open. | `src/features/court/CourtLaneStack.tsx:1114-1150` has no key handler, and `:816-820` handles only the arrow keys (B-22). |
| DECK-022 | court-lane-stack-catalogue.test.mjs : "DECK-022: Tab from the last Snooze control stays inside the overlay" | There is no dialog, so there is no focus trap. | `src/features/court/CourtLaneStack.tsx:1114-1150` (B-22) |
| UNDO-007 | court-lane-stack-catalogue.test.mjs : "UNDO-007: a web Court Sort offers an Undo action, matching mobile's 10 s receipt" | `toast.success("Nicely sorted.")` carries no action and no duration. | `src/features/court/CourtLaneStack.tsx:641-642` |
| SNOOZE-007 | use-court-catalogue.test.mjs : "SNOOZE-007: when the snooze time passes while Court is open, the Thing returns without a manual reload" | The Thing stays hidden after `snoozed_until` has passed. | `src/features/things/personal-snooze.ts:53-59` does not re-check the time, and `:75-80` has no refetch at the wake time (B-03). |
| SNOOZE-013 | use-court-catalogue.test.mjs : "SNOOZE-013: when the snooze list cannot be read, a Thing snoozed on the server is not shown as active" | When the `thing_snooze` read fails, `EMPTY_PERSONAL_SNOOZE` is returned and the snoozed Thing shows in Now. | `src/features/things/personal-snooze.ts:81` (B-03) |
| SNOOZE-002 | court-snooze-time-catalogue.test.mjs : "SNOOZE-002: 6 hours is six real hours across the DST start night" | The snooze lasts 5 h. 23:00 EST + "6 hours" wakes at 05:00 EDT. | `src/features/things/personal-snooze.ts:21-24` adds wall-clock hours with `setHours`, not elapsed time (new, B-25). |
| SNOOZE-002 | court-snooze-time-catalogue.test.mjs : "SNOOZE-002: 6 hours is six real hours across the DST end night" | The snooze lasts 7 h. 22:00 EDT + "6 hours" wakes at 04:00 EST. | `src/features/things/personal-snooze.ts:21-24` (B-25) |
| COURT-007 | court-route-catalogue.test.mjs : "COURT-007: while the first live load is pending, desktop announces "Loading your Court…" in a polite live region" | The page returns the skeleton for every viewport, so CourtDesktop's polite "Loading your Court…" line never renders. | `src/routes/index.tsx:329-337` returns early. The unreachable line is `src/features/court/CourtDesktop.tsx:679-682` (new, B-26). |
| COURT-033 | court-route-catalogue.test.mjs : "COURT-033: a permalink read that fails with a network error is not reported as deleted and keeps the link" | A network error shows "That Thing was deleted or you no longer have access." and clears the URL. | `src/routes/index.tsx:200-206` ignores `error` from `useThing` (`src/features/things/use-thing.ts:33`) (B-07). |
| FILE-004 | things-api-routes-catalogue.test.mjs : "FILE-004: a retry after the move succeeded but complete_thing_attachment failed still completes" | The retry fails on the move because the staging object has already gone. | `server/handlers/things/complete-attachment.post.ts:55`, `:62` (B-08) |
| CMT-004 | things-rpc-catalogue.test.mjs : "CMT-004: a web comment insert carries a client_token so a retry after a lost response cannot duplicate it" | The web comment insert has no `client_token`. | `src/features/things/rpc.ts:798-807` (B-05) |
| CMT-004 | things-rpc-catalogue.test.mjs : "CMT-004: a duplicate client_token (23505) on retry is treated as already applied, not as an error" | A 23505 error is thrown to the caller instead of being treated as applied. | `src/features/things/rpc.ts:798-807` (B-05) |
| CMT-007 | thing-discussion-catalogue.test.mjs : "CMT-007: a comments read failure does not also claim "No comments yet." (court)" | A failed read shows both "Couldn't load comments." and "No comments yet.". | `src/features/things/ThingDiscussion.tsx:377`, `:561` (new, B-27) |
| CMT-007 | thing-discussion-catalogue.test.mjs : "CMT-007: a comments read failure does not also claim "No comments yet." (default)" | Same as the row above, in the default variant. | `src/features/things/ThingDiscussion.tsx:377`, `:561` (B-27) |
| MENT-007 | thing-discussion-catalogue.test.mjs : "MENT-007: two different people with the same name both stay mentionable" | The two people are merged by lower-cased name, so one of them disappears. | `src/features/mentions/mention-trigger.ts:47` (B-06) |
| MENT-006 | notify-mention-route-catalogue.test.mjs : "MENT-006: a push that fails to send is not recorded as pushed, so a retry can still deliver it once" | `pushed_at` is claimed before `sendPush`, so a failed push is never retried. | `src/routes/api/things/notify-mention.ts:65`, `:86` (B-24) |
| TOSS-031 | magic-box-catalogue.test.mjs : "TOSS-031: one Toss that makes several Things uploads each file once, not to every Thing" | Every file is uploaded to every created Thing. | `src/features/court/MagicBox.tsx:716-718` (B-18; may be intended, please confirm) |
| CUP-011 | catchup-catalogue.test.mjs : "CUP-011: the empty Morning Brief banner does not claim dues stay on Court" | The copy still says dues stay on Court. | `src/features/catchup/CatchUpBanner.tsx:73` (B-10) |
| CUP-011 | catchup-catalogue.test.mjs : "CUP-011: the empty Morning Digest does not claim due and overdue work stays on Court" | Same out-of-date copy. | `src/features/catchup/CatchUpOverlay.tsx:181` (B-10) |
| CATCH-009 | thing-detail-actions-catalogue.test.mjs : "CATCH-009: the default variant offers no Work Status selector and no catch-only "Caught It" button" | The default variant still renders the Work Status selector and "Caught It". | `src/features/things/components/ThingStatusControls.tsx:455-495`; `src/features/things/ThingDetailContent.tsx:966-990` (B-02) |
| ACT-004 | thing-detail-actions-catalogue.test.mjs : "ACT-004: the owner of a cancelled Thing gets a Reopen control in the Court detail that calls reopen" | There is no Reopen control. | `src/features/things/ThingDetailContent.tsx:41` imports `rpcReopenThing` but never uses it, and the More-actions list at `:642-651` leaves it out. |
| ACT-004 | thing-detail-actions-catalogue.test.mjs : "ACT-004: the owner of a cancelled Thing gets a Reopen control in the default detail that calls reopen" | Same as the row above. | `src/features/things/ThingDetailContent.tsx:41`, `:642-651` |
| CATCH-016 | thing-detail-actions-catalogue.test.mjs : "CATCH-016: Catch from the Thing detail puts the Thing in the owner's importance lane, not a hard-coded Next" | The optimistic patch sets `personalPace: "next"`. | `src/features/things/ThingDetailContent.tsx:685`; `src/features/notifications/NotificationPanel.tsx:77` (B-04) |
| DESC-010 | thing-detail-actions-catalogue.test.mjs : "DESC-010: the owner cannot edit the description of a sorted Thing" | The editor is enabled. | `src/features/things/ThingDetailContent.tsx:1085`, `:1231` (`canEdit` ignores terminal status) (B-11) |
| DESC-010 | thing-detail-actions-catalogue.test.mjs : "DESC-010: the owner cannot edit the description of a cancelled Thing" | Same as the row above. | `src/features/things/ThingDetailContent.tsx:1085`, `:1231` (B-11) |
| ACT-007 | thing-detail-actions-catalogue.test.mjs : "ACT-007: "Shred for me" is reachable on a sorted Thing in the Court detail (the variant every caller uses)" | The Court variant offers no Shred. | `src/features/things/ThingDetailContent.tsx:642-643`, `:1026`, `:1039` (new, B-28) |
| ACT-007 | thing-detail-actions-catalogue.test.mjs : "ACT-007: "Shred for me" is reachable in the Court detail for a Thing I neither own nor hold" | Same as the row above. | `src/features/things/ThingDetailContent.tsx:642-643`, `:1026`, `:1039` (B-28) |
| SOLVED-005 | thing-detail-actions-catalogue.test.mjs : "SOLVED-005: a sorted Thing in the Court detail offers no due, cancel, pace or status controls, but still offers Shred" | The Shred check fails. The other controls are correctly hidden. | `src/features/things/ThingDetailContent.tsx:642-643` (B-28) |
| ACT-009 | thing-actions-rpc-catalogue.test.mjs : "ACT-009: a failing push neither fails the nudge nor escapes as an unhandled rejection (best effort)" | The nudge succeeds, but the failed `/api/nudges/notify` fetch escapes as an unhandled rejection. | `src/features/things/rpc.ts:340-350` needs `.catch(() => {})` on the `authedFetch` call (new, B-29). |

### Web e2e (`tests/e2e/preview/`)

| ID | test file : test name | what fails | likely cause file:line |
|---|---|---|---|
| COURT-051 | court-things-catalogue02.spec.ts : "COURT-051: the signed-in Court has no automated accessibility violations" | **preview-desktop:** axe reports critical `aria-allowed-attr` (1 node), serious `aria-prohibited-attr` (1), serious `color-contrast` (16), serious `nested-interactive` (3), moderate `heading-order` (2) and moderate `page-has-heading-one` (1). **preview-tablet-portrait:** critical `aria-allowed-attr` (1), serious `aria-prohibited-attr` (1), serious `color-contrast` (1), minor `empty-table-header` (2) and moderate `page-has-heading-one` (1). | Only the empty headers are traced so far: `src/components/katalist/ThingRow.tsx:168` renders `<th className="w-8 pb-2" />`, used by `src/routes/index.tsx:129`. The other nodes are listed in the run's `test-results/court-things-catalogue02-*-accessibility-violations-*/error-context.md` and are not traced to lines yet (new, B-30). |

### Backend SQL (`tests/unit/backend/`, PGLite through `tests/support/supabase-rls-harness.mjs`)

| ID | test file : test name | what fails | likely cause file:line |
|---|---|---|---|
| ACT-004 | court-cancel-reopen.test.mjs : "ACT-004: the owner reopens a cancelled Thing; it returns not started and waiting for Catch for the same assignee" | `reopen_thing` raises "this Thing is cancelled and can no longer change". | `supabase/migrations/20260818180122_2b843573-d4d4-4f70-a6d2-a4ddd89cb1da.sql:27-37` (absorbing trigger). The update is at `20260903161000_reopen_thing.sql:19-24` (B-01). |
| UNDO-005 | court-cancel-reopen.test.mjs : "UNDO-005: Cancel Undo runs reopen and the Thing is active again for owner and assignee" | Same as the row above. | Same as the row above (B-01). |
| ACT-006 | court-cancel-reopen.test.mjs : "ACT-006: reopen_thing deliberately refuses a Thing that is not cancelled" | There is no "not cancelled" check. On an active Thing the call fails only because of side effects (a missing enum value, or the acknowledgement rule). | `supabase/migrations/20260903161000_reopen_thing.sql:15-19` |
| ACTV-004 | court-things-rls.test.mjs : "ACTV-004: cancel and reopen each log their event" | Reopen fails, and the event `'reopened'` is not a value of `activity_event`. | `supabase/migrations/20260903161000_reopen_thing.sql:27`. No migration adds the enum value, so fixing B-01 also needs `ALTER TYPE public.activity_event ADD VALUE 'reopened'` (new, B-31). |
| TOSS-032 | court-create-assign-due.test.mjs : "TOSS-032: a self-assigned Thing starts caught with a pace" | A self-assigned Thing starts `waiting_for_catch`. | This looks deliberate: `supabase/migrations/20260820133000_create_thing_waiting_owner_nudge.sql:1`, `:61`, `:72`. The catalogue row is probably out of date; please confirm with the product owner. |
| SNOOZE-017 | court-snooze.test.mjs : "SNOOZE-017: snooze_thing refuses a sorted or cancelled Thing" | A snooze on a terminal Thing is accepted. | `supabase/migrations/20260918120000_catchup.sql:25-55` (B-16) |
| SNOOZE-017 | court-snooze.test.mjs : "SNOOZE-017: snooze_thing refuses an unbounded time" | A time ten years ahead, and `'infinity'`, are accepted. | `supabase/migrations/20260918120000_catchup.sql:42` (B-16) |
| CUP-022 | court-catchup.test.mjs : "CUP-022: a nudge I received stops surfacing once the Thing is reassigned away from me" | The former holder still gets the `nudge:<id>` moment for a Thing they can no longer see. | `supabase/migrations/20261207120200_catchup_date_only_dues.sql:41-44`: the nudge branch has no visibility or current-assignee check (new, B-32). |
| REF-006 | court-references.test.mjs : "REF-006: repeated calls cannot take a Thing past 10 references" | Two calls of 6 references each leave 12 rows, and positions restart at 0. | `supabase/migrations/20261009160000_thing_references.sql:49-50` (B-09) |
| DESC-010 | court-things-rls.test.mjs : "DESC-010: the owner cannot edit the description of a sorted or cancelled Thing" | The edit succeeds and the revision goes up. | `supabase/migrations/20261014140000_thing_description.sql:48-68` has no `work_status` check (B-11). |

### Existing test that hides a product failure (not edited)

| ID | test file : test name | what fails | likely cause file:line |
|---|---|---|---|
| ACT-004 / UNDO-005 | tests/unit/coey-recurrence-sql.test.mjs:59 | The test passes, but only because it swallows the `reopen_thing` error with `.catch(() => undefined)`. It hides B-01. As instructed, it was not edited. | `supabase/migrations/20260818180122_*.sql:27-37`; `20260903161000_reopen_thing.sql:27` |

### Mobile widget (`katalist_mobile/test/`)

| ID | test file : test name | what fails | likely cause file:line |
|---|---|---|---|
| DECK-020 | test/features/court/court_deck_swipe_test.dart : "DECK-020: a left swipe whose Snooze sheet is dismissed plays no commit haptic" | The commit haptic plays before the Snooze sheet is confirmed. | `lib/design/components/kt_card_deck.dart:297` (B-17) |
| DECK-018 | test/features/court/court_deck_swipe_test.dart : "DECK-018: the lane-row threshold haptic fires while dragging, before release" | The haptic fires only after release. | `lib/features/court/court_lane_screen.dart:211` |
| COURT-018 | test/features/court/court_catalogue_test.dart : "COURT-018: a cold Court load that fails with SessionExpiredException offers Sign in, not Try again" | A generic error with "Try again" shows, and no "Sign in". | `lib/features/court/court_screen.dart:225`. The session-expired state at `lib/design/components/system_states.dart:359` is unused. |
| COURT-053 | test/features/court/court_catalogue_test.dart : "COURT-053: SNOOZE, N OF M and CATCH hint controls are at least 48 dp tall" | The hint-row targets are about 13 dp tall. | `lib/features/court/court_screen.dart:452-453` (B-20) |
| UNDO-005 | test/features/thing/thing_catalogue_test.dart : "UNDO-005: when the reopen behind Cancel Undo fails, the person is told" | A failed reopen is never shown. | `lib/features/thing/thing_screen.dart:752`; the same pattern is at `:719` and `:823`. |
| COURT-022 | test/features/court/court_catalogue_more_test.dart : "COURT-022: the Court card shows "2 new comments"" | The Court card shows no unread count. | `lib/features/court/court_screen.dart` `_deck` (about line 364) never renders `unreadCommentCount`. Only `court_search_screen.dart:250` shows it. |
| UNDO-004 | test/features/court/court_catalogue_more_test.dart : "UNDO-004: Snooze Undo unsnoozes and brings the card back to the front of the deck" | After Undo the deck stays on the next card. | `lib/features/court/widgets/court_flows.dart:91`; `lib/features/court/court_screen.dart:71`, `:96` (`_heldId` is not refocused) |
| DUE-008 | test/features/court/court_catalogue_more_test.dart : "DUE-008: "Tomorrow" and "Yesterday" stay right on the night before and after a DST change" | Fails only with `TZ=America/New_York`: a Thing due 14 Mar reads "Sun 14 Mar" at 23:30 on 13 Mar. It passes in the machine's IST zone. | `lib/features/court/court_format.dart:124-125` (B-19) |
| ACT-007 / UNDO-006 | test/features/thing/thing_catalogue_more_test.dart : "ACT-007 / UNDO-006: a view-only reader can Shred for me, and Undo restores it" | A view-only reader gets no More button. | `lib/features/thing/thing_screen.dart:201` (B-13) |
| ACT-007 / SOLVED-005 | test/features/thing/thing_catalogue_more_test.dart : "ACT-007 / SOLVED-005: a sorted Thing still offers Shred for me" | A sorted Thing gets no More button. | `lib/features/thing/thing_screen.dart:201` (B-13) |
| ACT-009 | test/features/thing/thing_catalogue_more_test.dart : "ACT-009: Nudge confirms with "Nudged Ravi about “<title>”."" | The toast is "Nudged Ravi.". | `lib/features/thing/thing_screen.dart:669` |
| ACT-010 | test/features/thing/thing_catalogue_more_test.dart : "ACT-010: removing from a Bucket says "Removed from Bucket."" | The toast is "Buckets updated.". | `lib/features/thing/sheets/thing_sheets.dart:268` |
| MENT-002 | test/features/thing/thing_catalogue_more_test.dart : "MENT-002: a surname prefix also matches ("@Ku" finds Ravi Kumar), name prefix first" | No suggestion appears. | `lib/features/thing/widgets/thing_composer.dart:85` |
| MENT-007 | test/features/thing/thing_catalogue_more_test.dart : "MENT-007: two people called Ravi can both be mentioned" | Only the second Ravi is sent. | `lib/features/thing/widgets/thing_composer.dart:46`, `:96` (B-06) |
| FILE-006 | test/features/thing/thing_catalogue_more_test.dart : "FILE-006: a hung staging step ends the upload without starting later stages" | The upload is still pending after 3 minutes of fake time. | `lib/features/thing/data/thing_detail_repository.dart:457`: `storage.upload` has no timeout. |
| TOSS-031 | test/features/toss/toss_catalogue_more_test.dart : "TOSS-031: a Toss that makes several Things uploads each file once, not to every Thing" | The uploads are `['invoice.pdf', 'invoice.pdf']`. | `lib/features/toss/state/toss_controller.dart:894` (B-18) |
| TOSS-020 | test/features/toss/toss_sheet_catalogue_test.dart : "TOSS-020: a draft typed for Work does not follow me into a List destination" | The List box opens with the Work draft. | `lib/features/toss/magic_box_sheet.dart:183`: drafts are keyed by mode only (new, B-33). |
| CUP-019 | test/features/court/court_catalogue_round3_test.dart : "CUP-019: a real swipe Sort on the deck calls the moments engine sorted()" | The Sort write is sent (`sort t2`), but `MomentController.sorted()` is never called, so no Sorted moment can fire. | `lib/features/moments/state/moment_controller.dart:209`, `:231`: nothing in the Court calls it (B-12). |
| CUP-021 | test/features/notifications/catchup_two_devices_test.dart : "CUP-021: the second device sees the moment as unavailable and no second receipt is written" | The second device, whose brief was loaded before the first device acted, catches the Thing again and writes a second receipt. It never shows "This moment is no longer available." | `lib/features/notifications/screens/brief_moment_screen.dart:147-179`: `_run` writes the action and the receipt without first checking that the moment is still open. |

### Mobile integration (`katalist_mobile/integration_test/`, checked with `flutter analyze` only, never run on a device)

| ID | test file : test name | what fails | likely cause file:line |
|---|---|---|---|
| CUP-019 | integration_test/court_catalogue_flows_test.dart : "CUP-019: a real swipe Sort in Court tells the moments engine, so Sorted moments can fire" | Not run. It is expected to fail because no production code calls `MomentController.sorted()`. | `lib/features/moments/state/moment_controller.dart:209`, `:231` (B-12) |
| CUP-021 | integration_test/catchup_two_devices_catalogue02_test.dart : "CUP-021: on a device, a moment handled on the other phone reads unavailable and receipts stay single" | Not run. Expected to fail for the same reason as the widget test. | `lib/features/notifications/screens/brief_moment_screen.dart:147-179` |

## 2. Untestable without a seam, or needs a real backend

| ID | status | change needed |
|---|---|---|
| CMT-004 (full web retry) | untestable without seam | `rpcComment` needs a `clientToken` parameter that is kept in the comment draft. Until then only the missing token is asserted. |
| DUE-006 (profile time zone) | untestable without seam | `src/features/court/court-view-model.ts` formats in the browser zone. The due label and filter functions need a time-zone parameter. The SQL also uses a fixed `due_at + interval '1 day'`. |
| ACT-013 (mobile) | untestable without seam | `lib/app/router.dart:107-134` drops `?thing=`, and `MagicBoxSheet` has no reference input. Needs a `thingRef` parameter plus router wiring (B-14). Treat as failing. |
| TOSS-026 (mobile) | untestable without seam | Needs an identity input or a provider seam on `MagicBoxView`. |
| CATCH-019 (mobile) | untestable without seam | Nothing maps `SessionExpiredException` to sign-out or a redirect. Needs that wiring, or an AuthGate seam in `CourtHarness`. |
| FILE-002 (mobile thread picker) | untestable without seam | `FilePicker.pickFiles` is called statically (`lib/features/thing/thing_thread_screen.dart:748`). The limits are covered one layer down. |
| ASSIGN-008, COURT-048, CATCH-002, CATCH-014, SNOOZE-014, TOSS-002, DUE-010, CUP-021 (live) | needs real backend | They need two live accounts (and a device for the mobile half). All except ASSIGN-008 are written as integration tests. All are listed in `docs/testing/manual/02-court-things.md`. |

## 3. Notes on catalogue rows

- **SNOOZE-004:** the row says `authenticated` has SELECT only. With the Supabase default grants, `authenticated` has all table privileges on `thing_snooze`, `catchup_receipts`, `things` and `thing_activity`. Row-level security is what blocks direct writes, and the tests assert that writes are refused.
- **TOSS-032:** see the backend row above. Starting self-assigned Things as waiting looks deliberate.
- **CMT-013 (web):** the send buttons are named "Send" and "Post".
- **DUE-003:** the mobile wording differs from the web wording. This is a parity gap, not a test failure.
- **CATCH-020, ACT-003 and SQL-001** seed rows directly as postgres, because no RPC can create those states.
- **SNOOZE-006 (observation, no test yet):** in the preview Court, after Priya snoozed "Approve the final release checklist" in an earlier run, the lane card went away, but the Catch Up capsule still listed the snoozed Thing as "Overdue". The live SQL excludes active snoozes (`20260922140000_catchup_excludes_active_snooze.sql`); the preview Catch Up source may not. Please confirm before treating it as a bug.
