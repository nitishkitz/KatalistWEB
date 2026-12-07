# Remove Thing Due Date Implementation Plan

> **For agentic workers:** Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let an authorized owner add, update, or remove the due date and access Cancel Thing from the actual Thing detail dialog.

**Architecture:** Reuse the existing `set_due` RPC with `p_due_at: null`. The database function already clears `due_has_time` and logs `due_changed`; extend the client helper and use the existing optimistic mutation flow in Thing details. Share the existing More actions controls with the `court` variant used by the dialog: it currently returns before these controls are created, omitting both date editing and cancellation. No database migration is expected from the checked-in function.

**Tech Stack:** React, TypeScript, TanStack Query, Supabase RPC, Playwright.

**Spec:** User request in this chat: add a Remove due date option for existing Things; add/update already exists.

## Global Constraints

- Retain `canSetDue` UI gating and database owner/status checks.
- Preserve existing add/update behavior and Cancel Thing behavior.
- Clear both date and time metadata; keep Magic Box and assistant actions outside this scope.
- Preserve unrelated working-tree changes and published Git history.

## Review Focus

- No existing date: Remove due date is absent.
- Unauthorized viewer or sorted/cancelled Thing: removal is unavailable and RPC remains protected.
- Failed save: original due date is restored and the existing error flow reports failure.
- Pending mutation: prevent duplicate removal and conflicting date edits.
- Reopening details or refreshing: the cleared date stays cleared and due badges disappear.

### Task 1: Support clearing through the client mutation

**Files:** Modify `src/features/things/rpc.ts`; inspect `src/integrations/supabase/types.ts` and `src/features/things/local-state.ts`.

**Interfaces:** Extend `rpcSetDue(thingId: string, dueAt: string | null, dueHasTime: boolean)`; preserve its existing return contract. `setDueLocal` already accepts null.

- [ ] Allow `null` in the exported helper and send it unchanged as `p_due_at`; normalize `dueHasTime` to false when clearing in both live and preview paths.
- [ ] Check generated RPC types against the nullable database parameter. Make the smallest required typing correction if needed; do not broadly regenerate unrelated types.
- [ ] Verify an existing date can be cleared in preview and live modes, and a valid date can still be set afterward.

### Task 2: Add removal to Thing details

**Files:** Modify `src/features/things/ThingDetailContent.tsx` in the existing Edit Due Date section.

**Interfaces:** Consume Task 1 through `rpcSetDue(thing.id, null, false)` and the existing `run.mutate` / `withOptimisticPatch` flow.

- [ ] Add a button labelled **Remove due date** inside the existing `canSetDue` section, visible only when `thing.dueAt` exists and disabled while `busy`.
- [ ] Move shared More actions button/panel construction above the `court` variant's early return. Render the trigger and panel in the Court dialog near its status controls, reusing existing due editing and Cancel Thing handlers and permission checks. Keep the default variant's existing placement. Do not rely on the court discussion component's default-only slots.
- [ ] Optimistically patch the cleared date using the Thing model's established empty value and set `dueHasTime: false`; persist with the nullable RPC helper.
- [ ] Clear the local `due` input after a successful removal; show **Due date removed.** through the existing toast mechanism. Preserve existing rollback and error behavior.
- [ ] Verify the action fits on mobile, is keyboard accessible, and updates the detail metadata and Court/list badges through the existing cache invalidation flow.

### Task 3: Verify persistence and regressions

**Files:** Extend `tests/e2e/preview/court-golden-path.spec.ts` using its existing authenticated preview setup. Reuse existing live test setup for a focused persistence check if available.

- [ ] Add a behavioral scenario: open an owned active Thing with a due date, remove it, assert the due badge disappears, reopen details, then set a new date and assert it appears.
- [ ] In the actual Court detail dialog, open More actions and assert date editing and Cancel Thing are visible for an owner. Confirm cancellation changes the Thing status and closes the dialog; dismissing confirmation leaves the Thing active. Assert cancellation is absent for non-owners and terminal Things.
- [ ] Assert Remove due date is absent for a Thing without a date and for a viewer without `canSetDue`; verify pending-state disabling and failure rollback with the project's existing mock/test facilities.
- [ ] Run `npm run typecheck` and `npx playwright test tests/e2e/preview/court-golden-path.spec.ts`. Record any pre-existing failures separately.
- [ ] Against the connected backend, verify removal survives refresh and that non-owner and sorted/cancelled requests are rejected. If live access is unavailable, report this verification gap rather than claiming persistence is tested.
- [ ] Summarize changes and verification to Laya for its follow-up label if available; use Codex judgment to assess completion.

**Acceptance:** Owners can add, update, and remove due dates on active Things and access Cancel Thing in the actual detail dialog. Removal persists, clears time metadata, and updates visible badges; cancellation retains confirmation, permission checks, and existing mutation behavior. Error rollback remains effective.
