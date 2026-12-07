# Katalist detailed test report, 8 December 2026

Read this with three companion files:

- `REPORT-2026-12-08.md`: the one-page summary.
- `BUG-REGISTER-2026-12-08.md`: every failing case with its likely cause, every decision and every untestable item.
  Rebuild it with `python3 -I scripts/testing/build-bug-register.py`.
- `catalogue/`, `failures/` and `manual/`: the source records the register is built from.

All figures below come from those files and from the final test runs on 7 and 8 December. A "likely cause" is
where a reading of the code points. Confirm each cause before changing code.

---

## 1. Executive summary

- **What was tested.** The mobile app (Flutter), the web app (React, TanStack) and the Supabase backend (131
  migrations, policies, functions and storage).
- **Test cases.** We wrote 2,143 test cases in seven catalogues. Every case has at least one automated test or a
  written manual check, and the completeness sweep found no screen, route, function, table, policy, dialog or
  setting without a case.
- **Approach.** The tests describe how the product should behave, not how it behaves today. A failing test
  therefore points to a product problem. No product code was changed during testing.
- **Results.**
  - Web unit and backend: 4,098 tests, 418 failing.
  - Mobile unit and widget: 3,514 tests, 184 failing.
  - Pixel 8 Pro: 7 of 15 on-device files pass.
  - Desktop browser: not run to completion.
- **Distinct problems.** The failures add up to **397 failing cases**: 84 critical (P1), 190 important (P2) and 122
  edge cases (P3). Many failing tests trace back to the same bug, so the number of fixes is much smaller than 534
  failing-test rows.
- **Most urgent: data exposure.** Any signed-in user can read or upload files in Lists they do not belong to, and
  can claim another person's phone number. Several database functions also skip their permission check. Section 5
  lists all 20 serious problems.
- **Waiting on you.**
  - 61 product questions (section 7).
  - 91 manual checks that need a real phone, SMS or two accounts (section 8).
  - Your approval before any fix starts or any database change reaches Katalist_uat.

## 2. Scope

| In scope | Out of scope |
| --- | --- |
| Mobile app `katalist_mobile` (Android build `com.empover.katalist.dev`) | iOS build (no device was available) |
| Web app at desktop size (1280 × 800 and larger) | Web at phone size: product decision on 8 Dec, Flutter covers phones |
| Supabase schema: all 131 migrations, RLS, RPCs, triggers, 9 storage buckets | Live UAT or production data: no test wrote to Katalist_uat |
| Server API handlers in `server/` and `src/routes/api/` | Real FCM delivery, real SMS, real TURN (manual checks only) |
| Coey agent logic, nudge escalation, quiet hours, daily brief | Real LLM calls: these are faked in tests |

## 3. How we tested

### 3.1 Test layers

| Layer | Tool | Where | Command |
| --- | --- | --- | --- |
| Web unit and component | Node test runner + Testing Library | `tests/unit/**/*.test.mjs` | `npm test` |
| Backend SQL and RLS | PGLite (in-memory Postgres, all 131 migrations, no Docker) | `tests/unit/backend/` | `npm test` |
| Build gates | typecheck, lint, production bundle scanned for secrets | `tests/build/` | `npm run test:build` |
| Web browser | Playwright, `preview-desktop` project, demo mode | `tests/e2e/preview/` | see section 10 |
| Mobile unit and widget | `flutter test` with fake database and harness | `katalist_mobile/test/` | `flutter test` |
| Mobile on-device | `integration_test` on the Pixel 8 Pro | `katalist_mobile/integration_test/` (15 files) | `flutter test <file> -d <device> --timeout 300s` |
| Manual | written steps | `docs/testing/manual/` | by hand |

### 3.2 Safety measures used throughout

- **Commits.** All work was committed locally on `test/full-coverage-20261207` in both repositories. Nothing was
  pushed, because the project syncs with Lovable.
- **No deploys and no remote databases.** Nothing was deployed. Nobody ran `supabase db push`, `db reset` or
  reset-demo against Katalist_uat.
- **Backend tests run in memory.** Every backend test runs against PGLite. Each probe rolls back.
- **Browser tests use a fake Supabase address.** They point at `http://127.0.0.1:9`. Demo mode alone still uploads
  List chat files to the real Supabase. This was found during testing, and a read-only check of UAT storage
  showed that no test data had reached it.
- **The Pixel is a personal phone.** It was only driven by the test runner, and the Katalist test app was
  confirmed to be in the foreground first.

### 3.3 What changed outside the tests

These are test infrastructure changes only; no product code was changed.

- `playwright.config.ts`: the server start timeout can now be set with `KATALIST_E2E_SERVER_TIMEOUT_MS`.
- `package.json`: added `test:build`. The slow build gates moved out of `npm test`.
- `katalist_mobile/pubspec.yaml`: added the `integration_test` dev dependency.
- `katalist_mobile/test/support/golden.dart`: fonts now load from the asset bundle when running on a device.

## 4. Coverage

| Catalogue | Cases | Without a test or manual check | Failing cases | Manual checks |
| --- | --- | --- | --- | --- |
| 01 Identity and sign-in (OTP, onboarding, guards, push registration, profile) | 294 | 0 | 33 | 12 |
| 02 Court and Things (toss, catch, snooze, due dates, comments, activity, undo) | 337 | 0 | 42 | 14 |
| 03 Lists, Buckets, Team, DMs, chat, meetings, calls, realtime | 340 | 0 | 121 | 23 |
| 04 Coey, nudges, escalation, quiet hours, briefs, voice | 465 | 0 | 59 | 5 |
| 05 Backend, security and platform (RLS, RPC, API, secrets, build, migrations) | 386 | 0 | 66 | 6 |
| 06 File uploads (all 9 storage buckets, both platforms) | 137 | 0 | 36 | 14 |
| 07 Cross-cutting (edit and delete, theme, text size, Indic and emoji text, time zones, errors, navigation, dialogs) | 184 | 0 | 40 | 17 |
| **Total** | **2,143** | **0** | **397** | **91** |

The completeness sweep in `catalogue/00-completeness-sweep.md` listed 382 items with no case before catalogues 06
and 07 were written, and 0 afterwards.

## 5. Results

### 5.1 Automated suites (final runs, 7 and 8 December)

| Suite | Tests | Pass | Fail | Notes |
| --- | --- | --- | --- | --- |
| Web unit and backend | 4,098 | 3,680 | 418 | Includes the PGLite RLS and RPC suites |
| Mobile unit and widget | 3,514 | 3,330 | 184 | |
| Build gates | 2 files | see note | | The secret scan fails on the TURN and Metered keys (problem 7) |
| Pixel 8 Pro on-device | 15 files | 7 files | 8 files | Table 5.2 |
| Desktop browser | 154 tests | not run to completion | | Section 9.1 |

### 5.2 Pixel 8 Pro

On a real phone the test runner stops a file at its first failure. A file that reports one failure may
therefore have more failures behind it.

| File | Result | What failed |
| --- | --- | --- |
| account_outbox | Pass | |
| app_smoke | Pass | |
| auth_identity_flow | Pass | |
| coey_nudges | Pass | |
| toss_catalogue_flows | Pass | |
| uploads | Pass | |
| widget_gallery_build_mode | Pass | |
| buckets_catalogue03_flows | 1 fail | A Bucket flow; details in `failures/03` |
| calls_catalogue03_flows | 1 fail | CALL-017: "Ravi is calling you" stays on screen after the caller hangs up |
| catchup_two_devices_catalogue02 | 1 fail | CUP-021: a moment handled on one device can still be acted on from the other |
| court_catalogue_flows | 1 fail | COURT-048: the card does not move after the push; the file stops there |
| lists_catalogue03_flows | 5 pass, 3 fail | A live chat message, a reaction, and removal from a List do not show without a refresh |
| team_catalogue03_flows | 2 pass, 1 fail | |
| xc_lifecycle | 4 pass, 1 fail | |
| xc_nav_back_catalogue07 | 4 pass, 1 fail, then hangs | System Back on the Lists root closes the app, so the runner loses the app |

### 5.3 Failing cases by layer

A case can fail on more than one layer.

| Layer | Failing cases |
| --- | --- |
| Web unit and component | 192 |
| Mobile widget | 140 |
| Backend SQL (PGLite) | 97 |
| Web browser (from each spec's own run) | 16 |
| Mobile on-device | 2 (plus the Pixel table above) |

### 5.4 Failing cases by area and priority

| Area | P1 | P2 | P3 | Total |
| --- | --- | --- | --- | --- |
| 01 Identity and sign-in | 9 | 11 | 13 | 33 |
| 02 Court and Things | 6 | 27 | 9 | 42 |
| 03 Lists, Buckets, Team and Calls | 19 | 54 | 47 | 121 (1 without a priority) |
| 04 Coey, nudges and automation | 9 | 32 | 18 | 59 |
| 05 Backend, security and platform | 25 | 23 | 18 | 66 |
| 06 File uploads | 10 | 19 | 7 | 36 |
| 07 Cross-cutting | 6 | 24 | 10 | 40 |
| **Total** | **84** | **190** | **122** | **397** |

Two of the 07 P1 cases, XC-SIZE-001 and XC-SCALE-008, concern the web at phone width (`/nudges` is 818 px wide in
a 320 px window). Phone-size web is out of scope, so these two are not counted in the fix plan. One 05 P1 case,
BUILD-004, is a lint note in two new test files, not in product code.

## 6. The serious problems in detail

Each entry gives the risk, the evidence (the catalogue IDs whose tests fail) and where the cause appears to be.
The fix direction is a proposal for review, not a final design.

### 6.1 Security and data exposure

**1. Storage files of other Lists can be read and written.**
- Risk: any signed-in user can download List chat files, Hub files and List covers of any List. They can also
  upload into another List's folder, and a removed member keeps access.
- Evidence: STOR-001, STOR-002, STOR-004, STOR-005, STOR-006, MEM-016, RLS-142, RLS-143, RLS-145.
- Cause: the read and insert policies in `supabase/migrations/20261006140000_restore_list_chat_hub_files_storag…`
  and `20261006120000_restore_list_cover_storage_policie…` check that the user is signed in (and, for covers, the
  owner column), not that they are a member of the List in the path.
- Fix direction: a new migration that checks List membership on the folder name for read, and write access for
  insert.

**2. One List can serve another List's file.**
- Risk: a chat attachment `key` or a `hub_files.storage_path` is not checked against the List. A member of List A
  can post a message that points at List B's file, and List A members then receive a signed link to it.
- Evidence: UPL-CHAT-018, UPL-HUB-009.
- Cause: the `list_messages` INSERT policy and the `hub_files` INSERT policy (`20260918210000…`) have no path
  check.
- Fix direction: a CHECK, or a policy condition, that the key starts with the row's own List ID.

**3. People can be added to a List without being connected.**
- Risk: `add_list_member` adds anyone, with no connection or block check. `/api/lists/add-member` also falls back
  to a service-role lookup by display name, which can add the wrong person or provision an account.
- Evidence: MEM-007, MEM-009, RPC-030, API-091.
- Cause: `supabase/migrations/20260818144945_edbf836d-…sql:218-236` (granted at `:341`) and
  `server/handlers/lists/add-member.post.ts:39-63`.

**4. A phone number can be claimed.**
- Risk: users may write `phone_e164` and `email` on their own profile. Sign-in resolves the number through
  `profiles.phone_e164` first, so the account that wrote the number captures the real owner's next sign-in. The
  real owner's sign-up also fails on the unique key.
- Evidence: AUTH-022, RLS-004, RLS-013.
- Cause: `server/lib/find-phone-user.ts:12-28`, together with the profile UPDATE grant and the "profiles update
  own" policy (`20260818125511:83,90`).
- Fix direction: take phone and email only from Supabase Auth, and remove those columns from the client UPDATE
  grant.

**5. Seven Thing functions skip the permission check.**
- Risk: `cancel_thing`, `set_work_status`, `reopen_thing`, `set_due` and related functions succeed for a caller
  with no actor row on the Thing.
- Evidence: RPC-004.
- Cause: `20260818143455:385,458,495,530,566`, `20260818161732:197` and later versions.

**6. A List can be turned into a DM.**
- Risk: the owner can change `lists.kind` to `dm`, which bypasses the DM connection rules.
- Evidence: LIST-033.

**7. Call credentials are in the browser bundle.**
- Risk: `VITE_TURN_CREDENTIAL`, `VITE_TURN_USERNAME` and `VITE_METERED_API_KEY` ship to every visitor.
- Evidence: SEC-021; the build-gate secret scan finds them.
- Cause: `src/features/calls/call-room.ts:153-174`.
- Fix direction: issue short-lived TURN credentials from a server route.

**8. Web push opens any URL.**
- Risk: the service worker opens whatever URL a push carries, including other sites.
- Evidence: XC-INJ-010 (and XC-INJ-011: an open Katalist tab is not reused).
- Cause: `public/firebase-messaging-sw.js:31-38`.
- Fix direction: accept only same-origin paths.

**9. The sign-in rate limit can be bypassed.**
- Risk: a forged `X-Forwarded-For` header resets the limit.
- Evidence: API-025.
- Note: the real limiter behind `/api/auth/phone-login` also needs the manual check M-AUTH-12.

**10. Deleted comments stay readable to other viewers.**
- Risk: another viewer can still read the body of a comment its author deleted. On mobile, the brief can show a
  deleted comment as the latest one.
- Evidence: XC-EDIT-009; mobile contract mismatch 8 (`katalist_mobile/test/contract/wire_contract_test.dart`).

**11. The nudge cooldown can be bypassed.**
- Risk: `/api/nudges/notify` sends a push without recording a `nudges` row, so the cooldown and history are
  skipped. `nudge_thing` has no connection or block check.
- Evidence: NUDGE-040, API-099, NUDGE-009.
- Cause: `src/routes/api/nudges/notify.ts:38-76`; `20260820133000_create_thing_waiting_owner_nudge.sql`.

**12. Anonymous callers can execute three private functions.**
- Evidence: SEC-002.
- Cause: `20261014120000_personal_court_placement.sql:55` and two siblings.
- Fix direction: `REVOKE EXECUTE … FROM anon, public`.

Related findings of lower severity in area 05:

- TEAM-029 / RPC-044: the people directory returns phone numbers and blocked co-members.
- RLS-103: authors can rewrite five columns of a chat message, not just the text.
- CHAT-029: view-only members can post, react and upload.
- NOTE-012: a note can be moved to another Bucket.
- API-021: the fixed sign-in code `111111` (`server/lib/phone-auth.ts:28-31`, also in `netlify.toml`) can work in
  production.
- API-069, API-095, API-097, SEC-024: raw database or storage error text, and in some routes the secret sentinel
  itself, is returned to the caller.
- NAV-002: the redirect check accepts backslash forms (`src/lib/validate-redirect.ts:7-14`), which can lead to an
  open redirect.
- Cron secrets are compared with `===` rather than a constant-time compare.

### 6.2 Data loss and broken core actions

**13. Reopen always fails.**
- Risk: the Thing status trigger raises "this Thing is cancelled and can no longer change", so neither
  `reopen_thing` nor `/api/things/reopen` works. On mobile the failure is never shown to the person.
- Evidence: ACT-004, UNDO-005, API-097.

**14. Push tokens are handled wrongly on mobile.**
- Risk: sign-out keeps the push token, so the next person on the phone can get the previous person's taps. The
  token is only saved on the priming screen, never at launch, so most installs have no token at all.
- Evidence: GUARD-024, PUSH-012, ONB-039; on web, PUSH-004 (a superseded registration still writes the old
  account's token).

**15. The escalation job loses failed pushes.**
- Risk: `pushed_at` is set on every swept row, including pushes that were never delivered, so a failed brief is
  never retried.
- Evidence: JOB-010.
- Cause: `src/routes/api/jobs/escalate-nudges.ts:55-72`.

**16. Date-only due dates show the wrong day.**
- Risk: in another time zone, a date-only due date shows the day before or after ("Dec 9" or "Yesterday"), and
  `dueUrgency` can report "past" too early.
- Evidence: XC-TIME-002, XC-TIME-003, DUE-006.
- Cause: web `src/features/court/court-view-model.ts:162-180`; mobile `katalist_mobile/lib/domain/due.dart:27-34`.
- Note: there are three different storage conventions today (decision XC-TIME-004).

**17. Large Thing files fail late.**
- Risk: the server limit is 20 MB but the web client allows 50 MB. A 20 to 50 MB file uploads fully and is then
  refused, and staging objects are never cleaned up.
- Evidence: UPL-THING-002.
- Cause: `src/lib/file-utils.ts:98`.

**18. Two storage buckets do not exist after a fresh database build.**
- Risk: no migration creates `list-covers` or `thing-attachments`, so a new environment cannot upload covers or
  Thing files.
- Evidence: UPL-ALL-001, RLS-140.

**19. Some migrations are unsafe to re-run.**
- Risk: four migrations fail if applied twice (16 unguarded statements), and one drops a table.
- Evidence: BUILD-007.
- Cause: `20261014120000`, `20261014140000`, `20261014160000` and one more.
- Note: the runbook `docs/runbooks/pending-migrations.md` also omits the mention-notifications migration
  (BUILD-016).

**20. Mobile navigation and crash handling.**
- Risk: system Back on the Lists, Buckets or Team tab root closes the app instead of returning to Court. The app
  sets no `FlutterError.onError` or `ErrorWidget.builder`, so a build error shows the default grey or red box and
  nothing is recorded.
- Evidence: the xc_nav_back on-device failure, XC-ERR-005.
- Cause: `katalist_mobile/lib/main.dart:20-60`.

### 6.3 Other P1 failures, by area

**01 Identity and sign-in**
- ONB-005: the prefilled phone "919876543210" is saved as "+91919876543210" (`src/features/auth/use-otp-sign-in.ts:446`).
- GUARD-002: a signed-out deep link loses its destination after sign-in (`src/components/layout/AppShell.tsx:63`).
- GUARD-031 and COURT-018: on mobile, "Sign in" after a session expires goes back to the Court, or a generic error
  shows instead.
- DOOR-005: no code path creates `doorman_state` breakthrough candidates, so a Ghost Card can never appear.

**02 Court and Things**
- SNOOZE-007: a Thing stays hidden after its snooze ends (`src/features/things/personal-snooze.ts:53-59`).
- CMT-004: web comments have no `client_token`, so a retry can create a duplicate or raise a 23505 error.
- CATCH-009: the default Thing view still shows the Work Status selector and "Caught It", which the Catch then Sort
  model replaced.

**03 Lists, Buckets, Team and Calls**
- NOTE-002: the mobile note editor flashes "not available" and shows the raw RLS error text.
- BUCKET-014: a search with no match says "No Things in this bucket yet."
- BUCKET-022: the removal toast says only "Removed from bucket." without the documented "The Thing is unchanged."
- CALL-007, CALL-012, CALL-013, CALL-014:
  - The List ring carries no call type.
  - The ring banner ignores `expires_at`.
  - Answering produces `?call=%221%22`, and the call stays on "Connecting…".
  - After Leave, the call rejoins at once, and a denied join retries about every 330 ms.

**04 Coey, nudges and automation**
- BRIEF-004: the 03:15 UTC daily brief falls inside the default quiet hours for the Americas, so those users never
  receive it.
- STRM-011: a Coey answer that is still streaming is cut off by a fixed 30-second timeout.
- COEY-038: after switching from Work to Home, a re-ask still sends the pinned Work List.
- PRIV-004: Coey can draft "Ravi usually responds slower than Avani." The rule against comparing people exists only
  in the prompt and is not enforced in code.
- INBOX-002: a handled Coey inbox row stays on screen until the server answers.
- BRIEF-027: the mobile brief drops ghost breakthroughs from the other context.

**05 Backend and platform**
- DEMO-005: `CourtWorkspace` reads demo fixtures without the preview gate.
- BUILD-016: the pending-migrations runbook is incomplete.

**06 File uploads**
- UPL-ALL-003 and UPL-ALL-004: four buckets have no server size limit, and the public `avatars` bucket has no type
  limit, so HTML or SVG can be published under the avatars URL.
- UPL-NOTE-012: the same size gap applies to `bucket-note-files`.
- UPL-LCOV-009: a cover can point at a file that does not exist.
- UPL-THING-006: the final key keeps Devanagari letters and loses the extension at 80 characters, so it no longer
  matches the client's staging key.
- UPL-CHAT-002: the call whiteboard paste path uploads to chat with no size limit.

**07 Cross-cutting**
- XC-SCALE-001: on mobile, `KtEmptyState` overflows by about 201 px at large text sizes.

The P2 and P3 cases are listed one by one, with causes, in `BUG-REGISTER-2026-12-08.md`.

### 6.4 Documentation and test findings

- **Web Team screen.** The docs describe a data table, presence-backed Online column, person sheet and "Ask
  @person" for the web Team screen. Only mobile has them (TEAM-003, TEAM-007, TEAM-013, TEAM-015).
- **Voice tests.** Voice is switched off (decision D15), but `tests/e2e/preview/coey-voice.spec.ts` tests 2 to 5
  still expect it (VOICE-001).
- **Colour contrast.** axe reports serious colour-contrast violations on the signed-in web pages (XC-THEME-004,
  A11Y-005, COURT-051).
- **Wrong HTTP method.** Calling an API with the wrong method returns 200 with the app page instead of 405
  (API-006).

## 7. Decisions needed from you (61 items)

Each item is listed with its full question in `BUG-REGISTER-2026-12-08.md`, section "Decisions needed". The
groups are:

1. **Upload limits and file handling (14).**
   - Server size limits per bucket (UPL-ALL-003) and allowed types per bucket (UPL-ALL-004, UPL-CHAT-003,
     UPL-HUB-003, UPL-THING-005, UPL-NOTE-004).
   - Avatar size (UPL-AVA-003) and removing a profile photo (UPL-AVA-016).
   - Cancelling an upload (UPL-CHAT-009) and deleting presented call documents (UPL-CHAT-020).
   - Downscaling covers (UPL-LCOV-013).
   - Deleting Thing attachments (UPL-THING-011) and removing note files on mobile (UPL-NOTE-009).
   - Deleting staged chat files that are never sent (CHAT-014).
2. **Account and data (5).** Account deletion (XC-ACCT-001), data export (XC-ACCT-002), and what follows from
   deletion (XC-ACCT-003 and XC-ACCT-004). XC-SET-011 is the settings entry that points at these and at dark mode. In my understanding, the app stores expect in-app account deletion for
   apps that create accounts. Please confirm this with whoever owns the store release, and with counsel if needed.
3. **Editing and lifecycle (6).**
   - Editing or deleting your own chat messages and comments (XC-EDIT-001), and replies to deleted messages
     (XC-EDIT-005).
   - Renaming a tossed Thing (XC-EDIT-012).
   - Archiving or deleting a List (XC-EDIT-019).
   - Whether Restore in Recently Shredded needs a destructive-style confirmation (XC-DLG-003).
   - Comment order in history mode (XC-MOB-002).
4. **Web Team and presence (5).** Bring the data table, presence, person sheet and Ask @person to the web, or
   change the docs (TEAM-003, TEAM-007, TEAM-013, TEAM-015). Separately, the `presence:team` channel lets every
   user see everyone's online state (TEAM-009).
5. **Chat, DMs and calls (16).**
   - Chat: MEM-024, CHAT-015, CHAT-017, CHAT-027, CHAT-040.
   - DMs: DM-008, DM-011.
   - Meetings: MEET-006.
   - Calls: CALL-002, CALL-013, CALL-014, CALL-034, CALL-036, CALL-043. For example: may a call start with nobody
     selected, and should "Join now" ring everyone?
   - Realtime: RT-006 (show when live updates pause) and RT-011 (refresh screens for tables with no realtime).
6. **Time and locale (3).** One convention for storing date-only due dates (XC-TIME-004), the display locale
   (XC-TIME-001), and landscape on tablets (XC-SIZE-003).
7. **Platform and build (7).**
   - Performance budgets (XC-PERF-001).
   - Server-side duplicate protection for `create_thing` and `create_list` (XC-DBL-007).
   - Dark mode (XC-THEME-001).
   - Light Markdown in Coey answers (XC-INJ-008).
   - Whether collaborators may record a workspace source (XC-API-002).
   - The required server environment variables (BUILD-013).
   - The unreachable `design_links_on_thing_list_change` trigger (XC-SQL-011).
8. **Tests that disagree with a decision (5).**
   - Voice tests versus D15 (VOICE-001).
   - The nudge history window (NUDGE-021).
   - The release-only tab check (NAV-015) and sign-out with unsent writes (NAV-022), which run only on a device.
   - The 10 dialogs that stay unreachable while `LIST_SECONDARY_SECTIONS_ENABLED = false` (XC-DLG-005).

Two more items from the summary report are open:

- RLS-102: whether clients may post `system` chat messages. Today the web client posts call-history events itself.
- RPC-074: whether to remove the retired `run_nudge_escalation` stub.

## 8. Manual checks not yet run (91)

| Area | Checks | Typical needs |
| --- | --- | --- |
| 01 Identity | 12 | Real SMS OTP, real rate limiter (M-AUTH-12), push permission prompts |
| 02 Court and Things | 14 | Two live accounts, real push into the Court, camera and file picker |
| 03 Collaboration | 23 | Two or three phones in one call, TURN over mobile data, live chat between devices |
| 04 Coey | 5 | Real microphone, real FCM, a deployed cron |
| 05 Backend | 6 | A hosted Supabase project (M-BSP-01 to M-BSP-06); UAT runs are not approved yet |
| 06 Uploads | 14 | Real camera, gallery, large files over mobile data |
| 07 Cross-cutting | 17 | System font size, Android Back, rotating the phone, a low-memory kill |
| **Total** | **91** | |

Steps and expected results are in `manual/01…07`.

## 9. Remaining work

### 9.1 Testing not finished

1. **Desktop browser run (154 tests).** Each spec was run by the agent that wrote it, and those results are in
   `failures/`. The final full run was interrupted three times (session restarts, a deleted log) and then stopped
   on 8 December. It needs one clean run with the command in section 10.
2. **Pixel files.** Re-run the 8 failing files after the fixes. A failing file hides any later failures in it.
3. **Manual checks.** The 91 checks in section 8.
4. **Push.** End-to-end push cannot be tested yet. The Firebase project `katalist-d2f9e` is not reachable from
   the CLI here, and the mobile `KT_FIREBASE_*` build values are not set.
5. **Test seams (17 items).** Some cases can only be tested exactly after a small code change. The register lists
   them under "Untestable". The main ones:
   - A `p_now` clock parameter for `in_quiet_hours` and `run_daily_maintenance` (BRIEF-004, QUIET-002).
   - A time-zone parameter for the web due-date labels (DUE-006).
   - A `clientToken` on web comments (CMT-004).
   - Router support for `?thing=` on mobile (ACT-013).
   - An injectable file picker on mobile (FILE-002).
   - A disposable hosted database for the two concurrency cases (NUDGE-008, ESC-020).

### 9.2 Proposed fix plan (waiting for your go-ahead)

This plan is a proposal. It assumes one agent at a time, with a pause for review after each batch, and that every
database change is tested in PGLite first and applied to Katalist_uat only after you approve it. The batches are:

| Batch | Contents | Problems | Type of change |
| --- | --- | --- | --- |
| S1 Storage and file access | Membership-based storage policies, path checks on chat and Hub rows, create the 2 missing buckets, server size and type limits | 1, 2, 18, part of 17 | New migrations |
| S2 Identity and membership | Phone and email from Auth only, connection and block checks on add-member, remove the fuzzy service-role fallback, lock `lists.kind` | 3, 4, 6 | Migrations + server handlers |
| S3 Function permissions | Actor checks in the 7 Thing functions, revoke anon on private functions, nudge cooldown and checks, hide deleted comments, directory without phone numbers | 5, 10, 11, 12 | Migrations + one API route |
| S4 Secrets and web hardening | Server-issued TURN credentials, same-origin push links, trusted client IP for the rate limit, no fixed code in production, no raw error text, redirect check | 7, 8, 9 + the 05 notes | Server and web code |
| S5 Broken core actions | Reopen trigger, push token on sign-out and at launch, escalation marks only delivered pushes, Thing file limit 20 vs 50 MB, migration guards | 13, 14, 15, 17, 19 | Mixed |
| S6 Mobile navigation and errors | Back on tab roots, crash handler, session-expired sign-in path | 20 + GUARD-031, COURT-018 | Mobile code |
| Then | Remaining P1, then P2 and P3 by area; date-only due dates once XC-TIME-004 is decided | 16 and the register | Mixed |

**Estimates.** Each security batch (S1 to S4) is roughly one working session, including re-running the affected
tests. These are rough figures: they depend on review time and on how many decisions are settled first. Batches S1
and S2 should not wait on decisions, except for the size and type limits in S1. For those, the catalogue proposes
starting values that you can accept or change.

**Prerequisites before database fixes reach UAT:**
- Your approval for each migration.
- The known gap between local and remote migration history. Migrations are applied one file at a time with
  `supabase db query --linked --file`, never with `db push`.
- Migrations written to tolerate the older UAT schema.

## 10. Known test-suite issues and how to re-run

- **Browser environment (mandatory).** The browser tests must use the fixture Supabase address, because demo mode
  alone still uploads chat files to the real project:
  ```
  VITE_KATALIST_DEMO_MODE=true VITE_SUPABASE_URL=http://127.0.0.1:9 VITE_SUPABASE_PUBLISHABLE_KEY=e2e-fixture-key \
  VITE_SUPABASE_PROJECT_ID=e2e-fixture SUPABASE_URL=http://127.0.0.1:9 SUPABASE_PUBLISHABLE_KEY=e2e-fixture-key \
  SUPABASE_SERVICE_ROLE_KEY=e2e-fixture-key KATALIST_E2E_SERVER_TIMEOUT_MS=300000 KATALIST_E2E_PORT=4181 \
  npx playwright test tests/e2e/preview --project=preview-desktop
  ```
- **Playwright output folder.** Playwright empties `test-results/` at the start of every run, so keep logs
  elsewhere (we used `~/Library/Logs/katalist-tests`).
- **Mobile on-device runs.** Use `--timeout 300s`. `xc_nav_back` hangs after the app closes on Back (problem 20),
  and `xc_lifecycle` hung once on the emulator.
- **`adb` path.** `adb` is not on the PATH in new shells; use `$HOME/Library/Android/sdk/platform-tools/adb`.
- **Hanging React Query tests.** Two web test files hung on React Query mutation timers. They now set
  `mutations: { gcTime: 0 }`; new tests that use mutations should do the same.
- **Long-running jobs.** Session restarts in VS Code killed background test runs several times. Run long suites from
  a normal Terminal window.
- **PGLite cache.** The PGLite harness caches a database snapshot in the system temp folder. If migrations change,
  the cache rebuilds automatically on the next run.
