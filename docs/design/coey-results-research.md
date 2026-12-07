# Coey results: product interaction research and proposal

Date: 13 October 2026. Scope: desktop web assistant responses above Magic Box, with mobile adaptation. Status: proposal for approval; application source is unchanged.

## Evidence and research limits

Reviewed the three supplied screenshots and accessibility snapshots, then traced answer rendering, result hydration, Nudge eligibility and snooze filtering in the repository. Mobbin deep searches for Claude, Grok and Codex failed at OAuth metadata discovery; a retry also failed. Browser fallback reached Mobbin's login page in the in-app browser, while Chrome could not resolve its hostname. No relevant Mobbin screens were successfully retrieved or visually reviewed for this request. Earlier profile-page references do not support this assistant redesign.

Primary references read:

- [Codex code review](https://learn.chatgpt.com/docs/code-review): conversation and inspectable results work together; actions are attached to the file or hunk they affect. Transfer to Coey: attach Catch, Nudge and snooze controls to the Thing being acted on, with an inspectable detail view.
- [Claude artifacts](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them): a separate workspace supports interacting with substantial outputs. Transfer to Coey: use a persistent results surface for larger sets rather than burying them beneath repeated prose in a short popover.
- [Grok DeepSearch](https://x.ai/news/grok-3): tool-assisted research is distilled into a report. Transfer to Coey: show a short conclusion first, with supporting records below. This reference does not establish Grok's current action-button behavior.

These are documented capabilities, not a visual audit of current signed-in Codex, Claude and Grok interfaces. The recommendations below are Codex design judgments and have not been validated with Katalist users.

## What is broken in the supplied examples

1. **No clear result hierarchy.** The user's question occupies the chrome as a loud uppercase title. The answer contains task titles and counts, followed by another generic “Mentioned” list. The most useful content is pushed beneath a height-limited scrolling area.
2. **Disabled Nudge has no explanation.** `AssistantThingRow.tsx` displays a disabled Nudge with only the native title “Not nudgeable right now.” `RowNudgeState` carries allowed/loading/lastNudgedAt but no denial reason or next eligible time. A tooltip cannot provide an always-visible or touch-accessible explanation.
3. **Task state disappears when a due date exists.** The row chooses due text OR acknowledgement/work state. Users need both “Waiting for Catch” and “Due today” when both are true.
4. **Snoozed Things disappear from the results.** The agent workspace includes snooze data. `AssistantAnswerGroups.tsx` resolves answer IDs exclusively through `court.all`; `use-court.ts` filters personal snoozes before exposing that collection. Its refetch cannot undo the filter. The supplied snooze answer consequently shows “1 not shown” instead of the very record the user asked to see.
5. **Errors look like ineligibility.** `useNudges` exposes eligibilityError, but `AssistantAnswerGroups` does not pass it into rows. A failed eligibility fetch can look like a checked, disabled action. The agent workspace also builds an empty eligibility set from absent RPC data without checking that RPC's error.
6. **Meaning and counts are mixed.** The attention example reports seven items, including another person's item and a snoozed item. These categories are not equally actionable. “Review this image” also appears in both the prose's Next and Not in your court categories; that overlap needs ID-based auditing rather than silently adding counts.
7. **Generic grouping loses intent.** `server/lib/coey/agent/agent.ts` returns one “Mentioned” group based on titles detected in prose or the last tool list. A structured result should preserve the query's categories and record states directly.

## Nudge semantics: the important distinction

“Waiting for Catch” describes the Thing. It is not itself a prohibition on Nudge.

The checked-in `list_nudgeable_things` migration can recommend a waiting Thing after a configurable threshold, default four hours since `updated_at`. Other eligibility reasons include repeated handoff and due-soon. A configurable cooldown defaults to two hours. `getThingCapabilities` separately checks that the viewer is the owner, the holder is someone else and the Thing is active.

There are three different concepts to preserve: permission to nudge, timing eligibility, and Coey's recommendation that follow-up is warranted. Sender concern uses schedules/calendars; list_nudgeable_things uses separate timing criteria. Do not infer one from the other.

The checked-in `nudge_thing` write function checks permissions and cooldown, but does not enforce every recommendation threshold. Before implementation, verify deployed definitions and choose the intended contract; a visual change must not quietly change Nudge policy. The exact reason for the screenshot's disabled button cannot be established from the screenshot alone.

## Proposed layout and visual hierarchy

Use one Coey results side panel on desktop, about 480–540px wide, with a divider and restrained elevation. Keep Court visible and usable, without a dimming scrim. Explicitly opening a Thing may open its detail surface. On small screens use a full-height sheet with a sticky composer and clear Back control; a modal mobile sheet should trap focus and support dismissal.

The panel hierarchy is: Coey identity and scope → small user-question bubble → short outcome heading → one explanatory sentence → intent-specific results → contextual follow-up composer. Keep the question in its original casing. Do not repeat the entire record list in prose. Preserve earlier turns when asking a follow-up; keep the latest relevant result prominent.

Use 14–16px text, 20–24px outcome headings, 12–13px metadata, 8px control corners and 12px grouped-result corners. Purple identifies Coey and primary actions. Amber means waiting/time-gated; green indicates completion/sent; red is reserved for overdue/error. Every state also has words and an icon. Use hierarchy, alignment and meaningful states for richness rather than decorating every row.

For larger result sets use grouped, collapsible sections with visible counts and a total derived from unique IDs. Each row shows title, holder, acknowledgement/work state and relevant date. Inline reasons belong below the specific row; row titles open details. Always keep Open available for accessible records.

## Three proposed result compositions

### Who needs a nudge?

Lead: “No follow-up needed yet.” Subtext: “1 Thing is waiting for Sudheer to catch.” Show a waiting row, not an eligible-nudge recommendation.

Row example: “Please review the mobile Figma” → “Sudheer · Waiting for Catch” → clock icon + “Too soon to nudge.” If an authoritative next time is provided, append “Available at 6:30 PM.” Do not fabricate a time from the four-hour default. Keep Nudge visibly disabled with that reason adjacent, and keep Open enabled. If the reason is unknown, say “Nudge is unavailable right now” and offer a details/retry control rather than claiming “not caught” is the reason.

When there are eligible records, lead with “2 Things are ready for follow-up,” group by holder, and provide one row action per Thing. Bulk action selects specific records and displays recipient, titles and count before sending. Recently sent rows display “Nudged 12m ago” and the verified availability time, not a dead button.

### How many Things need my attention?

Lead with actionable ownership: “5 Things in your court.” Separate “1 waiting with others” and “1 snoozed” below; do not call all seven equally urgent. Show Now first, then Next and Later; keep waiting and snoozed as clearly labeled groups. Counts are illustrative in the prototype and must be recomputed from authoritative unique IDs.

Rows carry state and date together. Catch is present only for the current assignee in Waiting for Catch. In-progress rows can show Mark Sorted; unavailable actions are not copied from another role's row. The follow-up composer can ask for a narrower view without discarding the previous result.

### How many Things have I snoozed?

Lead: “1 snoozed Thing.” Show “Get all the docs required,” “Snoozed until today, 5:17 PM,” and its underlying catch/work state separately. Available actions: Open and Bring back, if the existing snooze policy supports clearing snooze. Catching and unsnoozing are separate decisions. Never present a cache-filtered record as deleted or inaccessible.

## Action state contract

| State | Visible presentation | Interaction |
|---|---|---|
| Checking | Checking availability… | Disable Nudge only; keep details accessible |
| Eligible | Nudge + clear holder/state | Send through existing server checks |
| Too soon | Disabled Nudge + inline reason/time | Open remains available |
| Cooldown | Nudged 12m ago + next eligible time if known | No duplicate send |
| Not permitted | Owner-only explanation when relevant | Omit unavailable mutation control |
| Completed/cancelled | Sorted/Cancelled | No Catch/Nudge; open details |
| Eligibility error | Couldn't check Nudge availability + Retry | Do not say no nudge is needed |
| Pending | Sending…/Catching… | Lock this mutation; retain record/context |
| Success | Sent/Caught + visible updated state | Server-confirmed state; avoid sudden row disappearance |
| Mutation failure | Inline failure + retry | Keep user's selection and record |
| Stale result | Updated since this answer + Update | Revalidate actions before sending |
| Restricted record | This Thing is no longer available | Remove protected details; refresh safely |

## Required implementation changes after approval

1. Introduce a typed response presentation model: summary, query scope, stable groups, authorized record snapshots or separately hydrated records, snooze state and per-action availability. Let the model write the explanation; let deterministic code decide controls and counts.
2. Hydrate answer IDs through a read authorized for the viewer that includes snoozed results. Do not relax access checks or remove Court's snooze filter globally. Revalidate current permissions and identity before rendering sensitive record details or mutating.
3. Expose Nudge denial reasons and authoritative next eligible times. Avoid duplicating configurable server timing policy in UI constants. Distinguish recommendation state from write permission.
4. Render semantic text blocks/lists instead of the current bold-only paragraph renderer. Use rich task groups as the main result, with concise prose above.
5. Replace the current results popover with the reviewed desktop/mobile surface. Keep keyboard focus, Escape behavior, touch target sizes and readable contrast explicit.
6. Preserve per-record mutation locking, server-first confirmation, identity epoch handling and existing bulk confirmation. Add success, retry and stale-state behavior consistently across Court and Coey.

## Acceptance checks

- Snoozed query shows its record without placing it back in Court.
- Waiting-for-catch + due date displays both; each disabled Nudge visibly states the checked reason.
- Eligibility loading/error/cooldown/permission/time-gated states are visually distinct.
- Counts match rendered, deduplicated record IDs; my work and others' work do not overlap accidentally.
- Catch, sort and Nudge preserve roles, server checks, confirmation policy and mutation locks.
- Sending/failure/partial bulk success preserve row context and selections.
- Desktop Court stays usable; mobile sheet/composer fits and supports keyboard navigation.
- User tests: ask users why Nudge is unavailable, when it becomes available, who holds the Thing, where the snoozed Thing is, and what they can do next. Treat comprehension as the success criterion, not visual preference alone.

## Review artifact

`coey-results-prototype.html` is a local, sample-data interaction proposal. It includes the three question types and Nudge timing/error/success scenarios. It has no backend connection and sends no real nudges. Approval is requested for this result structure and state treatment, not for a global visual redesign or a change to Nudge policy.
