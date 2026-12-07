# Court Toss Feedback and Chat Head Removal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make every successful desktop Toss identify its destination and reveal its exact card on request, while removing the floating chat head.

**Architecture:** MagicBox reports confirmed creation separately from user-triggered Open. CourtDesktop owns destination resolution and a session-local receipt; CourtLaneStack owns exact-card reveal motion and emphasis. Extract assignment alerts from ChatHeadsDock before removing its global mount, and restore the existing Sonner toaster.

**Tech Stack:** React, TypeScript, TanStack Query, existing GSAP stack motion, Sonner, existing node:test and browser verification tooling. No new dependency or database migration.

**Spec:** `docs/design/court-toss-feedback-lifecycle.md`, plus the user's request to remove the floating chat head and the Show in Court motion decisions recorded below.

## Global Constraints

- Desktop web is the design scope; no mobile redesign or new mobile interaction.
- Remove the floating Coey chat head, its preview, conversation popover and picture-in-picture affordance. Keep Team conversations, list chat, calls and notification bell usable.
- Card border emphasis: 2 seconds. Just added label: 8 seconds. Full receipt: 8 seconds, then a compact recoverable receipt.
- These timings are proposed product defaults, not standards-prescribed values.
- A visible target card gets emphasis; the entire lane never glows. For a hidden card, use destination copy and optionally a quiet +1 added header badge.
- Preserve actual task ordering. Show in Court changes selected stack position, not due dates, priority or lane membership.
- Save confirmation does not auto-scroll, open a modal or steal composer focus.
- Show in Court performs one direct outgoing/incoming card transition, including for distant cards. Never animate through every intervening card.
- Reuse the current workspace motion token, presently 260 ms, rather than adding a conflicting 300 ms duration.
- Reduced motion: immediate reveal, static outline, no animated scroll or pulse.
- Retain identity, destination and draft-race guards; session-local feedback clears on identity/context changes.
- Do not rewrite published Git history or deploy as part of this plan.

## Review Focus

1. Refetch lag must not turn a confirmed save into silence or a guessed destination. Task 2 tests saved-versus-resolved state.
2. Filters, deleted targets and moved targets must not reveal an unrelated fallback card. Tasks 3 and 5 test exact-ID targeting.
3. A second Toss or account switch must not replace a focused action or leak earlier receipt data. Tasks 2 and 4 test grouping and identity cleanup.
4. Removing the dock must not lose new-assignment alerts or their Open action. Task 1 tests the extracted notification owner.
5. Revealing during a swipe, or changing motion preference mid-animation, must not leave stale overlays or keyboard focus. Task 3 tests animation interruption.

## File Map

| File | Responsibility |
| --- | --- |
| `src/components/layout/AppShell.tsx` | Remove global ChatHeadsDock mount; mount independent assignment-alert owner |
| `src/styles.css` | Remove CSS rule hiding Sonner when the dock is mounted |
| `src/features/notifications/AssignedThingAlerts.tsx` — new | Preserve assignment toast/deduplication/Open behavior without bubble UI |
| `src/features/hub/ChatHeadsDock.tsx` | Retire dock UI and its exclusive code after extracting shared behavior |
| `src/features/hub/CoeyChatHeadArtwork.tsx`, `coey-chat-head.css` | Remove only after checking for remaining consumers |
| `src/features/court/toss-feedback-model.ts` — new | Confirmed IDs, destination-resolution states, receipt grouping and timer constants |
| `src/features/court/use-toss-feedback.ts` — new | Session-local receipt lifecycle and visible-time timing |
| `src/features/court/TossReceipt.tsx` — new | Full/compact receipt, grouped results, accessible retrieval actions |
| `src/features/court/MagicBox.tsx` | Emit committed-creation signal; retain legacy Open behavior for other consumers |
| `src/features/court/CourtDesktop.tsx` | Resolve actual destination, render receipt, dispatch exact-ID reveal |
| `src/features/court/CourtWorkspace.tsx` | Pass feedback state down to the appropriate lane/card |
| `src/features/court/CourtLaneStack.tsx` | Direct reveal animation and exact-card emphasis |
| `src/features/court/toss-feedback.css` — new | Card-local ring, label and receipt styling |

## Task 1: Remove the chat head and restore normal notifications

**Interfaces:** `AssignedThingAlerts(): JSX.Element | null` owns fresh-assignment detection and opening an assigned Thing. It has no launcher, activity feed, chat popover or PiP UI.

- [x] Extract the existing fresh-assignment effect, identity-scoped seen IDs, assigned-Thing detail state and Open handler into AssignedThingAlerts. Preserve the current five-second timestamp tolerance and mark-notification-read behavior.
- [x] Test that historical assignments do not produce toasts, a fresh assignment produces one alert, refetch does not duplicate it, and its Open action opens the matching authorized Thing.
- [x] Test account changes clear seen/detail state and cannot reopen another account's Thing.
- [x] Replace the ChatHeadsDock mount/import in AppShell with AssignedThingAlerts.
- [x] Remove `body:has([data-chat-heads-dock]) [data-sonner-toaster]` and its explanatory comment from styles.css. Root Toaster stays mounted.
- [x] Verify standard success, error, warning and action-bearing toasts are visible again.
- [x] Confirm Team conversations, list chat, notifications and call entry remain available; preserve their read-state utilities and backend subscriptions.
- [x] Retire dock-only position persistence, activity caches, draggable bubble, popover and PiP lifecycle. Close an agent-opened PiP window on component unmount if present during transition.
- [x] Remove exclusively used artwork/component/CSS imports and assets only after an import/reference check. Do not delete shared chat APIs or shared unread logic.
- [x] Check existing tests that refer to the dock; replace only expectations for the intentionally removed UI, preserving tests for shared behavior.

Verification: add `scripts/assigned-thing-alerts.test.mjs`, run it with the project's existing node:test loader, and visually confirm there is no floating head on Court or Team.

## Task 2: Model confirmed capture and destination resolution

**Interfaces:**

- `TossCreationNotice = { createdIds: string[]; title: string; bucketFailedIds: string[]; uploadFailed?: string[] }`.
- Optional MagicBox callback: `onCaptureCommitted?: (notice: TossCreationNotice) => void`.
- `resolveTossDestination(thingId: string, rawCourt: Record<CourtLaneId, Thing[]>, visibleCourt: Record<CourtLaneId, Thing[]>): { kind: 'visible' | 'filtered'; lane: CourtLaneId; thing: Thing } | { kind: 'unresolved' }`.
- Add explicit unavailable/outside-context state at the controller once authorized lookup has established it; lack of a filtered-view match alone is not proof of deletion.
- Constants: `TOSS_CARD_EMPHASIS_MS = 2000`, `TOSS_BADGE_MS = 8000`, `TOSS_RECEIPT_EXPAND_MS = 8000`.

- [x] Add pure-model tests for lane resolution from raw data, filtered exclusion, missing ID, multiple created IDs and grouped receipts. Assert 2000/8000/8000 constants.
- [x] Emit onCaptureCommitted for creation success before awaiting Court invalidations, subject to existing identity/destination guards. Ask, paused and unavailable results do not emit it.
- [x] Preserve existing attachment/bucket partial-failure handling and existing onThingCreated Open callback for other MagicBox consumers.
- [x] Do not correlate multi-create IDs and titles by unverified positional assumptions; hydrate titles from canonical returned/fetched Things. Until then, show the confirmed count or known single title.
- [x] Let desktop feedback own its creation receipt; suppress the duplicate generic creation-success toast only for that opted-in consumer. Errors/warnings remain visible.
- [x] Mark the receipt Saved while placement is unresolved. Resolve destination from fresh authorized raw Court data; never infer Next merely from absence of a due date.
- [x] Deduplicate confirmation by committed Thing IDs; refetch/realtime updates must not re-trigger creation feedback.
- [x] Extend `scripts/magic-box-destination-race.test.mjs` and `scripts/magic-box-draft-and-destination.test.mjs` for stale destination, identity switch, replay and slow invalidation cases.

Verification: new `scripts/toss-feedback-model.test.mjs` and the existing MagicBox race/draft suites pass.

## Task 3: Add direct animated reveal to the existing stack

**Interfaces:** Preserve `focusThing(thingId: string | null): void` for current callers. Add `revealThing(thingId: string): boolean` to CourtLaneStackHandle. Return false if the exact ID cannot be found or the lane has a conflicting pending action; do not reconcile a missing ID to an adjacent card.

- [x] Test that revealing card 18 directly selects card 18, leaves the source array order intact and produces only one transition.
- [x] Validate the target ID against the latest lane contents before setting selection.
- [x] Cancel/settle an existing swipe tween before starting reveal; reuse outgoing-card/incoming-card state and workspace motion token.
- [x] Move the old front card slightly out/fade it while the target moves into place. Do not run one animation per skipped index or fake movement through intervening cards.
- [x] Preserve target identity and update the position indicator and polite announcement.
- [x] If the target is already active, skip stack movement and only request emphasis.
- [x] If a pending Catch/Sort/Snooze action prevents a safe reveal, keep the receipt accessible and explain/retry after that action settles.
- [x] Test interruption, target disappearance and reduced-motion preference changing mid-transition; clear GSAP transforms/overlays during cleanup.
- [x] On an explicit keyboard-activated Show action, focus the revealed card after the transition. Do not let a stale animation completion steal focus after the user moves elsewhere.

Verification: extend stack component/model tests and add `scripts/court-reveal-thing.test.mjs`. In a browser, observe one roughly 260 ms transition for both adjacent and distant targets.

## Task 4: Build the receipt and card-local feedback

**Interfaces:** `useTossFeedback` owns confirmed notices for the current identity and Court context; TossReceipt consumes that state and `onShow(thingId)`, `onOpen(thingId)`, `onDismiss()` callbacks. Pass `feedbackByThingId` through CourtWorkspace into CourtLaneStack; it is keyed by Thing ID, never index.

- [x] Render a full receipt directly above MagicBox: task title, actual destination, Show in Court, Open and dismiss. Use an expandable list for multiple confirmed Things.
- [x] After 8 seconds of visible display, collapse to a compact recoverable receipt retaining title/destination/Show. Do not expire the retrieval action during the Court session.
- [x] Pause collapse when hovered or keyboard-focused and while the tab is hidden. Do not replace focused controls when another Toss completes; group or queue notices.
- [x] Start the card's 2-second ring and 8-second Just added badge only when the exact newly saved card is visibly rendered. Account for stack exposure, viewport and composer/modal occlusion.
- [x] Give the concrete card wrapper a thin blue ring and restrained background/halo. Keep the lane border normal. Reserve badge space or absolutely position it to avoid text shifts.
- [x] If buried, leave the stack alone until Show; optionally put a quiet +1 added badge near its lane heading. No whole-lane glow.
- [x] After explicit reveal beyond the freshness period, show Here it is rather than replaying Just added.
- [x] Clear emphasis when the target is opened/acted on; clear receipt state on dismissal, acknowledged retrieval, account/context change or leaving Court.
- [x] Use one polite success announcement. Suppress duplicate receipt/toast announcements, preserve composer focus on success, and honor reduced-motion preference.
- [x] Add fake-clock/component tests for 2-second ring, 8-second badge, recoverable compact receipt, hover/focus pause, rapid grouping and identity cleanup.

Verification: new `scripts/toss-feedback-lifecycle.test.mjs` and `scripts/toss-receipt.test.mjs` pass; screenshots show a single highlighted card and no chat head.

## Task 5: Wire Show/Open and handle crowded or filtered Court

- [x] Resolve Show against the latest raw Court and current selected context, not a captured array/index.
- [x] For a visible matching lane, call revealThing and scroll only enough to keep the target clear of the composer. Wait for render/transition completion before confirming Here it is.
- [x] For filters hiding the target, show explicit hidden-by-filters copy; offer Open plus a user-initiated Show with filters cleared. Do not silently remove filters on save.
- [x] Open uses an authorized Thing lookup, not only the filtered Court array. Keep Open distinct from Show: Open displays detail, Show reveals within the Court.
- [x] For With Others, select the appropriate section/tab and reveal the matching row; no invented stack animation for the sidebar.
- [x] If the Thing moved, reveal its current destination. If it is no longer accessible, explain that condition and keep other receipts usable.
- [x] Test visible, buried, filtered, moved, deleted and other-recipient targets, including rapid repeated Show clicks and a pending mutation.

Verification: new `scripts/court-toss-reveal-flow.test.mjs` passes, including a 40-card lane that reveals the exact target with one transition.

## Task 6: Integration verification and review

- [x] Run all newly added tests and existing Court stack/view, capture UX, destination-race, draft, unread-preservation and interaction-blocker suites with the project loader.
- [x] Run `npm run typecheck`, lint the modified files, `npm run build`, and `git diff --check`.
- [x] Desktop browser checks at normal and narrower web-window widths: successful Toss, buried target, repeated capture, restricted filters, multiple results, partial failure and reduced motion.
- [x] Confirm ordinary Sonner messages and new-assignment Open remain visible/functional after dock removal.
- [x] Confirm no floating head, chat preview, dock popover or orphan PiP action remains; Team/list chat and call UI are still reachable.
- [x] Capture before/after desktop screenshots and record limits of verification; do not substitute fixture success for a live backend verification claim.
- [x] Review identity races, exact-ID reveal, animation cleanup, focused-control stability and notification ownership.
- [x] Request the configured bounded Laya follow-up label after implementation/testing; use Codex judgment for remaining work.
- [x] Report completion with evidence. Commit only if requested; never rewrite pushed history.

## Acceptance Criteria

A successful Toss immediately gives a truthful saved receipt, then the verified destination. If the exact card is visible, only it receives a 2-second emphasis and an 8-second Just added label. If buried, Show reveals it in one stack transition without changing task order. Finding the Thing remains possible after the timed emphasis ends. The floating chat head is gone, ordinary feedback is visible, and assignment alerts and existing conversations still work.

## Plan status

Prepared from source inspection; no production code changes made for this plan. Existing call-redesign changes are outside its implementation scope and must be preserved.

## Related corrected requirement: personal Court placement

The user subsequently clarified that a received Thing can be moved among the recipient's personal lanes without changing sender pace, due date or making a completion promise. See `docs/design/personal-court-lane-override.md`. Implement this as a separate scoped feature because it adds persistence and authorization work beyond the UI receipt/removal tasks. Receipt destination resolution and Show in Court must consume the resulting viewer-specific lane projection when that feature is implemented; do not perpetuate the old move-as-promise behavior.
