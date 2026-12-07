# Personal Court placement for assigned Things

Status: implemented in source and verified with unit/component and local database replay tests. The Supabase migration must be applied before deploying the app changes; the live site has not been updated.

## User decision

A recipient can choose Now, Next or Later for a Thing received from someone else based on their own priorities. This changes its placement in that recipient's Court only. The sender's pace, due date and shared commitment remain unchanged.

The previous Coey lane-move flow, which asks for a promised completion date when a recipient moves a Thing, does not satisfy this requirement.

## Required behavior

- Dragging a received Thing to another lane or choosing a lane applies a personal Court placement override.
- A personal lane choice does not create, modify or clear a promised completion date.
- It does not modify sender urgency/pace, due date, acknowledgement, work status or assignment.
- Do not implicitly Catch the Thing as a consequence of personal organization. Catch remains an explicit acceptance action.
- The sender's view continues to use the original shared pace/schedule. The recipient's personal lane override must not change sender concern calculations or follow-up timing.
- Show the due date and sender urgency clearly even when the recipient places an urgent or overdue Thing in Later. A move must not hide overdue indicators or imply that the deadline changed.
- Provide a Follow Coey placement / Reset my placement action that clears the override and returns to computed placement.
- Promise a date remains available as a separate, intentional commitment action.
- Terminal, unavailable, personally shredded or snoozed Things must not be resurrected by a lane override. Resolve visibility before applying the personal lane.
- Reassignment invalidates the old holder's active override; it must not transfer to the new holder.

## Example

Sender: Sudheer. Sender pace: Urgent. Due: Friday.

Recipient selects Later.

Result: the Thing appears in the recipient's Later lane. It still shows Urgent from Sudheer and Due Friday. Sudheer's pace and date remain unchanged. No completion promise is sent.

Confirmation copy: Moved to Later in your Court. Sender's pace and due date are unchanged.

Labels in detail: Sender's pace, Due, Your Court placement. Use Promise a date only for a real commitment, not a lane move.

## Source findings

- `src/features/court/coey/use-coey-lane-move.tsx`: received Coey-scheduled Things currently open a promise dialog and call coey_promise; owned Things may call coey_set_pace.
- `src/features/court/court-lane-drop.ts`: coeyLaneMove currently returns a promise plan for a different sender/current holder.
- `src/domain/thing.ts`: laneOf currently prioritizes computed Coey placement over personalPace.
- `src/features/things/run-thing-action.ts`: Catch currently assigns a default personalPace. Therefore blindly prioritizing this field would confuse automatic defaults with intentional overrides.

## Implementation boundaries

Persist a distinct optional personal lane override scoped to the current viewer/holder, rather than repurposing the sender's schedule pace or a default assigned by Catch. All authorized read paths must project it consistently for that viewer only. Write/reset authorization must verify the current user and current assignment on the server.

Separate the shared Coey schedule/concern engine from the viewer's Court placement projection. Update desktop drag/drop, detail placement controls, visible lane counts and post-Toss destination resolution to use the same personal-placement projection. Existing non-Coey Things require an explicit compatibility decision without altering sender fields.

Do not rely on a local-only UI mutation that disappears after refresh or changes another viewer's lanes.

## Verification

Test different sender/current recipient, uncaught and caught states, move to every lane, reset to Coey, due/urgency/promise/acknowledgement/status remaining byte-for-byte unchanged, refresh persistence, sender view remaining unchanged, concurrent reassignment, forged override ownership, sorting/cancellation, snooze and personal shred. Verify one source of truth for lane counts, stack placement, detail controls and reveal receipts.


## Implemented persistence

`supabase/migrations/20261014120000_personal_court_placement.sql` adds a private profile/Thing placement table and `set_my_court_lane`. It verifies the current assignee server-side, allows organization without Catch, and never updates shared Thing or Coey schedule fields. Reassignment or terminal status clears overrides. Client and Ask-agent reads project that private choice while sender concern still uses the original schedule.

Apply this migration before the corresponding frontend/backend deployment. Placement reads intentionally report database failures rather than silently treating a saved override as absent. Local migration replay is verified; this is not a claim that the hosted database has been migrated.
