# Catalogue 07 — Cross-cutting: failing tests and decisions needed

This file was written on 7 Dec 2026 from the test run for `docs/testing/catalogue/07-cross-cutting.md`.

Every test below asserts the intended behaviour from its catalogue row. Each one is kept as written: none
is skipped, marked as a todo or weakened. The "likely cause" column is an interpretation from reading the
code, so please confirm it before changing anything.

Paths are relative to `KatalistWeb_dev/` unless they start with `katalist_mobile/`. All web end-to-end runs
used demo mode with `VITE_SUPABASE_URL=http://127.0.0.1:9`, and every xc spec also fails if any request
reaches a hosted Supabase project. No spec in this file needs a real backend.

## 1. Tests that fail because of the product

### Web unit (`tests/unit/`)

| ID | Test file : test name | What fails | Likely cause |
| --- | --- | --- | --- |
| XC-TIME-002 | `tests/unit/xc-time-zones.test.mjs` : "a date-only due set in IST for 10 Dec reads as Dec 10 for an assignee in New York" | The label is "Dec 9". | `src/features/court/court-view-model.ts:162-180` formats the stored instant in the viewer's zone; date-only dues are stored as an instant (local midnight in `src/features/things/ThingDetailContent.tsx:795`, noon in the chosen zone in `thought-commit.ts:29-31`), so the calendar date moves for viewers west of the writer. |
| XC-TIME-002 | `tests/unit/xc-time-zones.test.mjs` : "on 10 Dec in New York the IST date-only due is 'Today', not 'Tomorrow' or 'Yesterday'" | The label is "Yesterday". | Same as above. |
| XC-TIME-005 | `tests/unit/xc-time-zones.test.mjs` : "Snooze '1 hour' wakes exactly 60 minutes later across the US fall-back change" | The snooze lasts 120 minutes. | `src/features/things/personal-snooze.ts:22` uses `setHours(getHours() + 1)`, which is wall-clock arithmetic, not a duration. |
| XC-TIME-006 | `tests/unit/xc-time-zones.test.mjs` : "Snooze '6 hours' is 360 minutes across the spring-forward and fall-back changes" | The snooze lasts 300 minutes across spring forward. | `src/features/things/personal-snooze.ts:24`, same cause. |
| XC-TEXT-009 | `tests/unit/xc-text-and-links.test.mjs` : "initialsOf never returns half of an emoji" | It returns a lone surrogate (`\ud83dR`). | `src/features/code-activity/format.ts:40-46` indexes UTF-16 code units (`parts[0][0]`, `slice(0, 2)`), not grapheme clusters. |
| XC-TEXT-009 | `tests/unit/xc-text-and-links.test.mjs` : "PersonAvatar shows whole characters for a name that starts with an emoji" | The fallback initial is half of a surrogate pair. | `src/components/katalist/PersonAvatar.tsx` builds initials by code unit. |
| XC-TEXT-012 | `tests/unit/xc-text-and-links.test.mjs` : "PersonAvatar for an empty name does not show another person's initial" | An empty or "someone" name shows "P" and may show Priya's photo. | `src/components/katalist/PersonAvatar.tsx:42` replaces a missing name with the stand-in "Priya". |
| XC-INJ-010 | `tests/unit/xc-push-service-worker.test.mjs` : "a click on a push whose url is another site opens the app home, not that site" | `openWindow` receives the external URL. | `public/firebase-messaging-sw.js:31-38` passes `data.url` through without checking that it is same-origin. |
| XC-INJ-011 | `tests/unit/xc-push-service-worker.test.mjs` : "with a Katalist tab open on another List, the click navigates that tab to the right List" | The open tab is not navigated; a second window opens. | `public/firebase-messaging-sw.js:35` matches with `client.url.includes(url)` and never calls `client.navigate`. |
| XC-TEXT-011 | `tests/unit/xc-round2-text.test.mjs` : "XC-TEXT-011: web people search escapes %, _ and \ so they match literally (rpc.ts:76)" | The pattern is built as `%${searchName}%` without escaping, so `50%off` becomes `%50%off%`. | `src/features/things/rpc.ts:76`; the same at `:850` and `:864` (`resolveToProfileUuid`). |
| XC-SESS-002 | `tests/unit/xc-round2-session-notes.test.mjs` : "XC-SESS-002: an autosave with an expired session keeps the note text and asks to sign in again; after sign-in the save completes" | The text is kept and Retry saves, but no sign-in message shows; only "Couldn’t save — retry". | `src/features/buckets/BucketNotesWorkspace.tsx:125-128`; no 401 mapping in `src/lib/domain-error.ts`. |
| XC-SESS-003 | `tests/unit/xc-round2-session-comment.test.mjs` : "XC-SESS-003: an expired session on comment send keeps the draft and asks the person to sign in again" | The draft is kept, but the toast reads "JWT expired". | `src/lib/domain-error.ts:40-58`, called from `src/features/things/use-thing-comments.ts:210`. |
| XC-SESS-003 | `tests/unit/xc-round2-session-description.test.mjs` : "XC-SESS-003: an expired session on description save keeps the text and asks the person to sign in again" | The text is kept, but the alert reads "JWT expired". | `src/features/things/description/ThingDescription.tsx:330-333` shows the raw message from `save-description.ts:33`. |
| XC-SESS-004 | `tests/unit/xc-round2-session-settings.test.mjs` (Coey presence, Quiet hours, Working time) | The values revert (Working time makes no saved claim), but the messages are "Couldn’t save that. Try again.", the raw "JWT expired" and "Couldn’t save your working time. Try again.", not a sign-in message. | `CoeyPresenceSettings.tsx:20`, `QuietHoursSettings.tsx:20`, `WorkingTimeSettings.tsx:58`. |
| XC-API-002 | `tests/unit/xc-round2-api.test.mjs` : "XC-API-002: /api/code-activity/workspace-source refuses a collaborator who is not the List owner and records nothing" | A collaborator gets 200 and the source is recorded. | No owner check in `src/features/code-activity/server/workspace.server.ts:64-68`, `:369`, `:388` or SQL `20261008100000_code_activity_workspace_creation.sql:48`. Decision needed: collaborators may confirm (same file `:142`). |
| XC-DLG-001 | `tests/unit/xc-round2-dialogs.test.mjs`, `tests/unit/xc-round2-dialogs-court.test.mjs` : focus return for AddToBucketDialog, StartCallDialog, ListInviteDialog, ScheduleMeetingDialog, NewGroupDialog, CreateFromChangeDialog, ManageDialog, CompleteRunDialog, RetestDialog, ImportReview, ResourceEditor, CourtDetailModal, InlineThingDetailWorkspace (navigator), CatchUpOverlay, NotificationPanel (two dialogs), AssignedThingAlerts (two cases) | Focus goes to `<body>` on close instead of the opener. | Radix returns focus only to a `DialogTrigger`; these open from plain buttons and `src/components/ui/dialog.tsx:43` has no fallback (`DesignsRoot.tsx:70` works around it by hand). |
| XC-DLG-001 | same files : ContactsDialog; CredentialFormPanel | ContactsDialog prevents focus return (`ContactsDialog.tsx:230`) and is `modal={false}` (`:225`). CredentialFormPanel is an `<aside>`, not a dialog. | `src/features/hub/components/ContactsDialog.tsx:225,230`; `CredentialFormPanel.tsx:68`. |
| XC-DLG-002 | `tests/unit/xc-round2-dialogs-discard.test.mjs` : ListInviteDialog, ScheduleMeetingDialog, NewGroupDialog, DesignFormDialog, FolderNameDialog, CreateFromChangeDialog, ResourceEditor | Escape or an outside click discards typed text without asking. | No discard guard on these dialogs (for example `FolderDialogs.tsx:61`). |
| XC-DLG-003 | `tests/unit/xc-round2-dialogs-destructive-me.test.mjs` : "Log out all" | Logs out all devices without a confirmation. | `src/features/settings/LoggedInDevices.tsx:140`. |
| XC-DLG-003 | `tests/unit/xc-round2-dialogs-destructive-bucket.test.mjs` : Bucket delete | The title "Delete this Bucket?" does not name the Bucket. | `src/routes/buckets.$bucketId.tsx:946`. |
| XC-DLG-004 | `tests/unit/xc-round2-side-panels.test.mjs`, `xc-round2-side-panels-magicbox.test.mjs` : ListCallPanel, CourtBucketsSidePanel, TestLibrary case drawer, Magic Box assistant panel | Escape does nothing (the Magic Box only blurs and keeps `assistantQuestion`). | `ListCallPanel.tsx:313-318`; `CourtBucketsSidePanel.tsx:63,79`; `CaseDetailPanel.tsx:42`, `TestLibrary.tsx:339`; `MagicBox.tsx:922`, `:170`, `:1470`. |

### Backend SQL (`tests/unit/backend/`, in-memory PGlite)

| ID | Test file : test name | What fails | Likely cause |
| --- | --- | --- | --- |
| XC-EDIT-009 | `tests/unit/backend/xc-edit-delete-sql.test.mjs` : "a comment soft-deleted by its author is not readable by other viewers" | Another viewer still reads the body of the deleted comment. | The SELECT policy "thing comments visible to thing viewers" (`supabase/migrations/20260818142601_454ac256-096b-479a-812e-93acb3ccecec.sql:262-264`) checks only `can_view_thing` and does not filter `deleted_at` or blank the body. |
| XC-TEXT-004 | `tests/unit/backend/xc-unicode-sql.test.mjs` : "a List name made only of invisible characters U+200B is refused like an empty name" (and the same test for U+200C U+200D, U+FEFF, U+2060, and U+0020 U+200B U+0020) | `create_list` accepts all five names. | `create_list` checks `length(btrim(p_name)) = 0` (`supabase/migrations/20260825102422_list_collaboration_desktop.sql:86,107`); `btrim` removes only spaces. |
| XC-TEXT-004 | `tests/unit/backend/xc-unicode-sql.test.mjs` : "a Thing title made only of zero-width characters is refused" | `create_thing` accepts it. | `supabase/migrations/20260820133000_create_thing_waiting_owner_nudge.sql:32`, same `btrim` check. |
| XC-TEXT-004 | `tests/unit/backend/xc-unicode-sql.test.mjs` : "a Bucket name made only of zero-width characters is refused" | `create_bucket` accepts it. | `supabase/migrations/20260818145207_ad306011-0372-4a97-9989-accb0344d8a5.sql:11,125` (`buckets_name_not_blank` and the RPC both use `btrim`). |
| XC-TIME-014 | `tests/unit/backend/xc-round2-sql.test.mjs` : "XC-TIME-014: after a time zone change a date-only due stays on the same calendar date in the new zone; a timed due keeps its instant" | A date-only due of 10 Dec stored as IST midnight reads as 9 Dec after the profile moves to America/New_York. | Nothing moves `due_at` on a zone change; `bump_calendar_on_timezone` only bumps the calendar (`supabase/migrations/20261013190000_coey_rereview_fixes.sql:65-80`). Depends on XC-TIME-004. |
| XC-SQL-016 | `tests/unit/backend/xc-round2-access-sql.test.mjs` : "XC-SQL-016: valid_anchor accepts only well-formed time anchors" | An anchor missing `accepted` or `precision` returns NULL, not false, so `IF NOT valid_anchor(...)` lets it through; `coey_create_things` accepts it. | `supabase/migrations/20261013130000_coey_scheduling.sql:199` (no COALESCE), caller `:250`. |
| XC-STO-001 | `tests/unit/backend/xc-round2-access-sql.test.mjs` : "XC-STO-001: \"list covers updatable by owner\": someone who is not the List owner cannot replace an object under list-covers/<list>/ even if they uploaded it" | A collaborator or outsider who uploaded the object can replace it. | The policy checks the object owner, not the List owner: `supabase/migrations/20261006120000_restore_list_cover_storage_policies.sql:15-19` (insert at `:10-13`, known STOR-002). |

### Web end-to-end (`tests/e2e/preview/`, demo mode, `preview-desktop`)

| ID | Test file : test name | What fails | Likely cause |
| --- | --- | --- | --- |
| XC-SIZE-001 | `tests/e2e/preview/xc-layout.spec.ts` : "XC-SIZE-001: no horizontal page scroll at 320x640 on the signed-in pages" | `/nudges` is 818 px wide at a 320 px window. The other five pages pass. | `src/routes/nudges.tsx:263` (`.home-nudges-panel`) grows with its content: the table at `src/routes/nudges.tsx:295` has `min-w-[760px]`, and its `overflow-x-auto` wrapper does not clip it, which suggests an ancestor flex or grid item without `min-width: 0`. |
| XC-SCALE-008 | `tests/e2e/preview/xc-layout.spec.ts` : "XC-SCALE-008: no horizontal page scroll at 640x400 on the signed-in pages" | `/nudges` is 818 px wide at 640 px (the 200% zoom equivalent of 1280×800). | Same as XC-SIZE-001. |
| XC-THEME-004 | `tests/e2e/preview/xc-layout.spec.ts` : "XC-THEME-004: axe finds no serious color-contrast violations on the signed-in pages" | axe reports `color-contrast` on `/` (16 nodes), `/lists` (13), `/team` (11), `/nudges` (9), `/buckets` (2) and `/me` (1). Examples: `#667085` on `#eef1f8` at 4.39:1 (12 px), `#fd0d0d` on `#feeaeb` at 3.47:1, `#fb2c36` on white at 3.8:1 (11 px). | `src/components/layout/TopNav.tsx:109,130` (inactive Work and Home switch, `text-[#667085]`) and the red due chips and labels on Court cards. |
| XC-TEXT-006 | `tests/e2e/preview/xc-round2.spec.ts` : "XC-TEXT-006: a 300-character Thing title wraps inside its Court card at 390 px" | The title runs to x≈1974 inside a 377 px card. | `src/features/court/ThingCard.tsx:15` (no `overflow-wrap:anywhere`). |
| XC-TEXT-006 | same : "... wraps inside the Thing detail at 390 / 1440 px" | The h1 is about 3,600 px wide. | `src/features/things/components/ThingIdentityHeader.tsx:65` (`flex-1` without `min-w-0`). |
| XC-TEXT-006 | same : "a 300-character comment wraps inside the Thing detail at 390 / 1440 px" | The bubble overflows to the left. | `src/features/things/components/ThingDiscussion.tsx:164,174`. |
| XC-TEXT-006 | same : "a 300-character List chat message wraps inside the chat at 390 / 1440 px" | The text runs to about 1,892 px; at 1440 the page scrolls sideways (scrollWidth 2376). | `src/features/lists/ListChatPanel.tsx:61,74-75`. |
| XC-TEXT-006 | same : "the desktop toss receipt keeps a 300-character title and its Show in Court and Open actions inside the window" | The receipt card is 1,900 px wide; its actions are off-screen. The older xc-content receipt check measures only the outer container. | `src/features/court/CourtDesktop.tsx:996` (no `min-w-0`). |
| XC-DLG-005 | `tests/e2e/preview/xc-round2.spec.ts` : ContactsDialog | The Invites tab is cut off at 320 px and cannot be scrolled into view. | `src/features/hub/components/ContactsDialog.tsx:236`. |
| XC-DLG-005 | same : NotificationPanel bell popover | The popover runs to y 694 on a 640 px window; its actions are below the window. | `src/features/notifications/NotificationPanel.tsx:192`. |
| XC-DLG-005 | same : NotificationPanel "Thing details" dialog | Content is wider than 320 px (attachment buttons about 490 px). | `src/features/notifications/NotificationPanel.tsx:196` (no `min-w-0` wrapper). |

### Mobile widget (`katalist_mobile/test/xc/`)

| ID | Test file : test name | What fails | Likely cause |
| --- | --- | --- | --- |
| XC-SCALE-001 | `katalist_mobile/test/xc/xc_layout_test.dart` : "XC-SCALE-001: /buckets at 360x640 and text scale 2.0 has no layout error" | `KtEmptyState` overflows by about 201 px. | `katalist_mobile/lib/design/components/kt_states.dart:78` is a `Column` that cannot scroll. |
| XC-SCALE-003 | `katalist_mobile/test/xc/xc_layout_test.dart` : "XC-SCALE-003: /court/with-others at 320x568 and text scale 2.0 has no layout error" (and the same test for `/court/nudges` and `/court/nudges/search`) | `KtErrorState` overflows by about 53 px, so "Try again" can be cut off. | `katalist_mobile/lib/design/components/kt_states.dart:111` is a `Column` that cannot scroll. |
| XC-THEME-005 | `katalist_mobile/test/xc/xc_contrast_test.dart` : "XC-THEME-005: inkTertiary, which is used for small text (\"Stopped\", meta lines), reaches 4.5:1 on paperBase" | 2.57:1. | `katalist_mobile/lib/design/kt_colors.dart:64` (`0xFFA1A1A8`). |
| XC-THEME-005 | `katalist_mobile/test/xc/xc_contrast_test.dart` : "XC-THEME-005: inactive tab labels reach 4.5:1 on the bar" | 3.62:1. | `katalist_mobile/lib/design/kt_colors.dart:92` (`tabInactiveLabel`, ink at 50% alpha). |
| XC-THEME-006 | `katalist_mobile/test/xc/xc_contrast_test.dart` : "XC-THEME-006: signalDone on signalDoneTint reaches 3:1 for icons and large text" | Below 3:1. | `katalist_mobile/lib/design/kt_colors.dart:76-77` (`0xFF16A36A` on `0xFFDDF5EA`). |
| XC-TEXT-010 | `katalist_mobile/test/xc/xc_text_test.dart` : "XC-TEXT-010: KtAvatar.initialsOf keeps whole characters a name made only of zero-width characters gives \"?\"" | It returns `U+200B`, an invisible initial. | `katalist_mobile/lib/design/components/kt_avatar.dart:30-35` does not strip format characters before taking the first cluster. |
| XC-INJ-007 | `katalist_mobile/test/xc/xc_text_test.dart` : "XC-INJ-006 / 007: links and Markdown XC-INJ-007: a Coey answer with a Markdown image does not load a remote image" | An `Image` widget is built for `![x](https://…)`. | `katalist_mobile/lib/features/coey/widgets/coey_parts.dart:454` renders `MarkdownBody` with the default image builder. |
| XC-TIME-003 | `katalist_mobile/test/xc/xc_text_test.dart` : "XC-TIME: dates across zones XC-TIME-003: a date-only due set in IST for 10 Dec is \"today\" on 10 Dec for a viewer in Los Angeles" | `dueUrgency` returns past. | `katalist_mobile/lib/domain/due.dart:27-34` (`_dateOf`) takes the date in the viewer's zone; a date-only due needs the date it was set for. |
| XC-ERR-005 | `katalist_mobile/test/xc/xc_error_test.dart` : "XC-ERR-005: lib/main.dart sets ErrorWidget.builder" | Not set; a build error shows the grey or red default box. | `katalist_mobile/lib/main.dart:20-60`. |
| XC-ERR-005 | `katalist_mobile/test/xc/xc_error_test.dart` : "XC-ERR-005: lib/main.dart records framework errors (FlutterError.onError)" | Not set; framework errors are not recorded. | `katalist_mobile/lib/main.dart`. |
| XC-ERR-005 | `katalist_mobile/test/xc/xc_error_test.dart` : "XC-ERR-005: lib/main.dart records uncaught async errors (PlatformDispatcher.instance.onError or runZonedGuarded)" | Neither is set. | `katalist_mobile/lib/main.dart`. |
| XC-SCALE-005 | `katalist_mobile/test/xc/xc_round2_detail_scale_test.dart` : ListMembersScreen (`/lists/l1/members`) | Overflows by 595 px on the right. | `katalist_mobile/lib/design/components/kt_header.dart:29` (back label without Flexible or ellipsis), fed the full List name at `lib/features/lists/screens/list_members_screen.dart:66`. |
| XC-SCALE-006 | `katalist_mobile/test/xc/xc_round2_sheets_court_thing_test.dart` : OrderFilterSheet | A chip label overflows by 44 px. | `katalist_mobile/lib/design/components/kt_choice.dart:29,36`. |
| XC-SCALE-006 | same : CourtPersonSheet | Overflows by 88 px; "Share this Thing in chat" cannot be reached. | `katalist_mobile/lib/features/court/widgets/court_card_sheets.dart:86` (Column without scroll). |
| XC-SCALE-006 | same : ThingReassignSheet | The skeleton overflows by 49 px; loaded, the people list gets 9 px. | `katalist_mobile/lib/features/thing/sheets/thing_small_sheets.dart:179,250`; `lib/design/components/kt_sheet.dart:130`. |
| XC-SCALE-006 | same : CoeyPeopleSheet | The skeleton overflows by 127 px. | `katalist_mobile/lib/features/coey/widgets/coey_sheets.dart:195`. |
| XC-SCALE-006 | `katalist_mobile/test/xc/xc_round2_sheets_lists_you_test.dart` : InviteSheet | Overflows by 70 px; Add rows and Done are pushed out. | `katalist_mobile/lib/features/lists/screens/invite_sheet.dart:78`. |
| XC-SCALE-006 | same : ChatLocationConfirmSheet | Overflows by 82 px. | `katalist_mobile/lib/features/lists/widgets/chat_attach_sheet.dart:138`. |
| XC-ERR-006 | `katalist_mobile/test/xc/xc_round2_nav_test.dart` : "XC-ERR-006: system Back on NotFoundScreen goes to Court (RouteBackstop), not out of the app" | Back is not handled (the app would close) and go_router throws `Bad state: No element`. | `katalist_mobile/lib/app/router.dart:72` (`errorBuilder` not wrapped in RouteBackstop). |
| XC-NAV-009 | `katalist_mobile/test/xc/xc_nav_back_test.dart` : "XC-NAV-009: system Back on the /lists, /buckets and /team tab root goes to Court instead of leaving the app" (3 tests) | Back is not handled, so Android closes the app from those tab roots. | No Back handler on the tab shell: `katalist_mobile/lib/app/router.dart:92-93`, `lib/app/app_shell.dart`. The same cases are in `integration_test/xc_nav_back_catalogue07_test.dart`. |
| XC-SESS-002 | `katalist_mobile/test/xc/xc_round2_buckets_test.dart` : "XC-SESS-002: the edit stays in the editor and the person is asked to sign in again" | No sign-in prompt, only "Couldn’t save — retry". | `katalist_mobile/lib/features/buckets/note_editor_screen.dart:170-173`. |
| XC-SESS-002 | same : "XC-SESS-002: the unsaved text is kept on the device when the editor is left and reopened" | The edit is lost. | `katalist_mobile/lib/features/buckets/note_editor_screen.dart:178-185` swallows the failure; no local draft. |
| XC-MOB-001 | `katalist_mobile/test/xc/xc_round2_nav_test.dart` : "XC-MOB-001: the in-app Back button on a cold-opened /thing/t1/<tab> returns to ThingScreen" (3 tests) | Header Back goes to `/court`. | `katalist_mobile/lib/features/thing/thing_screen.dart:87` uses the default `popOrGo` fallback, not `Routes.thing(id)`. |
| XC-MOB-004 | `katalist_mobile/test/xc/xc_round2_nav_test.dart` : "XC-MOB-004: when the person refuses the OS prompt, false is returned to the caller" | The page stays open; the caller gets no result. | `katalist_mobile/lib/features/notifications/screens/notification_priming_screen.dart:39` pops only on `granted`. |

### Mobile integration (`katalist_mobile/integration_test/xc_lifecycle_test.dart`)

Analyzed only (`flutter analyze`: no issues). It was not run, because no device or emulator may be used in
this pass. It covers XC-NAV-007, XC-NAV-009 and XC-SCALE-011. `integration_test/xc_nav_back_catalogue07_test.dart` (XC-NAV-009) is also analysed only; its cases run as widget tests in `test/xc/xc_nav_back_test.dart`, where the three tab-root cases fail (see above).

## 2. Tests that were wrong and were fixed

| ID | What was wrong | Fix |
| --- | --- | --- |
| XC-EDIT-003, XC-EDIT-008 | The catalogue expected a removed member to be able to edit an old message or comment. Postgres also applies the SELECT policy to UPDATE and DELETE, so the change is refused. | The tests and rows now assert the refusal, which is the intended behaviour. |
| XC-SQL-011 | The test tried to move a Thing between Lists to fire `design_links_on_thing_list_change`. `validate_thing_transition` refuses every List move. | The test now pins that the move is refused and the design link stays. The cleanup trigger cannot fire today (see section 3). |
| XC-SQL-016, XC-SQL-017, XC-SQL-020 | Wrong column name (`list_name`), `is_shredded` not executable by `authenticated`, and an owner-only SELECT on `coey_check_dismissals` by design. | Corrected in `tests/unit/backend/xc-sweep-sql.test.mjs`. |
| XC-INJ-002, XC-TEXT-006 | The specs waited for the old chat-head preview. The toss confirmation is now the receipt above the Magic Box. | The specs use `.toss-receipt-container`. All xc specs also close the first-run product tour, whose shield blocks clicks. |

## 3. Decision needed

| ID | Question |
| --- | --- |
| XC-EDIT-001 | Should people edit or delete their own List chat messages and Thing comments in the app (time window, "edited" marker)? The database already allows the author to change them. |
| XC-EDIT-012 | Should the owner be able to rename a Thing after it is tossed (and should assignees see "renamed" in Activity)? `things` has no UPDATE policy and there is no rename RPC. |
| XC-EDIT-019 | Who may archive or delete a List, and what happens to its Things and members? `archived_at` exists but no app offers it. |
| XC-ACCT-001 | Account deletion in the app. In my understanding, the App Store and Google Play policies expect this for apps that create accounts; please confirm with the store-release owner and counsel. |
| XC-ACCT-002 | Data export: format, delivery and rate limit. |
| XC-ACCT-003 | Once deletion exists: what other members see for a deleted person (neutral placeholder name, kept Lists and Things), whether the same phone can sign up again, and what happens to their storage objects. Blocked by XC-ACCT-001. |
| XC-ACCT-004 | Once deletion exists: push tokens, sessions and bridge grants are revoked so no notification reaches the device. Blocked by XC-ACCT-001. |
| XC-THEME-001 | Dark mode: ship, follow the system, or offer a toggle. Web has unused `.dark` tokens; mobile is fixed to light (`katalist_mobile/lib/app/app.dart:23`). |
| XC-TIME-001 | Locale for dates and times (device, profile or fixed `en-US`), and whether Hindi or Telugu UI is planned. |
| XC-TIME-004 | One storage convention for date-only dues. Web Thing detail stores local midnight, the Coey review stores noon in the chosen zone, and mobile and SQL use the start of the day in the profile zone. |
| XC-SIZE-003 | Landscape for tablets and foldables; mobile is locked to portrait (`katalist_mobile/lib/main.dart:34`). |
| XC-PERF-001 | Performance budgets (proposed starting values are in the catalogue row). |
| XC-DBL-007 | Server idempotency for `create_thing` and `create_list`: two identical calls make two rows today. Add a client token (as comments have) or rely on the client guard. |
| XC-SQL-011 (note) | `design_links_on_thing_list_change` is unreachable while List moves are refused. Keep it for a future List move, or drop it. |
| XC-EDIT-005 | `reply_to` is `ON DELETE SET NULL` (`supabase/migrations/20261207110000_chat_replies_reactions.sql:15`), so after a real hard delete the reply's quote disappears instead of reading "unavailable". Keep the link (and show unavailable) or accept no quote. |
| XC-INJ-008 | Coey's own answer text renders `**x**` as bold (`CoeyMarkdown.tsx`, `MagicBoxAssistant.tsx:107`), so a title quoted inside free-text answer would render bold. HTML is never parsed. Is light Markdown in answers intended? |
| XC-API-002 | Should collaborators be allowed to record a workspace source, since they can already confirm Things? Today they can; the catalogue says owner only. |
| XC-MOB-002 | In history mode, comments list oldest first (`katalist_mobile/lib/features/thing/thing_thread_screen.dart:290-293`); activity lists newest first. Pick one order. |
| XC-DLG-003 | Is Recently Shredded Restore a destructive confirmation (today its button says "Restore" and takes focus, `me.tsx:1414`)? Nudge history has no destructive action (`nudges.tsx:155`). |
| XC-DLG-005 | Designs, Code Activity and QA dialogs are unreachable while `LIST_SECONDARY_SECTIONS_ENABLED = false` (`src/features/lists/secondary-section-gate.ts:2`); add their 320 px checks when the gate opens. The existing qa-workspace and designs-tab specs will fail while the gate is closed. |
| XC-TIME-004 (note) | The row says mobile assumes the profile zone; the code uses device-local midnight for detail dues and device-local noon for Coey thoughts (`coey_thought.dart:138`). |
