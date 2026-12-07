# Due Dates, Profile Solved Things, and Cancellation Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This document is a plan only; the user selected detailed plan first.

**Goal:** Provide add/update/remove due-date controls and Cancel Thing in the real Thing detail dialog, and open a solved Things list from the profile's Things sorted card.

**Architecture:** Share the existing detail action panel between default and Court variants, retaining existing mutations and authorization. Load the profile solved list through a dedicated, authenticated, paginated query rather than Court lanes. Keep profile queries and mutation refreshes scoped to the signed-in identity.

**Tech Stack:** React, TypeScript, TanStack Query, Supabase, existing Radix dialog components, Node test runner, Playwright.

**Spec:** User requests in this chat: implement due dates, expose cancellation in Thing details, and open solved Things by clicking the profile total sorted card. Deliver a detailed plan before implementation.

## Scope and decisions

1. Due dates: add a date when absent, edit an existing date, and remove it from an active Thing.
2. Cancellation: expose the existing Cancel Thing operation in the dialog, retaining confirmation. Cancellation is not deletion or personal Shred.
3. Profile: make the Things sorted card clickable; show a paginated list and allow a row to open existing Thing details.
4. Solved-list semantics: the user confirmed **Currently solved Things, each once**. Show currently sorted Things assigned to the signed-in actor, once per Thing, across Work and Home. Align the profile card count with this list rather than repeated Sort activity events.
5. Do not add a separate cancelled-history tab unless requested. “Add cancel” is interpreted as the existing Cancel Thing action becoming accessible in the dialog.
6. No publishing, deployment, or live database mutation is part of this planning request.

## Findings from the current code

- `src/features/things/ThingDetailContent.tsx` has an early return for `variant="court"`; its More actions panel is constructed afterward and is therefore unavailable in Court dialogs.
- `src/features/court/CourtDetailModal.tsx` and `src/features/things/InlineThingDetailWorkspace.tsx` use that Court variant. The missing panel affects date editing and cancellation together.
- `src/features/things/components/ThingDiscussion.tsx` documents its action slots as default-only. Passing those slots into its Court variant would not resolve the issue.
- `rpcSetDue` in `src/features/things/rpc.ts` currently accepts only a string. `setDueLocal` already accepts `string | null`.
- The checked-in `public.set_due` accepts SQL null, clears `due_has_time`, records `due_changed`, and restricts changes to owners of nonterminal Things.
- The existing `rpcCancelThing` calls `cancel_thing`; the database marks the Thing cancelled, ends its current assignment, revokes its assignment Bridge, and records activity.
- `getThingCapabilities` allows date editing and cancellation only for the owner of an active Thing. The detail component additionally disables them for `viewOnly`.
- `src/routes/me.tsx` renders Things sorted as a static card. `src/features/me/use-trophy.ts` obtains live counts from `get_trophy_activity_stats`.
- The live sorted count counts Sort activity events, including repeats. Its hint explicitly says every sort counts. Preview counts currently sorted assigned Things. These are different metrics.
- `useCourt` applies context, Shred, and snooze visibility rules. Its data should not define a profile-wide solved list.

## Global constraints

- Preserve existing owner, terminal-status, view-only, and database access rules.
- Use session identity for all profile queries; never trust a caller-supplied actor as authorization.
- Preserve existing date/time timezone behavior; save UTC ISO strings and display/edit local values.
- Reuse current optimistic rollback, duplicate-mutation prevention, and identity epoch guards.
- Preserve unrelated modified files. Never rewrite published Git history.
- Add no new dependencies for these features.
- Verify checked-in backend behavior against the target environment during authorized live testing; source inspection alone does not prove deployment state.

## Review focus

- Owner/non-owner/view-only/terminal combinations: only eligible owners see date and cancellation actions.
- Timezone conversion and invalid date input: preserve the intended time and avoid throwing from invalid `toISOString()` calls.
- Mutation failure or rapid repeated clicks: no partial changes, duplicate activity, or premature dialog closure.
- Account switch or permission loss during a request: previous-account rows or stale detail fallbacks must not remain visible.
- Profile count versus list semantics: repeats, reassignment, Shred, and lost access must have explicit behavior.

## File map

| File | Responsibility |
| --- | --- |
| `src/features/things/rpc.ts` | Nullable date mutation; reuse cancellation RPC |
| `src/integrations/supabase/types.ts` | Minimal correction for nullable `set_due` argument if needed |
| `src/features/things/ThingDetailContent.tsx` | Shared action placement, date UI, cancellation handler, existing optimistic flow |
| `src/features/me/fetch-solved-things.ts` (new) | Paginated live solved query and count helper |
| `src/features/me/use-solved-things.ts` (new) | Identity-scoped infinite query and preview equivalent |
| `src/features/me/SolvedThingsDialog.tsx` (new) | List dialog, loading/error/empty states, load more, detail selection |
| `src/features/me/use-trophy.ts` | Sorted-card metric alignment if current solved semantics are selected |
| `src/routes/me.tsx` | Clickable sorted card and list-dialog mount |
| `src/domain/query-keys.ts` | New solved-list key |
| `src/features/things/personal-shred.ts` | Local mutation and Shred/restore refresh coverage |
| `src/features/realtime/event-invalidation-map.ts` | Refresh solved queries after relevant remote changes |
| `scripts/thing-due-date.test.mjs` (new) | Mutation contract and clear/set regression checks |
| `scripts/profile-solved-things.test.mjs` (new) | Query filters, count, page boundaries, errors, identity behavior |
| `scripts/event-invalidation-map.test.mjs` | Existing realtime routing regression tests |
| `tests/e2e/preview/thing-detail-actions.spec.ts` (new) | Real dialog date/cancel interaction checks |
| `tests/e2e/preview/profile-solved-things.spec.ts` (new) | Profile card, list, detail navigation, accessibility |

## Task 1: Make nullable date changes work end to end

**Interfaces:** `rpcSetDue(thingId: string, dueAt: string | null, dueHasTime: boolean)`; retain its existing return contract.

- [ ] Add a focused failing test with mocked Supabase asserting that clearing sends `{ p_thing_id: id, p_due_at: null, p_due_has_time: false }` and setting sends the requested ISO date/time flag.
- [ ] Extend the helper argument to `string | null`; normalize the time flag to false for null in live and preview paths.
- [ ] Check `set_due` generated argument types. Correct only that nullable argument if required to compile.
- [ ] Verify preview removal produces `dueAt: null` and `dueHasTime: false` and can subsequently set a new date.
- [ ] Run the focused test and typecheck. Do not create a migration unless deployed backend inspection identifies an actual mismatch.

## Task 2: Expose a shared action panel in both detail variants

**Interfaces:** Continue using `moreOpen`, `hasMoreActions`, `run.mutate`, `withOptimisticPatch`, and existing capability flags.

- [ ] Add a browser regression test opening an owned active Thing in the actual Court dialog; assert a More actions trigger exists and exposes date editing and Cancel Thing.
- [ ] Move the construction of the shared action trigger and panel above the Court variant early return. Keep the default variant's existing placement.
- [ ] Render the trigger near the Court status/action row and its panel directly below that row. Do not use the discussion component's default-only slots.
- [ ] Preserve the `aria-expanded` state and accessible button labels; associate trigger and panel with `aria-controls` and a stable unique ID.
- [ ] Reset action-panel and transient date state when switching Things; opening Thing B must not reuse Thing A's date or action-panel state.
- [ ] Verify owner actions appear while non-owner/view-only users retain only their authorized actions. Existing Catch, Sort, reassign, comments, and file behavior must remain intact.

## Task 3: Finish due-date and cancellation interaction

**Date behavior:** Owner-only on active Things. Use the existing datetime-local control and UTC persistence.

- [ ] On opening the date editor, initialize from the current due date using local formatting; use an empty input for no date. Avoid resetting an unsaved draft during unrelated query refreshes.
- [ ] Label the input **Due date and time** with a matching input ID. Label the save action **Add date** when absent and **Update date** when present.
- [ ] Disable save for empty, invalid, unchanged, or busy input. Validate before converting to ISO; show **Choose a valid date and time.** for invalid input.
- [ ] Save through `withOptimisticPatch` and `rpcSetDue`; retain the existing rollback/error mechanism. Show **Due date added.** or **Due date updated.** after success.
- [ ] Show **Remove due date** only when a persisted date exists. Patch `{ dueAt: null, dueHasTime: false }`, call `rpcSetDue(id, null, false)`, clear the editor after success, and show **Due date removed.**
- [ ] Preserve existing behavior for past dates in detail editing; do not import the Magic Box's creation restriction into this feature.

**Cancellation behavior:** Reuse `rpcCancelThing` and the current confirmation; optional cancellation reasons are outside scope.

- [ ] Expose **Cancel Thing** through Task 2, gated by `caps.canCancel` and disabled while busy.
- [ ] Retain **Are you sure you want to cancel this thing?** confirmation. Dismissing it must not mutate status or call the RPC.
- [ ] After confirmation, optimistically patch status/timestamp, invoke `rpcCancelThing`, and show **Cancelled.** Close the detail only after successful cancellation through `onAfterTerminalAction`.
- [ ] On failure, keep the dialog open and restore the previous status. Verify the Thing leaves active Court/list views after success and does not become a sorted Thing.
- [ ] Exercise mobile widths and keyboard operation. Existing cancelled status display and backend rules remain authoritative.

## Task 4: Define and fetch the profile solved list

**Confirmed decision:** Implement currently solved Things, each once. Do not use Sort activity history as the list or card count source.

**Semantics:** One row per accessible Thing where `current_assignee_actor_id` is the current actor, `work_status='sorted'`, and `cancelled_at IS NULL`. Include both contexts. Include personally shredded solved Things in this profile history view, so hiding a Thing from Court does not erase completion records. Lost-access Things are excluded by RLS. Reassigned Things follow the current assignee; this is a current solved list, not a historical credit ledger.

**Interfaces:** `fetchSolvedThings(profileId: string, qc: QueryClient, page: number, signal?: AbortSignal): Promise<{ things: Thing[]; hasMore: boolean }>`; `fetchSolvedThingCount(profileId: string, qc: QueryClient): Promise<number>`. Page size: 30.

- [ ] Add tests asserting actor resolution uses `getActorId`, both contexts are included, only current sorted assigned Things are returned, and failures throw instead of becoming an empty list.
- [ ] Resolve actor through the shared identity-safe actor cache. A legitimate no-actor profile returns zero rows; an actor lookup error remains an error.
- [ ] Use `THING_OVERVIEW_COLUMNS` and `mapDbThingRows` rather than loading attachment files or full activity for every list row.
- [ ] Order by `sorted_at` descending, nulls last, then `id` descending for stable ties. Fetch 31 rows starting at `page * 30`, render at most 30, and derive `hasMore` from the extra row.
- [ ] Use a count-only query with the identical membership filters for the profile card. Keep access enforced by existing RLS; no privileged browser client or new authorization bypass.
- [ ] Wrap the read in existing request deadline/abort helpers. A cancelled or failed later page must not erase already loaded rows.
- [ ] Add `keys.solvedThings(profileId)` returning `["profile-solved-things", profileId]`; use an enabled gate requiring an authenticated resolved profile and an open list dialog.
- [ ] Implement the preview equivalent using local merged Things and the same membership/order rules. Recompute from `useLocalVersion` after local actions.
- [ ] Align the card count with the same count helper in `useTrophy`; change the hint to **Currently sorted Things assigned to you**. Keep caught, streak, and weekly statistics on their existing activity metric.

## Task 5: Make the profile sorted card open the list

**Interfaces:** `SolvedThingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void })`.

- [ ] Convert only the Things sorted card from a div to a semantic button, preserving its dimensions and visual styling. Add a clear hover/focus treatment and accessible name **View sorted Things**.
- [ ] Keep the card clickable at zero so it can explain the empty state. Keep it clickable if the aggregate is unavailable, because the list query can retry independently.
- [ ] Mount a dialog titled **Sorted Things** with description **Things assigned to you that are currently solved.** for current-solved semantics.
- [ ] Render compact clickable rows with title, owner/assignee context, Work/Home label, sorted timestamp, and Sorted badge. No attachment downloads in the list view.
- [ ] Provide loading, **No sorted Things yet.**, retryable error, stale-data warning, and **Load more** states. Disable Load more while loading and prevent duplicate page loads.
- [ ] On row selection, temporarily close the list surface and open `CourtDetailModal` using the selected overview Thing. On detail close, restore the list and the selected row's focus/scroll position. Avoid overlapping modal focus traps.
- [ ] If access has been lost, show **This Thing is no longer available.** and refresh the list. Do not display the stale overview fallback as if it were fresh authorized detail.
- [ ] Close both surfaces and clear selected state on sign-out or identity change. Preserve list state only within the same signed-in identity.
- [ ] Verify Escape, Tab navigation, screen-reader headings, and focus restoration to the sorted card after final close.

## Task 6: Refresh profile data after local and remote changes

- [ ] Add the profile solved-query family to `invalidatePersonalSurfaces`, keeping its existing epoch guard. Existing detail mutations already call this helper.
- [ ] Add the new family to relevant `things` and `thing_activity` realtime invalidation routes and permission-affecting `list_members`/`lists` routes. Personal Shred/restore follows its helper path.
- [ ] Ensure the profile sorted count refetches alongside the list after Sort, reassignment, cancellation, restore, and access changes. Do not increment the count optimistically from an unrelated cancellation.
- [ ] Use identity-scoped query keys and registered identity cleanup where required. Test switching account A to B while A's list request is pending.
- [ ] Extend the existing event-invalidation tests with the new family; preserve narrowing/fallback behavior of other query families.

## Task 7: Verification and completion evidence

| Scenario | Expected result |
| --- | --- |
| Active owner, no date | Add date available; Remove absent |
| Active owner, date | Update and Remove available; changes persist |
| Non-owner or view-only | No due-date mutation or Cancel Thing |
| Sorted/cancelled Thing | No date mutation or cancellation |
| Invalid local date | Helpful input feedback; no RPC |
| Failed date/cancel RPC | Original state restored; error shown; detail remains open |
| Cancel confirmation dismissed | No mutation or activity |
| Cancel confirmed | Cancelled status; active views refresh; successful detail closes |
| Date A then switch to Thing B | No date draft leakage |
| Profile sorted card clicked | Correct list opens; zero has empty state |
| 30/31/60/61 solved rows | Correct Load more boundary; stable ordering |
| Repeated sort of same Thing | One current-solved row and one contribution to the profile count |
| Work/Home switch | Profile-wide list and count remain consistent |
| Lost access/account switch | No stale private rows or details exposed |
| Realtime Sort/reassign | List and profile count refresh |

- [ ] Run focused Node tests using the existing loader flags: `node --experimental-strip-types --experimental-test-module-mocks --experimental-loader ./scripts/alias-loader.mjs --test scripts/thing-due-date.test.mjs scripts/profile-solved-things.test.mjs scripts/event-invalidation-map.test.mjs scripts/thing-capabilities.test.mjs scripts/trophy-read-state.test.mjs`.
- [ ] Run `npm run typecheck` and `npm run build` once relevant changes are complete. Distinguish pre-existing failures from failures introduced by these changes.
- [ ] Run `VITE_KATALIST_DEMO_MODE=true npx playwright test tests/e2e/preview/thing-detail-actions.spec.ts tests/e2e/preview/profile-solved-things.spec.ts --project=preview-desktop --project=preview-mobile --project=preview-tablet-portrait`. Confirm scenarios actually execute instead of skipping.
- [ ] Using the repository's approved isolated live/staging harness, verify date removal survives refresh and direct unauthorized RPC calls fail. Confirm cancellation side effects and profile query/count behavior with two accounts. Record live verification as pending if that environment is unavailable.
- [ ] Capture desktop/mobile screenshots of action controls and the profile list, and summarize known limitations without treating source inspection as live proof.
- [ ] Request Laya's bounded follow-up label with a compact change/test summary if its tool becomes available. Review authorization/data behavior with Codex judgment regardless of label.

## Delivery order and acceptance

Implement Tasks 1–3 first to finish the detail-dialog feature. Then implement Tasks 4–6 using the confirmed current-solved semantics, and complete Task 7. Stage only feature-owned changes if committing; preserve the existing working tree.

Done means the actual dialog exposes date add/update/remove and owner cancellation, and the profile sorted card opens the correctly scoped list with working detail navigation. Live and preview use the chosen membership definition, user permissions remain effective, failures recover cleanly, and verification evidence identifies any outstanding live checks.

This plan supersedes `2026-10-12-remove-thing-due-date.md` for the expanded scope.
