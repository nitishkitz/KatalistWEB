# Catalogue 02 — Court and Things: manual device checklist

This checklist covers the rows of `docs/testing/catalogue/02-court-things.md` that need a person, a real phone or two live accounts. Automated tests cannot cover them.

## Before you start

- **Phone.** Use a real Android phone (the catalogue was written against a Pixel 8 Pro) running a debug or profile build of `katalist_mobile`. Use a profile build for the frame-rate checks. Turn on haptics in system settings.
- **Web.** Use a desktop browser signed in to the same backend.
- **Two accounts.** The two-account rows need accounts A and B on a disposable test project. A and B must be connected to each other.
  - Do not use production.
  - Do not run reset scripts against the UAT project.
  - Use only accounts that you are allowed to change.
- **Results.** Record pass or fail, the build, the device and the date in the result column. If a step fails, note the case ID and what you saw.

## Single phone

| Case ID | Steps | Expected result | Result |
|---|---|---|---|
| DECK-015 | 1. Open Court with at least three caught cards. 2. Drag the top card slowly right until the hint changes, without releasing. 3. Release past the threshold. 4. Sort a card whose write the server refuses, for example a Thing that its owner has just reassigned away from you on another device. | 2: a light selection click as the threshold is crossed. 3: a medium impact on commit. 4: a heavy impact when the error shows. | |
| DECK-016 | 1. Open Court in a profile build with the performance overlay on. 2. Drag the top card left and right slowly, then quickly. 3. Release short of the threshold. 4. Step through ten cards with the N OF M control. | 2: the card follows the finger 1:1, with no lag or jump. 3: it springs back in about 260 ms. 2 and 4: frames stay at 60 fps, or 120 fps on a 120 Hz screen, with no red bars in the overlay. | |
| DECK-020 | 1. Open Court. 2. Swipe the top card left past the threshold. 3. When the Snooze sheet opens, dismiss it (tap outside or swipe it down). | The card returns to the deck. No commit haptic plays and the card is not thrown before the sheet opens. Known issue B-17: expected to fail today. | |
| FILE-009 | 1. Open a Thing and its comment thread. 2. Attach a photo from the camera. 3. Attach an image from the gallery. 4. From another app (for example Files), share a PDF into Katalist. | Each file uploads, shows in the thread with its name and size, and opens again from the thread. Camera and gallery permission prompts appear once, with clear wording. | |

## Push notifications (phone and web)

| Case ID | Steps | Expected result | Result |
|---|---|---|---|
| THING-013 | 1. As A, sign in on the phone and on web with notifications allowed. 2. As B, nudge or mention A on a Thing. 3. On the phone, tap the push. 4. On web, click the browser notification. | 3: the phone opens `/thing/:id` for that Thing. 4: web opens `/?thing=<id>` and the Thing detail opens on Court. | |
| MENT-008 | 1. As A, sign in on the phone with notifications allowed, then put the app in the background. 2. As B, write a comment that @mentions A. 3. Tap the push on A's phone. | A push "<B's name> mentioned you" arrives promptly. Tapping it opens that Thing's thread with the comment visible. | |

## Two live accounts (web and phone)

These rows also have integration tests in `katalist_mobile/integration_test/court_catalogue_flows_test.dart` and `toss_catalogue_flows_test.dart`. Those tests compile but have not been run on a device. Run them on a device only when you are allowed to use it.

| Case ID | Steps | Expected result | Result |
|---|---|---|---|
| COURT-048 | 1. Open B's Court on the phone and on web. 2. As A, Toss a Thing assigned to B with importance Now. | Within the Realtime window (a few seconds), the Thing appears in B's Now lane on both the phone and web, without a manual refresh. | |
| CATCH-002 | 1. Continue from COURT-048. 2. As B, press Catch on the Thing. 3. Look at the Thing as A and as B. | For both A and B the Thing reads Caught and In Progress. A sees it under With Others as moving. | |
| CATCH-014 | 1. As A, assign a Thing to B. 2. As B, open the Thing and get ready to press Catch. 3. As A, reassign it to a third account C. 4. As B, press Catch straight away. | B sees "only the current assignee can Catch this Thing". B's Court drops the Thing, and C's Court shows it waiting for C's Catch. | |
| SNOOZE-014 | 1. As B, open the web Court. 2. On B's phone, swipe a Thing left and choose 1 hour. 3. Watch the web Court for 30 s without refreshing. | The Thing disappears from the web Court too. Known issue B-03 (web does not listen to `thing_snooze`): expected to fail today. | |
| TOSS-002 | 1. As A, on the phone, type "Call the bank" with no assignee and press Toss twice quickly. 2. Check A's Court on web. | Exactly one Thing "Call the bank" exists, assigned to A. No duplicate appears after a refresh. | |
| DUE-010 | 1. As A, Toss "Send the deck tomorrow at 6 PM". 2. Open the Thing on the phone and on web. 3. Reload both. | The due shows tomorrow at 18:00 local before and after the reload, on both platforms. | |
| ASSIGN-008 | 1. As A, open a Thing that A owns and B holds, on web. 2. As B, open the same Thing on the phone. 3. Within a second of each other, A reassigns it to C, and B reassigns it to A. | One reassignment wins on the server. The other person sees the server's refusal or outcome, not a silent success. Both detail views settle to the same final holder without a manual refresh. | |
| CUP-021 | 1. As A, sign in on web in two separate browsers (or a browser and the phone) at the same time. 2. Make sure A has one open Catch Up moment, for example a nudge on a Thing A holds, and open the Morning Brief on both so both show it. 3. On the first, press Catch on the moment. 4. Without refreshing, press Catch on the same moment on the second. | 3: the Thing is caught and the moment closes. 4: the second shows the moment as no longer available and makes no second write. On the server there is exactly one `catchup_receipts` row for that moment key. The automated web-unit and mob-widget tests use a shared in-memory receipts fake; the preview store is per tab, so a real two-session check needs a hosted test project. | |
