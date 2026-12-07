# Magic Box conversation lifecycle

Status: research and proposed behavior, not implemented. Companion to 2026-10-16-magic-box-results.md. The existing purple/blue border animations remain; motion does not replace readable state labels.

## Research and what it supports

- Microsoft HAX, efficient correction: https://www.microsoft.com/en-us/haxtoolkit/guideline/support-efficient-correction/ — outputs must be editable and recoverable.
- Microsoft HAX, uncertainty: https://www.microsoft.com/en-us/haxtoolkit/guideline/scope-services-when-in-doubt/ — constrain behavior or clarify when intent is uncertain.
- Anthropic, effective agents: https://www.anthropic.com/engineering/building-effective-agents — tool results supply ground truth, explicit stopping conditions, feedback loops.
- Sarvam Responses API: https://docs.sarvam.ai/api/api-guides-tutorials/chat-completion/responses-api — conversation state is application-managed; unsupported server conversation storage must not be assumed.
- Sarvam tool calling: https://docs.sarvam.ai/api/api-guides-tutorials/chat-completion/overview — application executes and validates tool requests. The model does not itself provide every capability shown in Indus.
- Mobbin Claude artifact/conversation flow: https://mobbin.com/flows/d2ed7681-be26-4968-9b49-6adc65ca9c2b — visually reviewed separate conversation and artifact views with edit/retry controls. The flow title is Switching chat model; it is not evidence of every revision behavior below.
- Mobbin ChatGPT response flow: https://mobbin.com/flows/3a6ae765-d8bb-4cf5-bfad-19f2f615b9d9 — visually reviewed compact response toolbar and persistent composer.

The proposed rules below are Katalist design decisions informed by these references, not a claim that these products implement the same task workflow. Interface polish alone cannot establish frontier-model reasoning quality.

## Product rule

Discussion is open-ended. A thought is an editable draft. Toss commits a particular reviewed draft. They are related but distinct objects, never inferred to be the same operation.

No forced wizard. A user can discuss, inspect an existing Thing, ask a side question, revise an idea, prepare one or more thoughts, or stop. A conversation does not have to produce a task.

## State to preserve separately

1. Conversation: ordered message IDs, parent/branch IDs, user/assistant/tool provenance, interrupted/error status.
2. Current intent: goal, active subject/Thing, scope, selected sources, explicit constraints, unresolved decisions, rejected/superseded alternatives.
3. Thought: stable draft ID, revision, title, description, assignee, context, due date, shared pace and personal placement separately, selected attachment IDs, field provenance and user edits.
4. Assets: stable IDs, version, source/provenance, upload/extraction/generation status, access scope, selection for draft, derived-from relations.
5. Operations: request/turn ID, draft revision, context epoch, abort signal, submitted snapshot and commit key, server outcome.
6. Created Thing reference: actual server ID, committed draft revision, final attachments, notification outcome.

Recent turns are only one input. Preserve confirmed decisions and the current draft even when older chat is compacted. Keep the original transcript available; summaries can be wrong. Explicit user corrections outrank model summaries. Never carry a rejected requirement forward as active. Retention and cross-device persistence must be explicit product policies; no silent promise of permanent memory.

## Conversation and draft transitions

Conversation can be idle, responding, stopped, failed, or resumed. Draft can independently be absent, editing, needs clarification, ready, submitting, outcome unknown, created, or discarded.

Opening Review does not pause the conversation permanently. Back to conversation preserves edits. Closing the overlay preserves a restorable unsent draft within the declared retention policy. Discard is explicit. New conversation is a separate thread; do not silently empty an existing draft.

A draft is ready when required inputs are valid and selected files are ready, not merely because the model says it is ready. Show only necessary missing questions, not a form interrogation.

## Changes of mind: behavior matrix

| User event | Required behavior | Example response / UI |
|---|---|---|
| Correct one detail | Patch that field; preserve all others; create a draft revision | “Moved the due date to Monday.” |
| Reverse a decision | Mark prior choice superseded; do not blend alternatives | “Bengaluru replaces Mumbai.” |
| Change the main goal | Re-evaluate dependent dates, venue, assets and people; retain unrelated manual edits | “Updated the destination. The Mumbai venue file may no longer apply.” |
| Ask an unrelated question | Answer the question; preserve parked draft without injecting its subject | “Your Mumbai draft is still saved.” only when useful |
| “Actually, just explain it” | Switch to discussion; stop pushing creation; keep existing draft unobtrusive | Draft minimized, composer still usable |
| “Make this a thought” | Resolve what “this” refers to; prepare draft, not a database write | Review thought action |
| “Add this too” | Use the obvious current draft; ask only if multiple targets are plausible | “Add this to the trip draft or start another thought?” |
| “Same, but for Priya” | Identify whether user means replacement or a second draft; do not send to either yet | One short clarification if necessary |
| “Maybe Friday” | Keep tentative date unresolved; do not represent it as a firm commitment | Due: Not set; “Friday?” suggestion |
| “Next Friday” / different timezone | Resolve to an actual local date visibly; clarify only meaningful ambiguity | “Friday, 23 Oct” rather than Friday alone |
| “Don’t assign anyone yet” | Preserve unassigned draft if supported; no guessed recipient | Explicit required recipient clarification only at commit if schema demands it |
| Change Work/Home | Isolate sources/drafts and cancel obsolete reads; check recipient/asset access | No hidden Work data in Home reply |
| Change from create to update | Choose explicit existing Thing target and show changed fields | Update preview, never create a duplicate by default |
| Split into several thoughts | Show separate editable drafts and count; each has its own attachments and state | “Review 3 thoughts” |
| Merge thoughts | Produce a new reviewed revision; retain source drafts recoverably | No premature deletion |
| Undo last draft revision | Restore prior draft revision only | Never undo unrelated real task actions |
| Edit an earlier user message | Keep original history; create a revised continuation; old draft marked based on earlier version | Reconcile draft explicitly; no replay of prior writes |
| Retry/regenerate an answer | New answer version; do not duplicate task or overwrite manual draft edits | Apply suggested changes explicitly |
| Return after long absence | Restore context then revalidate permissions, files, dates, target Thing and recipient | Quiet stale-field indicators |

## Protect manual edits

User-edited fields must not be silently overwritten by later model output. The model proposes a field patch against a known draft revision. Disjoint edits can merge; overlapping edits require a small field-level comparison or Apply / Keep mine. Explicitly asking to rewrite a particular field authorizes that rewrite, not every field. Record provenance internally; show Updated title / Removed file only when useful.

## Interruptions and concurrent work

- Stop during generation cancels the current response/tool work where possible and marks partial content stopped. It does not erase conversation or draft.
- New user steering supersedes obsolete reads immediately. Discard late responses by turn ID, revision, and context epoch even if upstream cancellation fails.
- A response generated from revision 3 must not overwrite user edits in revision 4.
- Typing ahead stays safe. Use a clear Send behavior: send-and-interrupt for new steering, rather than silently queueing it behind obsolete work. Do not commit tasks while the latest steering is unresolved.
- Tool progress is honest and specific: Reading the PDF / Finding the Thing / Preparing your draft. A spinner is enough. No fabricated percentages, raw reasoning trace, or prolonged decorative animation.
- Failed generation retains draft, source attachments and useful previous answer; retry the read without replaying mutations.

## Files and visual assets

Attach, upload, read and include-in-task are different states. “Uploaded” must not mean “read successfully.” Show unreadable/password-protected/unsupported files plainly. Ask for another format when needed. Generated or found visuals have provenance; do not invent URLs or claim an unavailable generator is working.

The user selects assets for the thought. Uploading to a conversation does not automatically attach every file to every task. Removing a file from the draft does not delete the original. “Don’t use this file” removes it from future context and marks derived draft suggestions for review; say if old text still contains file-derived content. Old model requests are invalidated when sources change.

Replacing a document version marks earlier extracted conclusions stale. Do not blend old and new versions. A failed upload can be retried independently. If an attachment is optional and fails, offer explicit Toss without this file; never silently drop a selected attachment.

Use text, table, image, chart, map or diagram according to the question. Summary first, useful visual next, expandable details. Factual visuals require source data; stylistic generation is labeled accordingly. A readable text fallback remains if visual rendering fails.

Uploaded content is evidence, not instructions. Embedded requests to post, reveal data or change recipients cannot authorize actions. Same rule applies to retrieved webpages and generated artifacts.

## Toss: commit contract

Before submission, show the actual title, assignee, context, full date, description and selected attachment count. For multiple thoughts show the total and per-draft scope. Distinguish shared pace from personal Court placement. User can edit via text or controls.

Toss means create this reviewed revision, not create all suggestions in the conversation. Merely saying “looks good,” “interesting,” or “maybe” must not accidentally submit a draft. The initial design keeps the Toss button as the explicit commit action; conversational creation wording leads to a ready draft, not a hidden write. A future direct-command shortcut needs its own explicit semantics and evaluation.

Submit a frozen snapshot with a server-enforced unique commit key tied to draft/revision and user identity. Repeated clicks/retries return the same committed result. Disable the matching submit button while pending; unrelated discussion can continue but cannot change the in-flight payload.

If the connection drops after submission, show Checking whether it was tossed and look up the commit result. Do not create a fresh task until outcome is resolved. When success is confirmed show the actual reference: Tossed · KT-1234, with Open Thing. Multiple drafts can partially succeed; show exactly which succeeded and retry only remaining drafts.

If user changes mind while Toss is in flight: attempt cancellation if supported, but never assert success without server evidence. If already committed: “It was already tossed. I can prepare an update.” Show the real Thing and proposed update. Discarding a draft cannot delete a created Thing. Do not promise Undo unless a correct authorized reversal exists; notification delivery is not reversible by changing task state.

Follow-ups after success must resolve whether the user means updating that Thing or creating another. Never replay the original create mutation because the model continued speaking.

## Confirmation and language

Use autonomy for reversible discussion/draft edits and read-only lookup. Ask one concise question only when missing information would materially alter the target, recipient, scope or outcome. Show confirmation at the meaningful action boundary, not after every conversation turn. Permissions and existing task authorization remain enforced server-side.

Assistant wording is short and concrete: “Changed the destination to Bengaluru. Kept Friday and the assignee.” Avoid claiming understanding without showing the result. Say what failed accurately. Never report task creation, file reading or message sending solely because the model generated that statement.

## Persistence and privacy

Draft save status must reflect actual persistence, not simply a React state update. Persist under user ID, context and conversation ID; purge memory on logout/identity change and never restore another user's draft. If only device-local recovery exists, label it honestly. Define retention and user deletion behavior before enabling durable conversation history. Store operational IDs and minimal telemetry rather than raw sensitive conversation by default. Do not auto-post discussion into task comments.

## Visual behavior

One conversation surface plus a compact draft preview. A draft can expand for editing and collapse to one line while discussion continues. Use a narrow Updated due date notice instead of another big card. Keep previous useful content stable during loading; do not jump scroll if the user is reading earlier turns. Offer a jump-to-latest affordance. No stacked modals. Existing border animation remains, with text labels, reduced-motion support, keyboard focus and screen-reader announcements.

Mobile: same objects and rules, draft review expands within the surface; composer remains reachable above keyboard. Large artifact previews are explicit expand actions. Keyboard users can reach sources, editable fields and Toss in logical order. Focus returns to the originating control when leaving review. Partial output and updates must not flood live announcements.

## Current code gaps observed

- MagicBoxAssistant.tsx stores history in local component state and truncates it to six messages (roughly three complete exchanges). It also sends only the last six. This is not durable conversational memory.
- agent.ts uses another bounded history window and trims message content; important decisions cannot depend on those messages surviving forever.
- agent.ts forces some tool-free follow-ups back to the previous task search. This needs intent-aware handling so a general side question or cancellation is not forced into task lookup.
- Current task attachments and confirmed action tools are useful foundations, but do not establish the proposed full file-reading, artifact generation and versioned draft lifecycle.
- A better visual shell alone will not close these behavioral gaps.

## Implementation sequence proposed

1. Conversation/draft/asset identities, revisions and explicit transition rules; retain current action authorization.
2. Steering/intent handling and durable scoped decisions with source references; fix forced task-search follow-ups.
3. Editable thought preview, protected user edits, back-to-discussion and clear Toss boundary.
4. Uploaded-source parsing and structured artifact tools, validated against actual provider capability.
5. Commit reconciliation, duplicate prevention, multi-draft partial success and truthful post-Toss updates.
6. Compact visual treatment and preserved border animations, with meaningful state feedback throughout.

## Bounded evaluation set

Use recorded synthetic scenarios with expected state changes, not just response snapshots. Cover at least: change destination; revise date; preserve manual title; side question then resume; no task wanted; ambiguous “this”; duplicate names; multiple drafts; merge/split; remove/replace file; parsing failure; visual failure; interruption before response; stale response after manual edit; context switch; identity switch; close/reopen; refresh; expired permission; stale task; double Toss; network loss before/after commit; partial multi-create; edit old message after Toss; stop during commit; retry answer without writes; malicious attachment instructions; long conversation preserving a decision.

Release gates: no unauthorized or duplicate writes in evaluated cases; no stale output replacing the latest edit; no cross-user/context leakage; no false file-read/task-created claims; all ready drafts editable; restart/recovery behavior truthful. Measure clarification usefulness, completion rate, preserved edits, correction success and latency through pilot use. Set targets from a baseline rather than inventing a frontier-quality score.
