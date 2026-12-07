# Flutter follow-up review after R1/R2 and Thing attachments

**Fourth-session review.** Current source includes chat attachment uploads/bubbles, Shared Files actions, pending Thing links and the first Ask Coey conversation. A fresh review ran 61 app tests across chat attachments, Shared Files actions, pending/cold-start Thing links, and Coey turn/page behavior; all passed. The agent reports the full workspace at 9 model, 63 API, 25 design-system and 264 app tests. The current APK `f96c68ae…` was built but is not installed; Pixel remains on `c3155faf…`. None of the fourth-session features is device-verified.

Shared Files still exposes write actions without a view-only capability gate and has no move UI. Ask Coey lacks attachments and proposed-action review/confirmation. The mobile call engine remains unimplemented. The latest continuation prompt therefore prioritizes truthful permission controls and folder move, then the call engine and remaining Coey workflow. Locally absent TURN/push variables do not establish deployed configuration and do not prevent client engine development. Live media, background rings and cold-start behavior retain their distinct acceptance dependencies. This review made no phone inputs, screenshots, installations or UAT writes.

**Latest follow-up — third session.** The three recovery items below are now implemented, and the native image/PDF/small-text preview and thumbnails have been added. A fresh review ran 32 app attachment/preview cases and 21 API attachment cases, all passing. The implementing agent reports full workspace verification with 203 app, 25 design-system and 49 API tests. The Pixel viewer, thumbnails and web UI counterpart are still unverified. The original review below remains the record of the earlier source findings.

The current continuation prompt starts with chat attachments and Shared Files. It preserves the existing recovery and preview code, carries forward the observed first-attempt Thing-link issue for investigation, and requires an explicit phone handoff after the notification-shade incident. Device guards must check system overlays and the expected screen as well as package focus. This follow-up used local tests and source reads, with no phone input, screenshots or UAT writes.

5 November 2026 IST. This supersedes the open R1/R2 status in the earlier continuation review. It reviews the current source and the appended second-session evidence in `katalist_mobile/docs/PLAN_PROGRESS.md`.

## Verified in this review

- R2 now checks submitted draft revision, controller identity and destination before clearing. Its regression suite includes newer typing, focus, destination changes and controller replacement.
- R1 now carries an explicit card identity and release token. It captures callbacks before the settle, invalidates pending work on replacement/cancel/unmount, and uses a gate shared with the button. Regression coverage includes replacement during settle, repeat, unmount, Snooze and vertical movement.
- Thing uploads use staging, the existing reservation RPC and the existing finalize route, with a client ID retained across a session retry. The Files tab and Court composer use the upload flow. The composer saves the Thing before starting uploads. The transport refreshes credentials and retries one rejected authentication attempt.
- Action feedback defaults to a ten-second window. `KtFeedbackInset` reserves space above the composer. These behaviors have widget tests.
- The 20 MiB guard matches the checked-in attachment reservation migration. The deployed bucket policy and web's displayed limit remain cross-client verification items.

Fresh focused verification ran with `flutter test --no-pub` against this checkout.

| Test selection | Passed |
|---|---:|
| Design-system composer and feedback suites | 19 |
| App card stack, card metadata, Court attachment and Thing upload suites | 39 |
| API attachment session and transport suite | 14 |
| Total | 72 |

The full `melos run verify` result of 180 app tests, 25 design-system tests and 42 API tests is recorded by the implementing agent. This review reran the 72 focused cases, without reinstalling the app, sending phone input or writing to UAT.

## Pixel evidence retained from the implementing agent

The second-session ledger records Catch, Snooze/Undo, file attach, Sort and ten consecutive synthetic browsing swipes on the Pixel. It identifies `KT-TEST swipe check 1105` as the self-assigned test Thing, now Sorted. The test record has two copies of the fixture file. Midpoint motion footage, a finger-driven gesture, camera/photo sources and the web counterpart checks remain open. The APK is timestamped 5 November at 14:33 in the local build output.

The earlier ledger header still says that nothing has been verified on Pixel and reports the older test counts. Correct that summary during continuation so it agrees with the appended evidence. Preserve the historical entries beneath it.

## Recovery and identity checks to finish alongside preview work

These are additional source findings. They were not reproduced as new device defects in this review and should receive focused regression cases before the upload layer is expanded to other surfaces.

1. **Saved Thing followed by failed refresh.** Court's submit awaits `createThing`, then awaits Court refresh, and only afterwards stores the returned ID. If creation succeeds and refresh fails, the caller reports failure while losing the already-known result. A subsequent create may duplicate the Thing. Record the created ID immediately, separate save success from refresh failure, and resume files or refresh on the saved Thing. This client fix needs no new server idempotency contract. [Submit sequence](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/court_screen.dart:279)
2. **Attachment state across account and destination changes.** The staged-files list is held in the Court composer state. The upload provider is retained by Thing ID, and its user ID provider reads current auth rather than watching a session identity. The draft-key guard protects text clearing but does not itself isolate the staged files or upload state. Verify late picker results, context switches and identity transitions with fixtures, then scope/cancel work appropriately. Perform account-switch tests with mocked identity rather than signing out the owner's Pixel. [Composer staging](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/court_screen.dart:248) · [Upload state](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/attachments/attachment_uploads.dart:9)
3. **Lost upload acknowledgement.** The reported duplicate fixture means success after an apparent network failure needs a specific regression. A session remembers a completed stage only after its call returns. The storage upload uses `x-upsert: false`, so a stored object plus a lost response needs reconciliation through an existing permitted read or contract. Preserve the client ID, staged key, reserved attachment ID and saved Thing. Test lost replies at upload, reserve and finalize separately. The existing server finalize route has a path for an already-finalized attachment. Reuse it where appropriate, and show an unknown outcome if it cannot be safely reconciled. [Upload session](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/packages/kt_api/lib/src/attachment_upload.dart:119) · [Existing finalize route](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/server/api/things/complete-attachment.post.ts)

## Remaining delivery order

1. Close the recovery checks above while adding native preview and thumbnails. Verify the existing test Thing and files on web without repeating create/upload. Capture the Thing's UUID for the ledger.
2. Deliver the Coey conversation through current deployed endpoints and shared scoped drafts.
3. Deliver chat attachments and Shared Files through their own existing storage and message contracts, reusing picker/preview UI where appropriate.
4. Start the call client against the existing WebRTC/signaling protocol. Inspect configuration and build the engine and UI-state tests immediately. An unavailable authorized peer blocks that live-media check, while other client implementation can continue.
5. Complete allowed List/Bucket/Nudge/Profile/notification/link work, cross-client checks and the 33-frame visual pass. Preserve every explicitly deferred backend item.

[Master plan](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/docs/superpowers/plans/2026-11-04-katalist-flutter-master-implementation-plan.md) · [Current continuation prompt](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/docs/superpowers/plans/2026-11-05-flutter-continuation-prompt.md)
