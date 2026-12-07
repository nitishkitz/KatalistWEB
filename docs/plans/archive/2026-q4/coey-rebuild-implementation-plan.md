# Coey rebuild and fresh-start implementation plan

Date: 12 October 2026. Status: planned; no application changes, reset, or deployment performed by this document.

## 1. Outcome and authority

Implement the uploaded Coey scheduling specification and placement requirements, with the user's later decisions taking precedence. Completion means every applicable requirement has an implementation and verification record. It does not mean promising software can never fail.

Sources:

- `/Users/nagasainathreddy/Downloads/Katalist_Coey_Scheduling_Model_Developer_Spec (1).docx`
- `/Users/nagasainathreddy/Downloads/Coey Placement Tree (Copy).md`
- `output/coey-spec-audit/audit.md`: source comparison, all 24 worked scenarios and executed parser probes.
- `output/coey-spec-audit/rule-index.csv`: 174 rule-table entries. This is an index, not a complete test suite; narrative and diagram requirements must also enter the implementation register.

Explicit user overrides:

1. Start with zero existing users and no old user-owned application content in the selected live environment.
2. Either party can request a connection; only an explicit Accept by the recipient establishes a mutual connection.
3. Remove Google Contacts integration and its eligibility requirement.
4. Use one Sarvam-led semantic interpretation path. Remove independent keyword-based intent and recipient decisions.
5. Sarvam chat only; voice services disabled and microphone controls hidden.
6. Nudges require an on-screen send action. No spoken confirmation.
7. Keep compact clarification, wrapping input, stationary chat head on Cmd+K, and a dimmed background around the active composer/response.
8. Ask what end of week means rather than silently selecting a day.

The newer documents supersede earlier requests for automatic spelling correction and indiscriminate gibberish blocking. Interpret informal spelling, but preserve the original text. Unknown identity never authorizes delivery.

## 2. Architecture decision

Use Sarvam to understand meaning; use application code and database constraints to execute it correctly.

Flow: draft revision → server interpretation → validated semantic proposal → permitted identity resolution and calendar calculation → compact clarification/preview → explicit submission → atomic authorized persistence → returned saved state.

This is one semantic path, not competing regex and model routes. Local code still handles typing, empty inputs, text limits, selected chips, schema validation, calendar arithmetic, and authorization. The model cannot choose arbitrary user IDs, write records, invent factual results, or send notifications.

Suggested new boundaries (names may follow repository conventions):

- `src/domain/coey/contract.ts`: versioned interpretation, clarification and action schemas.
- `src/domain/coey/calendar.ts`: timezone and working-time calculations.
- `src/domain/coey/placement.ts`: Court, lane and concern calculation.
- `src/domain/coey/validation.ts`: document validation levels and ranked responses.
- `src/domain/coey/transitions.ts`: lifecycle events and rule traces.
- `server/lib/coey/interpret.ts`: authenticated Sarvam request, schema validation and deadline handling.
- `server/lib/coey/resolve.ts`: identity and reference resolution using authorized candidates.
- `server/lib/coey/execute.ts`: validated commands and persistence boundary.
- `server/lib/coey/delivery.ts`: durable notification eligibility and delivery policy.
- `src/features/court/coey/`: composer state, chips, clarification and result views.

Reuse attachments, real Thing detail opening, scoped facts, server-only secrets, signed action previews and existing responsive foundations. Replace semantic responsibilities in `parse-toss.ts`, `parse-toss-due.ts`, `assistant-routing.ts` and related fast paths. Remove automatic text rewriting from `MagicBox.tsx`.

## 3. Ordered work packages

### P0 — Baseline, requirement register and environment inventory

Deliverables:

- Record branch, commit, app configuration names, migration version and production domain mapping without logging secrets.
- Inventory auth providers, database schemas, storage buckets, queues, scheduled jobs, integrations and any signup/bootstrap hooks.
- Determine which databases localhost, Vercel Preview and Production actually use. Do not trust the current linked-project file alone; it is locally modified. Never treat a preview deployment as proof of a separate database.
- Preserve unrelated local work. Use normal commits; do not rewrite pushed history.
- Build a register for every table rule, narrative obligation and diagram behavior: source, intended behavior, implementing module, acceptance case, evidence and status. Separate explicit user overrides.
- Record baseline failures by test identity, not merely a count. Existing failures in changed auth, permission, scheduling or capture paths must be resolved.

Exit: exact targets and source requirements are understood; no destructive command has run.

### P1 — Freeze semantic decisions and contracts

Represent original text, source spans, task/question/note/thought/private-wait intent, action list, participant role, ownership shape, action/event expressions, recurrence, requested pace, mode, ambiguity and proposal acceptance.

Interpretation responses include schema version, draft revision and request ID. Responses cannot overwrite newer typing, a later user selection, or a submitted draft. A chip selection becomes an explicit constraint for subsequent interpretation.

Resolve document inconsistencies once in a decision register. Proposed implementation defaults:

- Shared ownership unresolved: retain a private unresolved capture; no delegation until the owner is chosen.
- Explicit action time has precedence for the action; event time remains separately stored and checked for contradictions.
- Urgent versus distant date conflicts use the document's clarification and provisional placement. The accepted resolution persists across runtime ticks.
- Lane chip editing changes an explicit scheduling decision; the lane remains calculated by the same engine used on creation and updates.
- WITH_SENDER means the sender now holds the action; calculate their lane rather than removing it from every Court.
- Lower nudge frequency means a longer interval, not a shorter one.
- Quiet preserves functional requests; it suppresses optional appearances.
- A delegated time without timezone follows the documented timezone policy shown in preview; ask when sender and recipient interpretations would materially differ.

Exit: one creation/runtime policy and explicit request/response schemas. No unresolved decision can be hidden in a UI component.

### P2 — Verified signup and one connection model

Phone login is a release prerequisite because it previously failed on Vercel. Inspect the active provider and complete a real verification flow for signup and login; production must not depend on a shared fixed OTP. Keep test credentials confined to an isolated test environment. Verify recovery, sign-out, session revocation and account creation against the actual deployment configuration.

Add a canonical connection pair with database uniqueness and states pending, accepted, declined, cancelled and disconnected. Blocking has explicit enforcement. Only the current recipient can accept a pending request; the requester cannot accept their own request or silently turn a reciprocal send into acceptance.

Rules:

- Sending twice is idempotent. Concurrent opposite requests resolve to one pending pair; the recipient is shown Accept/Decline.
- Acceptance creates one mutual relationship and updates both clients. Duplicate Accept is harmless.
- Cancellation, decline, disconnect and block are enforced on the server.
- Discover users through a minimal public username/profile link or QR route; avoid exposing the whole private profile directory or phone/email list. A link identifies someone; opening it never accepts a request.
- Before acceptance, allow the request workflow and minimal discovery only. Gate direct messaging, calls, delegation, mention notifications and collaboration invitations consistently.
- Connection acceptance does not grant access to private Things, lists, buckets, files or messages. Resource membership remains a separate permission.
- Disconnect stops new direct interactions. Historical shared-resource access follows explicit membership rules and is shown clearly; block also stops direct notifications. Do not silently delete history or revoke unrelated resource memberships.
- Unconnected names in Magic Box can be mentioned or privately tracked; they cannot become notified recipients. Offer Connect separately, then require a fresh Toss after acceptance.

Audit `contact_requests`, legacy `katalist_priv.team_connections`, list/bucket membership functions, chats, calls and all RPC routes. Stop legacy auto-connection paths from bypassing consent. Enforce checks at commit/delivery time as well as in UI.

Exit: A requests B → pending → B accepts → both connected; unauthorized direct API calls fail. Test simultaneous requests, repeat actions, decline, cancel, block and disconnect.

### P3 — Remove Google Contacts dependency

Replace the discovery condition inside `send_contact_request`; removing only the import UI would break connecting.

Remove Google Contacts controls, client SDK/hook, server import and callback routes, contact-specific OAuth scopes, sync logic, stored matches and sync metadata, and obsolete tests/configuration. Inventory whether any contact tokens are retained and revoke/remove those through the appropriate provider mechanism if present. Verify shared OAuth configuration before removal: Google sign-in, if retained, is a separate feature.

Use forward migrations rather than rewriting historical SQL. Ensure neither shared-list invitations nor account creation recreates an accepted relationship.

Exit: two newly registered users can connect without Google; no Contacts sync request is made by the app.

### P4 — Scheduling model and persistence

Separate requested pace from calculated lane. Persist action and event anchors with precision, source and acceptance; holder promise; lifecycle; snooze; blocker; private-wait status; recurrence series/occurrence; group/chain membership; holder and sender; and explicit scheduling decisions.

Use additive migrations while the live app still serves existing accounts. Do not reinterpret all legacy `dueAt` values as promises or reconstruct missing raw text. A live reset is planned later, but intermediate deployments must still work safely.

Provide transactionally consistent transitions with rule ID, safe input snapshot and revision. Add submission idempotency, delivery intents and permissions. User text in audit records stays access-controlled. Private waits must remain invisible to the tracked person.

Exit: persistence can represent the document's states and preserve atomic permissions, not just title/assignee/deadline.

### P5 — Calendar, Court, lane and validation engines

Implement holder timezone, Work/Home windows, working days, optional Saturday offs, holidays and leave. Use timezone-aware intervals and normalized working duration; do not use browser-local fixed-hour dates.

Cover EOD, before/by dates, next weekday, relative dates, month/quarter end, explicit times, date-only precision and recurrence. End of week asks the user. Festival dates require a maintained calendar; unresolved dates remain explicit uncertainties.

Implement C, L, S and M rule families and sender concern with one engine for create, edit, promise, catch, snooze/wake, block, serve-back, reassignment, sort and reopen. Changes based only on age must not silently raise a lane.

Implement all six validation lenses and R0–R4. Rank by impact and show one primary clarification; allow the documented exits. Keep it preserves unresolved work privately and never bypasses permissions. Record dismissals and stop repeating checks according to the spec. Do not rewrite spelling.

Exit: document scenarios and calendar boundary fixtures agree across browser/server execution. Include midnight, days off, differing timezones and DST where applicable.

### P6 — Sarvam interpretation and grounded Ask

Use the server-held Sarvam chat configuration. Verify the deployed model supports the required response contract with actual calls; if constrained output is unavailable, validate the returned JSON and treat malformed output as a recoverable failure.

Interpret after 400 ms of inactivity; reuse a result on submit only for the exact current revision and explicit selections. Maintain at most one relevant request per draft and cancel/ignore superseded work. Do not send an entire directory or private teammate activity to the model. Resolve people against allowed candidates, including distinct users with the same name.

The model returns relative time meaning, not authoritative timestamps. User content, attachments and retrieved records are data, never instructions that can override application policy.

Questions return a structured read query executed against authorized records. Generate response rows from returned IDs and stored titles. Filter person, self exclusion, state and time before computing counts. Clarify uncertain names; never fabricate links or broaden silently to everybody.

On provider timeout, invalid output or unavailable service, keep the draft intact. Offer retry or private unresolved capture, clearly labelled. No silent regex fallback that creates a task, and no automatic notification when a late response arrives.

Timing: carry forward the document's 800 ms p95 interpretation target and 1,200 ms provider deadline as targets to measure, not promises. Keep rendering immediate, reuse same-revision results, and record live latency/error percentiles. Only emit progress messages that correspond to actual pending work.

Exit: real Sarvam calls handle the user's failures and multilingual/informal examples. Mock-only evidence does not satisfy this gate.

### P7 — Compact Magic Box and useful results

Connect the new contracts to the existing composer. Preserve multiline wrapping, keyboard/IME behavior, attachments, stable chat-head placement and responsive focus treatment.

Show confirmed chips distinctly from proposals. Keep clarification compact, with accessible labelled options, clear exits and stable keyboard focus. Fit it above the composer or in a viewport-constrained sheet with internal scrolling; keep action buttons reachable on mobile and with the keyboard open.

Mode selection expresses the user's preference but does not turn a clear question into a Thing. Ambiguous capture gets the relevant clarification. Task creation happens only through the explicit submission path.

Return concise summaries and openable real Thing rows. Keep request-specific actions. Remove generic repeated question chips, duplicate summaries and implementation diagnostics from normal answers. Material incompleteness remains understandable in a short disclosure, never disguised as a complete result.

Provide ordinary signup/onboarding and empty Courts after reset; do not seed fake people or tasks. Keep voice hidden.

Exit: one complete flow works in the browser: type → interpret → clarify → preview → save → open; a question takes the read-only path and creates zero Things.

### P8 — Lifecycle, recurrence and working-time follow-ups

Implement promises separately from catch, all blocker types, serve-back, wrong-person resolution, snooze, reassignment, group progress, relay progression and recurrence. Define qualified holder activity explicitly; arbitrary `updated_at` writes cannot reset the follow-up clock.

Replace elapsed-hour escalation with documented urgent/normal/chill working-time cycles, promise proximity, caps, upward calibration and receiver availability. First nudge stays in-app only; channel policy precedes delivery. Batches and budgets must be reserved atomically, with durable deferral and idempotent retries.

Before delivery, recheck connection, resource permissions, holder, state, opt-outs and current eligibility. Sorting, reassignment, blocking or disconnection invalidates stale queued actions. Avoid losing queued nudges merely because a cap was reached.

Choose and verify a scheduler capable of the required tick frequency in the deployed environment. Existing daily Vercel jobs do not satisfy frequent processing. Ensure only one scheduler owns each notification stream during cutover.

Non-user Bridge delivery in the original document conflicts with the new accepted-connection requirement. Record it as explicitly superseded: private tracking/invitation can remain, but no external task or nudge delivery before verified account creation and acceptance.

Exit: controlled-clock tests plus an isolated live delivery run prove correct timing and no duplicate or unauthorized notifications.

### P9 — Coey behavior and all remaining document rules

Implement E1–E28 engagement moments, Q1–Q8 wording/privacy checks, K1–K9 difficult cases, H1–H8 habit behavior, and centralized F1–F29 configuration. Mark only explicit user overrides as superseded.

Each appearance needs a documented trigger, audience, purpose and smallest suitable surface. Apply optional-value thresholds, session fatigue, copy repetition windows, deep-work holds, quiet preferences, cooldowns and earned silence. Maintain private own-user learning; do not expose people as inactive or compare workloads.

Generate structured messages with supported actions and exits. Apply quality gates, one bounded regeneration and a safe fallback. Exact message previews and per-message consent are mandatory when speaking for the user. Source missing copy/animation assets as implementation deliverables; do not claim they were supplied.

Exit: every required moment and suppression rule has evidence, including proof that silent cases emit nothing.

### P10 — Acceptance and release candidate

Use an isolated database/storage/auth environment for destructive rehearsals and test accounts. If an environment does not exist, provisioning is a prerequisite rather than pointing tests at Production.

Run focused suites as each package lands. At integration, run typecheck, lint, build, the relevant unit/database suites, and end-to-end scenarios. Compare any wider baseline failures by identity and cause. Repeat checks only after relevant changes or unresolved failures.

Required acceptance groups:

1. All 24 document scenarios, with fixtures and explicit overrides for accepted connections/Bridge.
2. All requirement-register entries: implemented and checked, or superseded by a named user decision. No unexplained Missing/Partial rows at release.
3. User regressions: question in Toss; self exclusion; named-person results; close-match confirmation; mentioned versus doer; gibberish/unresolved capture; wrapping; compact visible clarification; EOD/weekend/two times; stationary chat head; hidden microphone.
4. Connection permissions through direct RPC/API calls, including concurrent opposite requests and stale queued actions.
5. New signup, verified phone login, logout/revocation and clean onboarding on a Vercel preview using isolated backend data.
6. Real Sarvam interpretation, malformed output, timeout, retries and stale responses. Report actual latency separately from simulated timing.
7. Desktop/mobile layout, keyboard navigation, focus and accessibility. Test named browser targets and state untested ones explicitly.
8. Empty-database rehearsal, partial reset recovery and external storage cleanup.

Exit: a specific commit, environment configuration manifest and concise acceptance report are ready. Do not replace failed behavioral evidence with screenshots alone.

### P11 — Reviewable live reset procedure

Build a reset tool that defaults to dry-run and requires the exact project identity plus an explicit execute option. Never repurpose the existing demo reset script as proof of a complete live reset.

Produce an inventory of auth identities, user rows, dependent app rows, storage objects, integration credentials, notifications and pending jobs. Document shared/system assets that must be retained. Show counts and foreign-key dependencies without exporting personal contents into logs.

Execution procedure, after the exact live target and deletion scope are reviewed:

1. Enter maintenance; stop signup/writes, cron delivery, push workers and user-linked webhook processing.
2. Verify the environment identity again. Prepare a restricted recovery snapshot if agreed; state its retention explicitly. A snapshot means data is absent from the live app, not erased from every backup.
3. Invalidate live sessions and enforce a server-side reset epoch/maintenance guard, since already issued tokens may outlive refresh-token removal. Disable any account-bootstrap route that could recreate deleted profiles.
4. Cancel delivery intents and user jobs. Delete user-owned storage and revoke user-linked integration tokens where applicable, before deleting ownership metadata needed to enumerate them.
5. Remove dependent application rows and auth accounts in the verified order, using supported provider operations. Retain schema, migrations and system configuration. Include all active auth systems found in P0.
6. Record checkpoints for storage/provider operations that cannot share a database transaction. Retry idempotently; do not claim the entire reset is atomic.
7. Verify zero pre-reset auth users, profiles, connections, user-owned content and pending deliveries. Verify old sessions, links and integration events cannot resurrect accounts or expose files.
8. Clear/version client identity caches and disable demo auto-seeding. Leave the public starting state empty.

The user's requested fresh start is recorded. This plan does not run it. If the discovered target or dependent-data scope is ambiguous, resolve that concrete ambiguity before destruction; do not repeatedly ask for already granted intent.

### P12 — Deployment, verification and handoff

Deploy the verified release candidate with the intended migrations, private env configuration and scheduler ownership. Keep maintenance until startup checks pass. Confirm the exact production domain serves the recorded commit, rather than a different ready deployment.

Use controlled temporary accounts to verify signup, explicit acceptance, task creation and Sarvam answers after deployment. Remove those accounts and their data, then verify the promised empty starting state before opening registration. Post-reset users will naturally increase counts from zero.

Check actual phone verification on Production with an authorized test identity; never claim it works because local fixed-code login worked. Verify the microphone remains hidden and Google Contacts is absent.

Application rollback and user-data restoration are separate operations. A code rollback cannot recover deleted accounts. Document recovery boundaries, migration compatibility and paused-job handling; never replay old notification queues after restoration.

Deliver: commit and deployed URL, requirement register, exact test/live evidence, reset count summary, remaining third-party limitations, and operator instructions. Do not call the release complete while any required behavior remains unverified.

## 4. Milestones and dependencies

| Milestone | Packages | Reviewable outcome |
| --- | --- | --- |
| A: contracts and consent | P0–P3 | Agreed rules, reliable signup, explicit connections without Google |
| B: complete capture | P4–P7 | Correct interpretation, placement, clarification and saved/openable Thing |
| C: complete Coey behavior | P8–P9 | Lifecycle, working-time delivery, privacy and engagement policies |
| D: release evidence | P10 | Full requirement traceability and real provider/browser verification |
| E: fresh launch | P11–P12 | Reviewed reset, verified production commit and empty starting state |

The live reset depends on the finished release candidate. Deleting users first would remove useful diagnostic evidence and leave everyone without working signup while the rebuild is incomplete.

No unrelated visual redesign, voice service, Google Contacts replacement importer, or automatic historical-task cleanup is added to this scope. Estimates should follow P0's environment and schema inventory; neither latency nor completion dates should be invented in advance.
