# Desktop Court: post-Toss feedback lifecycle

Status: proposed design, not implemented. Scope: desktop web only.

## Decision

A successful Toss must identify what was saved, where it landed, and how to find the exact Thing. Highlight the actual visible card, never the entire lane. Preserve sorting, card selection, scroll position, and composer focus until the user requests Show in Court.

Proposed defaults: card border emphasis for 2 seconds; Just added badge for 8 seconds; full confirmation receipt for 8 seconds, then a compact receipt retaining the destination and retrieval action. These exact durations are product hypotheses to validate, not published UX standards.

## Lifecycle

| State | Trigger | Visual behavior | Exit |
| --- | --- | --- | --- |
| Submitting | User presses Toss | Existing saving state; guard against duplicate submission; no success badge | Confirmed commit or failure |
| Saved | Commit returns authorized created IDs | Receipt names the saved Thing and actual destination; announce success politely without stealing focus | Resolve current Court placement |
| Resolving placement | Commit confirmed but Court refetch still pending | Say Saved; locating in Court. Do not guess Next, and do not leave the composer blocked by a slow refetch | Fresh authorized data resolves destination, or offer Open if lookup cannot resolve |
| Visible card | Exact created ID is actually visible in viewport and not covered by composer/overlay | Static blue border and soft emphasis on that card for 2 seconds; Just added badge for 8 seconds | Timers expire, card is opened/acted on, or Thing disappears |
| Hidden within stack | Exact Thing belongs to current Court but its card is not exposed | Receipt names lane and offers Show in Court; optional lane-header +1 added badge; no whole-lane glow | User reveals card or dismisses receipt |
| Hidden by filters | Raw Court contains Thing but filtered view excludes it | Receipt says Added to Next, hidden by current filters; offer Open; Show requires an explicit reveal/reset interaction | User chooses retrieval |
| Different destination | Saved to another context, list, bucket, or recipient | Receipt names verified destination, such as Sent to Sudheer, With Others; do not pretend it is in a local lane | User opens appropriate destination |
| Settled | 8 seconds of visible display elapsed | Remove Just added label. Collapse full receipt into a quiet compact line with title, destination and Show action | Dismiss, acknowledged retrieval, navigation/context change |
| Revealed | User clicks Show in Court | Resolve current placement by ID, select its stack position, scroll only as needed; emphasize exact card for 2 seconds | Return card to ordinary appearance |
| Failed | Commit fails | Preserve draft and attachments; persistent understandable error and Retry; no creation indicator | Retry succeeds or user edits/dismisses |

## Timing details

- Use a short 150–200 ms entrance/fade as a proposed transition. The emphasis is a static ring that fades, not a continuously pulsing or flashing effect.
- Start visible-card timers only once the intended card has rendered visibly. A successful commit alone does not prove the card is visible.
- Pause presentation timers while the browser tab is hidden. Do not replay old Just added badges after navigation or a much later return.
- Pause receipt collapse while it or its actions have pointer hover or keyboard focus. Do not remove or replace a focused action.
- After 8 seconds, the card returns to its normal appearance. Its status, Catch state, due date and order remain unchanged.
- Show in Court after the freshness period uses a neutral Here it is cue rather than labeling an old Thing Just added again.
- Reduced-motion preference: no animated glow or scroll; retain a static outline, readable text, and equivalent retrieval controls.
- The compact receipt does not automatically expire during the current Court session. Its full content can be reopened; Show remains accessible without a deadline.

## Receipt content

Full: checkmark, Review the onboarding screens, Added to Next · Work Court, Show in Court, Open, dismiss.

Compact: Added to Next · Review the onboarding screens, Show, expandable details, dismiss.

If destination is unresolved, do not display a guessed lane. If an attachment or bucket link fails after Thing creation, separate the confirmed save from the warning and offer the appropriate retry without re-creating the Thing.

## Repeated Tosses and stale data

- Each feedback record is tied to the confirmed Thing IDs, current identity and workspace context.
- Network retries/replayed commits must not increment creation counts or create duplicate receipts.
- Several quick Tosses use one grouped receipt with an expandable list of saved titles and destinations; Show targets a specific ID. Avoid a stack of overlapping toasts.
- While a user interacts with a receipt, a new success must not replace its focused control. Queue/update the group without moving focus.
- Only visible newly created cards receive emphasis; no repeated animation from realtime updates or query refetches.
- If a Thing moves lanes before Show is clicked, reveal its current authorized position, not its original recorded index.
- If it is deleted, access is lost, or it is outside the current context, explain that condition. Never silently focus a neighboring card.
- Clear feedback on logout, account or workspace change; no receipt state leaks across identities.

## Existing code integration

- MagicBox currently shows a title-based success toast and briefly flashes the composer; multi-create returns confirmed created IDs.
- Add a creation-success callback distinct from the existing toast Open callback. It must carry all confirmed IDs and creation outcomes, and retain existing identity/draft guards.
- CourtDesktop owns raw versus filtered placement resolution, feedback receipt state, and exact-ID reveal behavior.
- CourtLaneStack already exposes focusThing. Resolve a valid matching ID before calling it; its existing index reconciliation can otherwise choose a fallback.
- Apply the highlight on the concrete card wrapper by Thing ID, not on the lane container.
- Visibility detection must account for the stack, viewport, composer occlusion, and active overlay. DOM existence alone is insufficient.
- Keep truthful Saved feedback independent of refetch completion; placement may resolve later without changing the confirmed creation result.
- Screen-reader success announcement uses a polite status region without moving keyboard focus. Avoid duplicate announcements from the existing success toast plus receipt.

## Validation before release

Exercise visible and buried new cards, restrictive filters, another recipient/context, rapid multi-create, delayed refetch, moved/deleted items, partial upload failure, duplicate request replay, keyboard-only usage, reduced motion, and account changes.

In a small desktop usability check, ask users to toss a task and locate it without prompting. Measure successful retrieval, time to locate, accidental duplicate Tosses, and missed feedback. Compare the proposed 8-second badge against a shorter alternative if users find it distracting or miss it.

## Research and limits

- [NN/g: Indicators, Validations, and Notifications](https://www.nngroup.com/articles/indicators-validations-notifications/): indicators should be contextual and conditional; excess indicators introduce noise. Feedback far from the triggering action can be missed. This supports card-local emphasis and a receipt near the composer, not a particular timer.
- [W3C: Timing Adjustable](https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable): timed content may have a non-timed alternative for accessing the same information or function. Keep retrieval available after visual emphasis fades.
- [W3C: Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html): action results should be exposed to assistive technology without receiving focus.
- [Flutter: Snackbar action persistence update](https://docs.flutter.dev/release/breaking-changes/snackbar-with-action-behavior-update): documents persistence for action-bearing snackbars aligned with Material 3. Used as interaction precedent, not a recommendation to adopt Flutter or mobile layouts.

No cited source establishes an exact optimal duration for Katalist's Just added badge. The 2-second emphasis, 8-second badge and recoverable compact receipt are a proposed desktop design to test.
