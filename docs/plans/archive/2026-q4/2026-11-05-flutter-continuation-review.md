# Flutter continuation review

**Follow-up** — R1 and R2 have since been fixed and their regression suites passed a fresh review. Use the [follow-up review](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/docs/superpowers/plans/2026-11-05-flutter-followup-review.md) for the current state. The findings below document the earlier failures.

Reviewed 5 November 2026 IST against the actual mobile source, its progress ledger and the master implementation plan.

## Current assessment

Several early slices of WP02, WP03, WP05 and WP10 have been implemented. WP04, WP06, WP07 and most of WP08 remain open. The UI improvements need further correctness fixes and device acceptance before they can close their master-plan rows.

The mobile repository currently has no commits and its files are untracked. This review establishes current behavior through source and tests. There is no committed before/after diff to attribute every change. The web worktree contains existing edits which must be preserved.

## First fixes for the next implementation turn

### R1 · High · Swipe can apply an action to the replacement Thing

`SwipeCard._endX` awaits a settle animation and then calls the current `widget.onPrimary`. The parent reuses the same SwipeCard state as the front Thing changes. A refresh or another navigation event during that await can replace the callback with one belonging to another Thing.

A temporary widget probe reproduced the error. Drag/release Thing A, replace the front with Thing B while the settle is running, and wait for completion. Expected action target was Thing A. The action callback ran for Thing B.

Bind the gesture and action to a stable Thing ID and the released action, or cancel the operation safely when identity changes. Audit Snooze and vertical callbacks for the same lifecycle problem, including unmount and canceled animations. A focused test should prove that refresh, account/lane changes and rapid repeat cannot mutate the wrong Thing. Input interruption must retain a coherent visual state and cannot leave a pending callback to fire against replacement data.

[Swipe completion](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/widgets/card_stack.dart:137) · [Unkeyed front-card wrapper and callbacks](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/apps/katalist/lib/features/court/court_screen.dart:441)

### R2 · High · Successful submit can erase a newer draft

`KtComposerBar._send` now waits for success before clearing, which fixes the earlier immediate-clear bug. The TextField remains editable during the request. On success, `_controller.clear()` clears the current contents even if the user has written the next draft.

A temporary widget probe reproduced the error. Submit “First Thing”, type “Next Thing draft” while the first request is pending, then complete the request successfully. Expected field contents were “Next Thing draft”. The actual contents were empty.

Associate the result with the submitted draft revision, account and destination. Clear only the exact submitted draft when it is still current. Preserve newer input, selection and focus. Handle controller replacement, screen reuse and errors while pending. This client fix fits the current scope. The deferred server idempotency contract remains a separate concern.

[Composer submit and clear](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/packages/kt_design_system/lib/src/widgets/kt_composer_bar.dart:65)

## Improvements confirmed in current source

| Area | Implemented | Still required |
|---|---|---|
| Vertical Court interaction | Displacement threshold, minimum distance for a velocity-based release, finger tracking, upward lift of lower layers, boundary resistance, labels | Fix R1 and lifecycle coverage, confirm upward and downward continuity during a real recording, tune physical-device behavior and verify failed mutations |
| Right swipe | Uses the primary button's Catch/Sort choice and corresponding label | Prove correct Thing identity and one action per gesture through refresh and rapid repeat, then verify on the self-owned UAT fixture |
| Court layout | Decorative green task tile removed, empty description omitted, compact title-only card, wrapping metadata | Thumbnails, short-description behavior, full Figma comparison, With Others parity and large-text checks |
| Metadata | Real file/comment counts, List link, direct Bucket membership chip, comments/files tab entry | Native preview, batched summary reads, linked-List membership semantics and invalidation evidence where required by web |
| Composer | Async result contract, failure preserves submitted text, duplicate tap suppressed while pending | R2, persistent per-destination drafts, attachment wiring and real Coey conversation |
| Bucket progress | Shared completed/total pair for label, percentage and fill; fallback deduplicates direct Things and excludes canceled items | Cross-client UAT evidence and verify loading/error transitions. Server-synchronized cover and description are deferred |
| Feedback | Legacy feature call sites now use shared compact floating feedback, route observers and tab change cleanup. Recoverable errors protect their action from passive messages | Physical-device keyboard, nested-sheet, route and account checks; further inline statuses instead of fallback messages where the control stays visible |
| Snooze | Wake-time receipt, Undo, and failed-Undo Retry | Actual UAT verification and lifecycle checks after route or Thing changes |
| Attachment reads | Only ready rows with a stored key are shown; counts exclude pending uploads | Upload, local preview, opening media from Chat and integration tests |
| Invite | Root overlay and inline membership receipt name the role actually granted | Commenter still maps to view-only in source. With that capability deferred, make the picker truthful before selection |
| New List | Missing Add Items behavior is explained inline instead of a migrating snackbar | Add Things/import and stored access behavior are explicitly deferred. Existing UI should communicate their current availability accurately |

## Verification performed for this review

The following existing tests were run with `flutter test --no-pub` against the current mobile checkout.

| Test set | Result |
|---|---|
| Design system `kt_feedback_test.dart`, `kt_composer_bar_test.dart` | 11 passed |
| App `card_stack_test.dart`, `court_card_test.dart`, `buckets_detail_test.dart` | 25 passed |
| New temporary probe for preserving a newer draft after submission | Failed, reproduced R2 |
| New temporary probe for wrong-Thing horizontal swipe callback | Failed, reproduced R1 |
| New temporary probe for interrupting a vertical settle | Passed in that tested scenario |

The temporary probe file is `/tmp/katalist_continuation_review_test.dart`. It is outside the app source and contains mocked widget checks. Preserve the useful R1/R2 cases in the app's normal suites during the fixes. Broaden interruption coverage based on the lifecycle review. The passing vertical probe does not establish every cancellation scenario.

The progress ledger reports an earlier full verify with 154 app tests and 17 design-system tests. This review reran the 36 affected existing cases, rather than the entire workspace. The ledger also records a 5 November 12:42 IST synthetic slow swipe, with a dev build installed at 12:41:37. Those device observations were not repeated in this review.

No phone input or UAT writes were performed during this review. No implementation code was changed. Flutter verification wrote ordinary local build/test artifacts.

## Scope that must govern continuation

- Existing UAT database and existing deployed backend contracts only. Verify the configured target without exposing secret values.
- Preserve the signed-in Pixel session. Both clients use the supplied phone login number and the existing server-provided static-code flow when sign-in is actually needed.
- Add Things/import, the Commenter capability, persisted List access, Bucket cover/description storage and server duplicate-safe Thing creation are explicitly deferred under the current restriction. Keep these visible in the ledger without counting them as delivered.
- Coey UI, chat attachment upload/opening, native preview, remaining local interaction polish and client call engineering should be investigated against existing endpoints. Missing configured push, TURN or an authorized peer may block a particular live acceptance test. They do not establish that all client implementation work is blocked.
- Fix misleading unsupported controls within the client. A Commenter label mapped to view-only cannot be presented as a distinct granted permission. The earlier question about removing the decorative tick was already settled in the master plan.
- Before every individual phone input, query the focused application and verify `com.empover.katalist.dev` or its expected Android system picker/permission flow. Foregrounding Katalist is an agent action. Avoid batched blind coordinates and unrelated apps. Recheck focus after navigation, keyboard, sheets and pickers.

## Completion criteria for the continuation

Use the master plan as the checklist, with the latest UAT restriction overriding any older task that requires a new backend. Close each permitted feature through its normal app entry, tests and applicable device/cross-client evidence. Continue independent work whenever one dependency blocks another item. End with implemented, verified, still-open and explicitly deferred rows. A feature awaiting real media, UAT write verification or physical-device evidence retains that status.

[Master plan](/Users/nagasainathreddy/Documents/ChatGPT/KatalistWeb_dev/docs/superpowers/plans/2026-11-04-katalist-flutter-master-implementation-plan.md) · [Mobile progress ledger](/Users/nagasainathreddy/Documents/ChatGPT/katalist_mobile/docs/PLAN_PROGRESS.md)
