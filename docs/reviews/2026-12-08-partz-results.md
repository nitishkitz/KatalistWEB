# Part Z results, branch against the pre-work baseline, 8 Dec 2026

Measurement only. No code and no tests were changed. Baselines: web `93f4a836`, mobile `54a35e6`. Branch: web `3b36ab3a`, mobile `4c68d31`, both on `fix/security-and-coey-20261208`. Raw logs and the comparison script were kept outside both repositories and removed after this file was written.

## 0. Final results at the end of Part Z (web `e4dfd4fc` plus this commit, mobile after `e10983e` plus its follow-up)

This section replaces the branch columns of sections 1 to 7, which record the first measurement and stay below as history. Baselines are web `93f4a836` and mobile `54a35e6`.

| Suite | Tests | Passed | Failed |
| --- | ---: | ---: | ---: |
| Web, baseline `93f4a836` | 4,098 | 3,679 | 419 |
| Web, final | 4,113 | 3,810 | 303 |
| Mobile, baseline `54a35e6` | 3,513 | 3,329 | 184 |
| Mobile, final | 3,513 | 3,348 | 165 |

| Gate | Result |
| --- | --- |
| `npm run typecheck` | Passes. |
| `npm run build` | Passes. |
| `npm run test:build` | 7 of 7 pass (SEC-021 and BUILD-002 now pass). |
| `flutter analyze` | Exit 1 with the same 2 infos in test files that existed before this work. No errors or warnings. |

Comparison with the baseline:

- Web: 121 tests failed at the baseline and pass now; 299 fail at both; 4 passed at the baseline and fail now (listed below).
- Mobile: 19 tests failed at the baseline and pass now; 165 fail at both; no test that passed at the baseline fails now.
- The remaining baseline failures are outside the scope of Part Z (decision T-18) and were left as they are.

### 0.1 Web tests that passed at the baseline and fail now

| Test | Cause | Status |
| --- | --- | --- |
| XC-STO-001 "hub files updatable by owner": only the uploader can replace a hub file | The 8 Dec storage migration lets any List writer update and delete a hub file, as the plan specifies. The baseline allowed only the uploader. | For Claude (item 1 below). |
| HUB-030: folders cannot carry a storage path | The new hub path trigger answers "This file does not belong to this List." before the table check `hub_files_folder_no_path` runs. | For Claude (item 2). |
| STOR-003: `set_list_cover` refuses a path outside the List | The function now answers "List not found" for another List's path, before the `lists_cover_private_path` check. | For Claude (item 3). |
| RLS-101: a view_only member may post a chat message | B1.1(g) limits chat posting to writers, which also follows CHAT-029. | For Claude (item 4). |

### 0.2 Tests edited in Part Z, by decision

| Decision | Repo | Tests |
| --- | --- | --- |
| T-8 | web | NUDGE-006 (two tests), NUDGE-007, NUDGE-011, QUIET-006, NUDGE-037 (`nudges-misc-catalogue04`) |
| T-9 | web | ACT-005, API-097 (`reopen_thing` RPC, no admin update) |
| T-10 | web | `coey-followup-sql` budget-0 test |
| T-11 | web | QUIET-002 |
| T-12 | web | `court-things-rls` setup |
| T-13 | web | AUTH-025 |
| T-14 | web | RPC-110, the three ACT-011 button tests |
| T-15 | web | `personal-court-lane-sql` (normal-pace setup, new Urgent refusal test) |
| T-16 | web | Eight composer and Magic Box test files (module mocks completed) |
| T-16 | mobile | One shared helper `test/support/moments_test_overrides.dart`, used by `thing_harness.dart`, `court_harness.dart` and three Thing and XC test files |
| T-20 | web | `_fixtures.mjs` `openWorkingCalendar`; RLS-080, RPC-072, SNOOZE-015 |
| T-21 | mobile | CONTRACT-008, NUDGE-037, the `CourtRepository` nudge test |
| T-22 | web | `personal-court-lane.test.mjs` (Urgent stays in Now) |
| T-22 | mobile | `court_unit_test.dart`; `court.json` parity fixture regenerated from the web rule (two cases: personal urgent, Monday 10:00 and Tuesday 14:30) |
| T-23 | web | `katalist-foundation` |
| T-24 | web | ONB-008 accepts 42501 or 23505 |
| T-27 | web | `nudges-list-filter` ("How nudges work") |
| T-28 | mobile | The two `controller_test.dart` tests call `markShown` |

No test was deleted. XC-SCALE-005, XC-TEXT-007 and the Magic Box 200 % text test stay as written and now pass.

### 0.3 Code fixed instead of tests

- Web: T-25 phone sign-in modes; T-22 `coeyLane`; T-26 Ask privacy check; T-27 redirect check; T-29 server secrets kept out of the bundle (SEC-021); T-17 and T-24 migration edits; NOTE-002 and UPL-NOTE-004 (web).
- Mobile: CUP-019 (the sort reports to the engine from the model the Court draws); COURT-018 (a cold load that fails with an ended session shows the session-ended body with Sign in; every other cold error keeps the error state); SET-012 (the Doorman sheet closes when the breakthrough goes away); UPL-NOTE-004 (an empty note file is refused before upload); the Magic Box mounts its moment slot only inside a ProviderScope.
- PUSH-012 passes without a change: launch and sign-in register the device once per user.
- Mobile tolerates a missing `thing_schedules` row. Both repositories read schedules by Thing id and the `coey` view is optional; no `coey!` assertion exists in `lib`.

### 0.4 Security pass

Existing tests were confirmed, and the gaps were filled by the new file `tests/unit/backend/security-pass-20261208.test.mjs` (13 tests, all pass). No hole was found, so no migration changed.

| Scenario | Tests |
| --- | --- |
| Outsider and view-only member, read and write, on list-covers, list-chat, hub-files and bucket-note-files | Existing: STOR-001, STOR-002, STOR-004 to STOR-007, CHAT-029, MEM-016, NOTE-013, XC-STO-001 and XC-STO-002 (the XC-STO-001 hub test now fails, see 0.1). New: SECPASS-STO-001 to SECPASS-STO-005 (the full matrix, plus a signed-out caller). |
| Phone squatting | Existing: RLS-013, ONB-008, AUTH-023. New: SECPASS-PHONE-001 to SECPASS-PHONE-003 (an unverified number is refused; the verified owner keeps the number and the squatter loses it; a squatter does not claim a guest invited by phone). |
| Nudging a blocked person and an unconnected person | Existing: NUDGE-009 (through `nudge_thing`). New: SECPASS-NUDGE-001 to SECPASS-NUDGE-003 (through `nudge_thing_v2`, with no nudge row and no queued tap; a stranger is refused). |
| Sent, queued, refused, then sent again the next day | Existing: NUDGE-006 (two days later). New: SECPASS-NUDGE-004 and SECPASS-NUDGE-005 (yesterday's nudge seeded 26 hours back; the holder has an all-day calendar with no quiet hours, per T-20). |

Tests that touch security, fail at the baseline and stay as they are (T-18): UPL-AVA-014 and UPL-PCOV-008 (a `../` key in avatars and profile-covers), RPC-043 (a blocked pair in the identity functions), RPC-052 (an unconfirmed phone and `claim_external_identity`), RPC-053 (`create_external_actor` rate limit), RPC-041 (`find_person_for_connect` rate limit) and CONN-011. The descriptions come from the test names; the causes were not investigated. They deserve a decision.

### 0.5 For Claude (nothing below was edited)

**Settled by Claude after Part Z:** items 1 to 4 under T-30, T-31 and T-32 (`DECISIONS-2026-12-08.md`). XC-STO-001, HUB-030, STOR-003, RLS-101 and RLS-150 pass. Item 5 and the baseline security failures stay out of scope (T-18).

1. **XC-STO-001, hub files.** Decide whether hub-file update and delete should stay "any List writer" (the plan, and the same right the `hub_files` table already gives) or return to "uploader only" as list-chat has. The second option is a two-line change in `20261208100000_storage_access.sql` (add `owner = auth.uid()` to the update and delete policies) and keeps the test as written.
2. **HUB-030.** One line in `katalist_priv.check_hub_file_path` (`IF NEW.storage_path IS NULL OR NEW.is_folder THEN RETURN NEW;`) lets the table check refuse a folder with a path, as the test expects.
3. **STOR-003.** `set_list_cover` checks that the List owns the path before the `lists_cover_private_path` check. Decide which error a wrong-List path should give; UPL-LCOV-009 currently pins the other order.
4. **RLS-101.** The test says a view-only member may post a chat message ("current product rule"). B1.1(g) and CHAT-029 say the opposite. One of the two tests is out of date; the product owner should decide.
5. **Manual nudge cooldown on mobile.** NUDGE-024 (two tests) and NUDGE-019 still expect the retired server cooldown and `app_config.nudge_cooldown_minutes`. They failed at the baseline. Mobile sends a nudge through `nudge_thing_v2`, so these tests describe a behaviour that D25 retired.
6. **Baseline failures not touched** (T-18): 299 web and 165 mobile. Section 4 of the first measurement lists the ones that matter to B1 to B10.

## 1. Totals

| Suite | Tests | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| Web, 8 Dec report | 4,098 | 3,679 | 419 | n/a |
| Web, baseline `93f4a836` (measured) | 4,098 | 3,679 | 419 | 0 |
| Web, branch `3b36ab3a` (measured) | 4,042 | 3,681 | 361 | 0 |
| Mobile, 8 Dec report | 3,514 | 3,330 | 184 | n/a |
| Mobile, baseline `54a35e6` (measured) | 3,513 | 3,329 | 184 | 0 |
| Mobile, branch `4c68d31` (measured) | 3,513 | 3,247 | 266 | 0 |

Notes on the figures:

- Web figures are the `# tests`, `# pass` and `# fail` lines of the Node TAP summary. The web baseline reproduces the 8 Dec report exactly.
- Mobile figures count every visible test in the Flutter JSON stream (hidden and "loading" tests ignored). The baseline is one test lower than the 8 Dec report (3,513 against 3,514; 3,329 against 3,330 passed), the cause was not investigated. Failures match exactly (184). No suite failed to load in either run.
- Web test count falls by 56 on the branch because eight test files now crash at load time (section 4.1). Their 62 passing tests no longer run. The pass count therefore rises by only 2: 110 newly passing, less 47 newly failing, less 62 not run, with one renamed test on each side. Each crashed file is reported once as a new failure.
- The Node TAP stream carries file names only for failures. Web tests are therefore matched by full test name (parent names joined with " > "); duplicates of one name are compared by count. Mobile tests are matched by "file :: name".

## 2. Comparison counts

| | Web | Mobile |
| --- | ---: | ---: |
| Newly failing (passed at baseline, fails now) | 47 | 97 |
| New tests that fail (including whole files that now fail to load) | 8 | 0 |
| Newly passing (failed at baseline, passes now) | 110 | 15 |
| Still failing (failed at baseline and now) | 306 | 169 |
| New tests, all results | 10 | 0 |
| Removed tests (present at baseline, absent now) | 66 | 0 |

Web removed tests: 63 passing and 3 failing. Of these, 62 passing and 2 failing tests (TOSS-031, XC-DLG-004) sit in the eight files that crash. The other two passing and one failing removal are renames: TEAM-029 (T-2) and the "How nudges work" dialog test (T-6); the renamed versions are the two new passing tests.

## 3. Build, type and lint gates (branch only)

| Command | Result |
| --- | --- |
| `npm run typecheck` | Passes, no errors. |
| `npm run build` | Passes (`vite build`, exit 0). |
| `flutter analyze` | Exit 1 with 2 infos, both in test files and both present before this work: `test/features/buckets/buckets_catalogue03_test.dart:1` (unnecessary import) and `test/features/court/court_catalogue_more_test.dart:130` (deprecated `overrideWith`). No errors or warnings. |
| `npm run test:build` | 7 tests, 5 passed, 2 failed (below). |

`test:build` failures:

| Test | Error excerpt | Best guess |
| --- | --- | --- |
| SEC-021: a production client build does not contain the TURN username, credential or Metered API key (B-06b) | `TURN credentials are bundled into the browser build…`; the names `VITE_TURN_CREDENTIAL`, `VITE_TURN_USERNAME` and `VITE_METERED_API_KEY` appear in `ListChatPanel` and `client` chunks. | No source file under `src` or `server` reads these variables after B5.1. `src/integrations/supabase/proxy.ts:13` reads `import.meta.env` as a whole object (unchanged since the baseline), so Vite inlines every `VITE_` value from the local, git-ignored `.env.local`, which holds `VITE_METERED_*` entries. This looks like a local-environment effect, not a B5.1 regression, but it was not confirmed: the test was not run at the baseline (the brief asked for branch only). Not covered by a T-decision. |
| BUILD-002: `npm run lint` reports 0 errors | `src/lib/validate-redirect.ts:16 no-control-regex`; `tests/e2e/preview/coey-nudges-catalogue04.spec.ts:56 prefer-const` | First error is B5.9 (redirect check uses control characters in a regular expression); second is the B7 string edit in the e2e spec (T-6). Not covered by a T-decision. |

## 4. Newly failing tests and new tests that fail

Cause and batch are best guesses from the error text and the handoff file. "T-19 candidate" means the failure comes from a decision in `DECISIONS-2026-12-08.md` or from D19 to D25, but no T row covers it, so it is listed for Claude to decide (T-19). "none" means no T row or D decision obviously covers it.

### 4.1 Web

| # | File | Test | Error (first lines) | Batch | Decision | Best guess of cause |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | api-catalogue05-direct.test.mjs | BUILD-016: the pending-migrations ledger lists every migration file newer than its oldest pending entry, each with… | 20261208100000_storage_access.sql has both statuses | B6.12 / B10 | none | pending-migrations runbook lists 20261208100000_storage_access.sql under two statuses |
| 2 | auth-identity-server-catalogue01.test.mjs | AUTH-025: the limiter IP key comes from x-real-ip first, then the first x-forwarded-for hop, then 'unknown' | Expected values to be strictly deep-equal: \| + actual - expected | B5.7 | T-13 (listed) | limiter key now the right-most X-Forwarded-For hop |
| 3 | backend/auth-identity-catalogue01.test.mjs | ONB-008: saving a phone_e164 that already belongs to another profile fails with the unique violation (23505) | Expected values to be strictly equal: \| '42501' !== '23505 | B2.1(a) | none: T-19 candidate | profile guard raises 42501 before the unique violation 23505 |
| 4 | backend/coey-hub-catalogue04.test.mjs | HUB-030: hub_files rows are visible only to people who can view the conversation; folders cannot carry a storage p… | The input did not match the regular expression /hub_files_folder_no_path/. Input: \| 'This file does not belong to this List. | B1.1(f) | none | new hub path check answers "This file does not belong to this List." where the test expects hub_files_folder_no_path |
| 5 | backend/collab-list-membership.test.mjs | STOR-003: set_list_cover refuses a path outside '<listId>/' or with other characters (lists_cover_private_path) | 00000000-0000-4000-8000-000000000000/c.png | B1.1(h) | none | set_list_cover now checks that the List exists before the path rule |
| 6 | backend/court-snooze.test.mjs | SNOOZE-015: an active snooze removes the nudge moment | setup: the nudge surfaces \| + actual - expected | B3.2(e) | none: T-19 candidate | setup nudge does not surface (queued under D25) |
| 7 | backend/court-things-rls.test.mjs | ACTV-004: create, catch, reassign, sort and description edits each log their event | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 8 | backend/court-things-rls.test.mjs | ACTV-004: thing_activity is append-only | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 9 | backend/court-things-rls.test.mjs | ACTV-006: outsiders cannot read thing_activity | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 10 | backend/court-things-rls.test.mjs | DESC-010: the owner can edit the description of an active Thing | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 11 | backend/court-things-rls.test.mjs | SQL-001: a creator who is neither owner nor holder, and is not in the List, gets no row | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 12 | backend/court-things-rls.test.mjs | SQL-001: owner, holder and List members see a Thing; an outsider does not | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 13 | backend/court-things-rls.test.mjs | SQL-002: authenticated cannot insert, update or delete things directly | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 14 | backend/court-things-rls.test.mjs | SQL-003: anon cannot execute any Thing, Snooze, Catch Up or reference RPC | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 15 | backend/court-things-rls.test.mjs | SQL-004: every SECURITY DEFINER function in this area sets a fixed search_path | connect in Team before adding this member | B2.1(c) | T-12 (listed) | add_list_member now needs a connection; the `before` block does not connect the members |
| 16 | backend/notifications-chat.test.mjs | RLS-080: a non-viewer sees no nudges or thing_nudge_state rows for a Thing | a nudge exists | B3.2(e) | none: T-19 candidate | test setup nudge is queued, not sent (D25), so no nudge row exists |
| 17 | backend/notifications-chat.test.mjs | RLS-101: a view_only member may post a chat message (current product rule) | Expected values to be strictly equal: \| + actual - expected | B1.1(g) | none | chat insert or update rule changed for a view-only member (best guess; assertion text does not name the cause) |
| 18 | backend/notifications-chat.test.mjs | RPC-072: nudge_thing refuses a non-owner, a self-held Thing, and a repeat inside the cooldown | The input did not match the regular expression /nudged recently/. Input: \| 'Coey already has a tap lined up for tomorrow. | B3.2(e) | none: T-19 candidate | "repeat inside the cooldown" expects the retired cooldown text; D25 text returned |
| 19 | backend/nudge-catalogue04.test.mjs | NUDGE-001: the owner nudges the holder: one nudges row, a 'nudged' activity and the stored reason | Expected values to be strictly equal: \| + actual - expected | B3.2(e) | none: T-19 candidate | first nudge outside the holder working window is queued and returns no row (handoff predicted this) |
| 20 | backend/nudge-catalogue04.test.mjs | NUDGE-006: a second nudge inside the 120-minute cooldown is refused; after 120 minutes it is allowed | The input did not match the regular expression /you nudged recently — try again later/. Input: \| 'Coey already has a tap lined u… | B3.2(e) | T-8 (listed) | 120-minute cooldown retired by D25 |
| 21 | backend/nudge-catalogue04.test.mjs | NUDGE-006: the cooldown length comes from app_config nudge_cooldown_minutes | Coey already has a tap lined up for tomorrow. | B3.2(e) | T-8 (listed) | 120-minute cooldown retired by D25 |
| 22 | backend/nudge-catalogue04.test.mjs | NUDGE-007: after a reassignment the new assignee can be nudged at once (cooldown is per Thing and recipient) | Coey already has a tap lined up for tomorrow. | B3.2(e) | T-8 (listed) | cooldown retired by D25 |
| 23 | backend/nudge-catalogue04.test.mjs | NUDGE-010: a nudge notifies the assignee with kind 'nudged' and never the owner | Expected values to be strictly deep-equal: \| + actual - expected | B3.2(e) | none: T-19 candidate | same time-of-day dependence as NUDGE-001 (handoff predicted this) |
| 24 | backend/nudge-catalogue04.test.mjs | QUIET-006: a manual nudge is never blocked by the sender's or holder's quiet hours | null == true | B3.2(e) | T-8 (listed) | manual nudge now queued outside working hours (D25) |
| 25 | backend/storage-features-contract.test.mjs | RLS-140: the replay provisions the seven known buckets with their limits | Expected values to be strictly equal: \| + actual - expected | B1.1(a) | none | bucket list or limits differ from the "seven known buckets" assertion |
| 26 | backend/storage-features-contract.test.mjs | RPC-110: only the Thing Owner can issue, list or revoke Bridge grants | permission denied for function issue_bridge_grant | B8.1(c) | T-14 (listed) | issue_bridge_grant revoked from authenticated (D23) |
| 27 | backend/things-buckets.test.mjs | RLS-065: thing_activity and nudges are append-only | nudges update \| true !== false | B10.3 or B3.2 | none | authenticated can now UPDATE nudges (expected refusal); best guess is the ACL re-grants |
| 28 | backend/xc-round2-access-sql.test.mjs | XC-STO-001: "hub files updatable by owner": only the uploader can replace a hub file | {"user":"c2385aa6-85a1-4c0f-9385-20c0fa95d9c8"} \| true !== false | B1.1 or B10.3 | none | another user can now replace a hub file (expected refusal); best guess |
| 29 | coey-agent.test.mjs | an answer about nudges comes with each row's real Nudge availability | model_empty | B4.4 | none: T-19 candidate | agent loop ends with model_empty; the new revealsOtherPerson rule forces a rewrite and then a null fallback |
| 30 | coey-agent.test.mjs | the agent loop: tool → answer from the result, with the rows it named | model_empty | B4.4 | none: T-19 candidate | agent loop ends with model_empty; the new revealsOtherPerson rule forces a rewrite and then a null fallback |
| 31 | coey-followup-sql.test.mjs | the daily budget defers rather than drops; sorted, blocked and disconnected Things are skipped at delivery | Expected values to be strictly equal: \| + actual - expected | B4.1(d) | T-10 (listed) | step-1 item is delivered at budget 0 |
| 32 | coey-misc-catalogue04.test.mjs | COEY-093: when the heading states 2 Things but the chosen ref holds 3, the rows come from the single search whose … | Expected values to be strictly deep-equal: \| + actual - expected | B4.4 or B7 | none | answer rows differ from the expected search; best guess |
| 33 | explicit-connections-sql.test.mjs | first-login profile upsert works as the signed-in user (column defaults are evaluable) | Your email can only change through account settings. | B2.1(a) | none: T-19 candidate | profile guard refuses an email change on the first-login upsert |
| 34 | katalist-foundation.test.mjs | Assign outside Katalist uses one atomic assign_outside_katalist RPC | The input did not match the regular expression /Assign outside Katalist/. Input: \| 'import { summarizeThingStatus } from "./coey… | B8.2.3 | none: T-19 candidate | source-text test still expects the "Assign outside Katalist" block in ThingDetailContent |
| 35 | nudges-list-filter.test.mjs | "Nudge settings" is replaced with a real How-nudges-work explanation of the actual server-side rules | The input did not match the regular expression /At most one automatic nudge per Thing every 24 hours/. Input: \| 'import { useMem… | B7 | none: T-19 candidate | "How nudges work" dialog rewritten; test still expects the old 24-hour wording |
| 36 | nudges-misc-catalogue04.test.mjs | NUDGE-037 (web): a notify call that answers 500 never fails the nudge; a refused nudge sends no notify | Expected values to be strictly deep-equal: \| + actual - expected | B3.4 | T-8 (listed) | rpcNudgeThing now returns a status object |
| 37 | personal-court-lane-sql.test.mjs | all three private lane choices persist without changing any shared Thing or schedule field | The sender marked this Urgent. Promise a date instead? | B8.1(a) | T-15 (listed) | holder lowers an Urgent Thing; refused with promise_instead (D21) |
| 38 | personal-court-lane-sql.test.mjs | closed and blocked schedules cannot be resurrected by personal organization | The sender marked this Urgent. Promise a date instead? | B8.1(a) | T-15 covers the file only for the first test; T-19 candidate | same D21 refusal in this test setup |
| 39 | personal-court-lane-sql.test.mjs | reassignment deletes old placement, including when reassigned back to the original holder | The sender marked this Urgent. Promise a date instead? | B8.1(a) | T-15 covers the file only for the first test; T-19 candidate | same D21 refusal in this test setup |
| 40 | phone-auth-server.test.mjs | a correct code creates one account with the canonical number, unconfirmed; existing and raced accounts are reused | Expected values to be strictly equal: \| false !== true | B5.7 / B5.8 | none: T-19 candidate | phone sign-in server rules changed (production switch, IP key); best guess, the assertion text does not name the cause |
| 41 | phone-auth-server.test.mjs | modes: static needs an explicit server code; the off switch wins; production never uses the old VITE test code; sm… | Expected values to be strictly deep-equal: \| + actual - expected | B5.7 / B5.8 | none: T-19 candidate | phone sign-in server rules changed (production switch, IP key); best guess, the assertion text does not name the cause |
| 42 | phone-auth-server.test.mjs | the persistent limiter is consulted with hashed keys and can refuse | Expected values to be strictly equal: \| + actual - expected | B5.7 / B5.8 | none: T-19 candidate | phone sign-in server rules changed (production switch, IP key); best guess, the assertion text does not name the cause |
| 43 | phone-auth-server.test.mjs | the server decides: wrong, missing and malformed codes are rejected before any account work | Expected values to be strictly equal: \| + actual - expected | B5.7 / B5.8 | none: T-19 candidate | phone sign-in server rules changed (production switch, IP key); best guess, the assertion text does not name the cause |
| 44 | thing-detail-actions-catalogue.test.mjs | ACT-011: Assign outside Katalist surfaces the missing display-name error | Unable to fire a "click" event - please provide a DOM element. | B8.2.3 | T-14 (listed) | "Assign outside Katalist" button removed (D23) |
| 45 | thing-detail-actions-catalogue.test.mjs | ACT-011: Assign outside Katalist surfaces the missing email-or-phone error and issues no link | Unable to fire a "click" event - please provide a DOM element. | B8.2.3 | T-14 (listed) | "Assign outside Katalist" button removed (D23) |
| 46 | thing-detail-actions-catalogue.test.mjs | ACT-011: a valid outside assignment shows the Bridge link and Copy link copies it ("Bridge link copied.") | Unable to fire a "click" event - please provide a DOM element. | B8.2.3 | T-14 (listed) | "Assign outside Katalist" button removed (D23) |
| 47 | things-api-routes-catalogue.test.mjs | ACT-005: /api/things/reopen reopens a cancelled Thing for its Owner | Expected values to be strictly equal: \| 0 !== 1 | B3.2(b) | T-9 (listed) | reopen route now calls the reopen_thing RPC, not an admin update |
| 48 | coey-interpretation-failures-catalogue.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |
| 49 | magic-box-catalogue.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |
| 50 | magic-box-coey-flow.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |
| 51 | magic-box-destination-race.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |
| 52 | magic-box-draft-and-destination.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |
| 53 | magic-box-file-attach-states.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |
| 54 | magic-box-interaction-blocker.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |
| 55 | xc-round2-side-panels-magicbox.test.mjs | (whole file fails to load; new failure record) | `SyntaxError: requested module does not provide an export` | B10.2 | T-16 (listed) | Whole file fails to load: the test mocks a module with partial exports ("file-utils" or "use-coey-context") and the composer now imports more of the Court |

Cause of the eight load failures: `magic-box-catalogue`, `magic-box-destination-race`, `magic-box-file-attach-states` and `magic-box-interaction-blocker` fail on `@/lib/file-utils does not provide an export named detectFileType` (imported by `attachments.ts` or `fetch-thing-overview-stats.ts`); `coey-interpretation-failures-catalogue`, `magic-box-coey-flow`, `magic-box-draft-and-destination` and `xc-round2-side-panels-magicbox` fail on `./use-coey-context does not provide an export named calendarFromRow` (imported by `schedules.ts`). All eight mock the module with a short export list. B10.2 made `useCoeyComposer` call `useCourt`, which pulls these modules in.

### 4.2 Mobile

| # | File | Test | Error (first lines) | Batch | Decision | Best guess of cause |
| ---: | --- | --- | --- | --- | --- | --- |
| 1 | contract/api_contract_test.dart | CONTRACT-008 Lists, nudges and push routes CONTRACT-008: nudges/notify posts thingId after nudge_thing, and its fa… | Expected: ['nudge_thing'] | B3.5 | none: T-19 candidate | test expects RPC name nudge_thing; code now calls nudge_thing_v2 (handoff predicted this) |
| 2 | data/repositories_test.dart | CourtRepository snooze sends an ISO time; nudge omits a null reason | Bad state: No element | B3.5 | none: T-19 candidate | CourtRepository.nudge now parses an nudge_thing_v2 answer; the fake returns no row |
| 3 | domain/court_parity_test.dart | lane lane/personal urgent/mon1000 | $.laneOf: "now" != "later" | B8.3.3 | none: T-19 candidate | coeyLane now ignores a Next or Later override on an Urgent Thing (D21) |
| 4 | domain/court_parity_test.dart | lane lane/personal urgent/tue1430 | $.laneOf: "now" != "later" | B8.3.3 | none: T-19 candidate | coeyLane now ignores a Next or Later override on an Urgent Thing (D21) |
| 5 | domain/court_unit_test.dart | explicit personal placement wins over urgency without changing sender concern | Expected: Pace:<Pace.next> | B8.3.3 | none: T-19 candidate | explicit placement no longer wins over sender Urgent (D21) |
| 6 | features/court/nudges_catalogue04_test.dart | NUDGE-037 best-effort push after a nudge NUDGE-037: nudge_thing runs first, then /api/nudges/notify; a push failur… | Expected: ['nudge_thing'] | B3.5 | none: T-19 candidate | test expects RPC name nudge_thing; code now calls nudge_thing_v2 (handoff predicted this) |
| 7 | features/moments/controller_test.dart | Court facts raise slot moments; an answer clears the slot and persists | Expected: contains 'E16:2026-12-02' | B9.1 | none: T-19 candidate | offer() no longer counts a moment; markShown does (handoff noted only a provider rename) |
| 8 | features/moments/controller_test.dart | the first toss ever celebrates; a later toss to someone else confirms | Expected: MomentKind:<MomentKind.tossed> | B9.1 | none: T-19 candidate | offer() no longer counts a moment; markShown does (handoff noted only a provider rename) |
| 9 | features/thing/thing_catalogue_more_test.dart | ACT-007 / UNDO-006 / SOLVED-005 Shred and sorted Things SOLVED-005: the owner of a sorted Thing gets no due, cance… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 10 | features/thing/thing_catalogue_more_test.dart | ACT-010 Buckets from detail ACT-010: adding to a Bucket says "Added to Bucket" | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 11 | features/thing/thing_catalogue_more_test.dart | ACT-013 Add to Magic Box ACT-013: Add to Magic Box opens the box with the Thing as a reference (?thing=t1) | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 12 | features/thing/thing_catalogue_more_test.dart | ACT-014 one write at a time ACT-014: the receipt still shows when the page closed before the write finished | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 13 | features/thing/thing_catalogue_more_test.dart | ACT-014 one write at a time ACT-014: while a write is on its way, the control is disabled and a second tap sends n… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 14 | features/thing/thing_catalogue_more_test.dart | ACT-015 Coey holder actions ACT-015: a failed Coey write says so | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 15 | features/thing/thing_catalogue_more_test.dart | ACT-015 Coey holder actions ACT-015: the holder sees the Coey rows and Wrong person calls coey_wrong_person | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 16 | features/thing/thing_catalogue_more_test.dart | ASSIGN-007 / DUE-011 failed writes ASSIGN-007: a failed reassign keeps the old assignee and says why | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 17 | features/thing/thing_catalogue_more_test.dart | ASSIGN-007 / DUE-011 failed writes DUE-011: a failed due change keeps the old date and says why | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 18 | features/thing/thing_catalogue_more_test.dart | ASSIGN-010 no first-assignment UI ASSIGN-010: Thing detail offers no Assign control (only Reassign for the owner) | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 19 | features/thing/thing_catalogue_more_test.dart | CMT-007 comments read failure CMT-007: a failed comments read shows an inline Retry banner, and Retry loads them | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 20 | features/thing/thing_catalogue_more_test.dart | DESC-006 / DESC-007 description drafts DESC-006: closing with an unsaved edit asks first, and Keep editing keeps t… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 21 | features/thing/thing_catalogue_more_test.dart | DESC-006 / DESC-007 description drafts DESC-007: a network failure on save shows the error and keeps the draft | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 22 | features/thing/thing_catalogue_more_test.dart | THING-008 KT chip THING-008: tap copies KT-218; long press copies the link | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 23 | features/thing/thing_catalogue_more_test.dart | THING-011 / CMT-011 live updates CMT-011: a comment by someone else appears live in the open thread | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 24 | features/thing/thing_catalogue_more_test.dart | THING-011 / CMT-011 live updates THING-011: a due change by someone else shows without reopening the Thing | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 25 | features/thing/thing_catalogue_test.dart | ACT-002 Cancel is owner only ACT-002: the assignee who is not the owner sees no Cancel, on the page or in More | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 26 | features/thing/thing_catalogue_test.dart | ACT-004 / UNDO-005 reopen ACT-004: the owner reopens a cancelled Thing and is told it is back | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 27 | features/thing/thing_catalogue_test.dart | CATCH-009 no status menu CATCH-009: a in progress Thing offers no Change status, Start or Actions menu | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 28 | features/thing/thing_catalogue_test.dart | CATCH-009 no status menu CATCH-009: a waiting Thing offers no Change status, Start or Actions menu | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 29 | features/thing/thing_catalogue_test.dart | DESC-002 / DESC-003 description DESC-002: a non-owner can read a description but gets no Save or Improve | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 30 | features/thing/thing_catalogue_test.dart | DESC-002 / DESC-003 description DESC-002: a non-owner sees no empty description and no Add a description prompt | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 31 | features/thing/thing_catalogue_test.dart | DESC-002 / DESC-003 description DESC-003: a stale save keeps the sheet open with the draft and says it changed | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 32 | features/thing/thing_catalogue_test.dart | DUE-003 who may change the date DUE-003: the assignee who is not the owner gets no Edit due date and is told only … | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 33 | features/thing/thing_catalogue_test.dart | DUE-003 who may change the date DUE-003: the owner of a cancelled Thing cannot change its date | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 34 | features/thing/thing_catalogue_test.dart | DUE-003 who may change the date DUE-003: the owner of an open Thing does get Edit due date | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 35 | features/thing/thing_catalogue_test.dart | MENT-001 / MENT-003 / MENT-004 mentions MENT-001: "@" at the start or after a space opens the menu; inside an emai… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 36 | features/thing/thing_catalogue_test.dart | MENT-001 / MENT-003 / MENT-004 mentions MENT-004: editing the label away drops that id | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 37 | features/thing/thing_catalogue_test.dart | MENT-001 / MENT-003 / MENT-004 mentions MENT-004: picking a person inserts the label and sends its id | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 38 | features/thing/thing_catalogue_test.dart | THING-005 view only THING-005: a view-only reader sees the lock line, no workflow controls, and can comment | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 39 | features/thing/thing_composer_catalogue_test.dart | CMT-002: an empty or blank comment with no file or reference cannot be sent | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 40 | features/thing/thing_screen_test.dart | 159 where it lives lists the Buckets the Thing is in | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 41 | features/thing/thing_screen_test.dart | 23 waiting for Catch a failed write keeps the page and offers Retry | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 42 | features/thing/thing_screen_test.dart | 23 waiting for Catch marks the Thing read on open | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 43 | features/thing/thing_screen_test.dart | 23 waiting for Catch shows the Thing and catches it from the footer | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 44 | features/thing/thing_screen_test.dart | 23 waiting for Catch snoozes for an hour, leaves and offers Undo | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 45 | features/thing/thing_screen_test.dart | 24 caught Mark Sorted sorts and returns to the Court | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 46 | features/thing/thing_screen_test.dart | 24 caught changing your pace writes it | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 47 | features/thing/thing_screen_test.dart | 25 owner view a cancelled Thing offers Reopen only | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 48 | features/thing/thing_screen_test.dart | 25 owner view shows owner rows, nudges and cancels with Undo | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 49 | features/thing/thing_screen_test.dart | 26 view only shows the lock line and posts a comment | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 50 | features/thing/thing_screen_test.dart | 29 more actions Add to Magic Box opens the Toss composer | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 51 | features/thing/thing_screen_test.dart | 29 more actions lists the Thing actions and explains the lane | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 52 | features/thing/thing_screen_test.dart | density option A (6 Dec) More sits in the top bar and the action chip row is gone | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 53 | features/thing/thing_screen_test.dart | density option A (6 Dec) a long title steps down to Display/M | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 54 | features/thing/thing_screen_test.dart | density option A (6 Dec) a short title keeps Display/L | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 55 | features/thing/thing_screen_test.dart | density option A (6 Dec) the card shows the bucket, or Add to a bucket, and opens where it lives | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 56 | features/thing/thing_screen_test.dart | density option A (6 Dec) the roles sheet offers Reassign to whoever may reassign | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 57 | features/thing/thing_screen_test.dart | long threads (review finding 25) opens on the newest five and shows earlier ones in place | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 58 | features/thing/thing_screen_test.dart | review finding 17: hand-off, roles and the ID chip Mark Sorted is ink in the footer (review finding 18) | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 59 | features/thing/thing_screen_test.dart | review finding 17: hand-off, roles and the ID chip in progress shows how long it has run (review finding 23) | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 60 | features/thing/thing_screen_test.dart | review finding 17: hand-off, roles and the ID chip the ID chip copies KT-218; the hand-off line opens who has it | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 61 | features/thing/thing_screen_test.dart | review finding 17: hand-off, roles and the ID chip the meta line no longer repeats the ID | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 62 | features/thing/thing_screen_test.dart | self-assigned (review finding 4) shows the person once and one Pace control that sets both paces | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 63 | features/thing/thing_screen_test.dart | states Comments show in place by default; Activity and Files swap in place (review finding 5) | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 64 | features/thing/thing_screen_test.dart | states a network error shows the error state with Retry | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 65 | features/thing/thing_screen_test.dart | states offline shows the banner with queued changes | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 66 | features/thing/thing_screen_test.dart | states text scale 2.0 lays out without overflow | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 67 | features/thing/thing_sheets_test.dart | 66 add to bucket: select a Bucket and save with Done | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 68 | features/thing/thing_sheets_test.dart | description: someone else reads it without editing | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 69 | features/thing/thing_sheets_test.dart | description: the owner edits and saves | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 70 | features/thing/thing_sheets_test.dart | edit due date: choose Tomorrow and save | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 71 | features/thing/thing_sheets_test.dart | reassign: a long list gets A–Z sections and a rail that jumps | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 72 | features/thing/thing_sheets_test.dart | reassign: pick someone and the Thing is tossed to them | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 73 | features/thing/thing_sheets_test.dart | reassign: search filters by name as you type | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 74 | features/toss/magic_box_sheet_test.dart | #34 a question for one @person offers Ask Priya, which sends it to her as a DM | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 75 | features/toss/magic_box_sheet_test.dart | #34 without a sender (no Team data) there is no Ask person action | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 76 | features/toss/magic_box_sheet_test.dart | 200% text: empty, picker and understood states lay out without overflow | TestFailure: Expected: null | B9.5 | T-16 (listed) | Magic Box sheet layout at 200% text; MomentSlot added as first child (best guess) |
| 77 | features/toss/magic_box_sheet_test.dart | 31 @ person: connections only; a pick writes @First into the input | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 78 | features/toss/magic_box_sheet_test.dart | 32 # list: the List picker and its empty copy | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 79 | features/toss/magic_box_sheet_test.dart | 33 understood: person, List, Bucket, time and lane chips; the lane menu changes the lane | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 80 | features/toss/magic_box_sheet_test.dart | 34 when: quick days, calendar, time zone; Apply sets the time chip | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 81 | features/toss/magic_box_sheet_test.dart | 35 one question: choose, Continue, then Toss creates both Things | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 82 | features/toss/magic_box_sheet_test.dart | Toss commits through the backend, shows the receipt and closes | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 83 | features/toss/magic_box_sheet_test.dart | a closed sheet keeps its draft for the next open | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 84 | features/toss/magic_box_sheet_test.dart | a refused Toss keeps the sheet and the draft | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 85 | features/toss/magic_box_sheet_test.dart | connections that failed to load offer Try again in place | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 86 | features/toss/magic_box_sheet_test.dart | offline with a /bucket: the receipt says the link needs a connection | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 87 | features/toss/magic_box_sheet_test.dart | offline: the Toss is kept in the outbox and the receipt says so | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 88 | features/toss/magic_box_sheet_test.dart | reading failed: Try again and Keep it to myself | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 89 | features/toss/magic_box_sheet_test.dart | the input is read-only while a Toss is on its way | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 90 | features/toss/toss_catalogue_more_test.dart | TOSS-006: the Magic Box field stops at 1,200 characters | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 91 | features/toss/toss_catalogue_round3_test.dart | TOSS-027: Ask a person opens the DM with get_or_create_dm, says "Sent to Priya" and Open chat opens it | No ProviderScope found (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot built without a ProviderScope |
| 92 | xc/xc_round2_detail_scale_test.dart | XC-SCALE-005: detail pages with seeded data XC-SCALE-005: ThingScreen (/thing/t1) at 320x568 and text scale 2.0 wi… | TestFailure: Expected: true | B9.5 | none: T-19 candidate | ThingScreen at 320 dp with MomentSlot above the hand-off (best guess; layout or overflow) |
| 93 | xc/xc_round2_detail_scale_test.dart | XC-TEXT-007: a 300-character word with no spaces at 320 dp XC-TEXT-007: a 300-character word with no spaces as the… | TestFailure: Expected: empty | B9.5 | none: T-19 candidate | ThingScreen at 320 dp with MomentSlot above the hand-off (best guess; layout or overflow) |
| 94 | xc/xc_round2_nav_test.dart | XC-MOB-001: ThingThreadScreen tabs and Back XC-MOB-001: opened from ThingScreen, the thread page Back returns to t… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 95 | xc/xc_round2_nav_test.dart | XC-MOB-001: ThingThreadScreen tabs and Back XC-MOB-001: system Back on a cold-opened /thing/t1/activity returns to… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 96 | xc/xc_round2_nav_test.dart | XC-MOB-001: ThingThreadScreen tabs and Back XC-MOB-001: system Back on a cold-opened /thing/t1/comments returns to… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |
| 97 | xc/xc_round2_nav_test.dart | XC-MOB-001: ThingThreadScreen tabs and Back XC-MOB-001: system Back on a cold-opened /thing/t1/files returns to Th… | UnimplementedError: envProvider must be overridden (building MomentSlot) | B9.5 | T-16 (listed) | MomentSlot mounted without envProvider override (ProviderException) |

Mobile summary by cause:

- 69 tests: MomentSlot mounted without envProvider override (ProviderException) (B9.5)
- 17 tests: MomentSlot built without a ProviderScope (B9.5)
- 2 tests: test expects RPC name nudge_thing; code now calls nudge_thing_v2 (handoff predicted this) (B3.5)
- 2 tests: coeyLane now ignores a Next or Later override on an Urgent Thing (D21) (B8.3.3)
- 2 tests: offer() no longer counts a moment; markShown does (handoff noted only a provider rename) (B9.1)
- 2 tests: ThingScreen at 320 dp with MomentSlot above the hand-off (best guess; layout or overflow) (B9.5)
- 1 tests: CourtRepository.nudge now parses an nudge_thing_v2 answer; the fake returns no row (B3.5)
- 1 tests: explicit placement no longer wins over sender Urgent (D21) (B8.3.3)
- 1 tests: Magic Box sheet layout at 200% text; MomentSlot added as first child (best guess) (B9.5)

## 5. Test IDs named in batches B1 to B10 that still fail on the branch

The plan names 77 test IDs in B1 to B10 (extracted from the plan text, with `/` and `–` lists expanded, and NUDGE-021 added from T-6). 69 of them match tests that all pass, 8 still have at least one failing test, and 0 match no test name on either branch.

| ID | Batch | Web failing / matching | Mobile failing / matching | First failing test (excerpt) | Failed at baseline? |
| --- | --- | --- | --- | --- | --- |
| COURT-018 | B6 | 0 / 0 | 1 / 1 | COURT-018 session expiry COURT-018: a cold Court load that fails with SessionEx…: Test failed. See exception logs above. \| The test description was: COURT-018: … | yes |
| CUP-019 | B9 | 0 / 0 | 1 / 1 | CUP-019: a real swipe Sort on the deck calls the moments engine sorted(): Test failed. See exception logs above. \| The test description was: CUP-019: a … | yes |
| NOTE-002 | B6 | 1 / 4 | 0 / 2 | NOTE-002: a failed create says Couldn’t create note, not the raw database text: The input did not match the regular expression /Couldn’t create note/. Input: \… | yes |
| NUDGE-037 | B3 | 2 / 3 | 1 / 2 | NUDGE-037 (web): a notify call that answers 500 never fails the nudge; a refuse…: Expected values to be strictly deep-equal: \| + actual - expected | no (newly failing) |
| RLS-140 | B1 | 1 / 2 | 0 / 0 | RLS-140: the replay provisions the seven known buckets with their limits: Expected values to be strictly equal: \| + actual - expected | no (newly failing) |
| SEC-021 | B5 | 1 / 2 | 0 / 0 | catalogue 05 build gates > SEC-021: the client bundle carries no TURN credentia…: TURN credentials must be minted by a server route, not bundled (B-06b) \| + act… | yes |
| SET-012 | B9 | 0 / 0 | 1 / 1 | SET-012: with the Doorman switch off, Court shows no Ghost Card: Test failed. See exception logs above. \| The test description was: SET-012: wi… | yes |
| UPL-NOTE-004 | B1 | 1 / 2 | 1 / 1 | UPL-NOTE-004: an empty (0-byte) file is refused before upload: Missing expected rejection. | yes |

## 6. Newly passing tests

- Web: 110 tests failed at the baseline and pass now.
- Mobile: 15 tests failed at the baseline and pass now.

## 7. Items for Claude to decide (T-19)

Failures marked "T-19 candidate" in section 4 are not edited. They fall into these groups:

- Manual nudge tests that still assume the retired cooldown or an always-sent first nudge (web: NUDGE-001, NUDGE-010, RPC-072, RLS-080, SNOOZE-015; mobile: two `nudge_thing` RPC-name tests and the `CourtRepository` nudge test).
- D21 (Urgent cannot be lowered): two further tests in `personal-court-lane-sql.test.mjs` and two mobile `court_parity` cases plus one `court_unit` case.
- D23 (Bridge retired): the source-text test in `katalist-foundation.test.mjs`.
- B2.1(a) profile guard: ONB-008 and the first-login upsert test.
- B4.4 Ask privacy rule: the two `coey-agent.test.mjs` tests that end in `model_empty`.
- B5.7 and B5.8 phone sign-in: four tests in `phone-auth-server.test.mjs`.
- B7 copy: the "How nudges work" test in `nudges-list-filter.test.mjs` and the lint error in the e2e spec.
- B9.1 and B9.5 mobile moment engine: two `controller_test.dart` tests, plus the 200 % text and 320 dp layout tests.
