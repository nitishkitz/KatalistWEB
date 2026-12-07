# Coey reusable results implementation plan

Date: 13 October 2026. Status: proposed implementation plan; no application changes made.

## Outcome

Build one results system for most questions Coey can answer from Katalist data. Preserve the Court and Magic Box placement shown in the reproduced images. Adapt the response to its data and task, rather than adding a special UI for each wording of a question.

The user should immediately understand: what Coey found, which scope it searched, who holds each Thing, what state it is in, what they can do now, and why another action is unavailable.

## 1. Reusable presentation model

Create a shared, runtime-validated presentation contract under `src/domain/coey/`, used by server and client. Keep business intent distinct from presentation. A nudge query and a person query can both use the same Thing-list renderer; one response can contain a summary, a list and an action proposal.

Suggested envelope:

```ts
type CoeyPresentation = {
  version: 1;
  turnId: string;
  scope: QueryScope;             // Work/Home, person, List/Bucket, dates, filters
  summary: { heading: string; description?: string };
  blocks: ResultBlock[];
  sources: SourceRef[];
  completeness: {
    status: "complete" | "partial" | "unknown";
    matchedTotal?: number;
    displayedCount: number;
    continuation?: string;
  };
  freshness: { generatedAt: string; revision?: string };
};

type ResultBlock =
  | SummaryBlock
  | ThingListBlock
  | ThingDetailBlock
  | TimelineBlock
  | SearchMatchBlock
  | ChoiceBlock
  | ActionProposalBlock
  | ExplanationBlock;
```

Define the concrete types during phase 1. Records have stable IDs; headings and prose are never used to identify actionable targets. Server code constructs totals, groups, record states and action availability from authorized data. The language model can explain findings and select supported blocks, but cannot manufacture permissions, eligibility times or counts.

## 2. Question coverage

| Family | Examples | Presentation and interaction |
|---|---|---|
| Counts and summaries | How many pending? What did I finish this week? | Answer heading, small labeled breakdown, optional expandable supporting results; no compulsory wall of rows |
| Find and filter Things | What is overdue? What is in Next? Show snoozed Things | Thing list grouped by the actual query; due, catch/work and snooze state rendered separately |
| People and scope | What is with Sudheer? What is pending in Design? | Same Thing list with visible relationship and person/List/Bucket/date scope; show only permitted shared information |
| Recommendations | What needs me first? Who needs a nudge? | Short recommendation and its factual reason, relevant rows, verified actions; waiting records are distinguished from recommended or eligible records |
| One Thing | What happened to the mobile Figma task? | Detail block with status, dates, holder, notes, accessible files, latest updates and contextual controls |
| Activity and history | What changed today? What did Sudheer comment? | Timeline or comment excerpts with actor, time and link to the underlying Thing |
| Action requests | Catch this; snooze these; nudge Sudheer; change a promise | Existing action proposal/confirmation flow with explicit targets and resulting state; never execute because a read result appeared |
| Clarification | Which Ravi? Which Design List? | Choice block that preserves the request and continues after selection |
| Explanation, mixed or unsupported | Why is this in Later? What can Coey do? | Short semantic explanation; append supported evidence blocks when available; unsupported requests get a useful scope-aware fallback without fabricated results |

Follow-ups such as “only overdue,” “and Sudheer?”, “what about Home?”, and “this week instead” modify structured scope. Expose the resulting filters visibly and allow a fresh question to reset them. Do not inherit a previous scope when the question explicitly changes it.

## 3. Component structure and visual rules

Refactor `MagicBoxAssistant.tsx` into orchestration plus reusable presentation components:

- `CoeyResultShell`: Coey identity, current question in sentence case, scope, refresh/close, size and scroll behavior.
- `CoeyResultRenderer`: dispatches typed blocks; supports several blocks in one answer.
- `CoeySummary`: a clear outcome heading and concise explanation.
- `CoeyThingList` / `CoeyThingRow`: stable ID-based rows, collapsible groups, show-more, details and contextual controls.
- `CoeyStateLabel`: consistent Catch/work, due, promise, snooze and follow-up labels.
- `CoeyActionControl`: available/checking/unavailable/error/pending/success presentation with inline explanation.
- `CoeyDetail`, `CoeyTimeline`, `CoeySearchMatches`, `CoeyChoices`: dedicated reusable content bodies.
- `CoeyActionProposal`: adapts the existing `AssistantActionCard` and signed preview/confirmation flow.
- `CoeyResultNotice`: partial, stale, empty, error and unavailable-record states.

Match the generated screenshot direction: a compact white result surface above Magic Box, small Coey header, clear outcome heading, restrained purple accent, intentional task groups and aligned action controls. Make the shell content-adaptive: short counts stay compact; longer lists have one scrolling content area and an Expand results control if needed. Do not force a one-record answer into a dashboard or duplicate titles in prose and rows.

Desktop: retain current anchored placement first. Confirm whether the current scrim/focus behavior is truly modal before changing it; visual dimming and keyboard behavior must agree. Mobile: use the available width, keep the composer reachable above the keyboard, and support a full-height sheet for expansion. Give controls accessible names, visible focus and touch targets; status is conveyed by text as well as color.

## 4. Shared state and action rules

Keep these independent:

1. Thing lifecycle: Waiting for Catch / In progress / Sorted / Cancelled.
2. Placement: Now / Next / Later, plus personal snooze visibility.
3. Time facts: due date, promise date, snooze return time.
4. Follow-up concern: not caught, on track, stale, missed promise, blocked.
5. Action permission and timing: viewer role, eligibility, cooldown and fetch status.

A due date must not replace Catch state. Waiting for Catch must not be presented as a permanent prohibition on Nudge. A snoozed Thing remains queryable without returning to Court.

Each action availability object should include `status`, a bounded `reasonCode`, optional authoritative `availableAt`, checked-at/revision information, and the relevant target IDs. Supported statuses: checking, available, unavailable, error. Mutation state—idle, preparing confirmation, pending, succeeded, failed—is separate from availability.

Use explicit inline explanations for time-gated actions and cooldown. Where a reason/time is unavailable, say that availability could not be established; never invent a countdown. Failed eligibility requests are not empty recommendations. If the viewer has no permission, omit irrelevant mutations or explain owner-only restrictions when the user requested that action. Open remains available when access permits.

Preserve the existing distinction between direct user-click row actions and assistant-proposed actions. Do not remove confirmation from proposals or bulk actions. Reuse mutation claims, identity epochs, signed previews and server revalidation rather than implementing separate write logic in every block.

## 5. Ordered implementation phases

### Phase 1 — Contract and evidence plumbing

Files: new shared presentation types/validation; `server/lib/assistant.ts`, `assistant-turn.ts`, `assistant-stream.ts`, `coey/agent/tools.ts`, `coey/agent/agent.ts`, `coey/ask.ts`.

- Retain structured tool query/results, stable group membership, filter scope and record IDs in the response path.
- Replace agent grouping based on task-title substrings in answer prose with structured selected result sets. For multiple tool calls, distinguish supporting evidence from the result the answer is actually presenting.
- Add a presentation field alongside the existing answer envelope initially; do not break older events or fallbacks.
- Normalize deterministic, agent and legacy answer paths through one adapter.
- Validate blocks, IDs and source references before sending; unsupported/invalid blocks fall back to a safe explanation rather than a broken panel.
- Expose partial reads and truncation. Current workspace reads cap Things at 600, tool result lists at 50 and final agent rows at 20; “total” must not imply a complete account-wide count when those limits constrain the query. Use complete server counts/pagination where required or label the answer partial.

Exit criterion: representative queries produce validated blocks and truthful totals through every enabled answer route.

### Phase 2 — Record hydration and availability correctness

Files: `AssistantAnswerGroups.tsx`, `use-court.ts` integration boundary, `use-nudges.ts`, agent workspace, existing authorized Thing reads; optional narrowly scoped forward-only RPC changes.

- Read answer-target records through an authorized result read/cache that includes snoozed and completed matches, instead of only active `court.all`.
- Keep Court's snooze filter intact. Distinguish filtered, loading, failed, stale, terminal and inaccessible records.
- Keep snapshots scoped to identity and context; clear/revalidate on account changes and access loss.
- Expose per-record Nudge denial reasons and next eligible time from authoritative policy.
- Verify deployed Nudge definitions: recommendation thresholds and mutation acceptance currently differ in checked-in code. Resolve the intended contract before changing availability behavior; do not silently change Nudge policy as part of styling.
- Audit the snoozed-query predicate and in-progress predicate against actual domain states, not just presentation labels.
- Verify existing unsnooze support before enabling Bring back. If absent, add an explicit authorized, reversible clear-snooze operation and validation; do not substitute Catch for unsnooze.

Exit criterion: snoozed and completed answers show the right records, and checked/error/too-soon/cooldown states remain distinguishable.

### Phase 3 — Core result UI

Files: `MagicBoxAssistant.tsx`, `AssistantThingRow.tsx`, `AssistantThingGroup.tsx`, new presentation components.

- Implement shell, summary, grouped rows, state labels, action controls, choice and notices first.
- Render summary/count queries compactly; show structured groups for find/recommendation queries.
- Render state and date together, with contextual inline action explanations.
- Use semantic text blocks for prose, lists and links. Avoid unsafe HTML rendering; only validated source links become record controls.
- Build fixtures for empty, one, many, mixed-state, long-title, overdue, snoozed, cooldown, error and partial results.

Exit criterion: the three reproduced screenshot scenarios work as components across desktop/mobile sizes and keyboard navigation.

### Phase 4 — Detail, activity, search and actions

Files: existing Thing detail integrations, `AssistantActionCard.tsx`, `use-assistant-row-actions.ts`, `server/lib/assistant-actions.ts`, new detail/timeline/search components.

- Add full detail, activity timeline and comment-match blocks using existing authorized data readers.
- Keep actions attached to the affected record. Proposed changes show exact recipient, target, parameters and confirmation.
- Preserve record context during pending/success/failure. Catch and unsnooze may remove a Thing from one query; show its confirmed outcome before reconciling list membership and count.
- For bulk actions, keep per-target results and failed selections; retry must not resend already applied work.
- Keep mutation errors beside the affected row as well as any toast.

Exit criterion: every supported action path has consistent preview, confirmation, pending, completion and failure behavior.

### Phase 5 — Follow-ups, streaming and freshness

Files: `use-coey-turn.ts`, `turn-state.ts`, `assistant-stream.ts`, query/history orchestration and voice integrations.

- Preserve structured follow-up context and display current scope; keep useful earlier results accessible.
- Continue using grounded status/answer events. Layouts and controls render only from validated records and actions, not speculative text deltas.
- Ignore late events for replaced turns, aborted requests and old identities.
- Realtime changes update records/action state; mark summary text stale when it no longer describes the current data.
- Keep loading, no matches, unsupported, not found, ambiguous scope, offline, timeout and partial results distinct.
- Align speech confirmations and short replies with the visible, unexpired proposal.

Exit criterion: follow-ups, refreshes, concurrent Court changes and voice confirmations stay attached to the correct turn/target.

### Phase 6 — Verification and controlled release

- Extend relevant existing tests (`coey-agent`, `coey-ask`, `assistant-rows`, `assistant-turn`, `assistant-stream`, `assistant-person-results`, `assistant-selection`, `assistant-nudge-route`, voice/action tests) with behavior assertions.
- Add query-to-presentation fixtures for each family, paraphrases and mixed results. Check unique IDs, group counts, partial totals, filter preservation, terminal/snoozed hydration and unsupported-block fallback.
- Cover owner/assignee/view-only rights, cooldown/too-soon/error states, identity changes, stale proposals and duplicate submission prevention.
- Browser-check the reproduced Nudge/attention/snooze examples, plus detail, activity, ambiguity, large lists, loading, empty, errors and partial bulk success. Include narrow mobile and keyboard-only use.
- Run project typecheck, targeted tests, changed-file lint and production build; run the full existing suite before release and document any unrelated failures.
- Release behind a presentation flag, with old answers adapted where possible. Revert the presentation flag if needed; do not roll back schema by destructively removing fields.
- Measure content-free renderer fallback/error rate and action success/failure. Validate comprehension with users: can they explain why a control is disabled, who holds the Thing and what happens next?

Exit criterion: truthful answers, comprehensible states, preserved permissions and no regressions in Magic Box/Court interaction.

## Recommended first implementation slice

Ship phases 1–3 together for counts, Thing lists, Nudge and snoozed queries. This fixes the visible product problems and establishes the reusable foundation. Then add detail/activity/search/action proposals and the remaining follow-up behaviors. Do not roll out new visual controls before their data and availability contracts exist.

## Review boundaries

This plan proposes broad question coverage within existing Katalist capabilities, not arbitrary external questions. Renderers are extensible; unknown requests have a useful fallback. The image mockups illustrate layout and states, not verified live counts or eligibility reasons. The prior research file records Mobbin's access failure; this plan does not claim Mobbin validated these components.

Follow the invoked mobbin-ux workflow: obtain approval for the plan before production UI implementation. Any database changes are forward-only and require Codex review of permissions and mutation behavior; Laya labels cannot approve them. Classification and implementation follow-up should be requested from Laya when the tool is available.
