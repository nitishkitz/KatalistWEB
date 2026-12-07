# Coey Scheduling Model spec: compliance review (8 Dec 2026)

**Spec:** *Katalist Coey Scheduling Model: Developer Spec* (v1.1, docx, 1,555 lines once converted).
**Code:** `KatalistWeb_dev` (web and Supabase backend) and `katalist_mobile` (Flutter), both on branch `test/full-coverage-20261207`, read as they stand today, including uncommitted work.
**Method:**
- Three independent reviews (backend, web, mobile) checked all 24 worked scenarios (§15) and the rule sections against the latest definition of each function.
- I re-checked the highest-impact claims in the code myself.
- I ran read-only SELECT queries on the UAT database.
- I ran the full unit test suites on both platforms.

No code was changed.

**Evidence markers:**
- **[V]** I verified it in the code or database.
- **[R]** A reviewer found it by reading the code, and I did not re-check it line by line.

Line references come from the reviewers' reading or mine. Treat [R] items as strong leads, not proof.

---

## 1. Summary

The pure engines are mostly faithful to the spec on both clients: placement, lanes, calendar, validation and the follow-up planner. Most remaining gaps are in four areas:

1. **Wiring.** Engines exist but are not called, are called with empty inputs, or their output is never rendered. The clearest case is the mobile behaviour layer.
2. **The server never recomputes anything.** Lanes, concern states and transition history are calculated by the client and stored once.
3. **Trust and privacy promises are broken.** Quiet hours are ignored, the nudger is named to the receiver, schedule details are visible to List members, and blocked or disconnected people can still be nudged by hand.
4. **Spec Part B (§10–14) is largely unbuilt on web, and unrendered on mobile.** This covers the engagement engine, coordination playbooks and the habit layer.

### Scenario scorecard (T1–T24)

| Overall verdict | Count | Scenarios |
|---|---|---|
| Met | 6 | T2, T3, T6, T8, T12 (qualified), T15 |
| Partial | 8 | T1, T4, T7, T11, T13, T19, T21, T24 |
| Not met | 9 | T5, T9, T14, T16, T17, T18, T20, T22, T23 |
| Superseded by decision | 1 | T10 (D10). The retired Bridge is still reachable on web. |

---

## 2. Scenario matrix

Verdict per layer: **B** = backend, **W** = web, **M** = mobile. "Client" means the scenario has no backend responsibility.

| # | Scenario | B | W | M | What is missing or wrong |
|---|---|---|---|---|---|
| T1 | Friday-night urgent Thing to someone off on Saturday | Partial | Partial | Partial | Nudges are correctly held until the holder's working window [R]. Missing on all layers: the S4 sender message ("off till Monday 9 AM"), the Can't wait offer, and the F2 limit [V]. The web V4.2 day-off hint checks the **sender's** calendar, not the holder's [R]. Home Mode is not checked at delivery [R]. |
| T2 | "Call CA about GST" | Client | Met | Met | — |
| T3 | Impossible dates | Client | Met | Met | The web's second fix label differs slightly from the spec [R]. |
| T4 | "Breakfast with Ravi" at 20:00 | Client | Partial | Partial | The 09:00 ghost chip works, and so does Next becoming Now after accept. There is no V2.3 mode check and no "looks personal?" hint, so the Thing stays in Work mode [R]. |
| T5 | "Team, submit expense claims" (8 people) | Partial | Not met | Partial | One Thing per holder with a shared `group_id` [V]. No group card ("0/8") anywhere [V]. On web, "Team, …" with no named people lands in the Inbox [V]. |
| T6 | Two owners named | Client | Met | Met | The web question has no Keep it option, although D7 promises one [R]. |
| T7 | Two Ravis | Met | Partial | Met | The web shows names but no faces. "Keep as text" sends the Thing to My Court instead of the Inbox [R]. |
| T8 | "Urgent … by the 30th" | Client | Met | Met | The web question has no Keep it, so Send waits for an answer, which breaks §5.4 rule 2 [R]. |
| T9 | Junior to regional head, urgent | Not met | Not met | Not met | Nothing records who is senior. F12 is declared but never read [V]. E25 is never produced [R]. |
| T10 | WhatsApp to a non-user | Superseded | Superseded | Superseded | Retired by D10. The web still offers "Assign outside Katalist", which issues Bridge links ([ThingDetailContent.tsx:122](../../src/features/things/ThingDetailContent.tsx)) [V]. |
| T11 | Promise missed | Partial | Partial | Partial | The holder sees Now and the sender sees Needs attention [R]. No offer to ask for more time is shown: it is a mobile line moment that is never mounted, and it does not exist on web [V/R]. The sender gets no push [R]. |
| T12 | No response for 2 working days | Met* | Partial | Partial | The cadence and the step-2 push work. *The scheduler runs on UAT every 5 minutes (see §6) [V]. The sender sees only the generic "Needs attention". |
| T13 | Holder flags a blocker | Partial | Partial | Met | Automatic nudges stop. The manual `nudge_thing` checks only `work_status`, not the schedule state, so a blocked Thing can still be nudged by hand [V]. On web the sender's card reads "Under Progress" [R]. |
| T14 | Sender marks 9 of 12 urgent | Not met | Not met | Not met | The S2 check exists, but neither composer supplies `senderUrgentShare` [V]. |
| T15 | "Remind me to follow up with Ravi" | Met | Met | Met | — |
| T16 | 4 sorts in 2 minutes, nudge due meanwhile | — | Not met | Not met | Web: no engagement engine, and F19/F22 are never read [V]. Mobile: sorts never reach the engine [V], and nudges are marked `required`, which skips the deep-work hold [V]. |
| T17 | Back from 5 days' leave | Not met | Not met | Not met | The streak counts consecutive calendar days with a sort, so leave and ordinary weekends break it. F25 freeze is unused [V]. There is no Welcome Back on web. On mobile it is a card that is never mounted [R]. |
| T18 | Ravi and Suresh pass a Thing back 3 times | Not met | Not met | Partial | Mobile fires after ≥4 handoffs in the planned relay chain, not after 3 actual swaps [V]. The backend only adds "repeated_handoff" to the owner's nudge list [V]. There is no K1 pause or split offer. |
| T19 | Group Thing at 6/8 | Partial | Partial | Backend | Cadence is per Thing, which is correct. There is no group view [V]. If group Things share a List, members can read each other's schedules [V for the visibility rule; whether the composer sets a List is not verified]. |
| T20 | Junior's request unanswered | Not met | Not met | Not met | No K9 playbook and no notion of "upward" [V]. |
| T21 | Long-press, Quiet | Met | Partial | Partial | Web: Quiet only stops the brief opening by itself, and "Light" changes nothing although its copy promises less [R]. Mobile: Quiet chosen from a toast works at once. Quiet chosen in Settings reaches the engine only after a restart [R]. |
| T22 | LLM draft fails Q1 | Partial | Not met | Met† | The Q1–Q8 gates in `quality.ts` have no callers in production code [R]. Ask can show a draft comparing two people (PRIV-004 fails) [V]. †Mobile uses fixed templates only. |
| T23 | Nudge tapped twice in a day | Not met | Not met | Not met | The cooldown is 120 minutes (UAT `app_config` value is 120) [V]. F26 is never read [V]. The second tap gives a generic message instead of the spec copy. |
| T24 | User away 2 days, nothing waiting | Partial | Backend | Met | No reactivation ping exists [R]. The morning brief still fires for self-owned or Later Things, every day, including non-working days [R]. |

---

## 3. Priority findings (ranked by user impact and trust)

### P1: Privacy, consent and connection rules (spec §13.2, §13.3, decision D10)

1. **The manual nudge push names the sender and has no safeguards.** [V] `/api/nudges/notify` sends "<Name> nudged you: <title>". It has no rate limit, no block or connection check, does not confirm a nudge was recorded, and ignores quiet hours and the budget ([notify.ts:38-75](../../src/routes/api/nudges/notify.ts)).
   - *Failure:* Ravi has blocked Anil. At 23:00, Anil triggers the endpoint ten times, and Ravi's phone shows "Anil nudged you" ten times.
2. **`nudge_thing` has no connection check.** [V] The failure register already records this as NUDGE-009.
3. **The receiver is shown who nudged them.** [V] On web, the notification row reads "{name} nudged you" ([NotificationPanel.tsx:115](../../src/features/notifications/NotificationPanel.tsx)). The backend review reports the same through Catch Up and the readable `nudges` table [R].
4. **List members can read schedule details.** [V] `thing_schedules` is readable by anyone who can view the Thing, which exposes the promise date, snooze time, blocker note and nudge count ([coey_scheduling.sql:130-131](../../supabase/migrations/20261013130000_coey_scheduling.sql)).
5. **The sender sees the holder's exact snooze time** on mobile ("Snoozed until 15:00") instead of "needs a bit more time" [R].
6. **Ask can show a response-speed comparison between two people.** [V] PRIV-004 fails.

### P2: Broken promises about when Coey interrupts (§9.4, §12.9)

7. **Quiet hours are ignored for automatic follow-ups.** [V] Neither the planner nor `coey_apply_followups` checks quiet hours, on the code or on UAT. Yet [QuietHoursSettings.tsx:45](../../src/features/me/QuietHoursSettings.tsx) tells users "Coey sends no automatic nudges or briefs during these hours." QUIET-007 fails.
8. **"How nudges work" describes retired rules.** [V] It promises a 24-hour automatic limit, a fixed 9 PM–8 AM quiet window and reactivation nudges ([nudges.tsx:519-527](../../src/routes/nudges.tsx)).
9. **One invalid profile timezone stops daily maintenance for everyone.** [V] QUIET-003 fails. UAT currently has 0 invalid timezones, so this is a latent risk. `in_quiet_hours` falls back to UTC, while the rest of the code falls back to Asia/Kolkata [V].
10. **The daily brief and spring cleaning ignore the holder's calendar** (weekends, leave, holidays) and run at a fixed UTC time [R]. Two concurrent runs can double-insert (BRIEF-007 fails [V]), and quiet hours outside 0–23 are accepted (QUIET-005 fails [V]).
11. **Home Mode is not honoured at delivery** [R]. There is no 18:30 auto-switch: F14 is unused [V].

### P3: The mobile behaviour layer is not visible (spec §11–14)

12. **Line, card, celebration and ambient moments never render.** [V] `MomentSlot` is not mounted on any screen. This hides promise-missed offers, nudge lines, relays, Welcome Back, court clear and spring cleaning.
13. **Sorts and tosses never reach the moment engine.** [V] Nothing outside the moments feature calls `sorted()` or `tossed()`. Users see only plain toasts.
14. **Invisible moments still count toward the F18 session cap**, so real toasts are suppressed after about six [R].
15. **The Doorman Breakthroughs switch on mobile is never read.** Breakthroughs show even when it is off [V/R].

### P4: Nudge rules and the movement model (§8, §9)

16. **The manual limit is "every 2 hours", not "one per Thing per working day" (F26, T23).** [V] The cooldown check is also not locked, so two concurrent taps can both pass [R].
17. **Blocked Things can be nudged by hand** (see T13). [V]
18. **The server never recomputes lanes, concern or wake time, and has no movement transition log.** [V] The rule IDs and lanes the server stores are supplied by the client [R]. "Why did this move?" cannot be answered reliably.
19. **The sender is not told about a promise, serve-back, a blocker on the sender, a slipping promise or a pace change** (§9.3) [R].
20. **A serve-back moves the schedule holder but not the legacy assignment**, so the two disagree on who holds the Thing [R].
21. **`coey_promise` accepts a Thing that is BLOCKED or WITH_SENDER**, which silently makes it eligible for nudges again [R].
22. **In-app nudge-1 batches count against the daily push budget**, while manual nudges do not [R].

### P5: Copy and wording (§12.6, D18)

23. **The banned word "Overdue" appears in shipped copy.**
    - Web Coey badge "Overdue · 3d late" ([coey-status-summary.ts:78](../../src/features/things/coey-status-summary.ts)) [V].
    - Web Catch Up and Ask [R].
    - Mobile Catch Up badge and digest ([brief_model.dart:90](../../../katalist_mobile/lib/features/notifications/model/brief_model.dart)) [V].
    - Mobile also shows "Assigned to you" [R].
24. **No §13.3 translation copy exists.** I searched for "needs a bit more time", "off your plate" and similar phrases and found none [R].

### P6: Validation and composer (§4, §5)

25. **Overload, duplicate and urgency-inflation hints can never fire.** [V] S1, V4.5 and S2 get no input on either client.
26. **Validation rules that are absent:** V1.3, V2.3, V2.6, V3.1–V3.4, V4.3/S4, V4.6 and V5.2 [R].
27. **Four R3 checks have no Keep it on web and block Send** (§5.4 rule 2) [R].
28. **The interpretation deadline does not match the spec.** The spec says 1.2 s, the config says 12 s, and the web client allows about 29 s across retries [V/R]. If interpretation fails, the user cannot toss to anyone, only keep the Thing privately (D12) [R].
29. **D14 is contradicted on web.** Times are resolved in the holder's calendar but chips render in the sender's timezone [R].

### P7: Not built (feature work)

- Group progress card (C8/K7)
- Sender breakthrough flow and the F2 limit
- Learning usual times from corrections (F16)
- Upward calibration (F12, K9)
- Coordination playbooks K1, K2, K4, K5, K7, K8 and K9 (only K3 and K6 exist [R])
- Celebration ladder, rare moments and weekly review on web
- Calendar-aware streaks with a freeze
- Mobile calendar hard-coding to fix: Monday–Friday, Friday 14:00, 18:30 [V for `nextWorkingDay`; R for the rest]

---

## 4. Decisions needed from product

| Question | Context |
|---|---|
| Interpretation deadline: 1.2 s, 12 s, or something else? | The register says 1.2 s is "Done". The code uses 12 s, and about 29 s across retries. |
| Should a holder's personal lane override be allowed to move an Urgent Thing to Later? | §8.4 says the holder "can't lower the sender's pace". The override changes only the holder's own view; cadence keeps the sender's pace [V]. No decision record covers it. |
| How does Coey know who is senior? | This is a prerequisite for T9, T20 and F12. |
| Should Bridge links be removed from Thing detail? | Completes D10. |
| Should the mobile moment engine be mounted or deliberately retired? | It is built but invisible, and it still uses up the F18 budget. |
| Add D19 to the decision register | Migrations and tests cite it; the register stops at D18 [V]. |

---

## 5. Requirement-register rows contradicted by the code

These rows are in `docs/coey/requirement-register.md`:

| Row | Register says | Code shows |
|---|---|---|
| §3.3 | Done | No mode schedule and no F14; leave is not applied to the Home window. |
| §3.4 | Done | Many events are not logged; rule and lane values are supplied by the client. |
| §4.3 | Done, 1.2 s deadline | 12 s config; about 29 s client. |
| V2.3 | Done | No check exists; mode is forced to the typing mode. |
| V5.1 | Done (hint) | No softer version is offered. |
| §5.4 | Done | Four R3 checks lack Keep it. |
| C7 | Done | Lacks the D7 Keep option. |
| C10 | Done | Takes "Team, …" into the Inbox. |
| C12/C13/C15/C16 | Done | Serve-back leaves the assignment unchanged; blocked Things can be nudged by hand; C16 copy is missing. |
| §8.2 | Done | The sender sees three groups, not six states. |
| §8.4 | Done | Personal lane override; promise accepted while blocked. |
| §9.1/9.2/9.4 | Done | Budget semantics differ; Home Mode is not checked; manual nudges bypass the rules. |
| §12.5 | Done | Gates are never called; "Overdue" is in shipped copy. |
| §14 | Not done | Understated: a streak that contradicts §14.5 is already live. |
| §18 | Done | 23 of 33 web config entries and 12 mobile flags are never read; F10 deviates. |
| V5.3/C4/S5 | Superseded (D10) | Bridge links are still reachable. |

---

## 6. Environment and test evidence

**UAT (`jrdsmmiggezrhiakncwc`), read-only SELECT queries, 8 Dec 2026 [V]:**
- `pg_cron` job `coey-followups` runs every 5 minutes. It ran 288 times in 24 hours, all successful, and the job route answers HTTP 200. At the time of the check it planned 0 follow-ups, so the scheduler is proven but delivery is not.
- `nudge_cooldown_minutes` = 120.
- The deployed `coey_apply_followups` never checks quiet hours.
- `notification_prefs` has 0 rows, so nobody has quiet hours set yet.
- 0 profiles have an invalid timezone.
- 121 rows in `thing_schedules`.

**Unit tests (full suites, final counts) [V]:**
- Web (`npm test`): 4,098 tests, 3,679 passed, 419 failed.
- Mobile (`flutter test`): 3,514 tests, 3,330 passed, 184 failed.
- The catalogue suites contain intentionally failing tests that document gaps (see `docs/testing/failures/`), so a failure count is not a defect count.
- The targeted catalogue-04 run gave 50 tests, 44 passed and 6 failed: QUIET-003 ×2, QUIET-005, BRIEF-007, QUIET-007 and PRIV-004.

**Still unverified:**
- Push delivery to a physical device
- Live interpretation latency and accuracy on 300–500 labelled field inputs (the evidence on file is 29 synthetic lines)
- A two-account journey across phone and web
- Whether production (as opposed to UAT) has the scheduler and migrations
- Most [R] line references, beyond the spot-checks marked [V]

---

## 7. Suggested order of work

1. **Small, contained server fixes (P1, P2):**
   - Quiet-hours check in `coey_apply_followups` and the planner.
   - Safe timezone handling in `in_quiet_hours`.
   - Connection, block and schedule-state checks in `nudge_thing` and `/api/nudges/notify`.
   - Rate limit, and no sender name, in the push route.
   - Tighten `thing_schedules` visibility to the sender and holder.
   - F26 one-per-working-day limit.
2. **Copy fixes:** "How nudges work", "Overdue" everywhere, "{name} nudged you", the Bridge entry point.
3. **The product decisions in §4.**
4. **Wiring:** supply S1/V4.5/S2 inputs; mount the mobile moment slots and send sort/toss events to the engine (or retire it); read the Doorman and Quiet settings correctly on mobile.
5. **Feature work in P7 and the server-side movement engine with a transition log.**

This review is informational. The ranking reflects reviewer judgment of user impact; confirm priorities with the product owner before scheduling work.
