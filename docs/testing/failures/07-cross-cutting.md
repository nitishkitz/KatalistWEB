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

### Backend SQL (`tests/unit/backend/`, in-memory PGlite)

| ID | Test file : test name | What fails | Likely cause |
| --- | --- | --- | --- |
| XC-EDIT-009 | `tests/unit/backend/xc-edit-delete-sql.test.mjs` : "a comment soft-deleted by its author is not readable by other viewers" | Another viewer still reads the body of the deleted comment. | The SELECT policy "thing comments visible to thing viewers" (`supabase/migrations/20260818142601_454ac256-096b-479a-812e-93acb3ccecec.sql:262-264`) checks only `can_view_thing` and does not filter `deleted_at` or blank the body. |
| XC-TEXT-004 | `tests/unit/backend/xc-unicode-sql.test.mjs` : "a List name made only of invisible characters U+200B is refused like an empty name" (and the same test for U+200C U+200D, U+FEFF, U+2060, and U+0020 U+200B U+0020) | `create_list` accepts all five names. | `create_list` checks `length(btrim(p_name)) = 0` (`supabase/migrations/20260825102422_list_collaboration_desktop.sql:86,107`); `btrim` removes only spaces. |
| XC-TEXT-004 | `tests/unit/backend/xc-unicode-sql.test.mjs` : "a Thing title made only of zero-width characters is refused" | `create_thing` accepts it. | `supabase/migrations/20260820133000_create_thing_waiting_owner_nudge.sql:32`, same `btrim` check. |
| XC-TEXT-004 | `tests/unit/backend/xc-unicode-sql.test.mjs` : "a Bucket name made only of zero-width characters is refused" | `create_bucket` accepts it. | `supabase/migrations/20260818145207_ad306011-0372-4a97-9989-accb0344d8a5.sql:11,125` (`buckets_name_not_blank` and the RPC both use `btrim`). |

### Web end-to-end (`tests/e2e/preview/`, demo mode, `preview-desktop`)

| ID | Test file : test name | What fails | Likely cause |
| --- | --- | --- | --- |
| XC-SIZE-001 | `tests/e2e/preview/xc-layout.spec.ts` : "XC-SIZE-001: no horizontal page scroll at 320x640 on the signed-in pages" | `/nudges` is 818 px wide at a 320 px window. The other five pages pass. | `src/routes/nudges.tsx:263` (`.home-nudges-panel`) grows with its content: the table at `src/routes/nudges.tsx:295` has `min-w-[760px]`, and its `overflow-x-auto` wrapper does not clip it, which suggests an ancestor flex or grid item without `min-width: 0`. |
| XC-SCALE-008 | `tests/e2e/preview/xc-layout.spec.ts` : "XC-SCALE-008: no horizontal page scroll at 640x400 on the signed-in pages" | `/nudges` is 818 px wide at 640 px (the 200% zoom equivalent of 1280×800). | Same as XC-SIZE-001. |
| XC-THEME-004 | `tests/e2e/preview/xc-layout.spec.ts` : "XC-THEME-004: axe finds no serious color-contrast violations on the signed-in pages" | axe reports `color-contrast` on `/` (16 nodes), `/lists` (13), `/team` (11), `/nudges` (9), `/buckets` (2) and `/me` (1). Examples: `#667085` on `#eef1f8` at 4.39:1 (12 px), `#fd0d0d` on `#feeaeb` at 3.47:1, `#fb2c36` on white at 3.8:1 (11 px). | `src/components/layout/TopNav.tsx:109,130` (inactive Work and Home switch, `text-[#667085]`) and the red due chips and labels on Court cards. |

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

### Mobile integration (`katalist_mobile/integration_test/xc_lifecycle_test.dart`)

Analyzed only (`flutter analyze`: no issues). It was not run, because no device or emulator may be used in
this pass. It covers XC-NAV-007, XC-NAV-009 and XC-SCALE-011.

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
